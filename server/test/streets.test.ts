import {
  CITY_HEIGHT,
  CITY_WIDTH,
  DOORS,
  PLACES,
  Streets,
  TRACK,
  Walk,
  gap,
  inLane,
  pictured,
  tramAt,
  type PlaceId,
} from '@singularity/shared'
import { describe, expect, it } from 'vitest'

const ids = Object.keys(PLACES) as PlaceId[]
const onLand = ids.filter((id) => id !== 'sea')

/** The walls of every block but the square, which is open. */
const walls = [0, 1, 2, 3].flatMap((j) =>
  [-3, -2, -1, 0, 1, 2]
    .filter((i) => i || j)
    .map((i) => ({ west: i * 48 - 17.3, east: i * 48 + 17.3, back: -27.1 - j * 36, front: -3 - j * 36 })),
)

describe('streets', () => {
  const streets = new Streets()

  it('puts every door on the picture', () => {
    for (const id of ids) {
      const at = pictured(DOORS[id])

      expect(at.x, id).toBeGreaterThan(0)
      expect(at.x, id).toBeLessThan(CITY_WIDTH)
      expect(at.y, id).toBeGreaterThan(0)
      expect(at.y, id).toBeLessThan(CITY_HEIGHT)
    }
  })

  it('leads on foot from everywhere to everywhere, without going through walls', () => {
    for (const a of onLand)
      for (const b of onLand) {
        if (a === b) continue

        const walk = new Walk(streets.between(DOORS[a], DOORS[b], 'foot'))

        expect(gap(walk.at(0), DOORS[a]), `${a} to ${b}`).toBeLessThan(0.1)
        expect(gap(walk.at(walk.length), DOORS[b]), `${a} to ${b}`).toBeLessThan(0.1)
        expect(walk.length).toBeLessThan(gap(DOORS[a], DOORS[b]) * 2 + 40)

        for (let m = 0; m < walk.length; m += 0.5) {
          const { x, z } = walk.at(m)

          expect(walls.some((w) => x > w.west && x < w.east && z > w.back && z < w.front)).toBe(false)
        }
      }
  })

  it('leads by road and by water', () => {
    expect(new Walk(streets.between(DOORS.showroom, DOORS.chapel, 'road')).length).toBeGreaterThan(150)
    expect(new Walk(streets.between(DOORS.docks, DOORS.sea, 'water')).length).toBeGreaterThan(20)
  })

  it('only lets traffic come and go beyond the edge of the map', () => {
    for (let i = 0; i < 200; i++) {
      const way = streets.drive()

      for (const end of [way[0]!, way.at(-1)!]) {
        const { x } = pictured(end)

        expect(x < -60 || x > CITY_WIDTH + 60).toBe(true)
      }
    }
  })

  it('sends passers-by from one building to another', () => {
    for (let i = 0; i < 100; i++) {
      const way = streets.outing()

      for (const end of [way[0]!, way.at(-1)!])
        expect(walls.some((w) => end.x > w.west && end.x < w.east && Math.abs(end.z - w.front) < 0.5)).toBe(true)
    }
  })

  it('keeps to the right', () => {
    const [east] = inLane([
      { x: 0, z: 2 },
      { x: 10, z: 2 },
    ])
    const [west] = inLane([
      { x: 10, z: 2 },
      { x: 0, z: 2 },
    ])

    expect(east!.z).toBeGreaterThan(2)
    expect(west!.z).toBeLessThan(2)
  })

  it('runs the tram from end to end without jumping, and waits at the stop', () => {
    const spots = Array.from({ length: 3000 }, (_, i) => tramAt(i / 10))
    const jumps = spots.slice(1).map((x, i) => Math.abs(x - spots[i]!))

    expect(Math.min(...spots)).toBe(TRACK.from)
    expect(Math.max(...spots)).toBe(TRACK.to)
    expect(Math.max(...jumps)).toBeLessThan(1)
    expect(spots.filter((x) => x === TRACK.stop).length).toBeGreaterThan(100)
  })
})
