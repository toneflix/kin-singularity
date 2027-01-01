import type { FurnitureId } from '@singularity/shared'
import { dice, type Kit, type Piece } from '../town/Kit.ts'

type Spot = [x: number, y: number, z: number]

const WOOD = '#8a5a38'
const PALE = '#c79a68'
const CREAM = '#f1e8d6'
const WHITE = '#f4f0e8'
const DARK = '#34343c'
const BRASS = '#d8a247'
const LEAF = ['#3f7f45', '#56964f']
const SOIL = '#4d3526'
const FRUIT = ['#cf4232', '#eba338', '#8fb04a']
const BOOKS = ['#cf6a4a', '#2f7f79', '#eba338', '#e6dcc8', '#4a5f9a', '#8d5a8f', '#5a9560']

/** Mixes a colour with black, for folds and trimmings. */
const deeper = (hex: string, by = 0.74) =>
  `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * by).toString(16).padStart(2, '0')).join('')}`

/** Puts pieces of furniture together around their middle, with their backs to the far wall. */
class Joiner {
  constructor(
    readonly k: Kit,
    /** The colour its owner chose. */
    readonly tint: string,
  ) {}

  /** A box around a point. */
  box([x, y, z]: Spot, [w, h, d]: Spot, colour: string, o: Piece = {}) {
    this.k.box(w, h, d, x, y - h / 2, z, colour, o)
  }

  soft([x, y, z]: Spot, [w, h, d]: Spot, colour: string, o: Piece = {}) {
    this.k.cushion(w, h, d, x, y, z, colour, o)
  }

  ball([x, y, z]: Spot, [sx, sy, sz]: Spot, colour: string, o: Piece = {}) {
    this.k.ball(1, x, y, z, colour, { seg: 12, rings: 8, sx, sy, sz, ...o })
  }

  /** A round bar from one point to another. */
  bar(from: Spot, to: Spot, r: number, colour: string, { end = r, ...o }: Piece & { end?: number } = {}) {
    const [x, y, z] = [to[0] - from[0], to[1] - from[1], to[2] - from[2]]
    const long = Math.hypot(x, y, z)

    this.k.place(...from, { rx: Math.acos(y / long), ry: Math.atan2(x, z) }, () =>
      this.k.post(end, r, long, 0, 0, 0, colour, { seg: 9, ...o }),
    )
  }

  legs(w: number, d: number, h: number, colour: string, r = 0.022, inset = 0.06) {
    for (const x of [-1, 1])
      for (const z of [-1, 1]) this.k.post(r, r * 0.75, h, x * (w / 2 - inset), 0, z * (d / 2 - inset), colour, { seg: 7 })
  }
}

type Maker = (j: Joiner) => void

const bedWide =
  (w: number, pillows: number): Maker =>
  (j) => {
    const d = 1.94

    j.box([0, 0.46, -0.93], [w, 0.92, 0.07], WOOD)
    j.box([0, 0.17, 0], [w - 0.02, 0.16, d - 0.04], WOOD)
    j.legs(w, d, 0.12, WOOD, 0.03)
    j.soft([0, 0.33, 0.02], [w - 0.04, 0.24, d - 0.08], CREAM)
    for (let i = 0; i < pillows; i++)
      j.soft([(i - (pillows - 1) / 2) * 0.66, 0.49, -0.68], [pillows > 1 ? 0.58 : 0.68, 0.17, 0.38], WHITE, { rx: 0.18 })
  }

