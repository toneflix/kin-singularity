import {
  ROOMS,
  SHELLS,
  SQUARE,
  type Building,
  type Point,
  type RoomKind,
  type Turn,
  type Unit,
} from '@singularity/shared'
import { GROUND, STOREY } from '../town/buildings.ts'

/** Homes are a little larger than life, like the people in them. */
export const LARGER_HOME = 1.1

/** How long the side of a floor square is, in metres. */
export const STEP = SQUARE * LARGER_HOME

/** How thick walls are, how tall they are, and how much is left of one that would be in the way. */
export const THICK = 0.12
export const TALL = 2.6
export const STUB = 0.28

/** How much of the doorways and windows is open. */
export const DOOR_TALL = 2.1
export const SILL = 0.85
export const LINTEL = 2.35

/** How high a floor is above the street. */
export const levelOf = (floor: number) => (floor ? GROUND + STOREY * (floor - 1) + 0.12 : 0.36)

export interface Rect {
  x: number
  z: number
  w: number
  d: number
}

/** One of a home's rooms, and where it is on its floor. */
export interface RoomAt extends Rect {
  unit: Unit
  /** Its place in the list of the home's rooms. */
  room: number
  kind: RoomKind
  /** 0 when its far wall is at the back of the building, and 1 when it's on the right. */
  turn: 0 | 1
}

interface Gap {
  at: number
  wide: number
}

export interface Wall {
  /** Which way it runs. */
  along: 'x' | 'z'
  /** How far along the other way it is. */
  at: number
  from: number
  to: number
  doors: Gap[]
  windows: Gap[]
  /** Set for the walls of the building itself: the way out of it. */
  out?: Point
}

/** Everything about a floor that stays the same, measured from its far left corner. */
export interface Plan {
  building: Building
  floor: number
  wide: number
  deep: number
  units: Unit[]
  rooms: RoomAt[]
  walls: Wall[]
  bath: Rect | null
  stairs: Rect
  /** Where people come in from the rest of the building. */
  entry: Point
  /** Where one home ends and the next begins, or null when there's only one. */
  split: number | null
}

const DOOR: Gap['wide'] = 1

const wall = (along: Wall['along'], at: number, from: number, to: number, doors: number[] = []): Wall => ({
  along,
  at,
  from,
  to,
  doors: doors.map((d) => ({ at: d, wide: DOOR })),
  windows: [],
})

/** Puts a room with its far left corner at x and z. A room on its side has that corner on the far right. */
function roomAt(unit: Unit, room: number, x: number, z: number, turn: 0 | 1 = 0): RoomAt {
  const { kind } = ROOMS[unit.model][room]!
  const { w, d } = SHELLS[kind]
  const [long, short] = [w * STEP, d * STEP]

  return { unit, room, kind, x, z, turn, w: turn ? short : long, d: turn ? long : short }
}

/** Where a spot on a room's floor squares is on the whole floor. */
export const spotIn = ({ x, z, w, turn }: RoomAt, sx: number, sy: number): Point =>
  turn ? { x: x + w - sy * STEP, z: z + sx * STEP } : { x: x + sx * STEP, z: z + sy * STEP }

/** Which way something in a room faces, as a step one metre long. */
export function facing({ turn }: Pick<RoomAt, 'turn'>, way: Turn): Point {
  const a = ((way - turn) * Math.PI) / 2

  return { x: Math.round(Math.sin(a)), z: Math.round(Math.cos(a)) }
}

const SHELL = { main: SHELLS.main.w * STEP, deep: SHELLS.main.d * STEP }

type Inner = Pick<Plan, 'rooms' | 'walls' | 'bath' | 'stairs' | 'entry' | 'split'>

/** A floor of a house: one room at the front, with the stairs behind it. */
function ofHouse(unit: Unit, floor: number, W: number, D: number): Inner {
  const { kind } = ROOMS.house[floor]!
  const { w, d, door } = SHELLS[kind]
  const back = D - d * STEP - THICK / 2
  const bath = floor ? { x: 0, z: 0, w: 2.4, d: 2.1 } : null

  return {
    rooms: [roomAt(unit, floor, 0, D - d * STEP)],
    walls: [
      wall('x', back, 0, W, [(door.x + door.w / 2) * STEP]),
      wall('z', w * STEP + THICK / 2, back, D),
      ...(bath ? [wall('z', bath.w + THICK / 2, 0, bath.d), wall('x', bath.d + THICK / 2, 0, bath.w + THICK, [1.2])] : []),
    ],
    bath,
    stairs: { x: W - 1.05, z: 0, w: 1.05, d: 3.1 },
    entry: { x: W - 1.6, z: 3.5 },
    split: null,
  }
}

/** Two studios next to each other, sharing a landing and a bathroom. */
function ofStudios([left, right]: [Unit, Unit], W: number, D: number): Inner {
  const back = D - SHELL.deep - THICK / 2
  const next = SHELL.main + THICK
  const door = (SHELLS.main.door.x + 1) * STEP
  const bath = { x: 0, z: 0, w: 2.4, d: 2.1 }

  return {
    rooms: [roomAt(left, 0, 0, D - SHELL.deep), roomAt(right, 0, next, D - SHELL.deep)],
    walls: [
      wall('x', back, 0, W, [door, next + door]),
      wall('z', next - THICK / 2, back, D),
      wall('z', bath.w + THICK / 2, 0, bath.d),
      wall('x', bath.d + THICK / 2, 0, bath.w + THICK, [1.2]),
    ],
    bath,
    stairs: { x: W - 1.05, z: 0, w: 1.05, d: 3.1 },
    entry: { x: W - 1.6, z: 3.5 },
    split: next - THICK / 2,
  }
}

