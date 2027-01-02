import { createHmac, timingSafeEqual } from 'node:crypto'
import { unitsIn, type Checkout } from '@singularity/shared'
import type { FlutterwaveConfig } from '../../config.ts'

const API = 'https://api.flutterwave.com/v3'
const PATIENCE = 30_000
const DAY = 24 * 60 * 60_000
/** How far back to look for another try at the same checkout. */
const TRIED_WITHIN = 30 * DAY
/** The most pages of refunds to read at once. */
const PAGES = 10
/** Our name on the Toneflix payment relay, which sends us the news about payments that carry it. */
const APP = 'kin-singularity'

/** Something to take a payment for. */
export interface Bill {
  /** Our own id for the payment. */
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
  state: 'paid' | 'failed' | 'waiting'
  /** In the smallest unit. */
  amount: number
  currency: string
  at: number
  customer: string
  /** What lets us charge the same card again, or null when the bank won't have it. */
  card: string | null
  /** Flutterwave's own reference, which refunds carry. */
  receipt: string
}

/** Money that went back to someone. */
export interface Refund {
  receipt: string
  /** In the currency's main unit, such as dollars. */
  amount: number
}

/** Flutterwave said no. */
export class FlutterwaveError extends Error {
  readonly status: number
  private readonly detail: string

  constructor(status: number, detail: string) {
    super(`Flutterwave said no (${status}): ${detail}`)
    this.status = status
    this.detail = detail
  }

  /** Whether the answer was about what we asked, and not about our key or Flutterwave being busy. */
  get isRefusal() {
    return (
      this.status >= 400 &&
      this.status < 500 &&
      ![401, 403, 408, 429].includes(this.status) &&
      !/unauthori[sz]ed|secret key/i.test(this.detail)
    )
  }
}

interface RawCharge {
  id: number | string
  tx_ref: string
  flw_ref?: string | null
  status: string
  amount: number
  currency: string
  created_at?: string | null
  customer?: { id?: number | string } | null
  card?: { token?: string | null } | null
  /** What the cardholder has to do before the bank lets this through. */
  meta?: { authorization?: { mode?: string } | null } | null
}

interface RawRefund {
  flw_ref?: string | null
  amount_refunded: number | string
  status: string
}

interface Answer<T> {
  status?: string
  message?: string
  data?: T | null
  meta?: { page_info?: { total_pages?: number } } | null
}

/** A charge nobody has settled for a day never will be. */
function stateOf({ status, meta }: RawCharge, at: number): Charge['state'] {
  if (status === 'successful') return 'paid'
  if (status !== 'pending') return 'failed'

  return meta?.authorization?.mode || Date.now() - at > DAY ? 'failed' : 'waiting'
}

function readCharge(c: RawCharge): Charge {
  const at = Date.parse(c.created_at ?? '') || Date.now()

  return {
    state: stateOf(c, at),
    amount: Math.round(Number(c.amount) * unitsIn(c.currency)),
    currency: c.currency,
    at,
    customer: String(c.customer?.id ?? ''),
    card: c.card?.token || null,
    receipt: c.flw_ref ?? '',
  }
}

const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10)

/** How a message was signed: by Flutterwave, in either of its two ways, and by the payment relay if it came through there. */
export interface Signatures {
  /** The secret hash itself. */
  hash: string
  /** The message signed with the secret hash, which newer messages carry too. */
  signature: string
  relay: string
}

function isSame(right: Buffer, given: Buffer) {
  return given.length === right.length && timingSafeEqual(given, right)
}

/** Checks a message against the signature it came with. */
function isSigned(body: string, signature: string, encoding: 'hex' | 'base64', secret: string) {
  return isSame(createHmac('sha256', secret).update(body).digest(), Buffer.from(signature, encoding))
}

/** Talks to Flutterwave, which takes the payments. */
export class Flutterwave {
  private readonly cfg: FlutterwaveConfig

  constructor(cfg: FlutterwaveConfig) {
    this.cfg = cfg
  }

  get sandbox() {
    return this.cfg.sandbox
  }

  /** What the page needs to open a checkout. */
  checkoutFor({ amount, ...bill }: Bill): Checkout {
    return { ...bill, amount: amount / unitsIn(bill.currency), key: this.cfg.publicKey, app: APP }
  }

