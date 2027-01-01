import { HOME_DEPTH, type StreetId } from '@singularity/shared'
import { beach, parasol } from './beach.ts'
import { ROOFS, SHUTTERS, WALLS, building, heightOf, streetlamp, tree, type Building } from './buildings.ts'
import { partOf, rowOn } from './homes.ts'
import { dice, type Kit } from './Kit.ts'
import { WATER, hills } from './shape.ts'

const ACROSS = 48
const DEEP = 36
const BLOCK = { wide: 38, deep: 26 }
const COLUMNS = [-4, -3, -2, -1, 0, 1, 2, 3, 4]
const ROWS = [0, 1, 2, 3, 4, 5]
const CREAM = '#f6efe2'
const PAINT = '#f2ead9'

/** The blocks with a street that people live on, by column and row. */
const LIVED_IN: Record<string, StreetId> = { '1 0': 'harbour_row', '-1 0': 'mill_street', '0 2': 'hill_flats' }

/** How far east and west the roads go before they're out of sight. */
export const FAR = 330

/** Builds all of Saltmere. */
export function saltmere(k: Kit) {
  const r = dice(7)
  const pick = <T>(from: readonly T[]) => from[Math.floor(r() * from.length)]!
  /** Skips choices that used to be made here, so everything after them stays where it is. */
  const skip = (times: number) => {
    for (let i = 0; i < times; i++) r()
  }

  skip(450)
  streets(k)

  for (const j of ROWS)
    for (const i of COLUMNS) {
      const [x, z] = [i * ACROSS, -15 - j * DEEP]

      k.into(`${i} ${j}`)
      k.box(BLOCK.wide, 0.22, BLOCK.deep, x, 0, z, '#ddd2bf', { without: 'y' })

      if (!i && !j) {
        k.place(x, 0, z, 0, () => square(k))
        skip(120)
      } else if ((i === 2 && j === 1) || (i === -3 && j === 2)) k.place(x, 0, z, 0, () => park(k, r))
      else if (i === 3 && !j) k.place(x, 0, z, 0, () => station(k))
      else if (i === -1 && j === 2) k.place(x, 0, z, 0, () => hall(k))
      else block(x, z, i, j)
    }

  function block(x: number, z: number, i: number, j: number) {
    k.box(BLOCK.wide - 9, 0.1, 3.4, x, 0.2, z, '#8fb36f', { without: 'y' })
    for (let t = 0; t < 3; t++) tree(k, x - 10 + t * 10, z, 0.7 + r() * 0.3, pick(['#5c9a5b', '#77a856', '#4f8a62']))

    const offices = j >= 3 && i >= -2 && i <= 1

    for (const s of [1, -1]) {
      const row: Building[] = []
      let at = -BLOCK.wide / 2 + 1.6

      while (at < BLOCK.wide / 2 - 7) {
        const left = BLOCK.wide / 2 - 1.6 - at
        let wide = Math.min(8 + r() * 4.5, left)

        if (left - wide < 7) wide = left

        const roof = pick(ROOFS)
        const modern = offices && r() < 0.75
        const floors = modern ? 6 + Math.floor(r() * 7) : 2 + Math.floor(r() * 3.2) + (j > 1 ? 1 : 0)
        const flat = modern || r() < 0.28

        row.push({
          x: x + at + wide / 2,
          z: z + s * (BLOCK.deep / 2 - 5.9),
          north: s < 0,
          wide: wide - 0.25,
          deep: 8.4,
          floors,
          seed: Math.floor(r() * 1e6),
          wall: modern ? pick(['#dfe5e2', '#c9d8d8', '#e8d9c4', '#b5cbd0']) : pick(WALLS),
          roof: flat ? undefined : roof,
          garden: flat && !modern && r() < 0.6,
          modern,
          shutters: pick(SHUTTERS),
          shop: !modern && s > 0 && r() < 0.55 ? pick(['#c94f43', '#2f7f79', '#3d5a80', '#d99a2b', '#7a5a86']) : null,
          beside: [0, 0],
        })
        at += wide
      }

      const street = s > 0 ? LIVED_IN[`${i} ${j}`] : undefined

      if (street) lived(street, z)
      else raise(row, s)
    }

    for (const a of [-1, 1]) {
      if (j < 4) tree(k, x + a * (BLOCK.wide / 2 - 4), z + BLOCK.deep / 2 - 0.9, 0.55, '#6aa25c')

      streetlamp(k, x + a * (BLOCK.wide / 2 - 10), z + BLOCK.deep / 2 - 0.5)
      if (j) streetlamp(k, x + a * (BLOCK.wide / 2 - 10), z - BLOCK.deep / 2 + 0.5)
    }
    skip(6 * (j < 3 ? 6 : 2))

    function lived(street: StreetId, z: number) {
      const front = z + BLOCK.deep / 2 - 1.7 - HOME_DEPTH / 2
      const row = rowOn(street).map((f) => ({ ...f, z: front, deep: HOME_DEPTH, north: false, modern: false, beside: [0, 0] as [number, number] }))

      raise(row, 1)
    }

    function raise(row: (Building & { home?: string })[], s: number) {
      for (const [n, b] of row.entries()) {
        const beside = [row[n - s], row[n + s]].map((o) => (o ? heightOf(o) : 0)) as [number, number]

        k.into(b.home ? partOf(b.home) : `${i} ${j}`)
        building(k, { ...b, beside })
      }
      k.into(`${i} ${j}`)
    }
  }

  skip(400)
  quay(k)
  piers(k, r, pick)
  port(k, r, pick)
  k.into('beach')
  beach(k)
  country(k)
}

