import { furnitureOf, type Point } from '@singularity/shared'
import { hasKitchen } from './kitchen.ts'
import { STEP, THICK, spotIn, within, type Plan, type Rect } from './plan.ts'
import type { Placed } from './rooms.ts'

/** How far apart the spots people can walk over are, in metres. */
const GRID = 0.275

/** How much room people need on each side of them. */
const ELBOWS = 0.14

/** Finds the way around the furniture on one floor. */
export class Ways {
  private readonly wide: number
  private readonly deep: number
  private readonly free: Uint8Array

  constructor(plan: Plan, things: readonly Placed[]) {
    this.wide = Math.ceil(plan.wide / GRID)
    this.deep = Math.ceil(plan.deep / GRID)
    this.free = new Uint8Array(this.wide * this.deep).fill(1)
    for (const { thing, covers } of things) {
      const { flat, hangs } = furnitureOf(thing.kind)

      if (!flat && !hangs) this.block(covers)
    }

    for (const { along, at, from, to } of plan.walls)
      this.block(along === 'x' ? { x: from, z: at - THICK / 2, w: to - from, d: THICK } : { x: at - THICK / 2, z: from, w: THICK, d: to - from })

    this.block(plan.stairs)
    if (plan.bath) this.block({ x: plan.bath.x, z: plan.bath.z, w: 0.95, d: plan.bath.d })

    for (const room of plan.rooms) {
      if (!hasKitchen(room.kind)) continue

      const [a, b] = [spotIn(room, 0, 0), spotIn(room, room.kind === 'kitchen' ? 5 : 4, 1)]

      this.block({ x: Math.min(a.x, b.x), z: Math.min(a.z, b.z), w: Math.abs(a.x - b.x), d: Math.abs(a.z - b.z) })
    }

    for (const { along, at, doors } of plan.walls)
      for (const d of doors) {
        const [u, long] = [d.at - 0.26, 0.52]
        const through = THICK + STEP * 2

        this.clear(along === 'x' ? { x: u, z: at - through / 2, w: long, d: through } : { x: at - through / 2, z: u, w: through, d: long })
      }
  }

  /** The way from one spot to another, or as close to it as people can get. */
  between(from: Point, to: Point): Point[] {
    const [start, end] = [this.nearest(from), this.nearest(to)]

    if (start < 0 || end < 0) return [from, to]

    const far = new Float32Array(this.free.length).fill(Infinity)
    const before = new Int32Array(this.free.length).fill(-1)
    const open = [end]

    far[end] = 0

    while (open.length) {
      const best = open.reduce((a, b, i) => (far[b]! < far[open[a]!]! ? i : a), 0)
      const [at] = open.splice(best, 1) as [number]

      if (at === start) break

      for (const [next, cost] of this.around(at)) {
        const then = far[at]! + cost

        if (then >= far[next]! - 0.0001) continue
        if (far[next] === Infinity) open.push(next)

        far[next] = then
        before[next] = at
      }
    }

    if (before[start]! < 0 && start !== end) return [from]

    const way = [from]

    for (let at = start; at >= 0; at = before[at]!) way.push(this.spot(at))

    return this.straightened(way)
  }

  /** Where someone ends up when they go as close to a spot as they can. */
  beside(at: Point): Point {
    const near = this.nearest(at)

    return near < 0 ? at : this.spot(near)
  }

  /** The closest spot in a room with space for two people to stand face to face, and which way one looks at the other. */
  pair(room: Rect, near: Point): { middle: Point; way: Point } | null {
    const isFree = (x: number, z: number) =>
      within(room, { x, z }) && !!this.free[this.index(Math.floor(x / GRID), Math.floor(z / GRID))]
    let best = { far: Infinity, found: null as { middle: Point; way: Point } | null }

    for (let i = 0; i < this.free.length; i++) {
      const middle = this.spot(i)

      for (const way of [
        { x: 1, z: 0 },
        { x: 0, z: 1 },
      ]) {
        const far = Math.hypot(middle.x - near.x, middle.z - near.z) + way.z

        if (far < best.far && [-0.5, 0, 0.5].every((s) => isFree(middle.x + way.x * s, middle.z + way.z * s))) best = { far, found: { middle, way } }
      }
    }

    return best.found
  }

  /** Leaves out every turn that isn't needed. */
  private straightened(way: Point[]) {
    const out = [way[0]!]

    for (let i = 0; i < way.length - 1; ) {
      let next = way.length - 1

      while (next > i + 1 && !this.clearWay(way[i]!, way[next]!)) next--

      out.push(way[next]!)
      i = next
    }

    return out
  }

  private clearWay(a: Point, b: Point) {
    const steps = Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) / 0.1)

    for (let i = 0; i <= steps; i++) {
      const [x, z] = [a.x + ((b.x - a.x) * i) / steps, a.z + ((b.z - a.z) * i) / steps]

      if (!this.free[this.index(Math.floor(x / GRID), Math.floor(z / GRID))]) return false
    }

    return true
  }

  private around(at: number): [number, number][] {
    const [x, z] = [at % this.wide, Math.floor(at / this.wide)]
    const is = (i: number, j: number) => i >= 0 && j >= 0 && i < this.wide && j < this.deep && !!this.free[this.index(i, j)]

    return [-1, 0, 1].flatMap((i) =>
      [-1, 0, 1].flatMap((j): [number, number][] =>
        (i || j) && is(x + i, z + j) && is(x + i, z) && is(x, z + j) ? [[this.index(x + i, z + j), Math.hypot(i, j)]] : [],
      ),
    )
  }

  private nearest(at: Point) {
    let best = { far: 2.2, index: -1 }

    for (let i = 0; i < this.free.length; i++) {
      if (!this.free[i]) continue

      const spot = this.spot(i)
      const far = Math.hypot(spot.x - at.x, spot.z - at.z)

      if (far < best.far) best = { far, index: i }
    }

    return best.index
  }

  private index = (i: number, j: number) => j * this.wide + i

  private spot = (at: number): Point => ({ x: ((at % this.wide) + 0.5) * GRID, z: (Math.floor(at / this.wide) + 0.5) * GRID })

  private block = (rect: Rect) => this.mark(rect, ELBOWS, 0)

  private clear = (rect: Rect) => this.mark(rect, 0, 1)

  private mark(rect: Rect, by: number, value: 0 | 1) {
    for (let i = 0; i < this.free.length; i++) if (within(rect, this.spot(i), by)) this.free[i] = value
  }
}
