export type ProviderName = 'none' | 'cloudflare' | 'claude'
export interface MindConfig {
  provider: ProviderName
  model: string
}
export interface Config {
  port: number
  worldId: string
  speed: number
  smartNpcLimit: number
  characterLimit: number
  handlerLimit: number
  accessCode: string
  allowedOrigins: string[]
  databaseUrl: string
  dataDir: string
  basic: MindConfig
  full: MindConfig
  reflection: MindConfig
  dailyNeurons: number
  dailyCalls: number
  cloudflare: { accountId: string; token: string }
  anthropicKey: string
}

export const FREE_MODEL = '@cf/google/gemma-4-26b-a4b-it'
export const MAX_SPEED = 120

type Env = Record<string, string | undefined>

function number(env: Env, key: string, fallback: number, min: number, max: number) {
  const raw = env[key]?.trim()

  if (!raw) return fallback

  const n = Number(raw)

  if (!Number.isFinite(n) || n < min || n > max)
    throw new Error(`${key} must be a number from ${min} to ${max}. It is "${raw}".`)

  return n
}

export function readConfig(env: Env): Config {
  const accountId = env.CLOUDFLARE_ACCOUNT_ID?.trim() ?? ''
  const token = env.CLOUDFLARE_API_TOKEN?.trim() ?? ''
  const anthropicKey = env.ANTHROPIC_API_KEY?.trim() ?? ''
  const allowPaid = env.AI_ALLOW_PAID?.trim() === 'true'

  const mind = (prefix: string, base?: MindConfig): MindConfig => {
    const provider = (env[`${prefix}_PROVIDER`]?.trim() ||
      base?.provider ||
      (accountId && token ? 'cloudflare' : 'none')) as ProviderName

    if (!['none', 'cloudflare', 'claude'].includes(provider))
      throw new Error(`${prefix}_PROVIDER must be none, cloudflare or claude. It is "${provider}".`)

    const model =
      env[`${prefix}_MODEL`]?.trim() ||
      (base?.provider === provider ? base.model : provider === 'cloudflare' ? FREE_MODEL : '')

    if (provider !== 'none' && !model) throw new Error(`Set ${prefix}_MODEL to choose the model for ${provider}.`)
    if (provider === 'cloudflare' && !(accountId && token))
      throw new Error(
        `${prefix}_PROVIDER is cloudflare, so CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are needed too.`,
      )
    if (provider === 'claude' && !anthropicKey)
      throw new Error(`${prefix}_PROVIDER is claude, so ANTHROPIC_API_KEY is needed too.`)
    if (provider === 'claude' && !allowPaid)
      throw new Error(
        'The Claude API costs money and has no free tier. Set AI_ALLOW_PAID=true if you really want to use it.',
      )

    return { provider, model }
  }

  const basic = mind('AI_BASIC')
  const full = mind('AI_FULL', basic)

  const config: Config = {
    port: number(env, 'PORT', 8787, 1, 65535),
    worldId: env.WORLD_ID?.trim() || 'saltmere',
    speed: number(env, 'WORLD_SPEED', 1, 0, MAX_SPEED),
    smartNpcLimit: number(env, 'SMART_NPC_LIMIT', 0, 0, 1000),
    characterLimit: number(env, 'CHARACTER_LIMIT', 30, 0, 500),
    handlerLimit: number(env, 'HANDLER_CHARACTER_LIMIT', 3, 1, 500),
    accessCode: env.ACCESS_CODE?.trim() ?? '',
    allowedOrigins: (env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim().replace(/\/$/, ''))
      .filter(Boolean),
    databaseUrl: env.DATABASE_URL?.trim() ?? '',
    dataDir: env.DATA_DIR?.trim() || 'data',
    basic,
    full,
    reflection: mind('AI_REFLECTION', full),
    dailyNeurons: number(env, 'AI_DAILY_NEURONS', 9000, 0, 1e9),
    dailyCalls: number(env, 'AI_DAILY_CALLS', 1500, 0, 1e9),
    cloudflare: { accountId, token },
    anthropicKey,
  }

  if (env.NODE_ENV === 'production' && config.accessCode.length < 8)
    throw new Error(
      'Set ACCESS_CODE to at least 8 characters. Without it, anyone could sign up and use up your AI allowance.',
    )

  return config
}
