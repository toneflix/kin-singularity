import { createHmac, timingSafeEqual } from 'node:crypto'
import { unitsIn } from '@singularity/shared'
import type { PaystackConfig } from './config.ts'

const API = 'https://api.paystack.co'
const PATIENCE = 30_000
/** Paystack counts every currency in hundredths, even those without any. */
const HUNDREDTHS = 100
/** Our name on the Toneflix payment relay, which sends us the news about payments that carry it. */
const APP = 'kin-singularity'

/** Something to take a payment for. */
export interface Bill {
  /** Our own id for the payment. Paystack never charges for the same one twice. */
  reference: string
  email: string
  /** In the smallest unit. */
  amount: number
  currency: string
  /** What it's for, in words. */
  about: string
}

/** What has become of a payment. */
export interface Charge {
  /** 'left' is a checkout nobody finished, and 'waiting' isn't settled yet. */
  state: 'paid' | 'failed' | 'refunded' | 'left' | 'waiting'
  amount: number
  currency: string
  at: number
  email: string
  customer: string
  /** What lets us charge the same card again, or null when the bank won't have it. */
  card: string | null
}

/** Paystack said no. */
export class PaystackError extends Error {
  readonly status: number

  constructor(status: number, detail: string) {
    super(`Paystack said no (${status}): ${detail}`)
    this.status = status
  }

  /** Whether the answer was about what we asked, and not about our key or Paystack being busy. */
  get isRefusal() {
    return this.status >= 400 && this.status < 500 && ![401, 403, 408, 429].includes(this.status)
  }
}

interface RawCharge {
  status: string
  amount: number
  currency: string
  paid_at?: string | null
  transaction_date?: string | null
  /** The bank wants the cardholder to confirm this one. */
  paused?: boolean
  customer?: { email?: string; customer_code?: string } | null
  authorization?: { authorization_code?: string; reusable?: boolean } | null
}

const STATES: Record<string, Charge['state']> = {
  success: 'paid',
  failed: 'failed',
  reversed: 'refunded',
  abandoned: 'left',
}

const scaleOf = (currency: string) => HUNDREDTHS / unitsIn(currency)

function readCharge(c: RawCharge): Charge {
  const { authorization: card, customer } = c

  return {
    state: c.paused ? 'failed' : (STATES[c.status] ?? 'waiting'),
    amount: c.amount / scaleOf(c.currency),
    currency: c.currency,
    at: Date.parse(c.paid_at ?? c.transaction_date ?? '') || Date.now(),
    email: customer?.email ?? '',
    customer: customer?.customer_code ?? '',
    card: (card?.reusable && card.authorization_code) || null,
  }
}

/** How a message was signed: by Paystack, and by the payment relay if it came through there. */
export interface Signatures {
  paystack: string
  relay: string
}

/** Checks a message against the signature it came with. */
function isSigned(body: string, signature: string, algorithm: 'sha256' | 'sha512', secret: string) {
  const right = createHmac(algorithm, secret).update(body).digest()
  const given = Buffer.from(signature, 'hex')

  return given.length === right.length && timingSafeEqual(given, right)
}

/** Talks to Paystack, which takes the payments. */
export class Paystack {
  private readonly cfg: PaystackConfig

  constructor(cfg: PaystackConfig) {
    this.cfg = cfg
  }

  get sandbox() {
    return this.cfg.sandbox
  }

  /** Gets a checkout ready, and returns the code that opens it. Only takes cards, because plans renew. */
  async begin(bill: Bill): Promise<string> {
    const { access_code } = await this.ask<{ access_code: string }>('POST', '/transaction/initialize', {
      ...this.write(bill),
      channels: ['card'],
    })

    return access_code
  }

  /** Charges a card someone has paid with before. */
  async charge(bill: Bill, card: string): Promise<Charge> {
    return readCharge(
      await this.ask<RawCharge>('POST', '/transaction/charge_authorization', {
        ...this.write(bill),
        authorization_code: card,
      }),
    )
  }

  /** What has become of a payment, or null when Paystack has never heard of it. */
  async find(reference: string): Promise<Charge | null> {
    try {
      return readCharge(await this.ask<RawCharge>('GET', `/transaction/verify/${encodeURIComponent(reference)}`))
    } catch (e) {
      if (e instanceof PaystackError && e.isRefusal) return null

      throw e
    }
  }

  /** Sends all of a payment back. */
  async refund(reference: string) {
    await this.ask('POST', '/refund', { transaction: reference })
  }

  /** Checks that a message really came from Paystack, and through the payment relay when we use one. */
  isGenuine({ paystack, relay }: Signatures, body: string) {
    const { secretKey, relaySecret } = this.cfg

    return (
      isSigned(body, paystack, 'sha512', secretKey) && (!relaySecret || isSigned(body, relay, 'sha256', relaySecret))
    )
  }

  /** Which payment a message is about, or null when it's nothing we need. */
  read(body: string): string | null {
    const { event, data } = JSON.parse(body) as {
      event?: string
      data?: { reference?: string; transaction_reference?: string }
    }

    if (event === 'charge.success') return data?.reference ?? null
    if (event === 'refund.processed') return data?.transaction_reference ?? null

    return null
  }

  private write({ reference, email, amount, currency, about }: Bill) {
    return {
      reference,
      email,
      amount: amount * scaleOf(currency),
      currency,
      metadata: {
        app: APP,
        custom_fields: [{ display_name: 'Plan', variable_name: 'plan', value: about }],
      },
    }
  }

  private async ask<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${this.cfg.secretKey}`, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(PATIENCE),
    })
    const answer = (await response.json().catch(() => ({}))) as { status?: boolean; message?: string; data?: T }

    if (!response.ok || !answer.status || !answer.data)
      throw new PaystackError(response.status, answer.message ?? 'no reason')

    return answer.data
  }
}
