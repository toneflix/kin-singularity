import type { IndoorsView, Point } from '@singularity/shared'
import { Group, Mesh, Vector3, type BufferGeometry } from 'three'
import { shadow, surface, type Rooms } from '../surface.ts'
import { shapeOf } from '../shape.ts'
import { Kit } from '../town/Kit.ts'
import { outsideOf } from '../town/homes.ts'
import { LEAVES, hasKitchen, type Appliance } from './kitchen.ts'
import { LARGER_HOME, levelOf, spotIn, within, type Plan, type RoomAt, type Wall } from './plan.ts'
import { closed, contents, cover, ground, isBed, leaf, partOf, raise, type Placed } from './rooms.ts'

/** How quickly doors swing. */
const SWING = 5

/** How close someone gets before a door opens for them, in metres. */
const AJAR = 1.05

/** How far a door's hinge is from the middle of its doorway, in metres. */
const HALF_DOOR = 0.47

/** Something that opens and shuts. */
interface Leaf {
  hinge: Group
  shade: Group
  axis: 'x' | 'y'
  most: number
  open: number
  /** How far open it should be now, from 0 to 1. */
  goal: (people: readonly Point[], using: readonly Use[]) => number
  /** The wall it's in. It goes away when the wall does. */
  wall?: Wall
}

export interface Use {
  what: Appliance
  unit: string
  seconds: number
}

/** How long after someone gets there each thing is open, in seconds. */
const OPEN: Record<Appliance, [from: number, to: number]> = { fridge: [0.3, 7], cooker: [2, 9] }

/** One floor with the ones above it taken off. */
export class Storey {
  readonly root = new Group()
  readonly shade = new Group()
  /** Where the far left corner of its floor is in the city. */
  readonly corner: Vector3
  private readonly look
  private readonly dark = shadow()
  private readonly walls: { wall: Wall; full: Mesh[]; low: Mesh[] }[] = []
  private readonly beds: { id: number; made: Mesh[]; slept: Mesh[] }[] = []
  private readonly leaves: Leaf[] = []
  private readonly shapes: BufferGeometry[] = []

  constructor(
    readonly plan: Plan,
    things: readonly Placed[],
    homes: ReadonlyMap<string, IndoorsView>,
    rooms: Rooms,
  ) {
    const { building, floor, wide, deep, units } = plan
    const open = new Set(units.filter((u) => homes.has(u.id)).map((u) => u.id))
    const facade = outsideOf(building).front.wall
    const mine = plan.rooms.filter((r) => open.has(r.unit.id))

    this.look = surface({ rooms })
    this.corner = new Vector3(building.x - wide / 2, levelOf(floor), building.z - deep / 2)
    this.root.position.copy(this.corner)
    this.shade.position.copy(this.corner)
    this.make((k) => {
      if (open.size) ground(k, plan, open)

      contents(k, mine, things)
      for (const u of units) if (!open.has(u.id)) closed(k, partOf(plan, u.id))
    })

    // A floor that's private all over is only walls around the dark.
    const walls = plan.walls.filter((w) => open.size || w.out)

    for (const wall of walls) {
      const made = (full: boolean) => this.make((k) => raise(k, plan, wall, { full, facade, things, open }))

      this.walls.push({ wall, full: made(true), low: made(false) })
    }

    for (const p of things.filter(isBed))
      this.beds.push({ id: p.thing.id, made: this.make((k) => cover(k, p, false)), slept: this.make((k) => cover(k, p, true)) })

    for (const wall of walls) for (const { at } of wall.doors) this.door(wall, at)
    for (const room of mine) if (hasKitchen(room.kind)) for (const what of ['fridge', 'cooker'] as const) this.appliance(room, what)
  }

