/** Linear part row by row, then where it moves to. */
type Frame = readonly number[]

/** Turns are about y, then x, then z, in radians. */
export interface Turn {
  rx?: number
  ry?: number
  rz?: number
}

export interface Finish {
  /** 0 is plain and 1 is polished. */
  shine?: number
  /** What it shines with at night. */
  glow?: string
  /** Only drawn from close by. */
  fine?: boolean
}

export interface Piece extends Turn, Finish {
  sx?: number
  sy?: number
  sz?: number
  seg?: number
  rings?: number
  /** Where a ball starts and how far down it goes, from 0 at the top to π at the bottom. */
  from?: number
  reach?: number
  /** Sides nobody can see: x and X are left and right, y and Y the bottom and top, z and Z the back and front. */
  without?: string
}

/** A part of the city that's drawn in one go. Everything after `far` is only for close by. */
export interface Block {
  /** Which part of the city this is. */
  part: string
  at: Float32Array
  normal: Int8Array
  colour: Uint8Array
  glow: Uint8Array
  faces: Uint32Array
  far: number
}

/** A warm light that reaches the ground around it. */
export interface Lamp {
  x: number
  z: number
  reach: number
  strength: number
}

/** Something tall enough to keep light off the ground. */
export interface Solid {
  x: number
  z: number
  wide: number
  deep: number
  tall: number
}

const STILL: Frame = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]

function turned({ rx = 0, ry = 0, rz = 0 }: Turn): number[] {
  const [a, b] = [Math.cos(rx), Math.sin(rx)]
  const [c, d] = [Math.cos(ry), Math.sin(ry)]
  const [e, f] = [Math.cos(rz), Math.sin(rz)]

  return [c * e + d * f * b, d * e * b - c * f, a * d, a * f, a * e, -b, c * f * b - d * e, d * f + c * e * b, a * c]
}

const joined = (m: Frame, n: Frame): Frame => {
  const at = (r: number, c: number) => m[r * 3]! * n[c]! + m[r * 3 + 1]! * n[c + 3]! + m[r * 3 + 2]! * n[c + 6]!
  const to = (r: number) =>
    m[r * 3]! * n[9]! + m[r * 3 + 1]! * n[10]! + m[r * 3 + 2]! * n[11]! + m[9 + r]!

  return [at(0, 0), at(0, 1), at(0, 2), at(1, 0), at(1, 1), at(1, 2), at(2, 0), at(2, 1), at(2, 2), to(0), to(1), to(2)]
}

const bytes = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

/** Numbers that always come out in the same order, so the city looks the same to everyone. */
export function dice(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0

    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)

    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Collects the corners and faces of one part of the city. */
class Heap {
  readonly at: number[] = []
  readonly normal: number[] = []
  readonly colour: number[] = []
  readonly glow: number[] = []
  readonly faces: number[] = []
  readonly fine: number[] = []

  block(part: string): Block {
    return {
      part,
      at: new Float32Array(this.at),
      normal: new Int8Array(this.normal),
      colour: new Uint8Array(this.colour),
      glow: new Uint8Array(this.glow),
      faces: new Uint32Array([...this.faces, ...this.fine]),
      far: this.faces.length,
    }
  }
}

const SIDES: [string, number, number, number][] = [
  ['x', -1, 0, 0],
  ['X', 1, 0, 0],
  ['y', 0, -1, 0],
  ['Y', 0, 1, 0],
  ['z', 0, 0, -1],
  ['Z', 0, 0, 1],
]

/** Builds simple shapes and sorts them into the parts of the city they're in. */
export class Kit {
  readonly lamps: Lamp[] = []
  readonly solids: Solid[] = []
  private readonly heaps = new Map<string, Heap>()
  private frames: Frame[] = [STILL]
  private heap = new Heap()

  /** Everything made from now on goes into this part. */
  into(part: string) {
    this.heap = this.heaps.get(part) ?? new Heap()
    this.heaps.set(part, this.heap)
  }

  get blocks(): Block[] {
    return [...this.heaps].filter(([, h]) => h.faces.length).map(([part, h]) => h.block(part))
  }

