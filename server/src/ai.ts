import Anthropic from '@anthropic-ai/sdk'
import type { Config, MindConfig } from './config.ts'
import type { World } from './world.ts'

export interface Ask {
  system: string
  user: string
  maxTokens: number
}
export interface Answer {
  text: string
  tokensIn: number
  tokensOut: number
}
export type Provider = (model: string, ask: Ask) => Promise<Answer>

/** The free allowance is used up, or the provider asked us to slow down. */
export class Resting extends Error {
  readonly forTheDay: boolean
  constructor(message: string, forTheDay: boolean) {
    super(message)
    this.forTheDay = forTheDay
  }
}

const TIMEOUT = 30_000
/** Neurons per million tokens, in and out. From the Workers AI pricing page, checked 31 December 2026. */
const RATES: Record<string, [number, number]> = {
  '@cf/google/gemma-4-26b-a4b-it': [9091, 27273],
  '@cf/meta/llama-3.1-8b-instruct-fp8-fast': [4119, 34868],
  '@cf/ibm-granite/granite-4.0-h-micro': [1542, 10158],
  '@cf/openai/gpt-oss-20b': [18182, 27273],
}
/** A model we have no price for is counted as an expensive one, so we stop early rather than late. */
const UNKNOWN_RATE: [number, number] = [60000, 240000]
export function neurons(mind: MindConfig, tokensIn: number, tokensOut: number) {
  if (mind.provider !== 'cloudflare') return 0
  const [i, o] = RATES[mind.model] ?? UNKNOWN_RATE
  return (tokensIn * i + tokensOut * o) / 1e6
}

function cloudflare(cfg: Config, fetcher: typeof fetch): Provider {
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfg.cloudflare.accountId)}/ai/v1/chat/completions`
  return async (model, ask) => {
    const res = await fetcher(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${cfg.cloudflare.token}`, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT),
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: ask.system }, { role: 'user', content: ask.user }],
        max_completion_tokens: ask.maxTokens,
        chat_template_kwargs: { enable_thinking: false },
      }),
    })
    const raw = await res.text()
    if (!res.ok) {
      const daily = /neuron|daily|allocation/i.test(raw)
      if (res.status === 429 || daily) throw new Resting(`Workers AI said ${res.status}`, daily)
      throw new Error(`Workers AI said ${res.status}: ${raw.slice(0, 200)}`)
    }
    const body = JSON.parse(raw) as {
      choices?: { message?: { content?: string | null } }[]
      usage?: { prompt_tokens?: number; completion_tokens?: number }
    }
    const text = body.choices?.[0]?.message?.content ?? ''
    return { text, tokensIn: body.usage?.prompt_tokens ?? guess(ask.system + ask.user), tokensOut: body.usage?.completion_tokens ?? ask.maxTokens }
  }
}

function claude(cfg: Config): Provider {
  const client = new Anthropic({ apiKey: cfg.anthropicKey, timeout: TIMEOUT, maxRetries: 1 })
  return async (model, ask) => {
    try {
      const res = await client.messages.create({
        model,
        // Some of this goes on thinking, which counts towards the limit.
        max_tokens: ask.maxTokens + 2000,
        system: ask.system,
        messages: [{ role: 'user', content: ask.user }],
        output_config: { effort: 'low' },
      })
      if (res.stop_reason === 'refusal') throw new Error('Claude declined this moment.')
      const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
      return { text, tokensIn: res.usage.input_tokens, tokensOut: res.usage.output_tokens }
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) throw new Resting('Claude asked us to slow down.', false)
      throw e
    }
  }
}

const guess = (text: string) => Math.ceil(text.length / 3.5)
const today = (now: number) => new Date(now).toISOString().slice(0, 10)
const tomorrow = (now: number) => Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() + 1)

/** 1: an ordinary moment. 2: someone spoke to them. 3: something that matters. */
export type Importance = 1 | 2 | 3

/** Shares one real day's AI allowance across the day, and keeps some back for the moments that matter. */
export class Minds {
  private busy = 0
  private held = 0
  private readonly cfg: Config
  private readonly providers: Partial<Record<MindConfig['provider'], Provider>>
  readonly now: () => number

  constructor(cfg: Config, extra: { fetcher?: typeof fetch; now?: () => number } = {}) {
    this.cfg = cfg
    this.now = extra.now ?? Date.now
    const used = new Set([cfg.basic.provider, cfg.full.provider, cfg.reflection.provider])
    this.providers = {
      ...(used.has('cloudflare') ? { cloudflare: cloudflare(cfg, extra.fetcher ?? fetch) } : {}),
      ...(used.has('claude') ? { claude: claude(cfg) } : {}),
    }
  }

  private budget(w: World) {
    const day = today(this.now())
    if (w.budget.day !== day) w.budget = { day, neurons: 0, calls: 0, restUntil: 0 }
    return w.budget
  }
  usage(w: World) {
    const b = this.budget(w)
    return { used: Math.round(b.neurons), limit: this.cfg.dailyNeurons, resting: b.restUntil > this.now() }
  }

  /** Returns the answer, or null when ordinary code should decide instead. */
  async ask(w: World, mind: MindConfig, importance: Importance, ask: Ask): Promise<string | null> {
    const provider = this.providers[mind.provider]
    if (!provider || this.busy >= 2) return null
    const b = this.budget(w)
    const now = this.now()
    if (b.restUntil > now) return null

    const cost = neurons(mind, guess(ask.system + ask.user), ask.maxTokens)
    const spent = Math.max((b.neurons + this.held + cost) / (this.cfg.dailyNeurons || 1), (b.calls + 1) / (this.cfg.dailyCalls || 1))
    const passed = 1 - (tomorrow(now) - now) / 86_400_000
    const allowed = importance === 3 ? 1 : importance === 2 ? Math.min(0.92, passed * 0.92 + 0.12) : Math.min(0.85, passed * 0.85 + 0.05)
    if (spent > allowed) return null

    this.busy++
    this.held += cost
    b.calls++
    try {
      const a = await provider(mind.model, ask)
      this.budget(w).neurons += neurons(mind, a.tokensIn, a.tokensOut)
      return a.text
    } catch (e) {
      const wait = e instanceof Resting ? (e.forTheDay ? tomorrow(now) : now + 60_000) : now + 15_000
      this.budget(w).restUntil = wait
      // A call that failed part-way may still have been counted by the provider.
      if (!(e instanceof Resting)) this.budget(w).neurons += cost
      console.warn(`AI is resting until ${new Date(wait).toISOString()}: ${e instanceof Error ? e.message : e}`)
      return null
    } finally {
      this.busy--
      this.held -= cost
    }
  }
}
