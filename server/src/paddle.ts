import { createHmac, timingSafeEqual } from 'node:crypto'
import { periodOf, type CheckoutKey, type Interval, type Plan } from '@singularity/shared'
import type { PaddleConfig } from './config.ts'

const LIVE = 'https://api.paddle.com'
const SANDBOX = 'https://sandbox-api.paddle.com'
const PATIENCE = 15_000
/** How old a signed message can be. */
const FRESH = 5 * 60_000
/** Marks what we sell, so other things sold from the same Paddle account are left alone. */
const MARK = 'kin-singularity'

/** What someone is paying for. */
export interface Order {
  handler: string
  plan: Plan
  cycles: number
  /** For the whole period, before tax, in the smallest unit. */
  price: number
}

/** A subscription the way Paddle sees it. */
export interface PaddleSubscription {
  id: string
  customer: string
  status: 'active' | 'trialing' | 'past_due' | 'paused' | 'canceled'
  /** When what's been paid for ends, or when it was cancelled. */
  ends: number
  ending: boolean
  at: number
  /** What it charges each time. */
  price: { amount: number; currency: string; interval: string; frequency: number } | null
}

export type PaddleNews =
  /** `transaction` is the one that started it, and only comes with the first message. */
  | { about: 'subscription'; subscription: PaddleSubscription; transaction: string | null; ours: boolean }
  | {
      about: 'payment'
      id: string
      subscription: string | null
      amount: number
      currency: string
      at: number
      ours: boolean
    }
  | { about: 'refund'; transaction: string }

/** Paddle said no. */
export class PaddleError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, detail: string) {
    super(`Paddle said no (${status} ${code}): ${detail}`)
    this.status = status
    this.code = code
  }
}

interface RawPrice {
  unit_price: { amount: string; currency_code: string }
  billing_cycle: { interval: string; frequency: number } | null
}

interface RawSubscription {
  id: string
  customer_id: string
  status: PaddleSubscription['status']
  canceled_at: string | null
  updated_at: string
  current_billing_period: { ends_at: string } | null
  scheduled_change: { action: string } | null
  items: { quantity: number; price: RawPrice }[]
  custom_data: { game?: string } | null
  transaction_id?: string
}

interface RawTransaction {
  id: string
  subscription_id: string | null
  currency_code: string
  updated_at: string
  details: { totals: { grand_total: string } }
  custom_data: { game?: string } | null
}

interface RawAdjustment {
  action: string
  status: string
  type?: string
  transaction_id: string
}

interface RawPreview {
  immediate_transaction: { details: { totals: { grand_total: string } } } | null
}

const isOurs = (x: { custom_data: { game?: string } | null }) => x.custom_data?.game === MARK

function readSubscription(s: RawSubscription): PaddleSubscription {
  const [item, ...more] = s.items
  const { unit_price: price, billing_cycle: cycle } = item?.price ?? {}
  const ends = s.status === 'canceled' ? s.canceled_at : s.current_billing_period?.ends_at

  return {
    id: s.id,
    customer: s.customer_id,
    status: s.status,
    ends: Date.parse(ends ?? s.updated_at),
    ending: s.scheduled_change?.action === 'cancel',
    at: Date.parse(s.updated_at),
    price:
      price && cycle && item!.quantity === 1 && !more.length
        ? { amount: Number(price.amount), currency: price.currency_code, ...cycle }
        : null,
  }
}

/** Talks to Paddle, which takes the payments and looks after tax. */
export class Paddle {
  private readonly cfg: PaddleConfig

  constructor(cfg: PaddleConfig) {
    this.cfg = cfg
  }

  get key(): CheckoutKey {
    return { token: this.cfg.clientToken, sandbox: this.cfg.sandbox }
  }

  /** Gets a checkout ready and returns the id of its transaction. */
  async begin(order: Order): Promise<string> {
    const { id } = await this.ask<{ id: string }>('POST', '/transactions', {
      items: [this.item(order)],
      collection_mode: 'automatic',
      custom_data: this.note(order),
    })

    return id
  }

  /** What moving a subscription to something else would cost right now. */
  async quote(subscription: string, order: Order): Promise<number> {
    const preview = await this.ask<RawPreview>('PATCH', `/subscriptions/${subscription}/preview`, this.change(order))

    return Number(preview.immediate_transaction?.details.totals.grand_total ?? 0)
  }