  /** Makes something in its own space, such as a tree around its trunk. */
  place(x: number, y: number, z: number, turn: number | Turn, make: () => void, scale = 1) {
    const way = turned(typeof turn === 'number' ? { ry: turn } : turn).map((v) => v * scale)

    this.frames.push(joined(this.frame, [...way, x, y, z]))
    make()
    this.frames.pop()
  }

  lamp(x: number, z: number, reach: number, strength: number) {
    const [wx, , wz] = this.point(this.frame, x, 0, z)

    this.lamps.push({ x: wx, z: wz, reach, strength })
  }

  /** Remembers a tall box, for shade on the ground. */
  solid(x: number, z: number, wide: number, deep: number, tall: number) {
    const m = this.frame
    const [wx, , wz] = this.point(m, x, 0, z)
    const across = Math.abs(m[0]!) > Math.abs(m[2]!)

    this.solids.push({ x: wx, z: wz, wide: across ? wide : deep, deep: across ? deep : wide, tall })
  }

  /** A box standing on y. */
  box(w: number, h: number, d: number, x: number, y: number, z: number, colour: string, o: Piece = {}) {
    const at: number[] = []
    const normal: number[] = []
    const faces: number[] = []

    for (const [name, nx, ny, nz] of SIDES) {
      if (o.without?.includes(name)) continue

      const first = at.length / 3
      const [ux, uy, uz] = nx ? [0, 0, -nx] : ny ? [1, 0, 0] : [nz, 0, 0]
      const [vx, vy, vz] = ny ? [0, 0, -ny] : [0, 1, 0]

      for (const [a, b] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        at.push(
          ((nx + ux * a + vx * b) * w) / 2,
          ((ny + uy * a + vy * b) * h) / 2,
          ((nz + uz * a + vz * b) * d) / 2,
        )
        normal.push(nx, ny, nz)
      }
      faces.push(first, first + 1, first + 2, first, first + 2, first + 3)
    }

    this.add(at, normal, faces, x, y + h / 2, z, colour, o)
  }

  /** A flat panel facing forwards, standing on y. */
  panel(w: number, h: number, x: number, y: number, z: number, colour: string, o: Piece = {}) {
    this.add(
      [-w / 2, -h / 2, 0, w / 2, -h / 2, 0, w / 2, h / 2, 0, -w / 2, h / 2, 0],
      [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
      [0, 1, 2, 0, 2, 3],
      x,
      y + h / 2,
      z,
      colour,
      o,
    )
  }

  /** A round post standing on y, as wide as `top` at the top and `low` at the bottom. */
  post(top: number, low: number, h: number, x: number, y: number, z: number, colour: string, o: Piece = {}) {
    const seg = o.seg ?? 12
    const at: number[] = []
    const normal: number[] = []
    const faces: number[] = []
    const slope = (low - top) / h

    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * 2 * Math.PI
      const [s, c] = [Math.sin(a), Math.cos(a)]

      at.push(top * s, h / 2, top * c, low * s, -h / 2, low * c)
      normal.push(s, slope, c, s, slope, c)
      if (i < seg) faces.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    }

    for (const [r, y, n] of [
      [top, h / 2, 1],
      [low, -h / 2, -1],
    ] as const) {
      if (!r || o.without?.includes(n > 0 ? 'Y' : 'y')) continue

      const first = at.length / 3

      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * 2 * Math.PI

        at.push(r * Math.sin(a), y, r * Math.cos(a))
        normal.push(0, n, 0)
        if (i > 1) faces.push(first, first + (n > 0 ? i - 1 : i), first + (n > 0 ? i : i - 1))
      }
    }

