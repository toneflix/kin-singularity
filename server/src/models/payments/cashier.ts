import {
  BUNDLE_CURRENCY,
  CURRENCIES,
  billingOf,
  bundleOf,
  endOf,
  periodOf,
  periodWords,
  unitsIn,
  type Bundle,
  type Checkout,
  type Currency,
  type Plan,
  type Quote,
  type Shop,
} from '@singularity/shared'
import { randomUUID } from 'node:crypto'
import { FlutterwaveError, type Bill, type Charge, type Flutterwave, type Signatures } from '../../services/payments/flutterwave.ts'
import { Guard } from '../accounts/guard.ts'
import type { Memberships } from './memberships.ts'
import type { Courier } from './parcels.ts'
import type { Plans } from './plans.ts'
import type { Deal, Payment, PaymentKind, PlanStore, Subscription } from './planstore.ts'
import { Sorry } from '../../sorry.ts'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
/** How long someone keeps their plan after a payment was due, while we try again. */
const GRACE = 3 * DAY
/** How long to wait before looking again at a renewal that nobody has answered for. */
const LEASE = 10 * MINUTE
/** How often to ask after payments that never finished, and for how long. */
const LOOK_EVERY = 10 * MINUTE
const LOOK_FOR = DAY
/** How far back to look for refunds each time. */
const REFUNDS_FOR = 3 * DAY
const AT_ONCE = 50
const TRIES = 10
const LOOKS = 30

/** The plan someone is paying for. */
interface Order {
  plan: Plan
  cycles: number
  price: number
}

interface PaidSubscription extends Subscription {
  deal: Deal
}

/** Works out from the rest when a plan runs out and when to ask for money next. */
const timed = (s: PaidSubscription): PaidSubscription => ({
  ...s,
  until: s.ending ? s.ends : (s.late ?? s.ends) + GRACE,
  next: s.ends,
  closed: false,
})

/** What's left of the time they've paid for, in money. */
function creditOf({ ends, closed, deal }: PaidSubscription, now: number) {
  if (closed) return 0

  const left = Math.min(1, Math.max(0, ends - now) / Math.max(1, ends - deal.since))

  return Math.floor(deal.worth * left)
}

/** Whether a payment no longer fits what it was meant to pay for. */
const isStale = (s: PaidSubscription, { kind, plan, cycles, price }: Payment) =>
  kind === 'card' ? s.plan !== plan || s.cycles !== cycles || s.deal.price !== price : s.closed

/** Whether someone pays for it in a checkout, where they can try again after a card fails. */
const isCheckout = ({ kind }: Payment) => kind === 'start' || kind === 'card' || kind === 'shop'

const closed = (s: PaidSubscription, now: number): PaidSubscription => ({
  ...s,
  ending: true,
  until: Math.min(s.until, now),
  next: null,
  closed: true,
})

/** Something from the shop, and who it's for. */
export interface Present extends Bundle {
  bundle: string
  person: string
}

/** Sells plans and things from the shop through Flutterwave, renews the plans, and keeps track of who has paid. */
export class Cashier {
  private readonly plans: Plans
  private readonly memberships: Memberships
  private readonly store: PlanStore
  private readonly flutterwave: Flutterwave | null
  private readonly courier: Courier | null
  private readonly guard = new Guard()
  /** The last thing that's happening for each handler, so that two never overlap. */
  private readonly turns = new Map<string, Promise<unknown>>()
  private collecting = false
  private looked = 0

  constructor(plans: Plans, memberships: Memberships, store: PlanStore, flutterwave: Flutterwave | null, courier: Courier | null = null) {
    this.plans = plans
    this.memberships = memberships
    this.store = store
    this.flutterwave = flutterwave
    this.courier = courier
  }

  get mode() {
    return !this.flutterwave ? 'off' : this.flutterwave.sandbox ? 'sandbox' : 'live'
  }

  shop(handler: string): Omit<Shop, 'email'> {
    return {
      plans: this.plans.offered,
      mine: this.memberships.of(handler),
      checkout: this.mode,
    }
  }

  /** Gets a checkout ready for someone who isn't paying yet. */
  buy(handler: string, plan: unknown, cycles: unknown, email: string): Promise<Checkout> {
    return this.inTurn(handler, async () => {
      const order = this.order(plan, cycles)

      if (await this.store.paying(handler)) throw new Sorry('You’re already paying for a plan. You can switch instead.')

      return this.checkout(this.payment('start', handler, order, `kin-${randomUUID()}`, email))
    })
  }