/** Roads, their markings, and the ground everything stands on. */
function streets(k: Kit) {
  k.into('ground')
  k.cloth(84, 42, (i, j) => [-FAR + (i * FAR) / 42, 0.06, -233.1 + j * 5.84, '#82858d'])
  for (const i of COLUMNS.slice(0, -1))
    for (let z = 8; z > -215; z -= 4)
      if (((z % 36) + 36) % 36 > 6) flat(k, 0.22, 1.8, i * ACROSS + ACROSS / 2, 0.075, z, PAINT)

  for (const j of ROWS)
    for (let x = -FAR; x < FAR; x += 4) flat(k, 1.8, 0.22, x, 0.075, -j * DEEP + 2, PAINT)

  // Fields between the roads on the way out of the city
  for (const s of [-1, 1])
    for (const j of ROWS) {
      const [x, z] = [s * (FAR + 211) * 0.5, -15 - j * DEEP]

      k.into(`out ${s} ${j}`)
      k.box(FAR - 211, 0.2, 29, x, 0, z, j % 2 ? '#93bb72' : '#8ab06a', { without: 'y' })

      const r = dice(s * 50 + j)

      for (let t = 0; t < 9; t++)
        tree(k, x + (r() - 0.5) * 105, z + (r() - 0.5) * 22, 0.9 + r() * 0.7, r() < 0.5 ? '#5c9a5b' : '#77a856')
    }
}

const flat = (k: Kit, w: number, d: number, x: number, y: number, z: number, colour: string) =>
  k.panel(w, d, x, y - d / 2, z, colour, { rx: -Math.PI / 2, fine: colour !== PAINT })

