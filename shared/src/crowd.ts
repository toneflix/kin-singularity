import type { PlaceId } from './places.ts'
import type { PersonGlance } from './types.ts'

/** Where a handler is looking on the map: a spot on the ground, and how far off they are, in metres. */
export interface Gaze {
  x: number
  z: number
  far: number
  /** Someone to show wherever they are. */
  find: string | null
}

/** Closer than `street`, everyone there is shown. Closer than `neighbourhood`, people who matter are too. */
export const CLOSENESS = { street: 62, neighbourhood: 150 } as const

/** What the map starts with, before anyone has moved it. */
export const WHOLE_CITY: Gaze = { x: 0, z: 0, far: 260, find: null }

/** The people a handler can see on the map from where they're looking. */
export interface CrowdView {
  people: PersonGlance[]
  /** Where people who have only just set off came from, by their id. */
  arriving: Record<string, PlaceId>
  /** How many more are at each place. */
  rest: Partial<Record<PlaceId, number>>
}

/** The most people one question about who they are can name. */
export const WHO_MAX = 60
