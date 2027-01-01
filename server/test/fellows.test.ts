import { FELLOWS_PER_PAGE, REQUESTS_MAX, REQUEST_REST_DAYS, type FellowList } from '@singularity/shared'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openAccountStore } from '../src/accountstore.ts'
import { readConfig } from '../src/config.ts'
import { Fellows } from '../src/fellows.ts'
import { openStore } from '../src/store.ts'
import { ME, makeMine } from './fake.ts'

/** Set TEST_DATABASE_URL to an empty database to check Postgres instead of files. */
const DATABASE_URL = process.env.TEST_DATABASE_URL ?? ''

async function open(names: string[] = ['Kofi', 'Mina']) {
  const env = { DATA_DIR: await mkdtemp(join(tmpdir(), 'singularity-')), DATABASE_URL }
  const cfg = { ...readConfig(env), worldId: `fellows-${Math.random()}` }
  const accounts = openAccountStore(cfg)
  const store = openStore(cfg)
  const game = makeMine([])
  const add = (id: string, name: string) =>
    accounts.add({ id, name, key: name.toLowerCase(), email: null, password: null, recovery: null })

  await accounts.open()
  await store.take()
  await add(ME, 'Legacy')
  for (const name of names) await add(`id-${name}`, name)

  const fellows = new Fellows(game, store, accounts.fellows)
  const list = async (who: string, list: FellowList, search = '', after = '') =>
    fellows.list(who, { list, search, after })
  const namesIn = async (...a: Parameters<typeof list>) => (await list(...a)).handlers.map((h) => h.name)

  return { cfg, accounts, store, game, fellows, list, names: namesIn }
}

afterEach(async () => {
  vi.restoreAllMocks()
  if (!DATABASE_URL) return

  const { default: pg } = await import('pg')
  const db = new pg.Client({ connectionString: DATABASE_URL })

  await db.connect()
  await db.query('truncate handlers cascade')
  await db.end()
})

