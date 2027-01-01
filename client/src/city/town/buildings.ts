import { dice, type Kit, type Piece } from './Kit.ts'

const GLASS = '#5d8797'
const WARM = ['#ffd58a', '#ffc56b', '#ffe2ab', '#f7b45c']
const TRIM = '#f6efe2'
const IRON = '#3c4a4c'

export const WALLS = [
  '#efc48f',
  '#e58f6c',
  '#f2dfb9',
  '#9cc0b0',
  '#d9798a',
  '#a8c6d8',
  '#f0b45e',
  '#e9e0cf',
  '#c98b62',
  '#b7c48e',
] as const
export const SHUTTERS = ['#2f7f79', '#3d5a80', '#5b7553', '#8c3f3a', '#6a4a68'] as const
export const ROOFS = [
  ['#c4593f', '#a94731'],
  ['#b4654a', '#94503a'],
  ['#5f7681', '#4b606b'],
  ['#a8503d', '#8b3f30'],
] as const

/** Sides that are always against a wall. */
const AGAINST: Piece = { without: 'zy' }

interface Window {
  /** What colour its light is at night, if it's on. */
  lit?: string | null
  trim?: string
  glass?: string
  shutters?: string
  flowers?: string
  curtains?: string
}

function pane(k: Kit, x: number, y: number, z: number, w: number, h: number, o: Window) {
  const trim = o.trim ?? TRIM

  k.panel(w + 0.16, h + 0.16, x, y - 0.08, z + 0.03, trim)
  k.panel(w, h, x, y, z + 0.055, o.glass ?? GLASS, { shine: 0.85, glow: o.lit ?? undefined })
  if (o.curtains)
    for (const s of [-1, 1]) k.panel(w * 0.2, h, x + s * w * 0.4, y, z + 0.065, o.curtains, { fine: true })

  k.panel(0.06, h, x, y, z + 0.08, trim, { fine: true })
  k.panel(w, 0.06, x, y + h * 0.6, z + 0.08, trim, { fine: true })
  k.box(w + 0.3, 0.1, 0.2, x, y - 0.14, z + 0.1, trim, { ...AGAINST, fine: true })

  if (o.shutters)
    for (const s of [-1, 1]) {
      const at = x + s * (w / 2 + 0.28)

      k.panel(0.34, h + 0.05, at, y, z + 0.07, o.shutters)
      k.panel(0.24, h * 0.4, at, y + h * 0.08, z + 0.078, '#f6efe2', { fine: true, shine: 0 })
      k.panel(0.2, h * 0.37, at, y + h * 0.095, z + 0.084, o.shutters, { fine: true })
    }

  if (o.flowers) {
    k.box(w, 0.2, 0.26, x, y - 0.06, z + 0.24, '#a9583b', { without: 'z' })
    for (let i = 0; i < 5; i++)
      k.ball(0.13, x - w / 2 + 0.15 + (i * (w - 0.3)) / 4, y + 0.2, z + 0.25, i % 2 ? '#4f8a56' : o.flowers, {
        seg: 6,
        rings: 4,
        fine: true,
      })
  }
}

export interface Building {
  x: number
  z: number
  /** Whether it faces the hills instead of the sea. */
  north: boolean
  wide: number
  deep: number
  floors: number
  seed: number
  wall: string
  /** No roof colour means it's flat on top. */
  roof?: readonly [string, string]
  garden: boolean
  modern: boolean
  shutters: string
  shop: string | null
  /** How tall whatever's built against its left and right is. */
  beside: [number, number]
}

export const STOREY = 3.1
export const GROUND = 3.5

export const heightOf = ({ floors }: Pick<Building, 'floors'>) => GROUND + STOREY * (floors - 1)

