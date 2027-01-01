import type { Kit } from './Kit.ts'
import { SAND, sand, shore } from './shape.ts'

const WHITE = '#fff6e8'
const WOOD = '#7a4b35'

const mix = (a: string, b: string, t: number) =>
  `#${[1, 3, 5]
    .map((i) => {
      const [from, to] = [parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16)]

      return Math.round(from + (to - from) * Math.min(1, Math.max(0, t)))
        .toString(16)
        .padStart(2, '0')
    })
    .join('')}`

/** The beach below the quay, with everything on it. */
export function beach(k: Kit) {
  const at = (x: number, z: number, turn: number, make: () => void) => k.place(x, sand(x, z), z, turn, make)
  const [from, wide] = [SAND.west - 3, SAND.east - SAND.west + 6]

  k.cloth(74, 24, (i, j) => {
    const x = from + (wide * i) / 74
    const t = j / 24
    const z = SAND.top + (Math.max(0, shore(x) - SAND.top) + 3) * t

    return [x, sand(x, z), z, t > 0.82 ? mix('#d9bd8a', '#b99a68', (t - 0.82) * 6) : mix('#f3dfb2', '#ecd29c', t)]
  })

  for (const x of [36, 57])
    for (let i = 0; i < 4; i++) k.box(3.4, 0.2, 0.7, x, -0.2 - i * 0.12, 18.3 + i * 0.65, '#a57e5c')

  const parasols: [number, number, string][] = [
    [33.5, 25, '#d9573f'],
    [37.2, 29.5, '#3d5a80'],
    [40.6, 35, '#f2b632'],
    [61.5, 27, '#2f7f79'],
    [58.5, 33.5, '#d9573f'],
  ]

  for (const [i, [x, z, colour]] of parasols.entries())
    at(x, z, 0.3 * i, () => {
      parasol(k, 1.75, 2.28, colour)
      k.box(0.85, 0.06, 2, -1.3, 0.05, 0.6, i % 2 ? '#f2b632' : '#e58fae')
      k.box(0.85, 0.065, 0.4, -1.3, 0.055, -0.1, WHITE)
      k.box(0.8, 0.28, 1.5, 1.35, 0.1, 0.5, '#f6efe2')
      k.box(0.8, 0.1, 0.8, 1.35, 0.55, -0.45, '#f6efe2', { rx: 0.7 })
    })

  volleyball(k, at)
  boards(k, at)

  // The lifeguard's chair
  at(44.2, 37.4, 0, () => {
    for (const a of [-0.7, 0.7])
      for (const b of [-0.7, 0.7]) k.box(0.14, 2.3, 0.14, a, 0, b, WHITE)

    k.box(1.9, 0.14, 1.9, 0, 2.3, 0, '#d9573f')
    k.box(1.7, 1.1, 0.12, 0, 2.4, -0.8, '#d9573f')
    k.box(2, 0.1, 2, 0, 4.2, 0, WHITE)
    for (const a of [-0.85, 0.85]) k.box(0.09, 1.8, 0.09, a, 2.4, -0.8, WHITE)

    k.post(0.04, 0.04, 1.3, 0.9, 4.2, 0, WOOD, { seg: 6 })
    k.box(0.8, 0.5, 0.04, 1.3, 5, 0, '#f2b632')
  })

  // A sandcastle
  at(36.6, 35.4, 0, () => {
    for (const [a, b, tall] of [
      [0, 0, 1.1],
      [-0.8, 0.6, 0.7],
      [0.8, 0.6, 0.7],
      [-0.8, -0.6, 0.7],
      [0.8, -0.6, 0.7],
    ] as const) {
      k.post(0.3, 0.38, tall, a, 0, b, '#dcb877', { seg: 10 })
      k.post(0, 0.36, 0.4, a, tall, b, '#d2aa66', { seg: 10 })
    }

    k.box(1.6, 0.5, 1.2, 0, 0, 0, '#dcb877')
    k.post(0.02, 0.02, 0.6, 0, 1.4, 0, WOOD, { seg: 5 })
    k.box(0.34, 0.2, 0.03, 0.18, 1.8, 0, '#d9573f')
    k.post(0.26, 0.2, 0.45, 1.9, 0, 0.5, '#d9573f', { seg: 10 })
  })

  bonfire(k, at)

  // String lights along the quay wall
  for (let i = 0; i < 6; i++) {
    const x = 33 + i * 6

    if (i < 5)
      for (let j = 0; j <= 10; j++) {
        const u = j / 10

        k.ball(0.12, x + u * 6, 3 - 3.2 * u * (1 - u), 18.9, '#ffdf9b', { glow: '#ffdf9b', seg: 6, rings: 4 })
      }

    k.post(0.06, 0.06, 3.6, x, -0.55, 18.9, WOOD, { seg: 6 })
  }
  for (const x of [36, 48, 60]) k.lamp(x, 20.5, 9, 0.8)

  // The swimmers' rope and a paddle board
  for (let i = 2; i < 15; i++) {
    const x = 34 + i * 2

    k.ball(0.26, x, -2.1, shore(x) + 7.4, i % 2 ? '#d9573f' : WHITE, { seg: 8, rings: 6, shine: 0.5 })
  }
  k.ball(1, 56, -2.05, 46.5, '#f2b632', { sx: 1.7, sy: 0.14, sz: 0.45, seg: 12 })
}