/** A flat with its living room at the front, a bedroom at the back and, in the big ones, a small bedroom too. */
function ofFlat(unit: Unit, W: number, D: number): Inner {
  const rooms = ROOMS[unit.model]
  const back = D - SHELL.deep - THICK / 2
  const side = SHELL.main + THICK / 2
  const door = (SHELLS.main.door.x + 1) * STEP
  const small = rooms[2] && SHELLS[rooms[2].kind]
  const bedroom = rooms[1] && SHELLS[rooms[1].kind]
  const bed = bedroom ? { wide: bedroom.d * STEP, door: (bedroom.door.x + 1) * STEP } : null
  const bath = { x: bed ? bed.wide + THICK : 0, z: 0, w: 2.1, d: 2.1 }
  const smallBack = small && D - small.d * STEP - THICK / 2

  return {
    rooms: [
      roomAt(unit, 0, 0, D - SHELL.deep),
      ...(bed ? [roomAt(unit, 1, 0, 0, 1)] : []),
      ...(small ? [roomAt(unit, 2, side + THICK / 2, D - small.d * STEP)] : []),
    ],
    walls: [
      wall('x', back, 0, small ? side : W, small ? [door] : [door, side + 1.1]),
      wall('z', side, back, D),
      ...(bed ? [wall('z', bed.wide + THICK / 2, 0, back, [bed.door])] : []),
      ...(small ? [wall('x', smallBack!, side, W, [side + THICK / 2 + (small.door.x + 1) * STEP])] : []),
      ...(small && W > side + small.w * STEP + 0.5 ? [wall('z', side + small.w * STEP + THICK, smallBack!, D)] : []),
      wall('z', bath.x + bath.w + THICK / 2, 0, bath.d),
      wall('x', bath.d + THICK / 2, bath.x, bath.x + bath.w + THICK, [bath.x + 1.05]),
    ],
    bath,
    stairs: small ? { x: W - 1.05, z: 0, w: 1.05, d: 3.1 } : { x: W - 1.05, z: D - 3.1, w: 1.05, d: 3.1 },
    entry: small ? { x: W - 1.6, z: 3.5 } : { x: W - 1.7, z: D - 3.5 },
    split: null,
  }
}

/** How wide windows are upstairs, and how far apart they'd like to be. */
const WINDOW = { wide: 1.05, apart: 2.5 }

/** Where the windows are on one side of a building, leaving out any that would meet a wall inside. */
function windows(long: number, inside: number, meeting: readonly number[], floor: number, front: boolean): Gap[] {
  const off = (long - inside) / 2
  const count = Math.max(1, Math.round(long / WINDOW.apart))
  const all =
    front && !floor
      ? [0.18, 0.82].map((share) => ({ at: long * share - off, wide: 1.2 }))
      : Array.from({ length: count }, (_, i) => ({ at: (long / count) * (i + 0.5) - off, wide: WINDOW.wide }))

  return all.filter((w) => meeting.every((m) => Math.abs(m - w.at) > w.wide / 2 + THICK / 2 - 0.03))
}

/** Lays out one floor of a building. `beside` says whether another building covers it on the left and right. */
export function planOf(building: Building, floor: number, beside: readonly [boolean, boolean]): Plan {
  const units = building.floors[floor]!
  const long = building.wide - 0.05
  const [W, D] = [long - THICK * 2, building.deep - THICK * 2]
  const first = units[0]!
  const inner =
    first.model === 'house'
      ? ofHouse(first, floor, W, D)
      : units[1]
        ? ofStudios([first, units[1]], W, D)
        : ofFlat(first, W, D)
  const half = THICK / 2
  const meets = (along: Wall['along'], edge: number) =>
    inner.walls.filter((w) => w.along === along && (edge ? w.to > edge - 0.2 : w.from < 0.2)).map((w) => w.at)
  const outer = (w: Wall, out: Point, gaps: Gap[]): Wall => ({ ...w, out, windows: gaps })
  const sides = (edge: number, hidden: boolean) => (hidden ? [] : windows(building.deep, D, meets('x', edge), floor, false))

  return {
    building,
    floor,
    wide: W,
    deep: D,
    units,
    ...inner,
    walls: [
      ...inner.walls,
      outer(wall('x', -half, -THICK, W + THICK), { x: 0, z: -1 }, windows(long, W, meets('z', 0), floor, false)),
      outer(wall('x', D + half, -THICK, W + THICK), { x: 0, z: 1 }, windows(long, W, meets('z', D), floor, true)),
      outer(wall('z', -half, 0, D), { x: -1, z: 0 }, sides(0, beside[0])),
      outer(wall('z', W + half, 0, D), { x: 1, z: 0 }, sides(W, beside[1])),
    ],
  }
}

export const within = ({ x, z, w, d }: Rect, at: Point, by = 0) =>
  at.x > x - by && at.x < x + w + by && at.z > z - by && at.z < z + d + by