export function building(k: Kit, b: Building) {
  k.place(b.x, 0, b.z, b.north ? Math.PI : 0, () => {
    const [w, d] = [b.wide, b.deep]
    const tall = heightOf(b)
    const r = dice(b.seed)
    const night = dice(b.seed + 99)
    const lit = (chance = 0.42) => (night() < chance ? WARM[Math.floor(night() * 4)]! : null)

    k.solid(0, 0, w, d, tall)
    k.box(w, tall, d, 0, 0, 0, b.wall, { without: 'yY' })
    k.box(w + 0.25, 0.22, d + 0.25, 0, GROUND - 0.12, 0, TRIM)
    k.box(w + 0.12, 0.35, d + 0.12, 0, 0, 0, '#a89f94', { without: 'y' })

    const wall = (long: number, z: number, x: number, turn: number, front: boolean, hidden: number) =>
      k.place(x, 0, z, turn, () => {
        const count = Math.max(1, Math.round(long / 2.5))
        const step = long / count

        for (let i = 1; i < b.floors; i++)
          for (let j = 0; j < count; j++) {
            const [at, y] = [-long / 2 + step * (j + 0.5), GROUND + STOREY * (i - 1) + 0.85]
            const light = lit()
            const shown = y > hidden

            if (b.modern) {
              if (shown) pane(k, at, y - 0.35, 0, step * 0.82, 2.1, { lit: light, trim: '#e8ecea', glass: '#6fa3b5' })
            } else {
              const flowers = front && r() < 0.22 ? ['#e2685a', '#f1b93c', '#e58fae'][Math.floor(r() * 3)] : undefined
              const curtains = r() < 0.4 ? '#efe6d6' : undefined

              if (shown) pane(k, at, y, 0, 1.05, 1.5, { lit: light, shutters: b.shutters, flowers, curtains })
            }

            if (front && !b.modern && r() < 0.16) balcony(k, at, y)
          }

        if (!front) {
          for (let j = 0; j < count; j++)
            if (hidden < 1)
              pane(k, -long / 2 + step * (j + 0.5), 1.1, 0, 1, 1.4, { lit: lit(0.3), shutters: undefined })

          return
        }

        if (b.shop) shopfront(k, long, b.shop)
        else doorway(k, long, b.shutters, lit)
      })

    wall(w, d / 2, 0, 0, true, 0)
    wall(d, 0, w / 2, Math.PI / 2, false, b.beside[1])
    wall(d, 0, -w / 2, -Math.PI / 2, false, b.beside[0])
    wall(w, -d / 2, 0, Math.PI, false, 0)
    roof(k, b, tall)
  })
}

function balcony(k: Kit, x: number, y: number) {
  k.box(2, 0.12, 0.95, x, y - 0.92, 0.48, TRIM, { without: 'z' })
  for (let b = 0; b < 9; b++)
    k.box(0.04, 0.85, 0.04, x - 0.94 + b * 0.235, y - 0.8, 0.92, IRON, { without: 'yY', fine: true })

  k.box(1.95, 0.06, 0.06, x, y + 0.05, 0.92, IRON)
}

function shopfront(k: Kit, long: number, colour: string) {
  const count = Math.max(1, Math.round(long / 3.4))
  const step = long / count

  for (let j = 0; j < count; j++) {
    const x = -long / 2 + step * (j + 0.5)

    if (j === count >> 1) {
      k.box(1.15, 2.4, 0.1, x, 0.1, 0.03, colour, AGAINST)
      k.panel(0.8, 1.5, x, 0.75, 0.1, GLASS, { shine: 0.85, glow: '#ffd99a' })
    } else pane(k, x, 0.75, 0.02, step * 0.74, 1.85, { lit: '#ffd99a' })
  }

  const stripes = Math.round(long / 0.6)

  for (let j = 0; j < stripes; j++)
    k.box(long / stripes, 0.07, 1.35, -long / 2 + (long / stripes) * (j + 0.5), 2.75, 0.62, j % 2 ? '#fff6e8' : colour, {
      rx: 0.32,
      without: 'xXz',
    })

  k.box(long * 0.7, 0.42, 0.1, 0, 3.02, 0.06, colour, AGAINST)
  k.lamp(0, 2.4, 8, 0.8)
}

function doorway(k: Kit, long: number, colour: string, lit: () => string | null) {
  k.box(1.5, 2.65, 0.1, 0, 0, 0.04, TRIM, AGAINST)
  k.box(1.15, 2.35, 0.1, 0, 0, 0.08, colour, AGAINST)
  k.ball(0.06, 0.4, 1.1, 0.16, '#e9b44c', { seg: 6, rings: 4, shine: 0.8, fine: true })
  k.box(1.9, 0.14, 0.8, 0, 2.75, 0.4, TRIM, { without: 'z' })
  if (long > 5) for (const s of [-1, 1]) pane(k, s * long * 0.32, 1, 0, 1.2, 1.5, { lit: lit(), shutters: colour })
}

