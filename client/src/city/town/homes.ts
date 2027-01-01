import { BUILDINGS, type Building, type StreetId } from '@singularity/shared'
import { ROOFS, WALLS, type Building as Shell } from './buildings.ts'

interface Front extends Omit<Shell, 'z' | 'deep' | 'north' | 'beside' | 'modern'> {
  /** The building people live in, or nothing when it's only for show. */
  home?: string
}

/** How each building people live in looks from the street. */
const LOOKS: Record<string, Pick<Front, 'wall' | 'roof' | 'garden' | 'shutters'>> = {
  'harbour_row 0': { wall: WALLS[4], roof: ROOFS[2], garden: false, shutters: '#3d5a80' },
  'harbour_row 1': { wall: WALLS[0], roof: ROOFS[0], garden: false, shutters: '#2f7f79' },
  'harbour_row 2': { wall: WALLS[3], garden: true, shutters: '#8c3f3a' },
  'mill_street 0': { wall: WALLS[8], roof: ROOFS[1], garden: false, shutters: '#5b7553' },
  'mill_street 1': { wall: WALLS[2], garden: false, shutters: '#2f7f79' },
  'mill_street 2': { wall: WALLS[1], roof: ROOFS[0], garden: false, shutters: '#3d5a80' },
  'hill_flats 0': { wall: WALLS[6], roof: ROOFS[2], garden: false, shutters: '#2f7f79' },
  'hill_flats 1': { wall: WALLS[5], garden: true, shutters: '#6a4a68' },
  'hill_flats 2': { wall: WALLS[7], garden: false, shutters: '#3d5a80' },
}

/** Whatever else stands in the same rows. */
const OTHERS: Partial<Record<StreetId, Front[]>> = {
  harbour_row: [
    { x: 34.7, wide: 8.15, floors: 2, seed: 41, shop: '#3d5a80', wall: WALLS[7], roof: ROOFS[1], garden: false, shutters: '#3d5a80' },
  ],
  hill_flats: [
    { x: 15, wide: 4.75, floors: 3, seed: 43, shop: '#d99a2b', wall: WALLS[1], garden: false, shutters: '#5b7553' },
  ],
}

/** Sides touch without going through each other. */
const GAP = 0.05

const frontOf = ({ id, x, wide, floors }: Building, i: number): Front => ({
  home: id,
  x,
  wide: wide - GAP,
  floors: floors.length,
  seed: 700 + i * 13,
  shop: null,
  ...LOOKS[id]!,
})

/** The row of buildings on a street people live on, from west to east. */
export const rowOn = (street: StreetId): Front[] =>
  [...BUILDINGS.filter((b) => b.street === street).map(frontOf), ...(OTHERS[street] ?? [])].sort((a, b) => a.x - b.x)

/** What a building looks like from outside, and how many floors the ones on its left and right have. */
export function outsideOf({ id, street }: Building) {
  const row = rowOn(street)
  const at = row.findIndex((f) => f.home === id)

  return { front: row[at]!, beside: [row[at - 1]?.floors ?? 0, row[at + 1]?.floors ?? 0] as [number, number] }
}

/** The part of the city a building people live in is, so it can be opened up. */
export const partOf = (building: string) => `home ${building}`