/** The promenade along the water. */
function quay(k: Kit) {
  k.into('quay')
  k.box(FAR * 2, 3.4, 6, 0, -3.2, 15.2, '#c3b6a0', { without: 'y' })
  for (const z of [13.6, 15.2, 16.8]) flat(k, FAR * 2, 0.06, 0, 0.205, z, '#a79a86')
  for (let i = -30; i < 90; i++) flat(k, 0.06, 6, -206 + i * 4, 0.205, 15.2, '#a79a86')

  k.box(FAR * 2, 0.14, 0.5, 0, 0.2, 17.95, '#d3c7b1', { without: 'y' })
  for (let i = 0; i < 60; i++) k.post(0.16, 0.22, 0.6, -206 + i * 7, 0.3, 17.9, '#5b4a3e', { seg: 7 })
  for (let i = -18; i < 19; i++) streetlamp(k, i * 11 + 5, 13.6)
  for (let i = -16; i < 17; i++) tree(k, i * 12, 11.5, 0.62, '#6aa25c')

  for (const [x, colour] of [
    [-46, '#c94f43'],
    [-18, '#d99a2b'],
    [14, '#2f7f79'],
    [42, '#3d5a80'],
  ] as const)
    k.place(x, 0.1, 12.9, 0, () => {
      parasol(k, 1.7, 2.3, colour)
      k.post(0.5, 0.5, 0.08, 0, 0.8, 0, CREAM, { seg: 12 })
      for (const s of [-1, 1]) k.box(0.4, 0.45, 0.4, s, 0.1, 0, '#a57e5c')
    })

  // The tram's rails, and where it stops
  for (const side of [-0.72, 0.72]) k.box(FAR * 2, 0.03, 0.09, 0, 0.055, 6.3 + side, '#5d5f66', { shine: 0.6, without: 'yxX' })

  k.place(-32, 0.1, 0.9, 0, () => {
    for (const s of [-2.2, 2.2]) k.box(0.12, 2.5, 0.12, s, 0, -0.5, '#2f7f79')

    k.box(5.4, 0.14, 1.9, 0, 2.5, 0, '#2f7f79')
    k.box(4.4, 1.6, 0.05, 0, 0.6, -0.5, '#a9cfd3', { shine: 0.8 })
    k.box(3.4, 0.1, 0.5, 0, 0.5, -0.1, '#a57e5c')
    k.lamp(0, 0.8, 7, 0.8)
  })
}

type Pick = <T>(from: readonly T[]) => T

function piers(k: Kit, r: () => number, pick: Pick) {
  for (const [x, z] of [
    [-62, 30],
    [-20, 30],
    [26, 30],
    [70, 30],
  ] as const) {
    k.into(`pier ${x}`)
    k.box(2.6, 0.35, 26, x, -0.9, z, '#a57e5c')
    for (let i = 0; i < 37; i++) flat(k, 2.6, 0.05, x, -0.54, z - 12.6 + i * 0.7, '#8a6548')
    for (let t = 0; t < 6; t++)
      for (const s of [-1, 1]) k.post(0.14, 0.14, 2.2, x + s * 1.2, -2.4, z - 11 + t * 4.6, '#6f5642', { seg: 7 })

    for (let t = 0; t < 3; t++)
      for (const s of [-1, 1]) {
        if (r() >= 0.85) continue

        const size = 0.85 + r() * 0.35
        const colour = pick(['#d9573f', CREAM, '#3d5a80', '#2f7f79', '#f0b93f'])
        const sail = r() < 0.55 ? pick(['#e58f6c', '#f2dfb9', '#9cc0b0']) : null
        const [bx, bz] = [x + s * 6, z - 6 + t * 8]

        if (bx < 28 || bx > 68 || (bx === 32 && bz > 36)) boat(k, bx, bz, size, colour, s > 0 ? 0 : Math.PI, sail)
      }
  }
}

function boat(k: Kit, x: number, z: number, size: number, colour: string, turn: number, sail: string | null) {
  k.place(
    x,
    WATER,
    z,
    turn,
    () => {
      k.ball(1, 0, 0.75, 0, colour, { sx: 4.2, sy: 0.95, sz: 1.35, from: Math.PI / 2, reach: Math.PI / 2, seg: 24, shine: 0.5 })
      k.post(1, 1, 0.12, 0, 0.68, 0, CREAM, { sx: 4.24, sz: 1.38, seg: 24 })
      k.post(1, 1, 0.12, 0, 0.72, 0, '#c9a27c', { sx: 4.05, sz: 1.24, seg: 24 })

      if (sail) {
        k.post(0.06, 0.08, 8, 0.3, 0.7, 0, '#8a6248', { seg: 6 })
        k.box(3.2, 0.1, 0.1, 1.9, 1.55, 0, '#8a6248')
        k.sheet([0.45, 1.7, 0, 3.55, 1.7, 0, 0.45, 8.3, 0], '#fff6e8')
        k.sheet([0.15, 1.5, 0, 0.15, 6.9, 0, -2.45, 1.5, 0], sail)
      } else {
        k.box(1.8, 1.2, 1.4, -0.6, 0.8, 0, CREAM)
        k.box(1.85, 0.5, 1.44, -0.6, 1.25, 0, '#5d8797', { shine: 0.8, glow: '#ffe0a0' })
        k.box(2.1, 0.12, 1.7, -0.6, 2, 0, colour, { shine: 0.5 })
      }
    },
    size,
  )
}

