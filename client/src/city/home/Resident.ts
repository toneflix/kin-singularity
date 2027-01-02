import { stageOf, type IndoorsView, type Point } from '@singularity/shared'
import { Vector3 } from 'three'
import type { Body, Dressed } from '../cast.ts'
import { Doll } from '../Doll.ts'
import { dressed, eyesShut } from '../dress.ts'
import type { Figure } from '../Figures.ts'
import { LARGER } from '../movers.ts'
import type { Rooms } from '../surface.ts'
import type { Goal } from './goals.ts'
import { LARGER_HOME } from './plan.ts'

export type Inside = IndoorsView['people'][number]

/** How fast people walk about at home, and babies crawl, in metres a second. */
const AMBLE = 0.95
const CRAWL = 0.3

/** How long it takes to sit down or get up, in seconds. */
const SETTLE = 0.55

/** How much of a bed there is to lie in, from the headboard to where the covers end, in metres. */
const BED_LONG = 1.76 * LARGER_HOME

/** What people don't keep on at home, and in bed. */
const OUTDOOR = ['umbrella', 'bag', 'hat'] as const
const DAYTIME = ['shoes', 'jacket', 'glasses', 'neck', 'hands'] as const

/** What someone looks like at home. */
function athome(p: Inside, shut: boolean): Dressed {
  const wearing = { ...p.wearing }

  for (const slot of p.asleep ? [...OUTDOOR, ...DAYTIME] : OUTDOOR) delete wearing[slot]

  const who = dressed({ ...p, wearing })

  return shut ? eyesShut(who) : who
}

/** Works out the way from one spot to another on one floor. */
export type Route = (floor: number, from: Point, to: Point) => Point[]

/** Someone at home, and where they've got to. */
export class Resident {
  floor: number
  at: Point
  /** How long they've been where they were going, in seconds. */
  since = 0
  private heading: Point
  private target: Goal
  /** From 0, on their feet, to 1, sitting or lying down. */
  private settled = 0
  /** What they're sitting on, lying in or standing at. */
  private on: Goal | null = null
  private way: Point[] = []
  private gone = 0
  private doll: Doll | null = null
  private key = ''

  constructor(
    public person: Inside,
    goal: Goal,
    from: { floor: number; at: Point } | null,
  ) {
    this.target = goal
    this.floor = from?.floor ?? goal.floor
    this.at = from?.at ?? goal.by
    this.heading = goal.ahead
    if (!from) this.arrive(1)
    else this.way = [from.at]
  }

  /** What they're using, and for how long they have been. */
  get using() {
    return this.on?.uses ? { what: this.on.uses, seconds: this.since } : null
  }

  /** Whether they've got to a goal yet. */
  isAt = (key: string) => this.on?.key === key

  /** The bed they're lying in. */
  get bed() {
    return this.settled > 0.6 ? this.on?.bed : undefined
  }

  /** Their figure, while it's in the picture. */
  get figure() {
    return this.doll?.root.parent ? this.doll : null
  }

  get head() {
    return this.doll?.root.visible || this.held ? this.top : null
  }

  /** How they bend and where they stand while someone holds them. Null the rest of the time. */
  held: { frame: number[]; at: Point; hidden: boolean } | null = null
  private readonly top = new Vector3()

  private get baby() {
    return stageOf(this.person.age).id === 'baby'
  }

  /** Moves them along. `entries` are where the stairs come out on each floor. */
  step(seconds: number, goal: Goal, route: Route, entries: readonly Point[]) {
    if (goal.key !== this.target.key || goal.floor !== this.target.floor) {
      this.target = goal
      this.way = []
      if (this.on?.key === goal.key) this.on = goal
    } else this.target = goal

    if (this.on?.key === this.target.key) {
      this.on = this.target
      this.since += seconds
      this.settled = Math.min(1, this.settled + seconds / SETTLE)
      this.heading = this.on.ahead

      return
    }

    if (this.settled > 0 && this.on?.how !== 'stand') {
      this.settled = Math.max(0, this.settled - seconds / SETTLE)
      if (this.settled > 0) return
    }

    this.on = null

    const stairs = this.target.floor !== this.floor
    const to = stairs ? entries[this.floor]! : this.target.by

    if (!this.way.length) this.way = route(this.floor, this.at, to).slice(1)
    this.walk(seconds)
    if (this.way.length) return

    if (!stairs) return this.arrive(0)

    this.floor = this.target.floor
    this.at = entries[this.floor]!
  }

