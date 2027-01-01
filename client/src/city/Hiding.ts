import { CAMERA, CITY_HEIGHT, CITY_WIDTH, pictured, type Point } from '@singularity/shared'

interface Outline {
  /** Buildings fill their whole plot. Anything else can be walked around closely. */
  solid: boolean
  x: number
  z: number
  wide: number
  deep: number
  /** The edges on the city picture, as x and y in turn. */
  lines: number[][]
}

interface Cover extends Outline {
  metre: number
  box: [number, number, number, number]
  shape: Path2D
}

const LIMIT = 4000

/** Knows what stands in front of any spot in the city, so it can be cut out of whatever passes behind. */
export class Hiding {
  private readonly covers: Cover[]

  constructor(outlines: Outline[]) {
    this.covers = outlines.map((o) => {
      const shape = new Path2D()
      const xs = o.lines.flatMap((l) => l.filter((_, i) => i % 2 === 0))
      const ys = o.lines.flatMap((l) => l.filter((_, i) => i % 2))

      shape.rect(-LIMIT, -LIMIT, CITY_WIDTH + LIMIT * 2, CITY_HEIGHT + LIMIT * 2)
      for (const line of o.lines) {
        for (let i = 0; i < line.length; i += 2) shape[i ? 'lineTo' : 'moveTo'](line[i]!, line[i + 1]!)
        shape.closePath()
      }

      return {
        ...o,
        metre: pictured(o).metre,
        shape,
        box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      }
    })
  }

  /** Cuts out everything in front of these spots that overlaps the given part of the picture. */
  cut(pen: CanvasRenderingContext2D, spots: readonly Point[], [left, top, right, bottom]: Cover['box']) {
    for (const c of this.covers) {
      if (c.box[0] > right || c.box[2] < left || c.box[1] > bottom || c.box[3] < top) continue
      if (spots.some((at) => this.behind(at, c))) pen.clip(c.shape, 'evenodd')
    }
  }

  private behind(at: Point, c: Cover) {
    if (!c.solid && pictured(at).metre > c.metre) return false

    const [dx, dz] = [CAMERA.x - at.x, CAMERA.z - at.z]
    let [from, to] = [0, 1]

    for (const [start, by, low, high] of [
      [at.x, dx, c.x - c.wide, c.x + c.wide],
      [at.z, dz, c.z - c.deep, c.z + c.deep],
    ] as const) {
      const [a, b] = [(low - start) / (by || 1e-6), (high - start) / (by || 1e-6)]

      from = Math.max(from, Math.min(a, b))
      to = Math.min(to, Math.max(a, b))
    }

    return from < to
  }
}
