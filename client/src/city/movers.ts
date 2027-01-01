import { Walk, facing, gap, type Point } from '@singularity/shared'
import type { Act, Dressed } from './Pictures.ts'

/** People are drawn larger than life, so they can be made out between the buildings. */
export const LARGER = 1.3

const turnsApart = (a: number, b: number, of: number) => {
  const apart = Math.abs(a - b) % of

  return Math.min(apart, of - apart)
}

/** Anyone or anything on its way somewhere. */
export class Mover {
  gone = 0
  age = 0
  /** Goes round and round instead of arriving. */
  endless = false
  /** Comes from beyond the edge of the map, and leaves the same way. */
  passing = false
  /** How long it's been standing still to let others by. */
  waited = 0
  at: Point
  ahead: Point
  private turned = -1

  constructor(
    public walk: Walk,
    public speed: number,
    readonly who: Dressed | null,
    public act: Act,
    readonly vehicle: string | null = null,
  ) {
    this.at = walk.at(0)
    this.ahead = walk.at(1)
  }

  get done() {
    return this.gone >= this.walk.length
  }

  get afloat() {
    return !!this.vehicle && /boat/.test(this.vehicle)
  }

  /** Which way it's going, as a step one metre long. */
  get heading(): Point {
    const long = gap(this.at, this.ahead) || 1

    return { x: (this.ahead.x - this.at.x) / long, z: (this.ahead.z - this.at.z) / long }
  }

  /** Fades in at the start and out at the end, unless that's out of sight anyway. */
  get shown() {
    if (this.endless || this.passing) return 1

    return Math.min(1, this.age * 2, ((this.walk.length - this.gone) / this.speed) * 2 + 0.05)
  }

  step(seconds: number) {
    this.age += seconds
    this.gone = Math.min(this.walk.length, this.gone + this.speed * seconds)

    const reach = this.vehicle ? 1.6 : 0.5
    const back = this.walk.at(this.gone - reach)
    const front = this.walk.at(this.gone + reach)

    this.at = this.walk.at(this.gone)
    if (gap(back, front) > 0.05) this.ahead = { x: this.at.x + front.x - back.x, z: this.at.z + front.z - back.z }
  }

  /** The nearest of so many drawn sides, held steady until it's well past the next one. */
  side(of: number) {
    const now = facing(this.at, this.ahead) * of

    if (this.turned < 0 || turnsApart(now, this.turned, of) > 0.62) this.turned = Math.round(now) % of

    return this.turned
  }
}