describe('watch requests', () => {
  it('connects both handlers once the other says yes', async () => {
    const { fellows, names } = await open()

    expect((await fellows.act(ME, 'kofi', 'ask')).message).toMatch(/sent Kofi/)
    expect(await names(ME, 'asked')).toEqual(['Kofi'])
    expect(await names('id-Kofi', 'asking')).toEqual(['Legacy'])
    expect([await fellows.requests('id-Kofi'), await fellows.requests(ME)]).toEqual([1, 0])
    await expect(fellows.life(ME, 'Kofi', null)).rejects.toThrow(/aren’t Fellow/)
    await expect(fellows.act(ME, 'Kofi', 'accept')).rejects.toThrow(/changed/)
    await expect(fellows.act(ME, 'Kofi', 'ask')).rejects.toThrow(/already asked/)
    await fellows.act('id-Kofi', 'Legacy', 'accept')
    expect([await names(ME, 'fellows'), await names('id-Kofi', 'fellows')]).toEqual([['Kofi'], ['Legacy']])
    expect(await fellows.requests('id-Kofi')).toBe(0)
  })
  it('counts asking back as a yes', async () => {
    const { fellows, names } = await open()

    await fellows.act(ME, 'Kofi', 'ask')
    await fellows.act('id-Kofi', 'Legacy', 'ask')
    expect(await names(ME, 'fellows')).toEqual(['Kofi'])
  })
  it('takes a no quietly, and waits a week before the same handler can ask again', async () => {
    const { fellows, names } = await open()

    await fellows.act(ME, 'Kofi', 'ask')
    await fellows.act('id-Kofi', 'Legacy', 'decline')
    expect([await names(ME, 'asked'), await names('id-Kofi', 'asking')]).toEqual([[], []])
    await expect(fellows.act(ME, 'Kofi', 'ask')).rejects.toThrow(/in a week/)

    const later = Date.now() + REQUEST_REST_DAYS * 86_400_000 + 1000

    vi.spyOn(Date, 'now').mockReturnValue(later)
    await fellows.act(ME, 'Kofi', 'ask')
    expect(await names(ME, 'asked')).toEqual(['Kofi'])
  })
  it('lets either of them leave, and whoever left can ask again', async () => {
    const { fellows, names } = await open()

    await fellows.act(ME, 'Kofi', 'ask')
    await fellows.act('id-Kofi', 'Legacy', 'accept')
    await fellows.act('id-Kofi', 'Legacy', 'part')
    expect([await names(ME, 'fellows'), await names('id-Kofi', 'fellows')]).toEqual([[], []])
    await expect(fellows.life(ME, 'Kofi', null)).rejects.toThrow(/aren’t Fellow/)
    await expect(fellows.act(ME, 'Kofi', 'ask')).rejects.toThrow(/in a week/)
    await fellows.act('id-Kofi', 'Legacy', 'ask')
    await expect(fellows.act(ME, 'Kofi', 'takeBack')).rejects.toThrow(/changed/)
    await fellows.act('id-Kofi', 'Legacy', 'takeBack')
    expect(await names(ME, 'asking')).toEqual([])
  })
  it('refuses nonsense, yourself and too many at once', async () => {
    const many = Array.from({ length: REQUESTS_MAX + 1 }, (_, i) => `Handler ${i}`)
    const { fellows } = await open(many)

    await expect(fellows.act(ME, 'Nobody', 'ask')).rejects.toThrow(/can’t find/)
    await expect(fellows.act(ME, 'Legacy', 'ask')).rejects.toThrow(/That’s you/)
    await expect(fellows.act(ME, 'Handler 1', 'toString')).rejects.toThrow(/choices/)
    for (const name of many.slice(1)) await fellows.act(ME, name, 'ask')
    await expect(fellows.act(ME, many[0], 'ask')).rejects.toThrow(/at once/)
  })
  it('finds handlers by the start of their name, a page at a time', async () => {
    const many = Array.from({ length: FELLOWS_PER_PAGE + 3 }, (_, i) => `Sam_${String(i).padStart(2, '0')}`)
    const { list, names } = await open([...many, 'Samira', 'Ama'])
    const first = await list(ME, 'found', 'SAM_')
    const second = await list(ME, 'found', 'SAM_', first.next!)

    expect([...first.handlers, ...second.handlers].map((h) => h.name)).toEqual(many)
    expect(second.next).toBeNull()
    expect(await names(ME, 'found', 's')).toEqual([])
    expect(await names(ME, 'found', 'legacy')).toEqual([])
    expect(await names(ME, 'found', '%%')).toEqual([])
  })
  it('remembers after a restart', async () => {
    const { fellows, accounts, cfg } = await open()

    await fellows.act(ME, 'Kofi', 'ask')
    await accounts.close()

    const again = openAccountStore(cfg)

    await again.open()
    expect(await again.fellows.count(ME, 'asked')).toBe(1)
    await again.close()
  })
})

describe('a fellow’s characters', () => {
  it('shows who they are and what the town saw, and nothing private', async () => {
    const { fellows, game, store, names } = await open()
    const { city } = game

    game.greet('id-Kofi')
    game.claim('id-Kofi', 'ada')
    city.tell('fun', ['ada'], 'Ada goes swimming', 'The water’s freezing.', 3, 'Something only Ada knows')
    city.confide('change', ['ada'], 'Something changed in Ada', '“A line from her PERSONALITY.MD”', 4)
    city.tell('money', ['ada'], 'Ada is paid', '40 handsels.', 3)
    city.tell('fun', ['tomas'], 'Tomas goes fishing', 'Nothing bites.', 3)
    await store.save(city)
    expect((await fellows.view(ME, 'id-Kofi'))!.living).toEqual([])
    expect(await names(ME, 'found', 'kofi')).toEqual(['Kofi'])
    await fellows.act(ME, 'Kofi', 'ask')
    await fellows.act('id-Kofi', 'Legacy', 'accept')

    const life = await fellows.life(ME, 'Kofi', null)
    const last = life.events.at(-1)!

    expect(life).toMatchObject({ name: 'Kofi', living: ['ada'], gone: [], more: false })
    expect(last.title).toBe('Ada goes swimming')
    expect(JSON.stringify(life)).not.toMatch(/only Ada knows|PERSONALITY|40 handsels|Tomas goes/)
    expect((await fellows.life(ME, 'Kofi', last.id)).events.map((e) => e.id)).not.toContain(last.id)
    expect((await fellows.view(ME, 'id-Kofi'))!.living).toEqual(['ada'])
    await store.close()
  })
})
