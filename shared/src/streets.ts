import { CITY_HEIGHT, CITY_WIDTH, type PlaceId } from './places.ts'

/** A point on the ground in metres. x runs east and z runs towards the sea. */
export interface Point {
  x: number
  z: number
}

/** A spot on the picture of Saltmere, and how many pixels a metre takes there. */
export interface Pictured {
  x: number
  y: number
  metre: number
}

type Vector = readonly [number, number, number]

const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vector, b: Vector): Vector => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const unit = (a: Vector): Vector => {
  const long = Math.hypot(...a)

  return [a[0] / long, a[1] / long, a[2] / long]
}

/** Where the picture of Saltmere was taken from. */
export const CAMERA = { x: 78, y: 92, z: 172 }

const AHEAD = unit([4 - CAMERA.x, -CAMERA.y, -22 - CAMERA.z])
const RIGHT = unit(cross(AHEAD, [0, 1, 0]))
const UP = cross(RIGHT, AHEAD)
const LENS = CITY_HEIGHT / 2 / Math.tan((15 * Math.PI) / 180)

/** Turns a spot on the ground into a spot on the picture. */
export function pictured({ x, z }: Point, height = 0): Pictured {
  const from: Vector = [x - CAMERA.x, height - CAMERA.y, z - CAMERA.z]
  const away = dot(from, AHEAD)
  const metre = LENS / away

  return { x: CITY_WIDTH / 2 + metre * dot(from, RIGHT), y: CITY_HEIGHT / 2 - metre * dot(from, UP), metre }
}

/** Which way someone going along this line appears to face, in turns from the sea towards the east. */
export function facing(from: Point, to: Point) {
  const turn = (a: Point, b: Point) => Math.atan2(b.x - a.x, b.z - a.z) / (2 * Math.PI)
  const camera = turn(from, CAMERA) - turn({ x: 4, z: -22 }, CAMERA)

  return (((turn(from, to) - camera) % 1) + 1) % 1
}

export const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)

/** Spots joined by lines that can be followed from one to another. */
export class Paths {
  readonly spots: Point[] = []
  private readonly joined: number[][] = []

  /** Gives the number of the spot here, adding it if it's new. */
  spot(x: number, z: number) {
    const known = this.spots.findIndex((s) => gap(s, { x, z }) < 0.1)

    if (known >= 0) return known

    this.spots.push({ x, z })
    this.joined.push([])

    return this.spots.length - 1
  }

  join(...along: number[]) {
    for (let i = 1; i < along.length; i++) {
      const [a, b] = [along[i - 1]!, along[i]!]

      if (a === b || this.joined[a]!.includes(b)) continue

      this.joined[a]!.push(b)
      this.joined[b]!.push(a)
    }
  }

  /** Adds a spot on whichever line passes closest, and gives its number. */
  enter(at: Point) {
    let best = { far: Infinity, a: 0, b: 0, x: 0, z: 0 }

    for (const [a, others] of this.joined.entries())
      for (const b of others) {
        if (b < a) continue

        const on = nearest(at, this.spots[a]!, this.spots[b]!)
        const far = gap(on, at)

        if (far < best.far) best = { far, a, b, ...on }
      }

    const { a, b } = best
    const on = this.spot(best.x, best.z)

    if (on === a || on === b) return on

    this.joined[a] = this.joined[a]!.filter((n) => n !== b)
    this.joined[b] = this.joined[b]!.filter((n) => n !== a)
    this.join(a, on, b)

    return on
  }

  /** The shortest way from one spot to another, or nothing when there isn't one. */
  route(from: number, to: number): Point[] {
    const far = this.spots.map(() => Infinity)
    const before = this.spots.map(() => -1)
    const open = new Set([from])

    far[from] = 0

    while (open.size) {
      const next = [...open].reduce((a, b) => (far[b]! < far[a]! ? b : a))

      if (next === to) break

      open.delete(next)

      for (const other of this.joined[next]!) {
        const then = far[next]! + gap(this.spots[next]!, this.spots[other]!)

        if (then >= far[other]!) continue

        far[other] = then
        before[other] = next
        open.add(other)
      }
    }

    if (far[to] === Infinity) return []

    const way = [this.spots[to]!]

    for (let at = to; at !== from; at = before[at]!) way.unshift(this.spots[before[at]!]!)

    return way
  }
}