/** A striped sunshade standing where it's placed, `up` metres to its rim. */
export function parasol(k: Kit, wide: number, up: number, colour: string) {
  k.post(0.05, 0.05, up + 0.35, 0, 0, 0, WOOD, { seg: 6 })
  for (let s = 0; s < 8; s++) {
    const [a, b] = [(s * Math.PI) / 4, ((s + 1) * Math.PI) / 4]
    const edge = [Math.sin(a) * wide, up, Math.cos(a) * wide, Math.sin(b) * wide, up, Math.cos(b) * wide]
    const [nx, nz] = [Math.sin((a + b) / 2) * 0.4, Math.cos((a + b) / 2) * 0.4]

    k.slope([0, up + wide * 0.4, 0, ...edge], [nx, 0.9, nz], s % 2 ? WHITE : colour)
  }
}

type At = (x: number, z: number, turn: number, make: () => void) => void

function volleyball(k: Kit, at: At) {
  at(49, 24.2, 0.02, () => {
    const level = (x: number, z: number) => sand(49 + x, 24.2 + z) - sand(49, 24.2) + 0.04

    for (const s of [-1, 1]) {
      k.post(0.08, 0.08, 2.9, 0, 0, s * 3.1, WOOD, { seg: 8 })
      k.box(10, 0.05, 0.14, 0, level(0, s * 3.2), s * 3.2, '#3d5a80')
      for (let i = 0; i < 8; i++)
        k.box(0.14, 0.05, 0.84, s * 5, level(s * 5, -2.8 + i * 0.8), -2.8 + i * 0.8, '#3d5a80')
    }

    for (let i = 0; i < 5; i++) k.box(0.05, 0.05, 6.2, 0, 1.7 + i * 0.27, 0, i === 4 ? '#f2b632' : WHITE)
    for (let i = 0; i < 13; i++) k.box(0.05, 1.1, 0.05, 0, 1.7, -3 + i * 0.5, WHITE)

    k.ball(0.3, 1.2, 0.3, 0.4, WHITE, { seg: 10, rings: 7 })
  })
}

/** Where boards are hired. */
function boards(k: Kit, at: At) {
  at(64.1, 21.6, 0, () => {
    k.box(3.4, 2.6, 2.6, 0, 0, 0, '#9cc0b0')
    for (let s = 0; s < 6; s++)
      k.box(0.66, 0.1, 3.9, -1.65 + s * 0.66, 2.7, 0.3, s % 2 ? WHITE : '#d9573f', { rx: 0.14 })

    k.box(2.3, 1, 0.1, 0, 1.1, 1.33, '#4d6f7c', { shine: 0.6, glow: '#ffd99a' })
    k.box(2.6, 0.14, 0.6, 0, 1, 1.5, '#a57e5c')
  })

  for (const [x, colour] of [
    [61.3, '#f2b632'],
    [60.4, '#e58fae'],
    [59.5, '#2f7f79'],
  ] as const)
    at(x, 20.2, 0.2, () => {
      k.ball(1, 0, 1.45, 0, colour, { sx: 0.36, sy: 1.6, sz: 0.09, rx: -0.16, seg: 12, rings: 10, shine: 0.5 })
      k.ball(1, 0, 1.45, 0.05, WHITE, { sx: 0.07, sy: 1.4, sz: 0.07, rx: -0.16 })
    })
}

function bonfire(k: Kit, at: At) {
  at(53.4, 33.2, 0, () => {
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5

      k.ball(0.26, Math.cos(a) * 1.05, 0.08, Math.sin(a) * 1.05, '#8d8b86', { sy: 0.7, seg: 7, rings: 5 })
    }

    for (let i = 0; i < 6; i++)
      k.post(0.07, 0.1, 1.35, Math.cos(i) * 0.28, 0.05, Math.sin(i) * 0.28, WOOD, {
        seg: 6,
        rz: Math.cos(i) * 0.5,
        rx: -Math.sin(i) * 0.5,
        glow: '#8a3510',
      })

    for (const a of [0.5, 2.1, 3.6, 5.2])
      k.place(Math.cos(a) * 2.5, 0.25, Math.sin(a) * 2.5, Math.PI / 2 - a, () =>
        k.post(0.25, 0.25, 1.9, 0, -0.95, 0, '#8d6a4c', { rz: Math.PI / 2, seg: 9 }),
      )

    k.lamp(0, 0, 12, 1.6)
  })
}