  /** Gets a checkout ready for something from the shop. */
  sell(handler: string, { bundle, person, price }: Present, email: string): Promise<Checkout> {
    return this.inTurn(handler, () => {
      const now = Date.now()

      return this.checkout({
        id: `kin-${randomUUID()}`,
        kind: 'shop',
        subscription: '',
        handler,
        plan: '',
        cycles: 1,
        interval: 'day',
        frequency: 1,
        price,
        renews: 0,
        priceCurrency: BUNDLE_CURRENCY,
        state: 'started',
        amount: price,
        currency: BUNDLE_CURRENCY,
        at: now,
        email,
        receipt: '',
        order: { bundle, person, delivered: false },
      })
    })
  }

  /** Gets a checkout ready to pay for the next period with another card, which is used from then on. */
  changeCard(handler: string): Promise<Checkout> {
    return this.inTurn(handler, async () => {
      const paying = await this.settled(handler)

      return this.checkout(this.renewal('card', paying, `kin-${randomUUID()}`))
    })
  }

  /** What switching would cost today. */
  quote(handler: string, plan: unknown, cycles: unknown): Promise<Quote> {
    return this.inTurn(handler, async () => {
      const order = this.order(plan, cycles)
      const { due, until } = this.costOf(await this.switching(handler, order), order, Date.now())

      return { plan: order.plan.id, cycles: order.cycles, due, currency: order.plan.currency, until }
    })
  }

  switch(handler: string, plan: unknown, cycles: unknown): Promise<string> {
    return this.inTurn(handler, async () => {
      const order = this.order(plan, cycles)
      const paying = await this.switching(handler, order)
      const now = Date.now()
      const { due, until, credit } = this.costOf(paying, order, now)
      const done = `You’re on ${order.plan.name} now.`

      if (!due) {
        await this.keep(this.moved(paying, order, now, until, credit))

        return done
      }

      const payment = this.payment('switch', handler, { ...order, price: due }, `kin-${randomUUID()}`, paying.deal.email, {
        subscription: paying.id,
        renews: order.price,
      })
      const outcome = await this.try(handler, () => this.collectFor(payment, paying.deal, true))

      if (outcome === 'failed')
        throw new Sorry('Your payment didn’t go through, so nothing has changed. Use another card, then try again.')
      if (outcome === 'waiting')
        throw new Sorry('Your bank hasn’t answered yet. Your plan will change as soon as it does.')

      return done
    })
  }

  /** Cancels a plan at the end of what's been paid for, or carries on with it after all. */
  renew(handler: string, on: boolean): Promise<string> {
    return this.inTurn(handler, async () => {
      const paying = await this.paying(handler)

      if (on && !paying.deal.card) throw new Sorry('Your bank won’t let us use that card again. Pay with another one.')

      await this.keep(timed({ ...paying, ending: !on }))

      return on ? 'Good to have you back. Your plan carries on.' : 'You’ve cancelled. You won’t be charged again.'
    })
  }

  /** Takes in a message from Flutterwave. Returns the handler it was about, if it was about one of ours. */
  async hear(signatures: Signatures, body: string): Promise<string | null> {
    if (!this.flutterwave?.isGenuine(signatures, body)) throw new Sorry('That didn’t come from Flutterwave.')

    const reference = this.flutterwave.read(body)

    return reference ? this.look(reference) : null
  }

  /** Asks Flutterwave what has become of a payment, and acts on it. Returns whose it was. */
  async look(reference: string, by?: string): Promise<string | null> {
    const { handler, state } = (await this.store.payment(reference)) ?? {}

    if (!this.flutterwave || !handler) return null
    if (by && (by !== handler || state === 'paid' || !this.guard.take(`look ${by}`, LOOKS))) return null

    return this.inTurn(handler, async () => {
      const payment = (await this.store.payment(reference))!
      const charge = payment.state === 'refunded' ? null : await this.flutterwave!.find(reference)

      if (charge) await this.settle(payment, charge)

      return handler
    })
  }