function nearest(at: Point, a: Point, b: Point): Point {
  const long = (b.x - a.x) ** 2 + (b.z - a.z) ** 2
  const share = long ? Math.min(1, Math.max(0, ((at.x - a.x) * (b.x - a.x) + (at.z - a.z) * (b.z - a.z)) / long)) : 0

  return { x: a.x + (b.x - a.x) * share, z: a.z + (b.z - a.z) * share }
}

const ACROSS = 48
const DEEP = 36
const COLUMNS = [-3, -2, -1, 0, 1, 2]
const ROWS = [0, 1, 2, 3]

/** The square, City Hall and the parks, by column and row. */
const OPEN = ['0,0', '-1,2', '2,1', '-3,2']

/** The tram's track, along the waterfront. */
export const TRACK = { z: 6.3, from: -108, to: 104, stop: -32 }

/** Where people come out of each place, and where they go in. */
export const DOORS: Record<PlaceId, Point> = {
  harbour_row: { x: 48, z: -2.3 },
  mill_street: { x: -58, z: -2.3 },
  hill_flats: { x: 8, z: -74.3 },
  bakery: { x: -12.2, z: -5.2 },
  grocer: { x: -4, z: -38.3 },
  square: { x: 4.9, z: -12.5 },
  docks: { x: -20, z: 30 },
  power: { x: 56, z: -74.3 },
  waterworks: { x: -135, z: -74.3 },
  clinic: { x: 10, z: -38.3 },
  hall: { x: -48, z: -74.3 },
  school: { x: -44, z: -38.3 },
  bar: { x: 38, z: -2.3 },
  chapel: { x: 88, z: -38.3 },
  pier: { x: 26, z: 32 },
  beach: { x: 48, z: 31 },
  showroom: { x: -92, z: -2.3 },
  boatyard: { x: 70, z: 28 },
  sea: { x: 11.5, z: 56 },
  station: { x: -32, z: 1.6 },
}

/** Pavements, crossings, the square, the quay, the piers and the beach. */
function footpaths() {
  const paths = new Paths()
  const at = (x: number, z: number) => paths.spot(x, z)
  const line = (...points: [number, number][]) => paths.join(...points.map(([x, z]) => at(x, z)))
  const [side, front] = [18.3, 12.7]

  for (const j of ROWS)
    for (const i of COLUMNS) {
      const [x, z] = [i * ACROSS, -15 - j * DEEP]
      const [west, east, back, near] = [x - side, x + side, z - front, z + front]

      line([west, back], [east, back], [east, near], [west, near], [west, back])
      if (COLUMNS.includes(i + 1)) {
        line([east, back], [west + ACROSS, back])
        line([east, near], [west + ACROSS, near])
      }
      if (ROWS.includes(j + 1)) {
        line([west, back], [west, near - DEEP])
        line([east, back], [east, near - DEEP])
      }
    }

  const quay: [number, number][] = [
    ...COLUMNS.flatMap((i): [number, number][] => [
      [i * ACROSS - side, 15],
      [i * ACROSS + side, 15],
    ]),
  ]

  line(...quay)
  for (const [x] of quay) line([x, 15], [x, -2.3])

  for (const x of [-62, -20, 26, 70]) {
    at(x, 41)
    paths.join(paths.enter({ x, z: 15 }), at(x, 41))
  }

  line([1, -4.6], [1.5, -7.5], [4.9, -12.5], [2.2, -18], [0, -24.5])
  line([1.5, -7.5], [-3, -9.4], [-5, -13], [-4, -18], [0, -24.5])
  line([4.9, -12.5], [18.3, -13])
  line([-5, -13], [-18.3, -13])
  line([-12.2, -5.2], [1, -4.6])
  paths.join(at(1, -4.6), paths.enter({ x: 1, z: -2.3 }))
  paths.join(at(-12.2, -5.2), paths.enter({ x: -12.2, z: -2.3 }))
  paths.join(at(0, -24.5), paths.enter({ x: 0, z: -27.7 }))
  paths.join(at(18.3, -13), paths.enter({ x: 18.4, z: -13 }))

  line([36.1, 20], [42, 24], [42, 31], [48, 31], [56.5, 31], [56.5, 24], [57.1, 20])
  for (const x of [36.1, 57.1]) paths.join(paths.enter({ x, z: 15 }), at(x, 20))

  line([-32, -2.3], [-32, 1.6])
  paths.join(at(-32, -2.3), paths.enter({ x: -32.01, z: -2.3 }))

  return paths
}

