import { DAY, YEAR, toMarkdown } from '@singularity/shared'
import { describe, expect, it } from 'vitest'
import { Sorry } from '../src/game.ts'
import { mayDate, optionsFor, perform, spark } from '../src/moments.ts'
import { newWorld } from '../src/seed.ts'
import { CHILDRENS_HOME, die, findGuardian } from '../src/sim.ts'
import { ageOf, balance, bankOf, living, moneyOf, totalSupply, transfer, warm } from '../src/world.ts'
import { makeGame, play } from './fake.ts'

describe('the world', () => {
  it.each([1, 2, 3])('stays steady for 80 days and never makes or loses a handsel (seed %i)', async (seed) => {
    const g = makeGame({}, {}, seed)
    await play(g, 80)
    expect(totalSupply(g.w)).toBe(g.w.supply)
    expect(Object.values(g.w.accounts).every((a) => a >= 0 && Number.isInteger(a))).toBe(true)
    expect(living(g.w).length).toBeGreaterThanOrEqual(13)
    expect(balance(g.w, 'city')).toBeGreaterThan(5000)
    expect(living(g.w).every((p) => p.health > 20)).toBe(true)
    expect(g.w.events.length).toBeGreaterThan(100)
  })
  it('plays out the same way from the same start', async () => {
    const [a, b] = [makeGame({}, {}, 5), makeGame({}, {}, 5)]
    await Promise.all([play(a, 6), play(b, 6)])
    expect(JSON.stringify(a.w)).toBe(JSON.stringify(b.w))
  })
  it('follows WORLD_SPEED', () => {
    const at = (WORLD_SPEED: string) => {
      const g = makeGame({ WORLD_SPEED })
      const start = g.w.time
      for (let i = 0; i < 40; i++) g.pass(250)
      return g.w.time - start
    }
    // Ten real seconds: two game minutes at normal speed.
    expect([at('0'), at('1'), at('12'), at('60')]).toEqual([0, 2, 24, 120])
  })
  it('ages everyone a year in twelve game days', () => {
    const w = newWorld('t')
    const before = ageOf(w, w.people.ada!)
    w.time += YEAR
    expect(ageOf(w, w.people.ada!)).toBe(before + 1)
    expect(YEAR).toBe(12 * DAY)
  })
  it('refuses payments that aren’t whole, positive and affordable', () => {
    const w = newWorld('t')
    for (const n of [0, -5, 1.5, NaN, Infinity, 1e9]) expect(transfer(w, 'city', bankOf('ada'), n, 'x')).toBe(false)
    expect(totalSupply(w)).toBe(w.supply)
  })
})

describe('who can be with whom', () => {
  it('never allows a child, a relative, or someone you knew as a child', () => {
    const w = newWorld('t')
    const { ada, sami, mei, iris, joss, raj, nia } = w.people as Record<string, typeof w.people[string]>
    expect(mayDate(w, sami!, mei!)).toBe(false)
    expect(mayDate(w, mei!, joss!)).toBe(false)
    expect(mayDate(w, nia!, joss!)).toBe(true)
    w.time += 12 * YEAR
    expect(ageOf(w, sami!)).toBeGreaterThanOrEqual(21)
    for (const older of [ada!, raj!, joss!, iris!]) {
      expect(mayDate(w, sami!, older)).toBe(false)
      expect(mayDate(w, mei!, older)).toBe(false)
    }
  })
  it('never offers romance to a child, and never carries it out', () => {
    const w = newWorld('t')
    const { sami, mei, joss } = w.people
    for (const p of [sami!, mei!, joss!]) Object.assign(p, { place: 'square', doing: { what: 'idle', text: '', since: 0, until: 1e9 } })
    w.time = 12 * 60
    for (const [a, b] of [[sami!, joss!], [mei!, joss!], [joss!, mei!], [joss!, sami!]]) {
      warm(a!, b!.id, 100)
      expect(optionsFor(w, a!, { type: 'free' }).some((o) => o.act.do === 'ask_out')).toBe(false)
      expect(perform(w, a!, { act: { do: 'ask_out', to: b!.id }, say: '', thought: '' })).toBe(false)
      expect(perform(w, a!, { act: { do: 'say_yes', to: b!.id }, say: '', thought: '' })).toBe(false)
    }
  })
  it('gives Nia and Joss a chance', () => {
    const w = newWorld('t')
    expect(spark(w.people.nia!, w.people.joss!)).toBe(spark(w.people.joss!, w.people.nia!))
    expect(spark(w.people.joss!, w.people.nia!)).toBe(true)
  })
})

