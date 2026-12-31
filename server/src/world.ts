import type {
  Debt, EventKind, Kind, Memory, Needs, Personality, PlaceId, Relationship, StoryEvent, Tribe,
} from '@singularity/shared'
import { YEAR } from '@singularity/shared'

export interface Traits {
  kind: number
  bold: number
  honest: number
  social: number
  faith: number
  ambition: number
}
export type JobId =
  | 'baker' | 'docker' | 'foreman' | 'engineer' | 'water' | 'nurse' | 'officer' | 'teacher' | 'clerk' | 'grocer'
  | 'barkeep' | 'tram' | 'courier'

export interface Doing {
  what: 'sleep' | 'work' | 'eat' | 'school' | 'idle' | 'visit' | 'pray' | 'rest' | 'heal' | 'travel'
  text: string
  since: number
  until: number
}
export interface StoredMemory extends Memory {
  /** What someone might come to believe because of this. Used when no AI is available to reflect. */
  lesson?: string
}
export type Trigger =
  | { type: 'free' }
  | { type: 'whisper'; text: string }
  | { type: 'spoken_to'; by: string; text: string; tone: Tone }
  | { type: 'asked_for_loan'; by: string; amount: number; text: string }
  | { type: 'asked_out'; by: string; text: string }
  | { type: 'hungry_and_broke' }
  | { type: 'orphan'; child: string }
export type Tone = 'kind' | 'honest' | 'joke' | 'argue' | 'sorry'

export interface Person {
  id: string
  name: string
  surname: string
  pronoun: 'she' | 'he' | 'they'
  kind: Kind
  tribe: Tribe
  born: number
  /** When they came to the city. */
  arrived: number
  alive: boolean
  home: PlaceId
  job: JobId | null
  guardian: string | null
  place: PlaceId
  doing: Doing
  needs: Needs
  health: number
  traits: Traits
  personality: Personality | null
  relationships: Record<string, Relationship>
  memories: StoredMemory[]
  awareness: number
  thought: string
  bubble: { text: string; at: number } | null
  /** When they next stop and make a real decision. */
  nextMoment: number
  waiting: Trigger[]
  lastReflection: number
  whispers: { day: string; used: number }
  aidDay: number
  overdueRent: number
}

export interface LedgerRow {
  id: number
  at: number
  from: string
  to: string
  amount: number
  reason: string
}

export interface World {
  version: 1
  id: string
  time: number
  seed: number
  nextId: number
  people: Record<string, Person>
  accounts: Record<string, number>
  supply: number
  debts: Debt[]
  events: StoryEvent[]
  vacancies: { job: JobId; since: number }[]
  levy: number
  mayor: string | null
  budget: { day: string; neurons: number; calls: number; restUntil: number }
}

/** Things written once and kept forever. The store takes them away when it saves. */
export interface Outbox {
  events: StoryEvent[]
  ledger: LedgerRow[]
}
export const outbox: WeakMap<World, Outbox> = new WeakMap()
export function boxOf(w: World): Outbox {
  let box = outbox.get(w)
  if (!box) outbox.set(w, (box = { events: [], ledger: [] }))
  return box
}

export function random(w: World) {
  w.seed = (w.seed + 0x6d2b79f5) | 0
  let t = Math.imul(w.seed ^ (w.seed >>> 15), 1 | w.seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
export const pick = <T>(w: World, list: readonly T[]): T => list[Math.floor(random(w) * list.length)]!
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

export const ageOf = (w: World, p: Person) => Math.floor((w.time - p.born) / YEAR)
export const isAdult = (w: World, p: Person) => ageOf(w, p) >= 18
export const living = (w: World) => Object.values(w.people).filter((p) => p.alive)
export const hasMind = (p: Person) => p.kind !== 'npc'
export const nameOf = (w: World, id: string) => w.people[id]?.name ?? 'someone'
export const awake = (p: Person) => p.alive && p.doing.what !== 'sleep'

// ---------- money: the only way handsels ever move ----------

export const bankOf = (id: string) => `bank:${id}`
export const cashOf = (id: string) => `cash:${id}`
export const balance = (w: World, account: string) => w.accounts[account] ?? 0
export const moneyOf = (w: World, id: string) => balance(w, bankOf(id)) + balance(w, cashOf(id))

/** Moves handsels from one account to another. Returns false, and moves nothing, if there aren't enough. */
export function transfer(w: World, from: string, to: string, amount: number, reason: string) {
  if (!Number.isInteger(amount) || amount <= 0 || from === to) return false
  if (balance(w, from) < amount) return false
  w.accounts[from] = balance(w, from) - amount
  w.accounts[to] = balance(w, to) + amount
  boxOf(w).ledger.push({ id: w.nextId++, at: w.time, from, to, amount, reason })
  return true
}

/** Someone pays from their pocket first, then from the bank. */
export function pay(w: World, person: string, to: string, amount: number, reason: string) {
  if (moneyOf(w, person) < amount) return false
  const pocket = Math.min(balance(w, cashOf(person)), amount)
  if (pocket) transfer(w, cashOf(person), to, pocket, reason)
  if (amount > pocket) transfer(w, bankOf(person), to, amount - pocket, reason)
  return true
}

export const totalSupply = (w: World) => Object.values(w.accounts).reduce((a, b) => a + b, 0)

// ---------- memories, feelings and the story ----------

export function remember(w: World, p: Person, text: string, weight: number, about: string[] = [], lesson?: string) {
  p.memories.push({ id: w.nextId++, at: w.time, text, weight, about, ...(lesson ? { lesson } : {}) })
  if (p.memories.length <= 120) return
  let worst = 0
  let low = Infinity
  p.memories.forEach((m, i) => {
    const score = memoryScore(w, m, [])
    if (score < low) [low, worst] = [score, i]
  })
  p.memories.splice(worst, 1)
}

export function memoryScore(w: World, m: Memory, about: string[]) {
  const days = (w.time - m.at) / 1440
  return m.weight + 4 * Math.exp(-days / 4) + (m.about.some((a) => about.includes(a)) ? 4 : 0)
}

export function relate(p: Person, other: string): Relationship {
  return (p.relationships[other] ??= { id: other, label: 'neighbour', closeness: 0, note: '' })
}
export function warm(p: Person, other: string, by: number) {
  const r = relate(p, other)
  r.closeness = Math.round(clamp(r.closeness + by, -100, 100))
  if (r.label === 'neighbour' && r.closeness >= 35) r.label = 'friend'
  if (r.label === 'friend' && r.closeness < 10) r.label = 'neighbour'
}

export function tell(w: World, kind: EventKind, who: string[], title: string, text: string, weight: number) {
  const event: StoryEvent = { id: w.nextId++, at: w.time, kind, who, title, text, weight }
  w.events.push(event)
  if (w.events.length > 400) w.events.splice(0, w.events.length - 400)
  boxOf(w).events.push(event)
  return event
}
