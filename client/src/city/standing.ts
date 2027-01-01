import { DOORS, type PlaceId, type Point } from '@singularity/shared'

interface Spot extends Point {
  /** What they're looking at. */
  to: Point
}

/** Around something, with every other person looking away from it. */
const ring = (x: number, z: number, wide: number, count: number, from = 0): Spot[] =>
  Array.from({ length: count }, (_, i) => {
    const a = from + (i * 2.4 * Math.PI) / 2

    const away = i % 2 ? 0 : 2

    return { x: x + Math.cos(a) * wide, z: z + Math.sin(a) * wide, to: { x: x + Math.cos(a + 0.3) * wide * away, z: z + Math.sin(a + 0.3) * wide * away } }
  })

const along = (x: number, z: number, count: number): Spot[] =>
  Array.from({ length: count }, (_, i) => ({
    x: x + (i % 2 ? 0.7 : -0.7),
    z: z + Math.floor(i / 2) * 2.2 + (i % 2) * 0.6,
    to: { x: x + (i % 2 ? -3 : 3), z: z + Math.floor(i / 2) * 2.2 + 1.5 },
  }))

/** Where people stand when they're out somewhere. */
const SPOTS: Partial<Record<PlaceId, Spot[]>> = {
  square: ring(0, -13, 4.9, 12, 0.5),
  bakery: Array.from({ length: 8 }, (_, i) => ({
    x: -14.2 + (i % 4) * 1.5,
    z: -5.1 + Math.floor(i / 4) * 1.4,
    to: { x: -14.5 + (i % 4) * 1.3, z: -8 },
  })),
  docks: along(-20, 27, 12),
  pier: along(26, 28, 12),
  boatyard: along(70, 27, 12),
  station: Array.from({ length: 6 }, (_, i) => ({ x: -34 + i * 0.85, z: 1.1 + (i % 2) * 0.5, to: { x: -34 + i, z: 8 } })),
  beach: [
    [47, 22.6],
    [51, 25.6],
    [46.6, 26.4],
    [50.8, 31],
    [55.8, 35.2],
    [39.4, 25.4],
    [41.8, 30.2],
    [62.6, 31],
    [52.4, 36.4],
    [39, 37.4],
  ].map(([x, z], i) => ({ x: x!, z: z!, to: i < 3 ? { x: 49, z: 24.2 } : i < 5 ? { x: 53.4, z: 33.2 } : { x: x! + 1, z: 60 } })),
}

/** A spot for someone at a place, or nothing when they'd be indoors or out at sea. */
export function standingAt(place: PlaceId, n: number): Spot | null {
  const spots = SPOTS[place]

  if (!spots) return null

  const { x, z, to } = spots[n % spots.length]!
  const round = Math.floor(n / spots.length)

  return { x: x + round * 0.8, z: z + round * 0.5, to }
}

/** Where a place's name goes: over its door, far enough in to be above its own roof. */
export const pinOf = (place: PlaceId): Point => {
  const { x, z } = DOORS[place]

  return standingAt(place, 0) || place === 'sea' ? { x, z } : { x, z: z - 4.5 }
}
