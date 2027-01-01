import { billingOf, periodOf, type Plan, type Quote, type Shop } from '@singularity/shared'
import { Guard } from './guard.ts'
import type { Memberships } from './memberships.ts'
import { PaddleError, type Order, type Paddle, type PaddleNews, type PaddleSubscription } from './paddle.ts'
import type { Plans } from './plans.ts'
import type { Payment, PlanStore, Subscription } from './planstore.ts'
import { Sorry } from './sorry.ts'

/** How long someone keeps their plan after a payment was due, while Paddle tries again. */
const GRACE = 3 * 24 * 60 * 60_000
const TRIES = 10

/** News about something we haven't heard the start of yet. Paddle sends it again later. */
export class TooEarly extends Error {}

/** Until when someone keeps the plan they've paid for. */
function keptUntil(s: PaddleSubscription, late: number | null) {
  switch (s.status) {
    case 'canceled':
      return s.ends
    case 'paused':
      return s.at
    case 'past_due':
      return late! + GRACE
    default:
      return s.ending ? s.ends : s.ends + GRACE
  }
}

/** Sells plans through Paddle, and keeps track of who has paid. */
export class Cashier {
  private readonly plans: Plans
  private readonly memberships: Memberships
  private readonly store: PlanStore
  private readonly paddle: Paddle | null
  private readonly guard = new Guard()

  constructor(plans: Plans, memberships: Memberships, store: PlanStore, paddle: Paddle | null) {
    this.plans = plans
    this.memberships = memberships
    this.store = store
    this.paddle = paddle
  }

  get mode() {
    return !this.paddle ? 'off' : this.paddle.key.sandbox ? 'sandbox' : 'live'
  }

  shop(handler: string): Shop {
    return {
      plans: this.plans.offered,
      mine: this.memberships.of(handler),
      checkout: this.paddle?.key ?? null,
    }
  }

  /** Gets a checkout ready for someone who isn't paying yet. Returns its transaction. */
  async buy(handler: string, plan: unknown, cycles: unknown): Promise<string> {
    const order = this.order(handler, plan, cycles)

    if (await this.store.paying(handler)) throw new Sorry('You’re already paying for a plan. You can switch instead.')

    const id = await this.try(handler, (paddle) => paddle.begin(order))

    await this.store.pay(this.payment(id, order))

    return id
  }

  /** What switching would cost today. */
  async quote(handler: string, plan: unknown, cycles: unknown): Promise<Quote> {
    const { order, paying } = await this.switching(handler, plan, cycles)
    const due = await this.try(handler, (paddle) => paddle.quote(paying.id, order))

    return { plan: order.plan.id, cycles: order.cycles, due, currency: order.plan.currency }
  }

  async switch(handler: string, plan: unknown, cycles: unknown): Promise<string> {
    const { order, paying } = await this.switching(handler, plan, cycles)
    const moved = await this.try(handler, (paddle) => paddle.move(paying.id, order))

    await this.update({ ...paying, plan: order.plan.id, cycles: order.cycles }, moved)

    return `You’re on ${order.plan.name} now.`
  }

  async renew(handler: string, on: boolean): Promise<string> {
    const paying = await this.paying(handler)
    const changed = await this.try(handler, (paddle) => paddle.renew(paying.id, on))

    await this.update(paying, changed)

    return on ? 'Good to have you back. Your plan carries on.' : 'You’ve cancelled. You won’t be charged again.'
  }

  async receipts(handler: string): Promise<string> {
    const { customer, id } = await this.paying(handler)

    return this.try(handler, (paddle) => paddle.portal(customer, id))
  }

  /** Takes in a message from Paddle. Returns the handler it was about, if anything changed for them. */
  async hear(signature: string, body: string): Promise<string | null> {
    if (!this.paddle?.isGenuine(signature, body)) throw new Sorry('That didn’t come from Paddle.')

    const news = this.paddle.read(body)

    switch (news?.about) {
      case 'subscription':
        return this.hearSubscription(news)
      case 'payment':
        return this.hearPayment(news)
      case 'refund':
        return this.hearRefund(news.transaction)
      default:
        return null
    }
  }

