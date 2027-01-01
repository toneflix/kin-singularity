import { Walk, facing, gap, type Bay, type Point } from '@singularity/shared'
import type { Act, Dressed } from './Pictures.ts'

/** People are drawn larger than life, so they can be made out between the buildings. */
export const LARGER = 1.3

const turnsApart = (a: number, b: number, of: number) => {
  const apart = Math.abs(a - b) % of

  return Math.min(apart, of - apart)
}

const between = (a: Point, b: Point, share: number): Point => ({
  x: a.x + (b.x - a.x) * share,
  z: a.z + (b.z - a.z) * share,
})

const ramp = (value: number, from: number, to: number) => Math.min(1, Math.max(0, (value - from) / (to - from)))

/** Anyone or anything standing somewhere and facing some way. */
export abstract class Placed {
  age = 0
  at: Point = { x: 0, z: 0 }
  ahead: Point = { x: 1, z: 0 }
  private readonly turned = new Map<number, number>()

  abstract step(seconds: number): void

  abstract get shown(): number

  /** Which way it's facing, as a step one metre long. */
  get heading(): Point {
    const long = gap(this.at, this.ahead) || 1

    return { x: (this.ahead.x - this.at.x) / long, z: (this.ahead.z - this.at.z) / long }
  }

  /** The nearest of so many drawn sides, held steady until it's well past the next one. */
  side(of: number) {
    const now = facing(this.at, this.ahead) * of
    const before = this.turned.get(of)

    if (before !== undefined && turnsApart(now, before, of) <= 0.62) return before

    const next = Math.round(now) % of

    this.turned.set(of, next)

    return next
  }

  protected face({ x, z }: Point) {
    this.ahead = { x: this.at.x + x, z: this.at.z + z }
  }
}

/** One part of a journey. */
export interface Stage extends Placed {
  readonly done: boolean
}

/** Anyone or anything on its way somewhere. */
export class Mover extends Placed implements Stage {
  gone = 0
  /** Goes round and round instead of arriving. */
  endless = false
  /** Fades in where it starts, such as at a door. */
  appears = true
  /** Fades out where it ends. */
  vanishes = true
  /** Pulls out slowly, and slows down to park. */
  parks = false
  /** How far it's moved over to pass something parked. */
  aside = 0
  /** How long it's been standing still to let others by. */
  waited = 0

  constructor(
    public walk: Walk,
    public speed: number,
    readonly who: Dressed | null,
    public act: Act,
    readonly vehicle: string | null = null,
  ) {
    super()
    this.at = walk.at(0)
    this.ahead = walk.at(1)
  }

  get done() {
    return this.gone >= this.walk.length
  }

  /** Waiting to pull away from the kerb. */
  get leaving() {
    return this.parks && this.gone < 0.5
  }

  get afloat() {
    return !!this.vehicle && /boat/.test(this.vehicle)
  }

  get shown() {
    if (this.endless) return 1

    const left = (this.walk.length - this.gone) / this.speed

    return Math.min(1, this.appears ? this.age * 2 : 1, this.vanishes ? left * 2 + 0.05 : 1)
  }

  step(seconds: number) {
    this.age += seconds
    this.gone = Math.min(this.walk.length, this.gone + this.speed * this.pace * seconds)

    const reach = this.vehicle ? 1.6 : 0.5
    const back = this.walk.at(this.gone - reach)
    const front = this.walk.at(this.gone + reach)
    const { x, z } = this.walk.at(this.gone)

    this.at = { x, z: z + this.aside }
    if (gap(back, front) > 0.05) this.face({ x: front.x - back.x, z: front.z - back.z })
  }

  /** Eases over to one side, or back into the lane. */
  lean(aside: number, seconds: number) {
    this.aside += (aside - this.aside) * Math.min(1, seconds * 4)
  }

  private get pace() {
    return this.parks ? Math.min(1, 0.2 + this.gone / 9, 0.2 + (this.walk.length - this.gone) / 9) : 1
  }
}