  /** Charges a card someone has paid with before. Counts as failed when the bank wants them to confirm it. */
  async charge({ reference, email, amount, currency, about }: Bill, card: string): Promise<Charge> {
    const { country, returnUrl } = this.cfg
    const { data } = await this.ask<RawCharge>('POST', '/tokenized-charges', {
      token: card,
      tx_ref: reference,
      email,
      amount: amount / unitsIn(currency),
      currency,
      country,
      redirect_url: returnUrl,
      narration: about,
    })

    return readCharge(data)
  }

  /** What has become of a payment, or null when Flutterwave has never heard of it. */
  async find(reference: string): Promise<Charge | null> {
    const found = await this.seek(reference)

    return found && readCharge(found)
  }

  /** Sends all of a payment back, unless that's been done already. */
  async refund(reference: string) {
    const found = await this.seek(reference)

    if (!found) throw new Error(`Flutterwave has no payment ${reference} to send back.`)

    const { receipt, amount, currency } = readCharge(found)

    if (await this.isRefunded(receipt, amount, currency)) return

    await this.ask('POST', `/transactions/${found.id}/refund`, { comments: reference })
  }

  /** Whether all of a payment went back. */
  async isRefunded(receipt: string, amount: number, currency: string) {
    if (!receipt) return false

    const { refunds } = await this.refundPage({ flw_ref: receipt })

    return refunds.some((r) => r.receipt === receipt && r.amount * unitsIn(currency) >= amount)
  }

  /** Refunds made from that day on, for everything that uses this Flutterwave account. */
  async refundsSince(time: number): Promise<Refund[]> {
    const all: Refund[] = []

    for (let page = 1, pages = 1; page <= Math.min(pages, PAGES); page++) {
      const found = await this.refundPage({ from: dayOf(time), to: dayOf(Date.now() + DAY), page: String(page) })

      all.push(...found.refunds)
      pages = found.pages
    }

    return all
  }

  /** Checks that a message really came from Flutterwave, and through the payment relay when we use one. */
  isGenuine({ hash, signature, relay }: Signatures, body: string) {
    const { webhookHash, relaySecret } = this.cfg

    if (!webhookHash) return false

    const isTheirs = signature
      ? isSigned(body, signature, 'base64', webhookHash)
      : isSame(Buffer.from(webhookHash), Buffer.from(hash))

    return isTheirs && (!relaySecret || isSigned(body, relay, 'hex', relaySecret))
  }

  /** Which payment a message is about, or null when it's nothing we need. */
  read(body: string): string | null {
    const { event, data } = JSON.parse(body) as { event?: string; data?: { tx_ref?: string } }

    return (event === 'charge.completed' && data?.tx_ref) || null
  }

  /** People can try again in the same checkout, so a payment can have failed tries beside the one that worked. */
  private async seek(reference: string): Promise<RawCharge | null> {
    const last = await this.orNull<RawCharge>(`/transactions/verify_by_reference?${new URLSearchParams({ tx_ref: reference })}`)

    if (!last || last.status === 'successful') return last

    const now = Date.now()
    const query = { from: dayOf(now - TRIED_WITHIN), to: dayOf(now + DAY), tx_ref: reference, status: 'successful' }
    const { data: tries } = await this.ask<RawCharge[]>('GET', `/transactions?${new URLSearchParams(query)}`)
    const paid = tries.find((t) => t.tx_ref === reference && t.status === 'successful')

    return paid ? this.orNull<RawCharge>(`/transactions/${paid.id}/verify`) : last
  }

  private async refundPage(query: Record<string, string>): Promise<{ refunds: Refund[]; pages: number }> {
    const { data, meta } = await this.ask<RawRefund[]>('GET', `/refunds?${new URLSearchParams(query)}`)

    return {
      refunds: data
        .filter((r) => r.flw_ref && !/fail/i.test(r.status))
        .map((r) => ({ receipt: r.flw_ref!, amount: Number(r.amount_refunded) })),
      pages: meta?.page_info?.total_pages ?? 1,
    }
  }

  private async orNull<T>(path: string): Promise<T | null> {
    try {
      return (await this.ask<T>('GET', path)).data
    } catch (e) {
      if (e instanceof FlutterwaveError && e.isRefusal) return null

      throw e
    }
  }

  private async ask<T>(method: 'GET' | 'POST', path: string, body?: unknown) {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${this.cfg.secretKey}`, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(PATIENCE),
    })
    const answer = (await response.json().catch(() => ({}))) as Answer<T>

    if (!response.ok || answer.status !== 'success' || !answer.data)
      throw new FlutterwaveError(response.status, answer.message ?? 'no reason')

    return { data: answer.data, meta: answer.meta }
  }
}