/** The middle of every road. */
function roads() {
  const paths = new Paths()
  const columns = [-4, ...COLUMNS].map((i) => (i + 0.5) * ACROSS)

  for (const j of ROWS) {
    const z = 2 - j * DEEP

    paths.join(...columns.map((x) => paths.spot(x, z)))
    if (j) for (const x of columns) paths.join(paths.spot(x, z), paths.spot(x, z + DEEP))
  }

  return paths
}

/** Out from the end of each pier to the open water. */
function water() {
  const paths = new Paths()
  const sea = paths.spot(DOORS.sea.x, DOORS.sea.z)

  for (const x of [-62, -20, 26, 70]) paths.join(paths.spot(x + 7, 46), paths.spot(x + 7, 52), sea)

  return paths
}

/** Keeps to the right-hand side of the road, as everyone in Saltmere does. */
export function inLane(way: readonly Point[], off = 1.9): Point[] {
  const right = (a: Point, b: Point): Point => {
    const long = gap(a, b) || 1

    return { x: (-(b.z - a.z) / long) * off, z: ((b.x - a.x) / long) * off }
  }

  return way.map((at, i) => {
    const before = i ? right(way[i - 1]!, at) : null
    const after = i < way.length - 1 ? right(at, way[i + 1]!) : null

    if (!before || !after) {
      const only = before ?? after ?? { x: 0, z: 0 }

      return { x: at.x + only.x, z: at.z + only.z }
    }

    const straight = Math.abs(before.x - after.x) + Math.abs(before.z - after.z) < 0.01

    return straight
      ? { x: at.x + after.x, z: at.z + after.z }
      : { x: at.x + before.x + after.x, z: at.z + before.z + after.z }
  })
}

/** Takes the corners off a route. */
export function rounded(way: readonly Point[], by: number): Point[] {
  const out: Point[] = []

  for (const [i, at] of way.entries()) {
    const [a, b] = [way[i - 1], way[i + 1]]

    if (!a || !b) {
      out.push(at)
      continue
    }

    const towards = (to: Point) => {
      const share = Math.min(by / (gap(at, to) || 1), 0.5)

      return { x: at.x + (to.x - at.x) * share, z: at.z + (to.z - at.z) * share }
    }
    const [from, to] = [towards(a), towards(b)]

    for (let step = 0; step <= 6; step++) {
      const t = step / 6
      const [p, q, r] = [(1 - t) ** 2, 2 * t * (1 - t), t ** 2]

      out.push({ x: from.x * p + at.x * q + to.x * r, z: from.z * p + at.z * q + to.z * r })
    }
  }

  return out.filter((at, i) => !i || gap(at, out[i - 1]!) > 0.01)
}

export type Ground = 'foot' | 'road' | 'water'

/** Finds the way between any two spots in Saltmere. */
export class Streets {
  readonly foot = footpaths()
  readonly road = roads()
  readonly water = water()

  between(from: Point, to: Point, ground: Ground): Point[] {
    const paths = this[ground]
    const way = paths.route(paths.enter(from), paths.enter(to))

    if (ground === 'road') return rounded(inLane(way), 4)

    return rounded(
      ground === 'foot' ? [from, ...way, to].filter((at, i, all) => !i || gap(at, all[i - 1]!) > 0.01) : way,
      ground === 'foot' ? 1 : 6,
    )
  }