/** A car, bike or boat waiting for whoever left it. */
export class Parked extends Placed {
  /** 0 is shut, 1 is half open and 2 is wide open. */
  door = 0
  /** Somebody sitting in it, out at sea. */
  who: Dressed | null = null
  /** A child's bicycle. */
  small = false
  private fading = 0

  constructor(
    readonly bay: Bay,
    readonly vehicle: string,
    private readonly appears: boolean,
  ) {
    super()
    this.at = bay
    this.face(bay.heading)
  }

  get shown() {
    return Math.min(this.appears ? this.age * 2 : 1, this.fading ? 1 - (this.age - this.fading) * 2 : 1)
  }

  get gone() {
    return this.shown <= 0 && this.fading > 0
  }

  step(seconds: number) {
    this.age += seconds
  }

  /** Lets it fade away, when it has been taken somewhere out of sight. */
  leave() {
    this.fading ||= this.age
  }

  /** Where someone stands before they get in or on, and which side of it they walk round. */
  get beside(): { at: Point; round: Point[] } {
    const { x, z } = this.bay
    const way = Math.sign(this.bay.heading.x) || 1

    if (/boat/.test(this.vehicle)) return { at: { x, z: z - 2.1 }, round: [] }

    const pavement = Math.round(z / 36) * 36 - 2.3
    const bike = /bicycle|scooter/.test(this.vehicle)

    if (bike && way > 0) return { at: { x: x - 0.3, z: z - 0.55 }, round: [] }

    const by = bike ? { back: 1.5, off: 0.65 } : { back: 3.7, off: 1.75 }
    const behind = x - way * by.back

    return {
      at: { x: x - way * 0.4, z: z + by.off },
      round: [
        { x: behind, z: pavement },
        { x: behind, z: z + by.off },
      ],
    }
  }
}

/** Someone getting into or onto something, or back off it. */
export class Boarding extends Placed implements Stage {
  private readonly length: number
  private readonly from: Point

  constructor(
    readonly who: Dressed,
    readonly parked: Parked,
    readonly out: boolean,
  ) {
    super()
    this.length = this.hasDoor ? 2.2 : 1.5
    this.from = parked.beside.at
    this.step(0)
  }

  get hasDoor() {
    return /runabout|taxi|tourer/.test(this.parked.vehicle)
  }

  get act(): Act {
    return /bicycle|scooter/.test(this.parked.vehicle) ? 'mount' : 'board'
  }

  get done() {
    return this.age >= this.length
  }

  /** From 0, standing next to it, to 1, sitting in it. */
  get seated() {
    return this.hasDoor ? ramp(this.turn, 0.18, 0.8) : this.turn
  }

  get shown() {
    return /runabout|taxi/.test(this.parked.vehicle) ? 1 - ramp(this.seated, 0.5, 0.75) : 1
  }

  /** Whether they're drawn in front of it, rather than behind. */
  get nearer() {
    return this.from.z > this.parked.at.z || this.seated > 0.5
  }

  step(seconds: number) {
    const { parked } = this

    this.age += seconds
    this.at = between(this.from, parked.at, ramp(this.seated, 0.1, 0.8))
    this.face(parked.heading)
    if (!this.hasDoor) return

    const { turn } = this

    parked.door = turn <= 0 || turn >= 0.97 ? 0 : turn < 0.1 || turn > 0.88 ? 1 : 2
  }

  /** How far through getting in they are. Getting out runs backwards. */
  private get turn() {
    const share = Math.min(1, this.age / this.length)

    return this.out ? 1 - share : share
  }
}

/** Someone at the kerb while their taxi comes. */
export class Hailing extends Placed implements Stage {
  constructor(
    readonly who: Dressed,
    at: Point,
    readonly taxi: Mover,
  ) {
    super()
    this.at = at
    this.face({ x: 0, z: 1 })
  }

  get done() {
    return this.taxi.done
  }

  get shown() {
    return 1
  }

  step(seconds: number) {
    this.age += seconds
  }
}
