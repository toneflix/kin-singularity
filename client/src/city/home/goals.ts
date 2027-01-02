import { furnitureOf, seeded, type Point, type Pursuit, type Unit } from '@singularity/shared'
import { USING, hasKitchen, type Appliance } from './kitchen.ts'
import { LARGER_HOME, STEP, facing, spotIn, type Plan } from './plan.ts'
import type { Placed } from './rooms.ts'

/** Somewhere at home someone could be, and what they'd do there. */
export interface Goal {
  key: string
  floor: number
  how: 'stand' | 'sit' | 'lie'
  /** Where they stand before they sit or lie down. */
  by: Point
  /** Where they end up. */
  at: Point
  ahead: Point
  /** How high the seat or mattress is, in metres. */
  high: number
  uses?: Appliance
  /** The bed they're in. */
  bed?: number
  /** Close to a table. */
  tabled?: boolean
  /** There's room for two. */
  shared?: boolean
}

/** How long people stay with one thing before they think of another, in seconds. */
const WHILE = 26

/** How high seats are, and how far forward of the middle people sit on them. */
const SEATS: Partial<Record<Placed['thing']['kind'], { high: number; forward: number; aside: number[] }>> = {
  sofa: { high: 0.52, forward: 0.1, aside: [-0.385, 0.385] },
  armchair: { high: 0.52, forward: 0.1, aside: [0] },
  chair: { high: 0.475, forward: 0.04, aside: [0] },
}

/** Where the top of the head of someone in bed goes, just clear of the headboard. */
const CROWN = -0.87

const BEDS: Partial<Record<Placed['thing']['kind'], number[]>> = { bed: [0], double_bed: [-0.34, 0.34] }

/** Things people like to stand by. */
const ADMIRED = /^(bookshelf|piano|radio|plant|desk|drawers|toy_box|tv)$/

const ahead = ({ at, ahead: to }: Placed, forward: number, aside = 0): Point => ({
  x: at.x + (to.x * forward + to.z * aside) * LARGER_HOME,
  z: at.z + (to.z * forward - to.x * aside) * LARGER_HOME,
})

/** Everywhere someone could be on one floor of their home. */
export function goalsOn(plan: Plan, things: readonly Placed[], unit: Unit): Goal[] {
  const here = things.filter((p) => p.in.unit.id === unit.id)
  const tables = here.filter((p) => p.thing.kind === 'table')
  const { floor } = plan
  const goals: Goal[] = here.flatMap((p): Goal[] => {
    const { kind, id } = p.thing
    const front = (furnitureOf(kind).size[1] * 0.5) / 2
    const [seat, bed] = [SEATS[kind], BEDS[kind]]

    if (seat)
      return seat.aside.map((aside, i) => ({
        key: `${id} ${i}`,
        floor,
        how: 'sit',
        by: ahead(p, front + 0.3, aside),
        at: ahead(p, seat.forward, aside),
        ahead: p.ahead,
        high: seat.high * LARGER_HOME,
        shared: seat.aside.length > 1,
        tabled: tables.some((t) => Math.hypot(t.at.x - p.at.x, t.at.z - p.at.z) < STEP * 2.6),
      }))

    if (bed)
      return bed.map((aside, i) => ({
        key: `${id} ${i}`,
        floor,
        how: 'lie',
        by: ahead(p, 0.3, aside < 0 ? -1 : 1),
        at: ahead(p, CROWN, aside),
        ahead: p.ahead,
        high: 0.45 * LARGER_HOME,
        bed: id,
        shared: bed.length > 1,
      }))

    if (!ADMIRED.test(kind)) return []

    const by = ahead(p, front + 0.42)

    return [{ key: `${id}`, floor, how: 'stand', by, at: by, ahead: { x: -p.ahead.x, z: -p.ahead.z }, high: 0 }]
  })

  for (const room of plan.rooms.filter((r) => r.unit.id === unit.id)) {
    const back = facing(room, 2)
    const stand = (key: string, at: Point, uses?: Appliance): Goal => ({ key, floor, how: 'stand', by: at, at, ahead: uses ? back : facing(room, 0), high: 0, uses })

    for (const [i, [x, y]] of (
      [
        [0.5, 0.5],
        [0.72, 0.6],
      ] as const
    ).entries())
      goals.push(stand(`room ${room.room} ${i}`, { x: room.x + room.w * x, z: room.z + room.d * y }))

    if (hasKitchen(room.kind))
      for (const uses of ['fridge', 'cooker'] as const) goals.push(stand(uses, spotIn(room, USING[uses].x, USING[uses].y), uses))
  }

  return goals
}

const numberOf = (text: string) => [...text].reduce((sum, c) => (Math.imul(sum, 31) + c.charCodeAt(0)) | 0, 7)

/** How much someone wants to be somewhere, given what they're busy with. */
function appeal({ how, uses, tabled, key }: Goal, what: Pursuit, round: number, first: boolean) {
  const spare = key.startsWith('room')

  if (what === 'sleep') return how === 'lie' ? 10 : how === 'sit' ? 5 : spare ? 1 : 0

  if (what === 'eat') {
    const now = first ? (['fridge', 'cooker', null, null] as const)[round % 4] : null

    if (uses) return uses === now ? 20 : 0

    return how === 'sit' ? (tabled ? 10 : 6) : spare ? 1 : 0
  }

  if (uses) return 0.4
  if (how === 'lie') return what === 'rest' ? 1.5 : 0.1
  if (how === 'sit') return what === 'rest' ? 4 : 2

  return spare ? 0.3 : 1
}

/** How much someone wants to curl up somewhere, next to whoever's already there. */
function snug({ how, key, shared }: Goal, beside?: Goal) {
  if (beside && key.split(' ')[0] === beside.key.split(' ')[0]) return 20

  return (shared ? 10 : 1) * (how === 'sit' ? 2 : how === 'lie' ? 1.5 : 0.1)
}

/**
 * Where everyone in a home is at a moment. It only depends on the time and who's there, so it's the same on every
 * screen. `seconds` is the shared time.
 */
export function choose(home: string, people: readonly { id: string; what: Pursuit; close?: string | null }[], goals: readonly Goal[], seconds: number) {
  const seed = numberOf(home)
  const now = seconds / WHILE + (Math.abs(seed) % 97) / 97
  const taken = new Set<string>()
  const chosen = new Map<string, Goal>()
  let cook = true

  for (const { id, what, close } of people.toSorted((a, b) => a.id.localeCompare(b.id))) {
    const beside = close ? chosen.get(close) : undefined
    // People who are asleep or curled up stay put.
    const round = what === 'sleep' || close ? 0 : Math.floor(now)
    const r = seeded(numberOf(id), round)
    let best: Goal | null = null
    let most = 0

    for (const goal of goals) {
      const much = (close ? snug(goal, beside) : appeal(goal, what, round, cook)) * (what === 'sleep' || close ? 1 + r() * 0.01 : 0.15 + r())

      if (much > most && !taken.has(goal.key)) (best = goal), (most = much)
    }

    if (what === 'eat') cook = false
    if (!best) continue

    taken.add(best.key)
    chosen.set(id, best)
  }

  return chosen
}