/** Where cargo is loaded, with the lighthouse at the other end of the bay. */
function port(k: Kit, r: () => number, pick: Pick) {
  k.into('port')
  k.box(64, 2.2, 34, -140, -2.2, 32, '#b8ab98', { without: 'y' })
  for (let a = 0; a < 9; a++)
    for (let b = 0; b < 4; b++)
      for (let c = 0; c < 1 + r() * 3; c++)
        k.box(6, 2.4, 2.4, -166 + a * 6.6, c * 2.45, 22 + b * 3.1, pick(['#d9573f', '#2f7f79', '#e9b44c', '#3d5a80', '#c9c2b6']))

  for (const x of [-155, -128])
    k.place(x, 0, 40, 0, () => {
      for (const a of [-3, 3]) for (const b of [-3, 3]) k.box(0.6, 17, 0.6, a, 0, b, '#e07a3f')

      k.box(7, 1, 7, 0, 16.5, 0, '#e07a3f')
      k.box(1.4, 1.2, 34, 0, 17.5, 10, '#e07a3f')
      k.box(0.12, 9, 0.12, 0, 8.5, 20, '#3c4a4c')
      k.box(2.4, 2.4, 6, 0, 6.2, 20, '#2f7f79')
    })

  k.into('lighthouse')
  k.place(122, 0, 62, 0, () => {
    k.ball(12, 0, -3.5, 0, '#9b9183', { sy: 0.4, seg: 18, rings: 10 })
    k.post(1.9, 2.9, 15, 0, 1, 0, CREAM, { seg: 20 })
    k.post(2.35, 2.6, 3, 0, 5, 0, '#d9573f', { seg: 20 })
    k.post(2.0, 2.2, 3, 0, 11, 0, '#d9573f', { seg: 20 })
    k.post(2.6, 2.6, 0.3, 0, 16, 0, '#3c4a4c', { seg: 20 })
    k.post(1.3, 1.3, 2, 0, 16.3, 0, '#ffe9ab', { glow: '#ffe9ab', seg: 12 })
    k.post(0, 1.8, 1.4, 0, 18.3, 0, '#d9573f', { seg: 16 })
  })
  k.box(5, 1.8, 46, 122, -2, 40, '#b8ab98')
}

/** Hills and woods all round, so there's something to see wherever you look. */
function country(k: Kit) {
  const r = dice(23)
  const greens = ['#8ab873', '#7fa873', '#94bf7a', '#6f9c72']
  const edge = (x: number) => 11 - Math.max(0, Math.abs(x) - FAR) * 0.12 + 9 * Math.sin(x * 0.012) * (Math.abs(x) > FAR ? 1 : 0)

  for (const [name, from, to, back, front] of [
    ['west', -900, -FAR, -700, null],
    ['east', FAR, 900, -700, null],
    ['behind', -FAR, FAR, -700, -232.5],
  ] as const) {
    k.into(`hills ${name}`)
    k.cloth(
      38,
      36,
      (i, j) => {
        const x = from + ((to - from) * i) / 38
        const near = front ?? edge(x)
        const z = back + (near - back) * (1 - (1 - j / 36) ** 1.5)

        return [x, j === 36 && front === null ? WATER - 1 : hills(x, z), z, greens[Math.floor(r() * 2.6)]!]
      },
    )

    for (let n = 0; n < 130; n++) {
      const x = from + r() * (to - from)
      const z = (front ?? edge(x) - 12) - r() ** 1.5 * 300

      tree(k, x, z, 1.1 + r() * 1.3, greens[3 - Math.floor(r() * 2)]!, hills(x, z) - 0.2)
    }
  }
}

