/** Where the sand starts and ends along the quay, and how far up the quay wall it reaches. */
export const SAND = { west: 29.5, east: 66.5, top: 18.15 }

/** How high the water is. */
export const WATER = -2.2

/** How far out the sand reaches at each point along the quay. */
export function shore(x: number) {
  const along = Math.min(1, Math.max(0, (x - SAND.west) / (SAND.east - SAND.west)))

  return SAND.top + 22.5 * Math.sin(Math.PI * along) ** 0.55 + 0.7 * Math.sin(x * 0.4) + 0.25 * Math.sin(x * 1.1 + 1)
}

/** How high the sand is. */
export function sand(x: number, z: number) {
  const out = (z - SAND.top) / (shore(x) - SAND.top)

  return -0.55 - 1.66 * Math.min(1.25, Math.max(0, out)) ** 1.5 + 0.05 * Math.sin(x * 2.1 + z) * Math.cos(z * 1.7)
}

const PIERS = [-62, -20, 26, 70]

/** The steps down to the beach. */
const STEPS = [36, 57]

/** How high the ground is where people, cars and boats can go. */
export function footing(x: number, z: number) {
  if (z > 17.9) {
    if (PIERS.some((p) => Math.abs(x - p) < 2.2)) return z < 43.5 ? 0.2 + Math.max(-0.75, (17.9 - z) * 0.5) : WATER
    if (STEPS.some((s) => Math.abs(x - s) < 2)) return Math.max(sand(x, z), 0.2 - (z - 17.9) * 0.3)

    return x > SAND.west && x < SAND.east && z < shore(x) + 1 ? sand(x, z) : WATER
  }

  if (z > 12.1) return Math.min(0.2, 0.06 + (z - 12.1) * 0.4)

  const [dx, dz] = [
    19 - Math.abs(((((x + 24) % 48) + 48) % 48) - 24),
    13 - Math.abs(((((z + 15 + 18) % 36) + 36) % 36) - 18),
  ]

  return 0.06 + 0.16 * Math.min(1, Math.max(0, Math.min(dx, dz) * 2.5 + 0.5))
}

/** How high the land around the city is. It's flat by the roads and rises to hills behind them. */
export function hills(x: number, z: number) {
  const out = Math.max((Math.abs(x) - 330) / 150, (-235 - z) / 110, 0)
  const rise = Math.min(1, out) ** 1.6
  const bumps =
    Math.sin(x * 0.021 + 1.3) * 11 + Math.sin(z * 0.027 + x * 0.008) * 10 + Math.sin(x * 0.047 - z * 0.03) * 5 + 34
  const coast = Math.min(1, Math.max(0, (8 - z) / 60))

  return -0.12 + rise * bumps * (0.25 + 0.75 * coast)
}