  /** Puts them in the picture, `low` metres up, if the floor they're on can be seen. */
  show(bodies: Record<Body, Figure>, rooms: Rooms, corner: Vector3) {
    const { held } = this
    const shut = this.person.asleep || !!held
    const key = JSON.stringify([this.person.look, this.person.wearing, Math.floor(this.person.age), this.person.asleep, shut])

    if (key !== this.key) {
      const who = athome(this.person, shut)

      this.leave()
      this.doll = new Doll(bodies[who.body], who, false, false, rooms)
      this.key = key
    }

    const doll = this.doll!
    const { on, settled, heading } = this

    if (held) {
      doll.bend(held.frame)
      doll.put(corner.x + held.at.x, corner.y, corner.z + held.at.z, heading, LARGER)
      for (const group of [doll.root, doll.shade]) group.rotation.x = 0
      doll.detail(true)
      doll.fade(held.hidden ? 0 : 1)
      this.top.set(corner.x + held.at.x, corner.y + doll.tall * LARGER + 0.25, corner.z + held.at.z)

      return doll
    }

    doll.fade(1)

    const down = on && on.how !== 'stand' && settled > 0.35 ? on.how : null
    const share = on ? settled : 0
    const from = on && on.how !== 'stand' ? on : null
    const spot = from ? { x: from.by.x + (from.at.x - from.by.x) * share, z: from.by.z + (from.at.z - from.by.z) * share } : this.at
    const size = LARGER * doll.who.size
    const lying = down === 'lie' && !this.baby
    const rise = !from ? 0 : down === 'sit' ? from.high - doll.perch * LARGER : from.high + (lying ? 0.1 * size : 0)

    if (lying) {
      const long = doll.crown * LARGER

      spot.x += heading.x * long
      spot.z += heading.z * long
    }

    if (lying) doll.lie(BED_LONG / LARGER)
    else doll.pose(this.baby ? 'crawl' : down === 'sit' ? 'sit' : this.way.length ? 'walk' : 'stand', this.gone / ((this.baby ? 0.4 : doll.stride('walk')) * size))
    doll.put(corner.x + spot.x, corner.y + (down === 'sit' ? Math.max(rise, -0.05) : rise * share), corner.z + spot.z, heading, LARGER)
    for (const group of [doll.root, doll.shade]) {
      group.rotation.order = 'YXZ'
      group.rotation.x = lying ? -Math.PI / 2 : 0
    }
    doll.detail(true)

    const tall = lying ? 0.35 : (down === 'sit' ? doll.tall - doll.perch : doll.tall) * LARGER

    this.top.set(corner.x + spot.x, corner.y + (down === 'sit' ? (from?.high ?? 0) : rise) + tall + 0.25, corner.z + spot.z)
    if (lying) this.top.set(doll.face.at.x, this.top.y, doll.face.at.z)

    return doll
  }

  /** Puts them straight where they're going. */
  jump(goal: Goal) {
    this.target = goal
    this.floor = goal.floor
    this.arrive(1)
  }

  /** What they look like with someone's arms round them. */
  get inArms() {
    return athome(this.person, true)
  }

  leave() {
    this.doll?.root.removeFromParent()
    this.doll?.shade.removeFromParent()
    this.doll?.dispose()
    this.doll = null
    this.key = ''
  }

  private arrive(settled: number) {
    this.on = this.target
    this.at = this.target.by
    this.heading = this.target.ahead
    this.settled = settled
    this.since = settled ? 60 : 0
    this.way = []
  }

  private walk(seconds: number) {
    let left = (this.baby ? CRAWL : AMBLE) * seconds

    while (left > 0 && this.way.length) {
      const next = this.way[0]!
      const [dx, dz] = [next.x - this.at.x, next.z - this.at.z]
      const far = Math.hypot(dx, dz)

      if (far > 0.01) this.heading = { x: dx / far, z: dz / far }

      if (far <= left) {
        this.at = next
        this.way = this.way.slice(1)
      } else this.at = { x: this.at.x + (dx / far) * left, z: this.at.z + (dz / far) * left }

      this.gone += Math.min(far, left)
      left -= far
    }
  }
}
