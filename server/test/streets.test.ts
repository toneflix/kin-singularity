import {
  DOORS,
  OUTSKIRTS,
  PLACES,
  Streets,
  TRACK,
  Walk,
  gap,
  inLane,
  tramAt,
  type PlaceId,
  type Point,
} from '@singularity/shared'
import { describe, expect, it } from 'vitest'

const ids = Object.keys(PLACES) as PlaceId[]
const onLand = ids.filter((id) => id !== 'sea')

/** Blocks without ordinary buildings: the square, the railway station, City Hall and the parks. */
const OPEN = ['0,0', '3,0', '-1,2', '2,1', '-3,2']

const walls = [0, 1, 2, 3, 4, 5].flatMap((j) =>
  [-4, -3, -2, -1, 0, 1, 2, 3, 4]
    .filter((i) => !OPEN.includes(`${i},${j}`))
    .map((i) => ({ west: i * 48 - 17.3, east: i * 48 + 17.3, back: -27.1 - j * 36, front: -3 - j * 36 })),
)

describe('streets', () => {
  const streets = new Streets()

  it('puts every door on the front of a building, or out in the open', () => {
    for (const id of ids) {
      const { x, z } = DOORS[id]

      expect(walls.some((w) => x > w.west && x < w.east && z > w.back && z < w.front), id).toBe(false)
    }
  })

  it('leads on foot from everywhere to everywhere, without going through walls', () => {
    for (const a of onLand)
      for (const b of onLand) {
        if (a === b) continue

        const walk = new Walk(streets.between(DOORS[a], DOORS[b]))

        expect(gap(walk.at(0), DOORS[a]), `${a} to ${b}`).toBeLessThan(0.1)
        expect(gap(walk.at(walk.length), DOORS[b]), `${a} to ${b}`).toBeLessThan(0.1)
        expect(walk.length).toBeLessThan(gap(DOORS[a], DOORS[b]) * 2 + 40)

        for (let m = 0; m < walk.length; m += 0.5) {
          const { x, z } = walk.at(m)

          expect(walls.some((w) => x > w.west && x < w.east && z > w.back && z < w.front)).toBe(false)
        }
      }
  })

  it('parks by every door without anyone overlapping', () => {
    for (const parks of ['car', 'bike'] as const) {
      const taken: Point[] = []

      for (const id of onLand) {
        const bay = streets.bay(id, parks, taken)

        expect(Math.abs(bay.x - DOORS[id].x), id).toBeLessThan(26)
        for (const other of taken) expect(gap(bay, other), id).toBeGreaterThan(parks === 'car' ? 8 : 1.5)

        taken.push(bay)
      }
    }
  })

  it('drives between any two kerbs without turning round in the road', () => {
    for (const a of onLand)
      for (const b of onLand)
        for (const way of [1, -1]) {
          const from = { ...streets.bay(a, 'car', []), heading: { x: way, z: 0 } }
          const to = streets.bay(b, 'car', [from])
          const drive = new Walk(streets.ride(from, to))

          expect(gap(drive.at(0), from)).toBeLessThan(0.1)
          expect(gap(drive.at(drive.length), to)).toBeLessThan(0.1)
          expect((drive.at(1).x - from.x) * way, `${a} to ${b}`).toBeGreaterThan(0)

          for (let m = 2; m < drive.length - 2; m++) {
            const [back, here, front] = [drive.at(m - 2), drive.at(m), drive.at(m + 2)]
            const turn = (here.x - back.x) * (front.x - here.x) + (here.z - back.z) * (front.z - here.z)

            expect(turn, `${a} to ${b} at ${m}`).toBeGreaterThan(-0.5)
          }
        }
  })

  it('brings taxis in from beyond the map and sends them back', () => {
    for (const id of onLand) {
      const bay = streets.bay(id, 'car', [])

      for (const end of [streets.arrive(bay)[0]!, streets.leave(bay).at(-1)!])
        expect(Math.abs(end.x)).toBeGreaterThan(OUTSKIRTS - 1)
    }
  })

  it('sails from the piers to the open water and back', () => {
    const [pier, sea] = [streets.bay('docks', 'boat', []), streets.bay('sea', 'boat', [])]

    for (const [from, to] of [
      [pier, sea],
      [sea, pier],
    ] as const)
      for (const { z } of streets.sail(from, to)) expect(z).toBeGreaterThan(44)
  })

  it('only lets traffic come and go beyond the edge of the map', () => {
    for (let i = 0; i < 200; i++) {
      const way = streets.drive()

      for (const end of [way[0]!, way.at(-1)!]) expect(Math.abs(end.x)).toBeGreaterThan(OUTSKIRTS - 1)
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