  /** Renews the plans that are due, gets orders from the shop to people, and asks after refunds and payments that never finished. Returns everyone it changed something for. */
  async collect(): Promise<string[]> {
    if (this.collecting) return []

    this.collecting = true

    const now = Date.now()
    const changed = new Set<string>()

    try {
      for (const { id, handler } of await this.store.claim(now, now + LEASE, AT_ONCE))
        await this.attempt(async () => {
          if (await this.inTurn(handler, () => this.collectOne(id, now))) changed.add(handler)
        })

      for (const payment of await this.store.undelivered(AT_ONCE))
        await this.attempt(() => this.inTurn(payment.handler, () => this.follow(payment)))

      if (this.flutterwave && now - this.looked >= LOOK_EVERY) {
        this.looked = now

        for (const { id } of await this.store.unfinished(now - LOOK_FOR, now - LEASE, AT_ONCE))
          await this.attempt(async () => {
            const handler = await this.look(id)

            if (handler && (await this.store.payment(id))?.state !== 'started') changed.add(handler)
          })

        await this.attempt(() => this.takeRefunds(now, changed))
      }
    } finally {
      this.collecting = false
    }

    return [...changed]
  }

  /** Ends, renews, or gives up on one plan that's due. */
  private async collectOne(id: string, now: number): Promise<boolean> {
    const s = (await this.store.subscription(id)) as PaidSubscription | null

    if (!s || s.closed || s.ends > now) return false

    if (s.ending || (s.late && now >= s.late + GRACE)) {
      await this.keep(closed(s, now))

      return true
    }

    if (!this.flutterwave) return false

    const last = (await this.store.payment(s.deal.last))!

    if (await this.flutterwave.isRefunded(last.receipt, last.amount, last.currency)) {
      await this.takeBack(last)

      return true
    }

    const reference = `${s.id}.${s.ends}.${s.deal.tries}`
    const old = await this.store.payment(reference)
    const outcome = await this.collectFor(old ?? this.renewal('renewal', s, reference), s.deal, !old)

    if (outcome !== 'failed') return outcome === 'paid'

    const late = s.late ?? now

    await this.keep({
      ...timed({ ...s, late, deal: { ...s.deal, tries: s.deal.tries + 1 } }),
      next: Math.min(now + DAY, late + GRACE),
    })

    return true
  }

  /** Charges the card someone paid with before. Asks Flutterwave first when it might have been charged already. */
  private async collectFor(payment: Payment, deal: Deal, isNew: boolean): Promise<'paid' | 'failed' | 'waiting'> {
    const flutterwave = this.flutterwave!

    if (isNew) await this.store.pay(payment)

    let charge = isNew ? null : await flutterwave.find(payment.id)

    try {
      charge ??= await flutterwave.charge(this.bill(payment), deal.card)
    } catch (e) {
      console.error(e)
      if (!(e instanceof FlutterwaveError && e.isRefusal)) return 'waiting'

      charge = await flutterwave.find(payment.id)
    }

    if (charge?.state === 'waiting') return 'waiting'

    if (charge?.state === 'paid') {
      await this.settle(payment, charge)

      return 'paid'
    }

    await this.store.pay({ ...payment, state: 'failed', at: Date.now() })

    return 'failed'
  }

  /** Acts on what Flutterwave says about a payment. Doing it twice changes nothing. */
  private async settle(payment: Payment, charge: Charge) {
    if (payment.state === 'paid') return
    if (charge.state === 'failed' && !isCheckout(payment))
      return this.store.pay({ ...payment, state: 'failed', at: charge.at })
    if (charge.state !== 'paid') return

    if (charge.amount !== payment.price || charge.currency !== payment.priceCurrency)
      return console.error(`Flutterwave payment ${payment.id} isn’t what we asked for, so it was ignored.`)

    const { at, currency, amount, receipt } = charge

    if (payment.order) {
      const paid: Payment = { ...payment, state: 'paid', amount, currency, at, receipt }

      await this.store.pay(paid)

      return this.handOver(paid)
    }

    const other = await this.store.paying(payment.handler)
    const old = payment.subscription ? ((await this.store.subscription(payment.subscription)) as PaidSubscription) : null

    if ((other && other.id !== (old?.id ?? payment.id)) || (old && isStale(old, payment))) {
      await this.flutterwave!.refund(payment.id)

      return this.store.pay({ ...payment, state: 'refunded', amount, currency, at, receipt })
    }

    if (!old) await this.keep(this.started(payment, charge))
    else if (old.deal.last !== payment.id) await this.keep(this.extended(old, payment, charge))

    await this.store.pay({ ...payment, state: 'paid', amount, currency, at, receipt })
  }