  /** A subscription only counts if it started from a checkout of ours, at the price we asked. */
  private async hearSubscription({ subscription, transaction, ours }: Extract<PaddleNews, { about: 'subscription' }>) {
    const known = await this.store.subscription(subscription.id)

    if (known) return this.update(known, subscription)

    const payment = transaction ? await this.store.payment(transaction) : null

    if (!payment) return this.unknown(ours, subscription.id)

    const plan = this.plans.find(payment.plan)
    const { price } = subscription

    if (
      !plan ||
      !price ||
      price.amount !== payment.price ||
      price.currency !== payment.priceCurrency ||
      price.interval !== payment.interval ||
      price.frequency !== payment.frequency
    ) {
      console.error(`Paddle subscription ${subscription.id} isn’t what was ordered in ${transaction}, so it was ignored.`)

      return null
    }

    return this.update(
      {
        id: subscription.id,
        handler: payment.handler,
        plan: payment.plan,
        from: 'paid',
        cycles: payment.cycles,
        late: null,
      },
      subscription,
    )
  }

  private async hearPayment(news: Extract<PaddleNews, { about: 'payment' }>) {
    const { id, amount, currency, at } = news
    const started = await this.store.payment(id)

    if (started) {
      await this.store.pay({ ...started, state: 'paid', amount, currency, at })

      return started.handler
    }

    const paying = news.subscription ? await this.store.subscription(news.subscription) : null
    const plan = paying && this.plans.find(paying.plan)

    if (!paying || !plan) return this.unknown(news.ours, id)

    await this.store.pay({
      ...this.payment(id, { handler: paying.handler, plan, cycles: paying.cycles, price: amount }),
      state: 'paid',
      amount,
      currency,
      at,
    })

    return paying.handler
  }

  private async hearRefund(transaction: string) {
    const payment = await this.store.payment(transaction)

    if (!payment) return null

    await this.store.pay({ ...payment, state: 'refunded' })

    return payment.handler
  }

  private unknown(ours: boolean, id: string): null {
    if (ours) throw new TooEarly(`Paddle told us about ${id} before we knew of it.`)

    return null
  }

  private async update(
    known: Pick<Subscription, 'id' | 'handler' | 'plan' | 'from' | 'cycles' | 'late'>,
    news: PaddleSubscription,
  ) {
    const late = news.status === 'past_due' ? (known.late ?? news.at) : null

    await this.store.keep({
      ...known,
      customer: news.customer,
      ends: news.ends,
      ending: news.ending || news.status === 'canceled',
      late,
      until: keptUntil(news, late),
      closed: news.status === 'canceled',
      at: news.at,
    })
    await this.memberships.refresh([known.handler])

    return known.handler
  }

  private payment(id: string, { handler, plan, cycles, price }: Order): Payment {
    return {
      id,
      handler,
      plan: plan.id,
      cycles,
      ...periodOf(plan, cycles),
      price,
      priceCurrency: plan.currency,
      state: 'started',
      amount: price,
      currency: plan.currency,
      at: Date.now(),
    }
  }

  private async paying(handler: string) {
    const paying = await this.store.paying(handler)

    if (!paying) throw new Sorry('You aren’t paying for a plan.')

    return paying
  }

  private async switching(handler: string, plan: unknown, cycles: unknown) {
    const paying = await this.paying(handler)
    const order = this.order(handler, plan, cycles)

    if (paying.plan === order.plan.id && paying.cycles === order.cycles) throw new Sorry('That’s what you have now.')
    if (paying.ending) throw new Sorry('You’ve cancelled your plan. Keep it first, then switch.')
    if (paying.late) throw new Sorry('Your last payment didn’t go through. Update your card first.')
    if (this.plans.find(paying.plan)?.currency !== order.plan.currency)
      throw new Sorry('That plan is in another currency. You can move to it once your plan ends.')

    return { order, paying }
  }

  private order(handler: string, wanted: unknown, cycles: unknown): Order {
    const plan: Plan | undefined = this.plans.offered.find((p) => p.id === wanted)
    const billing = plan && billingOf(plan).find((b) => b.cycles === cycles)

    if (!plan?.price || !billing) throw new Sorry('That plan isn’t on offer any more. Have another look.')

    return { handler, plan, cycles: billing.cycles, price: billing.price }
  }

  private async try<T>(handler: string, work: (paddle: Paddle) => Promise<T>): Promise<T> {
    if (!this.paddle) throw new Sorry('This world doesn’t take payments yet.')
    if (!this.guard.take(handler, TRIES)) throw new Sorry('That’s a lot of changes. Wait ten minutes and try again.')

    try {
      return await work(this.paddle)
    } catch (e) {
      console.error(e)

      throw new Sorry(
        e instanceof PaddleError && /payment|declined/.test(e.code)
          ? 'Your payment didn’t go through, so nothing has changed. Check your card and try again.'
          : 'We couldn’t reach our payment service, so nothing has changed. Try again in a minute.',
      )
    }
  }
}
