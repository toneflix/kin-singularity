import { AiGateway } from '../src/ai.ts'
import { readConfig } from '../src/config.ts'
import { Game } from '../src/game.ts'
import { newCity } from '../src/seed.ts'

export const CLOUD = { CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_API_TOKEN: 'tok' }

export function makeGame(
  env: Record<string, string> = {},
  extra: ConstructorParameters<typeof AiGateway>[1] = {},
  seed?: number,
) {
  const cfg = readConfig(env)

  return new Game(newCity('test', seed), cfg, new AiGateway(cfg, extra))
}

export async function play(game: Game, days: number) {
  for (let i = 0; i < days * 48; i++) {
    game.advance(30)
    await game.settle()
  }
}

export const reply = (content: string, usage = { prompt_tokens: 700, completion_tokens: 60 }) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }], usage }), { status: 200 })