  /** A drive through the city that starts and ends beyond the edge of the picture. */
  drive(random = Math.random): Point[] {
    const pick = (from: readonly number[]) => from[Math.floor(random() * from.length)]!
    const all = this.road.spots.map((_, i) => i)
    const beyond = all.filter((i) => Math.abs(pictured(this.road.spots[i]!).x - CITY_WIDTH / 2) > CITY_WIDTH / 2 + 100)
    const within = all.filter((i) => !beyond.includes(i))

    for (;;) {
      const [from, middle, to] = [pick(beyond), pick(within), pick(beyond)]
      const [there, on] = [this.road.route(from, middle), this.road.route(middle, to)]
      const way = [...there, ...on.slice(1)]

      if (from !== to && new Set(way).size === way.length) return rounded(inLane(way), 4)
    }
  }

  /** A walk from one front door to another, sometimes by way of the waterfront or the square. */
  outing(random = Math.random): Point[] {
    const pick = <T>(from: readonly T[]) => from[Math.floor(random() * from.length)]!
    const from = this.doorstep(random)
    const to = this.doorstep(random)
    const stop = random() < 0.35 ? DOORS[pick(['square', 'docks', 'pier', 'beach', 'boatyard'] as const)] : null

    if (stop) return [...this.between(from, stop, 'foot'), ...this.between(stop, to, 'foot')]

    return gap(from, to) < 30 ? this.outing(random) : this.between(from, to, 'foot')
  }

  /** Somewhere along the front of a random building. */
  private doorstep(random: () => number): Point {
    const fronts = ROWS.flatMap((j) => COLUMNS.filter((i) => !OPEN.includes(`${i},${j}`)).map((i) => ({ i, j })))
    const { i, j } = fronts[Math.floor(random() * fronts.length)]!

    return { x: i * ACROSS + (random() - 0.5) * 24, z: -2.6 - j * DEEP }
  }
}

/** A route with its length worked out, so anyone can be placed part of the way along it. */
export class Walk {
  readonly length: number
  private readonly marks: number[] = [0]

  constructor(readonly way: readonly Point[]) {
    for (let i = 1; i < way.length; i++) this.marks.push(this.marks[i - 1]! + gap(way[i - 1]!, way[i]!))

    this.length = this.marks.at(-1)!
  }

  at(metres: number): Point {
    const gone = Math.min(this.length, Math.max(0, metres))
    const i = Math.max(
      1,
      this.marks.findIndex((m) => m >= gone),
    )
    const [a, b] = [this.way[i - 1]!, this.way[i] ?? this.way[i - 1]!]
    const share = (gone - this.marks[i - 1]!) / ((this.marks[i] ?? 0) - this.marks[i - 1]! || 1)

    return { x: a.x + (b.x - a.x) * share, z: a.z + (b.z - a.z) * share }
  }
}

/** How many seconds the tram takes to cross, waits at the stop, and rests at each end. */
const TRAM = { ride: 50, stop: 14, rest: 10 }

/** Starts and stops gently. */
const ease = (t: number) => t * t * (3 - 2 * t)

/** Where the tram is at any moment, going back and forth with a stop on the way. */
export function tramAt(seconds: number) {
  const { from, to, stop } = TRACK
  const share = (stop - from) / (to - from)
  const legs: [number, number, number][] = [
    [from, stop, TRAM.ride * share],
    [stop, stop, TRAM.stop],
    [stop, to, TRAM.ride * (1 - share)],
    [to, to, TRAM.rest],
    [to, stop, TRAM.ride * (1 - share)],
    [stop, stop, TRAM.stop],
    [stop, from, TRAM.ride * share],
    [from, from, TRAM.rest],
  ]
  let left = seconds % legs.reduce((sum, l) => sum + l[2], 0)

  for (const [a, b, long] of legs) {
    if (left < long) return a + (b - a) * ease(left / long)

    left -= long
  }

  return from
}