function square(k: Kit) {
  k.box(38, 0.06, 26, 0, 0.2, 0, '#e9d6b4', { without: 'y' })
  for (let i = 0; i < 9; i++) flat(k, 0.12, 26, -16 + i * 4, 0.265, 0, '#d3bd97')

  k.post(3.4, 3.6, 0.7, 0, 0.2, 2, '#c9b59a', { seg: 28 })
  k.post(3, 3, 0.1, 0, 0.82, 2, '#5fb0bb', { shine: 0.9, seg: 28 })
  k.post(0.35, 0.6, 2.2, 0, 0.6, 2, '#c9b59a')
  k.post(1.2, 0.4, 0.4, 0, 2.6, 2, '#c9b59a', { seg: 16 })

  for (const [i, colour] of ['#c94f43', '#d99a2b', '#2f7f79', '#3d5a80', '#c94f43', '#7a5a86'].entries())
    k.place(i < 3 ? -14.5 + i * 4.6 : 5.5 + (i - 3) * 4.6, 0.2, i % 2 ? -5 : 7.5, 0, () => stall(k, colour))

  for (const [x, z] of [
    [-17, -11],
    [17, -11],
    [-17, 11],
    [17, 11],
  ] as const)
    tree(k, x, z, 0.9, '#6aa25c')
}

function stall(k: Kit, colour: string) {
  for (const a of [-1.5, 1.5]) for (const b of [-1, 1]) k.box(0.1, 2.3, 0.1, a, 0, b, '#7a4b35')
  for (let s = 0; s < 6; s++) k.box(0.62, 0.08, 2.9, -1.55 + s * 0.62, 2.35, 0, s % 2 ? '#fff6e8' : colour, { rx: 0.16 })

  k.box(3, 0.9, 1.1, 0, 0, 0.4, '#b98d62')
  for (let s = 0; s < 8; s++)
    k.ball(0.2, -1.2 + s * 0.35, 1, 0.4 + (s % 2) * 0.3, ['#e2685a', '#f1b93c', '#6aa25c'][s % 3]!, { seg: 7, rings: 5 })

  k.lamp(0, 0.6, 6, 1.1)
}

function park(k: Kit, r: () => number) {
  k.box(36, 0.1, 24, 0, 0.2, 0, '#93bb72', { without: 'y' })
  k.post(6, 6, 0.06, 5, 0.3, -1, '#5fb0bb', { shine: 0.9, seg: 28 })
  flat(k, 36, 1.8, 0, 0.345, 7, '#e9d6b4')
  for (let i = 0; i < 16; i++) {
    const [x, z] = [-16 + r() * 32, -11 + r() * 22]

    if (Math.hypot(x - 5, z + 1) > 7 && Math.abs(z - 7) > 1.6) {
      const size = 0.7 + r() * 0.6

      tree(k, x, z, size, ['#5c9a5b', '#77a856', '#4f8a62', '#d99a4b'][Math.floor(r() * 4)]!)
    }
  }
}

