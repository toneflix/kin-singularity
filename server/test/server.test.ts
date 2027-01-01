import {
  PLAIN_LOOK,
  PLAIN_OUTFIT,
  sketch,
  toMarkdown,
  type FromClient,
  type FromServer,
  type NewLife,
} from '@singularity/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { readConfig } from '../src/config.ts'
import { GameServer } from '../src/server.ts'
import type { Store } from '../src/store.ts'
import { makeGame } from './fake.ts'

const store = { older: async () => [] } as unknown as Store
let stop = () => {}

afterEach(() => stop())

async function open(env: Record<string, string>, headers = {}) {
  const cfg = readConfig(env)
  const s = new GameServer({ ...cfg, port: 0 })

  await s.listen()
  s.start(makeGame(env), store)
  stop = () => s.close()

  const port = (s.http.address() as { port: number }).port
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { headers })
  const got: FromServer[] = []

  ws.on('message', (d) => got.push(JSON.parse(String(d))))

  const opened = await new Promise<boolean>((r) => (ws.on('open', () => r(true)), ws.on('error', () => r(false))))
  const ask = async (m: FromClient) => {
    const n = got.length

    ws.send(JSON.stringify(m))

    while (got.length === n && ws.readyState === 1) await new Promise((r) => setTimeout(r, 5))

    return got[n]
  }

  return { ws, ask, opened, port }
}

describe('connecting', () => {
  it('needs the right code, and gives up after too many tries', async () => {
    const { ask } = await open({ ACCESS_CODE: 'open sesame' })

    for (let i = 0; i < 8; i++)
      expect(await ask({ t: 'hello', code: 'wrong' })).toMatchObject({ t: 'denied', reason: /isn’t right/ })

    expect(await ask({ t: 'hello', code: 'open sesame' })).toMatchObject({ t: 'denied', reason: /too many/ })
  })
  it('does nothing for someone without the code', async () => {
    const { ask, ws } = await open({ ACCESS_CODE: 'open sesame' })

    expect(await ask({ t: 'open', id: 'ada' })).toBeUndefined()
    expect(ws.readyState).not.toBe(1)
  })
  it('shows a person, and explains when something can’t be done', async () => {
    const { ask } = await open({ ACCESS_CODE: 'open sesame' })

    expect(await ask({ t: 'hello', code: 'open sesame' })).toMatchObject({ t: 'welcome', world: 'Saltmere' })
    expect(await ask({ t: 'open', id: 'ada' })).toMatchObject({ t: 'person', person: { name: 'Ada', whispersLeft: 3 } })
    expect(await ask({ t: 'gift', id: 'sami', amount: 5 })).toMatchObject({ t: 'sorry', message: /too young/ })
  })
  it('creates a character and opens their page', async () => {
    const { ask } = await open({ ACCESS_CODE: 'open sesame' })
    const life = {
      name: 'Zuri',
      surname: 'Bell',
      pronoun: 'she',
      age: 30,
      tribe: null,
      look: PLAIN_LOOK,
      outfit: PLAIN_OUTFIT,
      guardian: null,
      ties: [],
      preset: 'rebel',
      markdown: toMarkdown('Zuri', { sections: sketch('rebel', 30) }),
      home: 'hill_flats',
      skills: [],
      bank: 0,
      cash: 0,
      trust: null,
    } as const satisfies NewLife

    await ask({ t: 'hello', code: 'open sesame' })
    expect(await ask({ t: 'create', life: null as never })).toMatchObject({ t: 'sorry', message: /missing/ })
    expect(await ask({ t: 'create', life })).toMatchObject({ t: 'born', id: /^zuri-/ })
  })
  it('turns away other websites when ALLOWED_ORIGINS is set', async () => {
    const env = { ALLOWED_ORIGINS: 'https://play.example' }

    expect((await open(env, { origin: 'https://evil.example' })).opened).toBe(false)
    stop()
    expect((await open(env, { origin: 'https://play.example' })).opened).toBe(true)
  })
})
