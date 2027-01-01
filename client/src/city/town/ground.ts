import type { Lamp, Solid } from './Kit.ts'

/** The part of the ground that's drawn into one picture, in metres, and how many dots a metre takes. */
export const GROUND = { west: -240, north: -240, wide: 480, deep: 288, dots: 2 }

export interface Ground {
  width: number
  height: number
  /** Four numbers a dot: how much sky it sees, how much lamplight reaches it, and how tall the building on it is. */
  dots: Uint8Array
}

/** Works out how dark it is between buildings, and where the lamps shine at night. */
export function ground(solids: readonly Solid[], lamps: readonly Lamp[]): Ground {
  const [width, height] = [GROUND.wide * GROUND.dots, GROUND.deep * GROUND.dots]
  const tall = new Float32Array(width * height)
  const light = new Float32Array(width * height)
  const dots = new Uint8Array(width * height * 4)
  const column = (x: number) => Math.round((x - GROUND.west) * GROUND.dots)
  const row = (z: number) => Math.round((z - GROUND.north) * GROUND.dots)

  for (const s of solids)
    for (let j = Math.max(0, row(s.z - s.deep / 2)); j < Math.min(height, row(s.z + s.deep / 2)); j++)
      for (let i = Math.max(0, column(s.x - s.wide / 2)); i < Math.min(width, column(s.x + s.wide / 2)); i++)
        tall[j * width + i] = Math.max(tall[j * width + i]!, s.tall)

  for (const { x, z, reach, strength } of lamps)
    for (let j = Math.max(0, row(z - reach)); j < Math.min(height, row(z + reach)); j++)
      for (let i = Math.max(0, column(x - reach)); i < Math.min(width, column(x + reach)); i++) {
        const far = Math.hypot(i - column(x), j - row(z)) / GROUND.dots / reach

        if (far < 1) light[j * width + i]! += strength * (1 - far * far) ** 2
      }

  const looks = Array.from({ length: 10 }, (_, n) => (n / 10) * 2 * Math.PI).map((a) =>
    [1.2, 3, 6, 11].map((far) => ({
      i: Math.round(Math.cos(a) * far * GROUND.dots),
      j: Math.round(Math.sin(a) * far * GROUND.dots),
      far,
    })),
  )

  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const here = tall[j * width + i]!
      let open = 0

      for (const look of looks) {
        let steepest = 0

        for (const { i: di, j: dj, far } of look) {
          const [x, y] = [i + di, j + dj]

          if (x >= 0 && y >= 0 && x < width && y < height)
            steepest = Math.max(steepest, (tall[y * width + x]! - here) / far)
        }
        open += 1 / Math.sqrt(1 + steepest * steepest)
      }

      const at = (j * width + i) * 4

      dots[at] = Math.round((open / looks.length) * 255)
      dots[at + 1] = Math.min(255, Math.round(light[j * width + i]! * 150))
      dots[at + 2] = Math.min(255, Math.round(here * 4))
      dots[at + 3] = 255
    }

  return { width, height, dots }
}

/** How tall the building at a spot is, or 0 in the open. */
export function tallAt({ dots, width, height }: Ground, x: number, z: number) {
  const i = Math.round((x - GROUND.west) * GROUND.dots)
  const j = Math.round((z - GROUND.north) * GROUND.dots)

  return i < 0 || j < 0 || i >= width || j >= height ? 0 : dots[(j * width + i) * 4 + 2]! / 4
}