  /** Makes sure an order from the shop has arrived for good. */
  private async follow(payment: Payment) {
    if (this.courier?.hasArrived(payment.id)) return this.store.arrived(payment.id)

    await this.handOver(payment)
  }

  /** Gets an order from the shop to whoever it's for, or sends the money back when they're gone. */
  private async handOver(payment: Payment) {
    const { bundle, person } = payment.order!

    if (!this.courier || this.courier.deliver(payment.id, person, bundle)) return

    await this.flutterwave!.refund(payment.id)
    await this.store.pay({ ...payment, state: 'refunded' })
  }

  private async takeBack(payment: Payment) {
    if (payment.order) {
      this.courier?.sendBack(payment.id, payment.order.person)

      return this.store.pay({ ...payment, state: 'refunded' })
    }

    const s = (await this.store.subscription(payment.subscription || payment.id)) as PaidSubscription | null

    await this.store.pay({ ...payment, state: 'refunded' })
    if (s?.deal.last === payment.id && !s.closed) await this.keep(closed(s, Date.now()))
  }

  /** Acts on refunds made in Flutterwave's dashboard, which carry its reference and not ours. */
  private async takeRefunds(now: number, changed: Set<string>) {
    const refunds = new Map((await this.flutterwave!.refundsSince(now - REFUNDS_FOR)).map((r) => [r.receipt, r.amount]))

    if (!refunds.size) return

    for (const { id, handler, receipt, amount, currency } of await this.store.paidWith([...refunds.keys()])) {
      if (refunds.get(receipt)! * unitsIn(currency) < amount) continue

      await this.inTurn(handler, async () => this.takeBack((await this.store.payment(id))!))
      changed.add(handler)
    }
  }

  private started(payment: Payment, { at, customer, card }: Charge) {
    const { email, interval, frequency, priceCurrency: currency, renews } = payment

    return timed({
      id: payment.id,
      handler: payment.handler,
      plan: payment.plan,
      from: 'paid',
      cycles: payment.cycles,
      customer,
      ends: endOf({ interval, every: frequency }, at),
      ending: !card,
      late: null,
      until: 0,
      closed: false,
      at: Date.now(),
      next: null,
      deal: {
        price: renews,
        currency,
        interval,
        frequency,
        since: at,
        worth: renews,
        email,
        card: card ?? '',
        last: payment.id,
        tries: 0,
      },
    })
  }

  /** A subscription after another payment for it: more time, another card, or another plan. */
  private extended(s: PaidSubscription, payment: Payment, { at, card }: Charge) {
    const { email, interval, frequency, renews, kind } = payment
    const since = kind === 'switch' || s.closed ? at : s.ends
    const credit = kind === 'switch' ? 0 : creditOf(s, at)
    const fresh = kind === 'card' ? { email, card: card ?? '' } : card ? { card } : {}

    return timed({
      ...s,
      plan: payment.plan,
      cycles: payment.cycles,
      ends: endOf({ interval, every: frequency }, since),
      ending: kind === 'card' ? !card : s.ending,
      late: null,
      deal: {
        ...s.deal,
        ...fresh,
        price: renews,
        interval,
        frequency,
        since: Math.min(since, at),
        worth: renews + credit,
        last: payment.id,
        tries: 0,
      },
    })
  }

  /** A subscription after moving to another plan with nothing to pay. */
  private moved(s: PaidSubscription, { plan, cycles, price }: Order, now: number, until: number, credit: number) {
    return timed({
      ...s,
      plan: plan.id,
      cycles,
      ends: until,
      deal: { ...s.deal, ...periodOf(plan, cycles), price, since: now, worth: credit },
    })
  }

  /** What's left of the old plan pays for the new one. When that's enough, it lasts for as long as it covers. */
  private costOf(paying: PaidSubscription, { plan, cycles, price }: Order, now: number) {
    const credit = creditOf(paying, now)
    const until = endOf(plan, now, cycles)
    const due = price - credit

    return due >= CURRENCIES[plan.currency as Currency]
      ? { due, until, credit }
      : { due: 0, until: Math.round(now + ((until - now) * credit) / price), credit }
  }

  private async checkout(payment: Payment): Promise<Checkout> {
    return this.try(payment.handler, async () => {
      await this.store.pay(payment)

      return this.flutterwave!.checkoutFor(this.bill(payment))
    })
  }