describe('children left alone', () => {
  it('asks someone close, and otherwise the children’s home feeds them', async () => {
    const g = makeGame({}, {}, 4)
    die(g.w, g.w.people.ada!, 'illness')
    const sami = g.w.people.sami!
    await play(g, 6)
    expect(sami.alive).toBe(true)
    expect(sami.guardian === CHILDRENS_HOME || g.w.people[sami.guardian!]!.alive).toBe(true)
  })
  it('never forgets a child, even if whoever was asked dies first', async () => {
    const g = makeGame()
    const { sami, ada, mei } = g.w.people
    die(g.w, ada!, 'illness')
    const asked = living(g.w).find((p) => p.waiting.some((t) => t.type === 'orphan'))!
    die(g.w, asked, 'illness')
    await play(g, 3)
    for (const child of [sami!, mei!]) expect(child.guardian).toBeTruthy()
  })
  it('gets to the children’s home when nobody can take them', async () => {
    const g = makeGame()
    const sami = g.w.people.sami!
    sami.guardian = null
    findGuardian(g.w, sami, Object.keys(g.w.people))
    expect(sami).toMatchObject({ home: 'hill_flats', guardian: CHILDRENS_HOME })
    await play(g, 12)
    expect(sami.alive).toBe(true)
    expect(totalSupply(g.w)).toBe(g.w.supply)
  })
})

describe('what a handler can do', () => {
  it('sends money to adults only, from their own purse', () => {
    const g = makeGame()
    const before = moneyOf(g.w, 'ada')
    expect(g.gift('ada', 100)).toContain('old refund')
    expect(moneyOf(g.w, 'ada')).toBe(before + 100)
    for (const [id, n] of [['sami', 10], ['mei', 10], ['bram', 10], ['nobody', 10], ['__proto__', 10], ['ada', 0], ['ada', 1.5], ['ada', 5001]] as const)
      expect(() => g.gift(id, n)).toThrow(Sorry)
    expect(totalSupply(g.w)).toBe(g.w.supply)
  })
  it('allows three whispers a real day, whatever the speed', () => {
    let now = Date.UTC(2027, 0, 5, 12)
    const g = makeGame({ WORLD_SPEED: '60' }, { now: () => now })
    for (let i = 0; i < 3; i++) g.whisper('ada', `Look up ${i}`)
    g.advance(DAY * 2)
    expect(() => g.whisper('ada', 'again')).toThrow(/tomorrow/)
    now += 86_400_000
    g.w.people.ada!.waiting = []
    expect(g.whisper('ada', 'again')).toBeTruthy()
    expect(() => g.whisper('ada', 'x'.repeat(141))).toThrow(Sorry)
  })
  it('cleans up text the database couldn’t store', () => {
    const g = makeGame()
    const md = toMarkdown('Ada', g.w.people.ada!.personality!)
    g.editPersonality('ada', md.replace('Keep Sami in school.', 'Broken \u0000 half \ud83d emoji'))
    g.whisper('ada', `${'x'.repeat(100)}\ud83d`)
    expect(JSON.stringify(g.w)).not.toMatch(/\\u0000|\\ud83d/)
  })
  it('saves PERSONALITY.MD, explains mistakes, and can undo', () => {
    const g = makeGame()
    const p = g.w.people.ada!
    const md = toMarkdown('Ada', p.personality!)
    expect(g.editPersonality('ada', md)).toContain('Nothing')
    g.editPersonality('ada', md.replace('Keep Sami in school.', 'Buy the corner shop. (locked)'))
    expect(p.personality!.sections.goals.at(-1)).toMatchObject({ text: 'Buy the corner shop.', locked: true })
    expect(() => g.editPersonality('ada', '# Ada\n\n## Secrets\n- x')).toThrow(/isn’t a section/)
    expect(() => g.editPersonality('ada', '# Ada\n\n## Traits\n- x')).toThrow(/Core/)
    const [removed, added] = p.personality!.changes.slice(-2)
    g.undo('ada', added!.id)
    g.undo('ada', removed!.id)
    expect(p.personality!.sections.goals.map((l) => l.text)).toContain('Keep Sami in school.')
    expect(p.personality!.sections.goals.map((l) => l.text)).not.toContain('Buy the corner shop.')
    expect(() => g.undo('ada', added!.id)).toThrow(/already/)
  })
})