function station(k: Kit) {
  const window = { shine: 0.8, glow: '#ffd99a' }

  k.solid(-2, 5, 30, 8, 8)
  k.box(38, 1, 10, 0, 0.2, -7, '#cbbfae')
  k.box(30, 7, 8, -2, 0, 5, '#e9d3a8')
  for (const turn of [0, Math.PI])
    k.place(-2, 0, 5, turn, () => {
      for (let i = 0; i < 7; i++) {
        k.panel(2.3, 4.2, -12 + i * 4, 0.9, 4.06, '#5d8797', window)
        k.post(1.15, 1.15, 0.1, -12 + i * 4, 5.05, 4.02, '#5d8797', { ...window, rx: Math.PI / 2, seg: 18 })
      }
    })

  k.ridge(9.6, 3, 31, -2, 7, 5, '#5f7681', { ry: Math.PI / 2 })
  k.box(4.2, 15, 4.2, 13, 0, 5, '#e58f6c')
  k.post(0, 3.3, 4, 13, 15, 5, '#5f7681', { seg: 4, ry: Math.PI / 4 })
  for (let s = 0; s < 4; s++)
    k.place(13, 12.6, 5, (s * Math.PI) / 2, () => {
      k.post(1.4, 1.4, 0.12, 0, -0.06, 2.12, '#fff6e8', { rx: Math.PI / 2, seg: 24, glow: '#fff0cf' })
      k.box(0.12, 0.95, 0.04, 0, 0, 2.2, '#3a2a24')
      k.box(0.7, 0.12, 0.04, 0.3, -0.06, 2.2, '#3a2a24')
    })

  k.box(80, 0.3, 3.2, 18, 0.1, -11.6, '#7d6a58')
  for (let i = 0; i < 4; i++) {
    k.box(11, 2.9, 2.5, -8 + i * 11.4, 0.9, -11.4, i % 4 === 3 ? '#e9b44c' : '#c94f43', { shine: 0.5 })
    k.box(9.6, 1, 2.56, -8 + i * 11.4, 2.2, -11.4, '#37505e', { shine: 0.8, glow: '#ffe0a0' })
  }
  for (let i = 0; i < 8; i++) k.box(0.25, 4, 0.25, -15 + i * 4.3, 1.2, -5, '#3c4a4c')

  k.box(36, 0.3, 7, 0, 5.1, -6.5, '#2f7f79')
}

function hall(k: Kit) {
  const stone = '#f2dfb9'

  k.solid(0, -2, 26, 16, 10)
  k.box(37, 0.06, 25, 0, 0.2, 0, '#e2cfae', { without: 'y' })
  k.box(26, 9, 13, 0, 0.2, -3, stone)
  k.box(27, 0.6, 14, 0, 9.2, -3, CREAM)
  for (let i = 0; i < 8; i++) k.post(0.55, 0.6, 7.6, -9.8 + i * 2.8, 1, 5.2, CREAM, { seg: 14 })

  k.box(24, 1, 3.6, 0, 0.2, 5, '#e4d8c4')
  for (let s = 0; s < 3; s++) k.box(24, 0.7 - s * 0.24, 0.5, 0, 0.2, 7 + s * 0.5, '#e4d8c4')

  k.box(24, 1, 3.4, 0, 8.4, 4.9, CREAM)
  k.ridge(24, 3.4, 3.4, 0, 9.4, 4.9, CREAM)
  k.box(6, 6, 6, 0, 9.5, -3, stone)
  k.ball(4, 0, 15.5, -3, '#2f7f79', { reach: Math.PI / 2, sy: 1.1, seg: 24, rings: 8, shine: 0.3 })
  k.post(0.6, 0.8, 2.2, 0, 19.6, -3, CREAM)
  k.post(0, 0.7, 1.4, 0, 21.8, -3, '#e9b44c', { shine: 0.7 })

  for (const [turn, count, z] of [
    [0, 9, 3.52],
    [Math.PI, 9, 9.52],
  ] as const)
    k.place(0, 0, 0, turn, () => {
      for (let i = 0; i < count; i++)
        for (let j = 0; j < 2; j++)
          k.panel(1.3, 2.2, -11.2 + i * 2.8, 1.6 + j * 3.7, z, '#5d8797', { shine: 0.8, glow: (i + j) % 3 ? '#ffd99a' : undefined })
    })

  for (const s of [-1, 1])
    k.place(s * 13.02, 0, -3, (s * Math.PI) / 2, () => {
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 2; j++)
          k.panel(1.3, 2.2, -4.2 + i * 2.8, 1.6 + j * 3.7, 0, '#5d8797', { shine: 0.8, glow: (i + j) % 2 ? '#ffd99a' : undefined })
    })

  k.lamp(0, 7, 14, 1)
}