    this.add(at, normal, faces, x, y + h / 2, z, colour, o)
  }

  /** A ball, or part of one, with its middle on y. */
  ball(r: number, x: number, y: number, z: number, colour: string, o: Piece = {}) {
    const [seg, rings, from, reach] = [o.seg ?? 9, o.rings ?? 6, o.from ?? 0, o.reach ?? Math.PI]
    const at: number[] = []
    const normal: number[] = []
    const faces: number[] = []

    for (let j = 0; j <= rings; j++)
      for (let i = 0; i <= seg; i++) {
        const [down, round] = [from + (reach * j) / rings, (i / seg) * 2 * Math.PI]
        const n = [-Math.cos(round) * Math.sin(down), Math.cos(down), Math.sin(round) * Math.sin(down)]

        normal.push(...n)
        at.push(...n.map((v) => v * r))
        if (i === seg || j === rings) continue

        const a = j * (seg + 1) + i

        faces.push(a + 1, a, a + seg + 1, a + 1, a + seg + 1, a + seg + 2)
      }

    this.add(at, normal, faces, x, y, z, colour, o)
  }

  /** A box with its edges well rounded off, such as a cushion, with its middle on y. */
  cushion(w: number, h: number, d: number, x: number, y: number, z: number, colour: string, o: Piece = {}) {
    const [seg, rings, round] = [o.seg ?? 20, o.rings ?? 10, 0.4]
    const bulge = (v: number, by: number) => Math.sign(v) * Math.abs(v) ** by
    const at: number[] = []
    const normal: number[] = []
    const faces: number[] = []

    for (let j = 0; j <= rings; j++)
      for (let i = 0; i <= seg; i++) {
        const [down, turn] = [(Math.PI * j) / rings, (i / seg) * 2 * Math.PI]
        const [c, s, up, out] = [-Math.cos(turn), Math.sin(turn), Math.cos(down), Math.sin(down)]

        at.push(
          (bulge(c, round) * bulge(out, round) * w) / 2,
          (bulge(up, round) * h) / 2,
          (bulge(s, round) * bulge(out, round) * d) / 2,
        )
        normal.push(
          (bulge(c, 2 - round) * bulge(out, 2 - round)) / w,
          bulge(up, 2 - round) / h,
          (bulge(s, 2 - round) * bulge(out, 2 - round)) / d,
        )
        if (i === seg || j === rings) continue

        const a = j * (seg + 1) + i

        faces.push(a + 1, a, a + seg + 1, a + 1, a + seg + 1, a + seg + 2)
      }

    this.add(at, normal, faces, x, y, z, colour, o)
  }

  /** A roof shape: a triangle `w` wide and `h` tall, `d` long. */
  ridge(w: number, h: number, d: number, x: number, y: number, z: number, colour: string, o: Piece = {}) {
    const long = Math.hypot(w / 2, h)
    const [nx, ny] = [h / long, w / 2 / long]
    const half = w / 2

    this.add(
      // prettier-ignore
      [half, 0, d / 2, half, 0, -d / 2, 0, h, -d / 2, 0, h, d / 2, -half, 0, -d / 2, -half, 0, d / 2, 0, h, d / 2, 0, h, -d / 2,
        -half, 0, d / 2, half, 0, d / 2, 0, h, d / 2, half, 0, -d / 2, -half, 0, -d / 2, 0, h, -d / 2],
      // prettier-ignore
      [nx, ny, 0, nx, ny, 0, nx, ny, 0, nx, ny, 0, -nx, ny, 0, -nx, ny, 0, -nx, ny, 0, -nx, ny, 0,
        0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1],
      [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 11, 12, 13],
      x,
      y,
      z,
      colour,
      o,
    )
  }

  /** A three-cornered sheet seen from both sides, such as a sail. */
  sheet(corners: readonly number[], colour: string, o: Piece = {}) {
    this.add([...corners, ...corners], [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1], [0, 1, 2, 3, 5, 4], 0, 0, 0, colour, o)
  }

  /** A three-cornered sheet that leans one way, seen from above and below. */
  slope(corners: readonly number[], [x, y, z]: readonly [number, number, number], colour: string, o: Piece = {}) {
    this.add(
      [...corners, ...corners],
      [x, y, z, x, y, z, x, y, z, -x, -y, -z, -x, -y, -z, -x, -y, -z],
      [0, 1, 2, 3, 5, 4],
      0,
      0,
      0,
      colour,
      o,
    )
  }

  /** A surface over a grid of points, each with its own colour. */
  cloth(columns: number, rows: number, spot: (i: number, j: number) => [number, number, number, string], o: Finish = {}) {
    const first = this.heap.at.length / 3
    const points = Array.from({ length: (rows + 1) * (columns + 1) }, (_, n) =>
      spot(n % (columns + 1), Math.floor(n / (columns + 1))),
    )
    const near = (i: number, j: number) =>
      points[Math.min(rows, Math.max(0, j)) * (columns + 1) + Math.min(columns, Math.max(0, i))]!

    for (const [n, [x, y, z, colour]] of points.entries()) {
      const [i, j] = [n % (columns + 1), Math.floor(n / (columns + 1))]
      const [a, b, c, d] = [near(i - 1, j), near(i + 1, j), near(i, j - 1), near(i, j + 1)]
      const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
      const [vx, vy, vz] = [d[0] - c[0], d[1] - c[1], d[2] - c[2]]
      const up = [vy * uz - vz * uy, vz * ux - vx * uz, vx * uy - vy * ux]

      this.corner(STILL, x, y, z, up[0]!, up[1]!, up[2]!, bytes(colour), o)
      if (i === columns || j === rows) continue

      const at = first + n

      this.heap.faces.push(at, at + columns + 1, at + 1, at + 1, at + columns + 1, at + columns + 2)
    }
  }

  private get frame() {
    return this.frames.at(-1)!
  }

  private point(m: Frame, x: number, y: number, z: number): [number, number, number] {
    return [
      m[0]! * x + m[1]! * y + m[2]! * z + m[9]!,
      m[3]! * x + m[4]! * y + m[5]! * z + m[10]!,
      m[6]! * x + m[7]! * y + m[8]! * z + m[11]!,
    ]
  }

  private corner(
    m: Frame,
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    colour: readonly number[],
    o: Finish,
  ) {
    const { heap } = this
    const n = [0, 3, 6].map((r) => m[r]! * nx + m[r + 1]! * ny + m[r + 2]! * nz)
    const long = Math.hypot(...n) || 1

    heap.at.push(...this.point(m, x, y, z))
    heap.normal.push(...n.map((v) => Math.round((v / long) * 127)), Math.round((o.shine ?? 0) * 127))
    heap.colour.push(...colour, 255)
    heap.glow.push(...(o.glow ? bytes(o.glow) : [0, 0, 0]), 255)
  }

  private add(
    at: readonly number[],
    normal: readonly number[],
    faces: readonly number[],
    x: number,
    y: number,
    z: number,
    colour: string,
    o: Piece,
  ) {
    const { heap } = this
    const first = heap.at.length / 3
    const scale = [o.sx ?? 1, o.sy ?? 1, o.sz ?? 1]
    const way = turned(o)
    const sized = way.map((v, i) => v * scale[i % 3]!)
    // Normals lean the other way when something's stretched.
    const leaning = way.map((v, i) => v / scale[i % 3]!)
    const m = joined(this.frame, [...sized, x, y, z])
    const lean = joined(this.frame, [...leaning, 0, 0, 0])
    const paint = bytes(colour)

    for (let i = 0; i < at.length; i += 3) {
      const [nx, ny, nz] = [normal[i]!, normal[i + 1]!, normal[i + 2]!]
      const n = [0, 3, 6].map((r) => lean[r]! * nx + lean[r + 1]! * ny + lean[r + 2]! * nz)

      heap.at.push(...this.point(m, at[i]!, at[i + 1]!, at[i + 2]!))

      const long = Math.hypot(n[0]!, n[1]!, n[2]!) || 1

      heap.normal.push(
        Math.round((n[0]! / long) * 127),
        Math.round((n[1]! / long) * 127),
        Math.round((n[2]! / long) * 127),
        Math.round((o.shine ?? 0) * 127),
      )
      heap.colour.push(paint[0]!, paint[1]!, paint[2]!, 255)
    }

    const light = o.glow ? bytes(o.glow) : [0, 0, 0]

    for (let i = 0; i < at.length; i += 3) heap.glow.push(light[0]!, light[1]!, light[2]!, 255)

    const into = o.fine ? heap.fine : heap.faces

    for (const f of faces) into.push(first + f)
  }
}