function roof(k: Kit, b: Building, tall: number) {
  const [w, d] = [b.wide, b.deep]

  if (!b.roof) {
    k.box(w + 0.3, 0.5, d + 0.3, 0, tall, 0, TRIM)
    k.panel(w - 0.3, d - 0.3, 0, tall + 0.52 - (d - 0.3) / 2, 0, '#b9b2a6', { rx: -Math.PI / 2 })

    if (b.garden) {
      k.box(w * 0.5, 0.3, d * 0.4, -w * 0.12, tall + 0.5, 0, '#8a6248', { without: 'y' })
      for (let i = 0; i < 9; i++)
        k.ball(0.4, -w * 0.33 + i * w * 0.052, tall + 0.95, ((i % 3) - 1) * d * 0.11, i % 4 ? '#5c9a5b' : '#e2685a', {
          seg: 7,
          rings: 5,
        })

      k.box(2.2, 0.08, 2.2, w * 0.3, tall + 2.6, d * 0.1, '#e9b44c')
      for (const s of [-1, 1])
        for (const t of [-1, 1])
          k.box(0.08, 2.1, 0.08, w * 0.3 + s, tall + 0.5, d * 0.1 + t, '#7a4b35', { without: 'yY' })

      return
    }

    k.box(1.6, 1.1, 1.3, -w * 0.22, tall + 0.5, -d * 0.15, '#cfcac0', { without: 'y' })
    k.post(0.6, 0.6, 1.3, w * 0.22, tall + 0.9, -d * 0.12, '#a9714b', { seg: 10 })
    k.post(0, 0.75, 0.5, w * 0.22, tall + 2.2, -d * 0.12, '#8a5a3c', { seg: 10 })
    for (const s of [-1.6, 1.6]) k.box(1.5, 0.07, 1.1, s, tall + 0.95, d * 0.2, '#2e4a66', { rx: 0.45, shine: 0.8 })

    return
  }

  const [colour, dark] = b.roof
  const [across, along] = [Math.min(w, d), Math.max(w, d)]
  const rise = across * 0.34

  k.place(0, tall, 0, w > d ? Math.PI / 2 : 0, () => {
    const half = (across + 0.9) / 2
    const pitch = Math.atan2(rise, half)

    k.ridge(across + 0.9, rise, along + 0.5, 0, 0.02, 0, colour)
    k.box(across + 0.86, 0.1, along + 0.46, 0, -0.07, 0, dark)
    k.ridge(across - 0.05, rise * 0.93, along + 0.52, 0, 0, 0, b.wall)
    for (const s of [-1, 1])
      for (let i = 1; i < 6; i++)
        k.box(0.09, 0.07, along + 0.5, s * half * (1 - i / 6), (rise * i) / 6 + 0.02, 0, dark, {
          rz: -s * pitch,
          without: 'yzZ',
          fine: true,
        })

    k.box(0.32, 0.2, along + 0.6, 0, rise - 0.06, 0, dark, { without: 'y' })
  })
  k.box(0.7, 1.7, 0.7, w * 0.27, tall + rise * 0.35, -d * 0.12, '#b98d72', { without: 'y' })
  k.box(0.85, 0.15, 0.85, w * 0.27, tall + rise * 0.35 + 1.7, -d * 0.12, TRIM)
}

export function tree(k: Kit, x: number, z: number, size = 1, colour = '#5c9a5b', y = 0) {
  k.place(
    x,
    y,
    z,
    x * 3,
    () => {
      k.post(0.12, 0.17, 1.7, 0, 0, 0, '#7b5a41', { seg: 6, without: 'yY' })
      k.ball(1.05, 0, 2.6, 0, colour, { seg: 10, rings: 7 })
      k.ball(0.8, 0.6, 2.2, 0.3, colour, { seg: 9, rings: 6 })
      k.ball(0.75, -0.55, 2.3, -0.35, colour, { seg: 9, rings: 6 })
      k.ball(0.6, 0.1, 3.35, 0.1, colour, { seg: 8, rings: 5 })
    },
    size,
  )
}

export function streetlamp(k: Kit, x: number, z: number) {
  k.post(0.05, 0.09, 3.9, x, 0, z, IRON, { seg: 6, without: 'yY' })
  k.post(0.05, 0.22, 0.12, x, 4.25, z, IRON, { seg: 8 })
  k.ball(0.2, x, 4.12, z, '#fff6df', { glow: '#ffdf9b', seg: 8, rings: 6 })
  k.lamp(x, z, 9, 1)
}