const MAKERS: Record<FurnitureId, Maker> = {
  bed: bedWide(0.92, 1),
  double_bed: bedWide(1.42, 2),
  sofa(j) {
    j.legs(1.9, 0.86, 0.12, WOOD, 0.03)
    j.soft([0, 0.24, 0], [1.88, 0.26, 0.84], j.tint)
    j.soft([0, 0.56, -0.33], [1.84, 0.56, 0.22], j.tint, { rx: -0.08 })
    for (const s of [-1, 1]) {
      j.soft([s * 0.86, 0.42, 0.01], [0.22, 0.42, 0.84], j.tint)
      j.soft([s * 0.385, 0.43, 0.08], [0.76, 0.19, 0.68], j.tint)
      j.soft([s * 0.385, 0.66, -0.2], [0.73, 0.4, 0.18], j.tint, { rx: -0.2 })
    }
    j.soft([-0.56, 0.62, -0.05], [0.34, 0.32, 0.14], CREAM, { rx: -0.35, ry: 0.25 })
  },
  armchair(j) {
    j.legs(0.84, 0.8, 0.14, WOOD, 0.025)
    j.soft([0, 0.26, 0], [0.82, 0.24, 0.78], j.tint)
    j.soft([0, 0.62, -0.3], [0.8, 0.7, 0.22], j.tint, { rx: -0.1 })
    j.soft([0, 0.43, 0.07], [0.54, 0.19, 0.64], j.tint)
    for (const s of [-1, 1]) j.soft([s * 0.34, 0.43, 0.02], [0.19, 0.38, 0.76], j.tint)
  },
  table(j) {
    j.k.post(0.475, 0.455, 0.05, 0, 0.7, 0, j.tint, { seg: 28, shine: 0.25 })
    j.k.post(0.05, 0.25, 0.1, 0, 0, 0, WOOD, { seg: 18 })
    j.k.post(0.09, 0.045, 0.6, 0, 0.1, 0, WOOD)
    j.k.post(0.145, 0.08, 0.05, 0.03, 0.75, -0.02, CREAM, { seg: 18 })
    for (const [i, c] of FRUIT.entries()) j.ball([i * 0.045, 0.81, i % 2 ? -0.06 : 0], [0.042, 0.04, 0.042], c, { shine: 0.3 })
  },
  chair(j) {
    j.k.post(0.2, 0.19, 0.045, 0, 0.43, 0.02, j.tint, { seg: 20, shine: 0.2 })
    j.soft([0, 0.8, -0.19], [0.38, 0.2, 0.05], j.tint, { rx: -0.1 })
    for (const a of [-1, 1]) {
      for (const b of [-1, 1]) j.bar([a * 0.17, 0, b * 0.17 + 0.02], [a * 0.12, 0.44, b * 0.12 + 0.02], 0.014, WOOD, { end: 0.018 })
      j.bar([a * 0.14, 0.45, -0.13], [a * 0.16, 0.87, -0.2], 0.014, WOOD)
    }
  },
  coffee_table(j) {
    j.box([0, 0.37, 0], [0.96, 0.045, 0.46], j.tint, { shine: 0.25 })
    j.legs(0.96, 0.46, 0.36, WOOD, 0.02)
    j.box([0, 0.16, 0], [0.84, 0.02, 0.36], WOOD)
    for (const [i, c] of ['#2f7f79', '#eba338', '#cf6a4a'].entries())
      j.box([-0.2, 0.405 + i * 0.025, -0.02], [0.24 - i * 0.02, 0.022, 0.17], c, { ry: 0.15 * i })
    j.k.post(0.043, 0.036, 0.09, 0.22, 0.392, 0.05, CREAM)
  },
  desk(j) {
    j.box([0, 0.73, 0], [1.46, 0.04, 0.48], j.tint, { shine: 0.2 })
    j.box([0.5, 0.42, -0.02], [0.4, 0.58, 0.42], WOOD)
    j.legs(1.46, 0.48, 0.71, WOOD, 0.02, 0.05)
    for (let i = 0; i < 3; i++) {
      j.box([0.5, 0.24 + i * 0.18, 0.2], [0.36, 0.16, 0.02], PALE)
      j.box([0.5, 0.25 + i * 0.18, 0.217], [0.1, 0.014, 0.014], BRASS)
    }
    j.box([-0.25, 0.756, 0.05], [0.3, 0.012, 0.21], WHITE, { ry: 0.15 })
    j.k.post(0.07, 0.07, 0.02, -0.58, 0.75, -0.12, DARK)
    j.bar([-0.58, 0.76, -0.12], [-0.5, 1.05, -0.14], 0.009, DARK)
    j.bar([-0.43, 0.99, -0.07], [-0.52, 1.06, -0.13], 0.075, BRASS, { end: 0.03, glow: '#ffd58a' })
  },
  bookshelf(j) {
    const r = dice(3)

    j.box([0, 0.95, -0.21], [0.96, 1.9, 0.02], j.tint)
    for (const s of [-1, 1]) j.box([s * 0.47, 0.95, 0], [0.03, 1.9, 0.44], j.tint)
    for (const y of [0.06, 0.5, 0.94, 1.38, 1.885]) j.box([0, y, 0], [0.94, 0.03, 0.44], j.tint)
    for (const y of [0.075, 0.515, 0.955, 1.395]) {
      const end = 0.15 + r() * 0.27

      for (let x = -0.44; x < end; ) {
        const [thick, tall, deep] = [0.032 + r() * 0.03, 0.24 + r() * 0.12, 0.24 + r() * 0.08]

        j.box([x + thick / 2, y + tall / 2, 0], [thick - 0.003, tall, deep], BOOKS[Math.floor(r() * BOOKS.length)]!)
        x += thick
      }
    }
    j.ball([0.33, 1.48, 0.02], [0.07, 0.075, 0.07], BRASS, { shine: 0.6 })
  },
  drawers(j) {
    j.box([0, 0.47, 0], [0.96, 0.8, 0.46], j.tint)
    j.legs(0.96, 0.46, 0.08, WOOD, 0.025, 0.05)
    j.box([0, 0.885, 0], [0.98, 0.03, 0.48], WOOD)
    for (let i = 0; i < 3; i++) {
      j.box([0, 0.2 + i * 0.26, 0.235], [0.9, 0.235, 0.025], deeper(j.tint, 0.92))
      for (const s of [-1, 1]) j.ball([s * 0.24, 0.2 + i * 0.26, 0.262], [0.02, 0.02, 0.02], BRASS, { shine: 0.6 })
    }
    j.k.post(0.03, 0.065, 0.19, -0.28, 0.9, -0.03, CREAM)
    j.box([0.2, 1.0, -0.08], [0.2, 0.2, 0.02], BRASS, { rx: -0.15 })
    j.box([0.2, 1.0, -0.066], [0.15, 0.15, 0.01], WHITE, { rx: -0.15 })
  },
  wardrobe(j) {
    j.box([0, 1, 0], [1.46, 1.84, 0.46], j.tint)
    j.box([0, 1.94, 0], [1.5, 0.05, 0.5], WOOD)
    j.legs(1.46, 0.46, 0.09, WOOD, 0.03, 0.06)
    for (const s of [-1, 1]) {
      j.box([s * 0.36, 1.01, 0.235], [0.69, 1.74, 0.03], deeper(j.tint, 0.94))
      j.box([s * 0.36, 1.4, 0.252], [0.5, 0.8, 0.015], j.tint)
      j.box([s * 0.36, 0.5, 0.252], [0.5, 0.6, 0.015], j.tint)
      j.bar([s * 0.05, 0.9, 0.28], [s * 0.05, 1.12, 0.28], 0.011, BRASS)
    }
  },
  tv(j) {
    j.box([0, 0.29, 0], [1.46, 0.34, 0.42], j.tint)
    j.legs(1.46, 0.42, 0.13, WOOD, 0.025)
    for (const s of [-1, 1]) j.box([s * 0.36, 0.29, 0.215], [0.68, 0.28, 0.02], WOOD)
    j.box([0, 0.5, -0.04], [0.4, 0.03, 0.2], DARK)
    j.box([0, 0.55, -0.06], [0.06, 0.1, 0.04], DARK)
    j.box([0, 0.92, -0.06], [1.2, 0.7, 0.05], DARK)
    j.k.panel(1.14, 0.64, 0, 0.6, -0.033, '#3f7fb0', { shine: 0.7, glow: '#5aa0d0' })
    j.k.panel(1.14, 0.2, 0, 0.6, -0.031, '#2c5c70', { shine: 0.7, glow: '#2f6a80' })
    j.ball([0.25, 1.0, -0.031], [0.11, 0.11, 0.002], '#f0b45e', { glow: '#f0b45e' })
  },
  radio(j) {
    j.box([0, 0.52, 0], [0.44, 0.03, 0.4], WOOD)
    j.legs(0.44, 0.4, 0.51, WOOD, 0.016, 0.04)
    j.soft([0, 0.66, 0], [0.38, 0.24, 0.18], j.tint)
    j.bar([-0.08, 0.66, 0.085], [-0.08, 0.66, 0.1], 0.085, CREAM, { seg: 16 })
    j.bar([-0.08, 0.66, 0.1], [-0.08, 0.66, 0.104], 0.06, DARK, { seg: 16 })
    for (const y of [0.71, 0.61]) j.bar([0.1, y, 0.085], [0.1, y, 0.115], 0.028, BRASS)
    j.bar([0.13, 0.77, -0.05], [0.2, 1.06, -0.05], 0.004, BRASS, { seg: 5 })
  },
  piano(j) {
    j.box([0, 0.62, -0.1], [1.46, 1.2, 0.26], j.tint, { shine: 0.3 })
    j.box([0, 0.62, 0.09], [1.46, 0.14, 0.26], j.tint, { shine: 0.3 })
    j.box([0, 1.24, -0.1], [1.5, 0.04, 0.3], j.tint, { shine: 0.3 })
    for (const s of [-1, 1]) j.box([s * 0.7, 0.32, 0.13], [0.06, 0.6, 0.1], j.tint)
    j.box([0, 0.7, 0.15], [1.34, 0.02, 0.14], WHITE)
    for (let i = 0; i < 24; i++)
      if (i % 7 !== 2 && i % 7 !== 6) j.box([-0.622 + i * 0.0558, 0.715, 0.12], [0.026, 0.022, 0.09], DARK)
    j.box([0, 0.93, 0.045], [0.5, 0.26, 0.012], WHITE, { rx: -0.12 })
    j.k.post(0.02, 0.02, 0.14, 0.5, 1.26, -0.1, CREAM)
  },
  lamp(j) {
    j.k.post(0.14, 0.14, 0.025, 0, 0, 0, BRASS, { seg: 18 })
    j.k.post(0.011, 0.011, 1.35, 0, 0.02, 0, BRASS, { seg: 7 })
    j.k.post(0.14, 0.21, 0.32, 0, 1.3, 0, j.tint, { seg: 22, glow: '#ffcf8a' })
  },
  plant(j) {
    const r = dice(3)

    j.k.post(0.185, 0.13, 0.31, 0, 0, 0, j.tint, { seg: 18, without: 'Y' })
    j.k.post(0.16, 0.16, 0.01, 0, 0.27, 0, SOIL, { seg: 14 })
    for (let i = 0; i < 18; i++) {
      const [round, lean, long] = [i * 2.4, 0.18 + (0.85 * i) / 18, 0.38 + r() * 0.17]
      const way: Spot = [Math.cos(round) * Math.sin(lean), Math.cos(lean), Math.sin(round) * Math.sin(lean)]
      const on = (far: number): Spot => [way[0] * far, 0.27 + way[1] * far, way[2] * far]

      j.bar(on(0), on(long * 0.8), 0.007, LEAF[0]!, { seg: 5 })
      j.k.place(...on(long * 1.05), { rx: lean, ry: Math.atan2(way[0], way[2]) }, () =>
        j.ball([0, 0, 0], [0.075, 0.18, 0.015], LEAF[i % 2]!, { seg: 8, rings: 6 }),
      )
    }
  },
  rug(j) {
    j.box([0, 0.008, 0], [1.9, 0.016, 1.4], j.tint)
    j.box([0, 0.017, 0], [1.62, 0.01, 1.12], deeper(j.tint))
    j.box([0, 0.02, 0], [1.52, 0.01, 1.02], CREAM)
    j.box([0, 0.024, 0], [1.36, 0.01, 0.86], j.tint)
    for (const s of [-1, 1]) for (let i = 0; i < 26; i++) j.box([s * 0.97, 0.008, 0.66 - i * 0.053], [0.06, 0.008, 0.02], CREAM)
  },
  picture(j) {
    const z = -0.24

    j.box([0, 1.55, z], [0.92, 0.66, 0.035], WOOD)
    j.box([0, 1.55, z + 0.016], [0.84, 0.58, 0.01], WHITE)
    j.box([0, 1.55, z + 0.02], [0.72, 0.46, 0.01], j.tint)
    j.ball([0.16, 1.63, z + 0.025], [0.085, 0.085, 0.006], CREAM)
    j.box([0, 1.38, z + 0.026], [0.72, 0.12, 0.006], DARK)
    for (const [x, h] of [
      [-0.24, 0.14],
      [-0.13, 0.2],
      [-0.02, 0.11],
    ] as const)
      j.box([x, 1.43 + h / 2, z + 0.03], [0.09, h, 0.006], WOOD)
  },
  toy_box(j) {
    j.box([0, 0.2, -0.02], [0.9, 0.36, 0.4], j.tint)
    j.box([0, 0.58, -0.2], [0.92, 0.42, 0.03], PALE, { rx: -0.12 })
    for (const [x, z, r, c] of [
      [-0.28, 0, 0.11, '#cf4232'],
      [0, -0.05, 0.1, '#4a7fc4'],
      [0.24, 0.02, 0.12, '#eba338'],
    ] as const)
      j.ball([x, 0.4, z], [r, r, r], c, { shine: 0.3 })
    j.box([0.1, 0.44, 0.03], [0.12, 0.12, 0.12], '#3f9a72', { ry: 0.5, rx: 0.4 })
  },
  teddy(j) {
    j.ball([0, 0.15, 0], [0.13, 0.15, 0.11], j.tint)
    j.ball([0, 0.37, 0.015], [0.115, 0.105, 0.105], j.tint)
    j.ball([0, 0.15, 0.09], [0.08, 0.1, 0.035], CREAM)
    j.ball([0, 0.345, 0.11], [0.05, 0.04, 0.035], CREAM)
    j.ball([0, 0.36, 0.147], [0.016, 0.012, 0.01], DARK)
    for (const s of [-1, 1]) {
      j.ball([s * 0.085, 0.46, 0], [0.042, 0.042, 0.025], j.tint)
      j.ball([s * 0.135, 0.2, 0.06], [0.042, 0.095, 0.05], j.tint, { rx: -0.7, rz: s * 0.4 })
      j.ball([s * 0.085, 0.055, 0.15], [0.05, 0.052, 0.1], j.tint)
      j.ball([s * 0.085, 0.06, 0.245], [0.034, 0.036, 0.012], CREAM)
      j.ball([s * 0.042, 0.4, 0.11], [0.012, 0.014, 0.008], DARK)
    }
  },
}

/** Builds something around its middle, facing forwards. */
export const furnish = (k: Kit, kind: FurnitureId, colour: string) => MAKERS[kind](new Joiner(k, colour))

/** The bedclothes, pulled up over anyone who's asleep or lying flat on an empty bed. */
export function bedclothes(k: Kit, kind: 'bed' | 'double_bed', colour: string, asleep: boolean) {
  const [w, h] = [kind === 'bed' ? 0.94 : 1.44, asleep ? 0.42 : 0.2]

  k.cushion(w + 0.03, h, 1.3, 0, 0.3 + h / 2, 0.3, colour)
  k.cushion(w + 0.02, asleep ? 0.1 : 0.08, 0.3, 0, asleep ? 0.67 : 0.48, -0.32, deeper(colour, 0.84))
}