  /** Opens what should be open, and takes down whichever walls are in front of the room being looked at. */
  step(seconds: number, eye: Vector3, focus: Point, people: readonly Point[], using: readonly Use[], lying: ReadonlySet<number>) {
    const { rooms } = this.plan
    const near = { x: focus.x - this.corner.x, z: focus.z - this.corner.z }
    const far = (r: RoomAt) => Math.hypot(r.x + r.w / 2 - near.x, r.z + r.d / 2 - near.z)
    const room = rooms.find((r) => within(r, near)) ?? rooms.reduce((a, b) => (far(b) < far(a) ? b : a))
    const middle = { x: room.x + room.w / 2, z: room.z + room.d / 2 }
    const way = { x: eye.x - this.corner.x - middle.x, z: eye.z - this.corner.z - middle.z }
    const gone = new Set<Wall>()

    for (const { wall, full, low } of this.walls) {
      const down = wall.out ? wall.out.x * way.x + wall.out.z * way.z > Math.hypot(way.x, way.z) * 0.06 : inFront(wall, middle, way)

      if (down) gone.add(wall)
      for (const m of full) m.visible = !down
      for (const m of low) m.visible = down
    }

    for (const { id, made, slept } of this.beds) {
      for (const m of made) m.visible = !lying.has(id)
      for (const m of slept) m.visible = lying.has(id)
    }

    for (const l of this.leaves) {
      l.open += (l.goal(people, using) - l.open) * (seconds ? 1 - Math.exp(-seconds * SWING) : 1)
      for (const group of [l.hinge, l.shade]) {
        group.children[0]!.rotation[l.axis] = l.most * l.open
        group.visible = !l.wall || !gone.has(l.wall)
      }
    }
  }

  dispose() {
    this.root.removeFromParent()
    this.shade.removeFromParent()
    for (const thing of [...this.shapes, this.look, this.dark]) thing.dispose()
  }

  /** Builds something, and the shade it throws. */
  private make(build: (k: Kit) => void, into: [Group, Group] = [this.root, this.shade]): Mesh[] {
    const k = new Kit()

    k.into('home')
    build(k)

    return k.blocks.flatMap((block) => {
      const shape = shapeOf(block)
      const [seen, cast] = [new Mesh(shape, this.look), new Mesh(shape, this.dark)]

      this.shapes.push(shape)
      into[0].add(seen)
      into[1].add(cast)

      return [seen, cast]
    })
  }

  /** Hangs something on a hinge that stands at a spot and is turned to face its room. */
  private hang(at: Vector3, turn: number, scale: number, build: (k: Kit) => void, rest: Omit<Leaf, 'hinge' | 'shade' | 'open'>) {
    const [hinge, shade] = [new Group(), new Group()]
    const arms: [Group, Group] = [new Group(), new Group()]

    hinge.add(arms[0])
    shade.add(arms[1])
    for (const group of [hinge, shade]) {
      group.position.copy(at)
      group.rotation.y = turn
      group.scale.setScalar(scale)
    }
    this.root.add(hinge)
    this.shade.add(shade)
    this.make(build, arms)
    this.leaves.push({ hinge, shade, open: 0, ...rest })
  }

  /** Doors swing towards the front of the building, and bedroom doors into the bedroom. */
  private door(wall: Wall, along: number) {
    const turned = wall.along === 'z'
    const middle = turned ? { x: wall.at, z: along } : { x: along, z: wall.at }

    this.hang(
      new Vector3(middle.x + (turned ? 0 : HALF_DOOR), 0.014, middle.z + (turned ? HALF_DOOR : 0)),
      turned ? -Math.PI / 2 : 0,
      1,
      leaf,
      {
        axis: 'y',
        most: 1.65,
        wall,
        goal: (people) => (people.some((p) => Math.hypot(p.x - middle.x, p.z - middle.z) < AJAR) ? 1 : 0),
      },
    )
  }

  private appliance(room: RoomAt, what: Appliance) {
    const { at, way, most, make } = LEAVES[what]
    const corner = spotIn(room, 0, 0)
    const turn = room.turn ? -Math.PI / 2 : 0
    const [x, y, z] = at.map((v) => v * LARGER_HOME) as [number, number, number]
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
    const [from, to] = OPEN[what]

    this.hang(new Vector3(corner.x + x * cos + z * sin, 0.014 + y, corner.z - x * sin + z * cos), turn, LARGER_HOME, make, {
      axis: way === 'side' ? 'y' : 'x',
      most,
      goal: (_, using) =>
        using.some((u) => u.what === what && u.unit === room.unit.id && u.seconds > from && u.seconds < to) ? 1 : 0,
    })
  }
}

/** Whether a wall inside stands between you and the middle of a room. */
function inFront({ along, at }: Wall, middle: Point, way: Point) {
  const [from, to] = along === 'x' ? [middle.z, way.z] : [middle.x, way.x]

  return (at - from) * to > 0 && Math.abs(to) > Math.hypot(way.x, way.z) * 0.12
}