  /** Moves a subscription to something else. Nothing changes if the payment doesn't go through. */
  async move(subscription: string, order: Order) {
    return readSubscription(
      await this.ask<RawSubscription>('PATCH', `/subscriptions/${subscription}`, {
        ...this.change(order),
        on_payment_failure: 'prevent_change',
        custom_data: this.note(order),
      }),
    )
  }

  /** Ends a subscription when what's been paid for runs out, or carries on with it after all. */
  async renew(subscription: string, on: boolean) {
    return readSubscription(
      on
        ? await this.ask<RawSubscription>('PATCH', `/subscriptions/${subscription}`, { scheduled_change: null })
        : await this.ask<RawSubscription>('POST', `/subscriptions/${subscription}/cancel`, {
            effective_from: 'next_billing_period',
          }),
    )
  }

  /** Where a customer can change their card and find receipts. It only works for a short while. */
  async portal(customer: string, subscription: string): Promise<string> {
    const { urls } = await this.ask<{ urls: { general: { overview: string } } }>(
      'POST',
      `/customers/${customer}/portal-sessions`,
      { subscription_ids: [subscription] },
    )

    return urls.general.overview
  }

  /** Checks that a message really came from Paddle. */
  isGenuine(signature: string, body: string, now = Date.now()) {
    const parts = signature.split(';').map((p) => p.split('=') as [string, string?])
    const at = parts.find(([k]) => k === 'ts')?.[1] ?? ''

    if (!/^\d+$/.test(at) || Math.abs(now - Number(at) * 1000) > FRESH) return false

    const right = createHmac('sha256', this.cfg.webhookSecret).update(`${at}:${body}`).digest()

    return parts.some(([k, v = '']) => {
      const given = Buffer.from(v, 'hex')

      return k === 'h1' && given.length === right.length && timingSafeEqual(given, right)
    })
  }

  /** What a message says, or null when it's nothing we need. */
  read(body: string): PaddleNews | null {
    const { event_type: type, data } = JSON.parse(body) as { event_type?: string; data?: unknown }

    if (type?.startsWith('subscription.')) {
      const s = data as RawSubscription

      return {
        about: 'subscription',
        subscription: readSubscription(s),
        transaction: s.transaction_id ?? null,
        ours: isOurs(s),
      }
    }

    if (type === 'transaction.completed') {
      const t = data as RawTransaction

      return {
        about: 'payment',
        id: t.id,
        subscription: t.subscription_id,
        amount: Number(t.details.totals.grand_total),
        currency: t.currency_code,
        at: Date.parse(t.updated_at),
        ours: isOurs(t),
      }
    }

    if (type === 'adjustment.created' || type === 'adjustment.updated') {
      const a = data as RawAdjustment
      const back = (a.action === 'refund' || a.action === 'chargeback') && a.status === 'approved' && a.type === 'full'

      return back ? { about: 'refund', transaction: a.transaction_id } : null
    }

    return null
  }

  private change(order: Order) {
    return { items: [this.item(order)], proration_billing_mode: 'prorated_immediately' }
  }

  private note({ handler, plan, cycles }: Order) {
    return { game: MARK, handler, plan: plan.id, cycles }
  }

  private item({ plan, cycles, price }: Order) {
    const { interval, frequency } = periodOf(plan, cycles) as { interval: Interval; frequency: number }

    return {
      quantity: 1,
      price: {
        name: plan.name,
        description: `${plan.name}, paid every ${frequency} ${interval}`,
        billing_cycle: { interval, frequency },
        unit_price: { amount: String(price), currency_code: plan.currency },
        quantity: { minimum: 1, maximum: 1 },
        product: { name: `Kin Singularity: ${plan.name}`, tax_category: 'standard' },
      },
    }
  }

  private async ask<T>(method: string, path: string, body: unknown): Promise<T> {
    const response = await fetch(`${this.cfg.sandbox ? SANDBOX : LIVE}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.cfg.apiKey}`,
        'content-type': 'application/json',
        'paddle-version': '1',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(PATIENCE),
    })
    const answer = (await response.json().catch(() => ({}))) as {
      data?: T
      error?: { code?: string; detail?: string }
    }

    if (!response.ok || !answer.data)
      throw new PaddleError(response.status, answer.error?.code ?? 'unknown', answer.error?.detail ?? 'no reason')

    return answer.data
  }
}