  private bill({ id, price, priceCurrency, plan, interval, frequency, order, email }: Payment): Bill {
    const name = this.plans.find(plan)?.name ?? plan
    const set = order && (bundleOf(order.bundle)?.name ?? order.bundle)

    return {
      reference: id,
      email,
      amount: price,
      currency: priceCurrency,
      about: set ?? `${name} for ${frequency === 1 ? `a ${interval}` : periodWords({ interval, every: frequency })}`,
    }
  }

  private payment(
    kind: PaymentKind,
    handler: string,
    { plan, cycles, price }: Order,
    id: string,
    email: string,
    more: Partial<Payment> = {},
  ): Payment {
    return {
      id,
      kind,
      subscription: '',
      handler,
      plan: plan.id,
      cycles,
      ...periodOf(plan, cycles),
      price,
      renews: price,
      priceCurrency: plan.currency,
      state: 'started',
      amount: price,
      currency: plan.currency,
      at: Date.now(),
      email,
      receipt: '',
      ...more,
    }
  }

  /** One more period at the price they already pay, even if the plan's own price has changed. */
  private renewal(kind: PaymentKind, { id: subscription, handler, plan, cycles, deal }: PaidSubscription, id: string): Payment {
    const { interval, frequency, price, currency, email } = deal

    return {
      id,
      kind,
      subscription,
      handler,
      plan,
      cycles,
      interval,
      frequency,
      price,
      renews: price,
      priceCurrency: currency,
      state: 'started',
      amount: price,
      currency,
      at: Date.now(),
      email,
      receipt: '',
    }
  }

  private async paying(handler: string) {
    const paying = await this.store.paying(handler)

    if (!paying) throw new Sorry('You aren’t paying for a plan.')

    return paying as PaidSubscription
  }

  /** What someone pays for, once any charge we're still waiting to hear about is settled. */
  private async settled(handler: string) {
    const paying = await this.paying(handler)
    const open = await this.store.unsettled(paying.id)

    if (!open) return paying

    const charge = await this.try(handler, () => this.flutterwave!.find(open.id))

    if (charge?.state === 'waiting') throw new Sorry('Your bank hasn’t answered about your last payment yet. Try again soon.')

    if (charge) await this.settle(open, charge)
    else await this.store.pay({ ...open, state: 'failed' })

    return this.paying(handler)
  }

  private async switching(handler: string, order: Order) {
    const paying = await this.settled(handler)

    if (paying.plan === order.plan.id && paying.cycles === order.cycles) throw new Sorry('That’s what you have now.')
    if (paying.ending) throw new Sorry('You’ve cancelled your plan. Keep it first, then switch.')
    if (paying.late) throw new Sorry('Your last payment didn’t go through. Pay with another card first.')
    if (paying.deal.currency !== order.plan.currency)
      throw new Sorry('That plan is in another currency. You can move to it once your plan ends.')

    return paying
  }

  private order(wanted: unknown, cycles: unknown): Order {
    const plan: Plan | undefined = this.plans.offered.find((p) => p.id === wanted)
    const billing = plan && billingOf(plan).find((b) => b.cycles === cycles)

    if (!plan?.price || !billing) throw new Sorry('That plan isn’t on offer any more. Have another look.')

    return { plan, cycles: billing.cycles, price: billing.price }
  }

  private async keep(s: PaidSubscription) {
    await this.store.keep({ ...s, at: Date.now() })
    await this.memberships.refresh([s.handler])
  }

  private async try<T>(handler: string, work: () => Promise<T>): Promise<T> {
    if (!this.flutterwave) throw new Sorry('This world doesn’t take payments yet.')
    if (!this.guard.take(handler, TRIES)) throw new Sorry('That’s a lot of changes. Wait ten minutes and try again.')

    try {
      return await work()
    } catch (e) {
      console.error(e)

      throw new Sorry('We couldn’t reach our payment service. Try again in a minute.')
    }
  }

  /** Carries on with the rest when one goes wrong. */
  private async attempt(work: () => Promise<void>) {
    try {
      await work()
    } catch (e) {
      console.error('Could not collect a payment:', e)
    }
  }

  private inTurn<T>(handler: string, work: () => Promise<T>): Promise<T> {
    const turn = (this.turns.get(handler) ?? Promise.resolve()).then(work, work)
    const done = turn.then(
      () => {},
      () => {},
    )

    this.turns.set(handler, done)
    void done.then(() => this.turns.get(handler) === done && this.turns.delete(handler))

    return turn
  }
}
