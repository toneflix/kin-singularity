import { PerspectiveCamera, Vector3 } from 'three'

/** Where someone watches the city from: a spot on the ground, and how far off, which way round and how high up. */
export interface View {
  x: number
  z: number
  far: number
  /** Which way round, in radians. At 0 the hills are at the top. */
  turn: number
  /** How high up, in radians. 0 is level with the ground. */
  tilt: number
}

/** Someone to look in the face. */
export interface Face {
  at: Vector3
  /** Which side it's best seen from: the way it's turned, or their feet when they're on their back. */
  front: Vector3
  lying: boolean
}

/** The closest it comes to somebody's face, and to anything else, in metres. */
const PORTRAIT = 1.1
const NEAREST = 4
const FURTHEST = 260

/** How close it is when it picks out a face, and how far when it lets go again, in metres. */
const MEETS = 11
const PARTS = 13

/** Closer than this many metres, dragging goes around someone instead of past them. */
const AROUND = 6

/** How far it comes down to meet a face on its way in, and how far it goes up over somebody lying down, in radians. */
const DOWN = 0.45
const OVER = 0.3
const LEVEL = 0.04

/** How far off the front of a face it comes round to, and the most it may be before it does, in radians. */
const ASIDE = 0.35
const BEHIND = 0.8

/** How high it looks when it isn't looking at a face, in metres. */
const CHEST = 1.4

/** How far up the picture a face goes, as a share of its height, so the buttons aren't over it. Phones have more in the way. */
const RAISED = { wide: 0.06, tall: 0.13 }

/** Further than this many metres at once, somebody didn't walk there. */
const JUMP = 2

/** How far it turns and tilts for every pixel something is dragged. */
export const TURN = 0.006
export const TILT = 0.005

/** How much room it keeps between a face and a wall behind the camera, and how finely it looks for one, in metres. */
const ROOM = 0.8
const STEP = 0.25
const LOWEST = 0.2
const HIGHEST = 1.48

/** The lowest it goes to look into a room, so the buildings opposite aren't in the way. */
const LOWEST_INDOORS = 0.66

/** How far the view can go before there's nothing left to see. */
const EDGE = { west: -200, east: 200, north: -210, south: 62 }

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v))

/** The shortest way round from one direction to another. */
const around = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from))

const smooth = (v: number, low: number, high: number) => {
  const t = clamp((v - low) / (high - low), 0, 1)

  return t * t * (3 - 2 * t)
}

/** How far something can go from a spot before it's inside a building. */
function clear(from: Vector3, way: Vector3, far: number, tall: (x: number, z: number) => number) {
  for (let d = ROOM; d < far; d += STEP)
    if (tall(from.x + way.x * d, from.z + way.z * d) > Math.max(0, from.y + way.y * d)) return Math.max(ROOM, d - STEP)

  return far
}

const bearing = ({ x, z }: Vector3) => Math.atan2(x, z)

/** Moves over the city like a camera on a crane. */
export class Eye {
  readonly camera = new PerspectiveCamera(32, 1, 0.5, 1900)
  goal: View
  now: View
  width = 1
  height = 1
  /** How many pixels on the right are covered by something else. */
  covered = 0
  /** How high up the room it's looking into is, or null when it's looking at the street. */
  private room: number | null = null
  private aside = 0
  private high = 0
  /** Who it's looking in the face. */
  face: Face | null = null
  /** Finds a face near a spot on the screen, or near the middle of it. */
  meet: (spot: { x: number; y: number } | null) => Face | null = () => null
  /** From 0, looking at the ground, to 1, looking at a face. */
  private held = 0
  private readonly last = new Vector3()
  /** From 0, on their feet, to 1, lying down. */
  private flat = 0
  /** How far it can go from a face before there's a wall in the way, in metres. */
  private free = FURTHEST

  constructor(x: number, z: number) {
    this.goal = { x, z, far: 120, turn: 0.36, tilt: 0.56 }
    this.now = { ...this.goal }
  }

  fit(width: number, height: number) {
    this.width = Math.max(1, width)
    this.height = Math.max(1, height)
    this.camera.aspect = this.width / this.height
    this.camera.fov = this.camera.aspect < 1 ? 44 : 32
  }

  /** Changes where it's going, without leaving the city. */
  aim(change: Partial<View>) {
    const v = { ...this.goal, ...change }

    this.goal = {
      x: this.face ? v.x : clamp(v.x, EDGE.west, EDGE.east),
      z: this.face ? v.z : clamp(v.z, EDGE.north, EDGE.south),
      far: clamp(v.far, this.face ? PORTRAIT : NEAREST, FURTHEST),
      turn: v.turn,
      tilt: clamp(v.tilt, this.room === null || this.face ? LOWEST : LOWEST_INDOORS, HIGHEST),
    }
  }

  /** Goes straight to a view, without easing. */
  jump(to: View) {
    this.aim(to)
    this.now = { ...this.goal }
  }

  /** Rises to look into a room this high up, or comes back down to the street. */
  lookInto(room: number | null) {
    this.room = room
    this.aim({})
  }

  /** How high up it's looking, in metres. */
  get level() {
    return this.high
  }

  /** From 0, far from anyone, to 1, close to somebody's face. */
  get closeness() {
    return this.held * (1 - smooth(this.now.far, 2.5, MEETS))
  }

  /** Stays with a face that moves, and goes round with it when it turns. */
  follow(face: Face) {
    const [dx, dz] = [face.at.x - this.last.x, face.at.z - this.last.z]

    if (this.face && this.held > 0.9 && Math.hypot(dx, dz) < JUMP) {
      this.now.x += dx
      this.now.z += dz
    }

    const turned = this.face?.lying === face.lying ? around(bearing(this.face.front), bearing(face.front)) : 0

    this.face = face
    this.last.copy(face.at)
    this.aim({ x: face.at.x, z: face.at.z, turn: this.goal.turn + turned * this.closeness })
  }

  /** Lets go of a face. */
  release() {
    if (!this.face) return

    this.face = null
    this.aim({})
  }

  /** Lets go of someone who's gone, and steps back. */
  lose() {
    this.release()
    this.aim({ far: Math.max(this.goal.far, MEETS) })
  }

  /** Slides the ground along with a finger, or goes around whoever it's close to. */
  drag(from: { x: number; y: number }, to: { x: number; y: number }) {
    if (this.face && this.goal.far < AROUND) return this.swing((from.x - to.x) * TURN, (to.y - from.y) * TILT)

    this.release()

    const [a, b] = [this.ground(from.x, from.y), this.ground(to.x, to.y)]
    const [dx, dz] = [a.x - b.x, a.z - b.z]
    const most = this.goal.far * 0.5
    const long = Math.hypot(dx, dz)
    const share = long > most ? most / long : 1

    this.aim({ x: this.goal.x + dx * share, z: this.goal.z + dz * share })
  }

  /** Goes across the screen, and towards whoever's looking. Both are in metres. */
  slide(right: number, down: number) {
    this.release()

    const [cos, sin] = [Math.cos(this.goal.turn), Math.sin(this.goal.turn)]

    this.aim({ x: this.goal.x + right * cos + down * sin, z: this.goal.z - right * sin + down * cos })
  }

  /** Comes closer or goes further away, towards a spot on the screen. Once it's close, it goes up to a face. */
  zoom(by: number, spot: { x: number; y: number } | null = null) {
    const { far, x: gx, z: gz } = this.goal

    if (this.face && far / by > PARTS) this.release()
    if (!this.face && by > 1 && far / by < MEETS) this.greet(this.meet(spot))
    if (this.face) return this.aim({ far: far / by })

    const { x, y } = spot ?? { x: this.width / 2, y: this.height / 2 }
    const next = clamp(far / by, NEAREST, FURTHEST)
    const on = this.ground(x, y)
    const share = clamp(1 - next / far, -0.5, 0.5)
    const reach = Math.min(1, (far * 1.2) / (Math.hypot(on.x - gx, on.z - gz) || 1))

    this.aim({ far: next, x: gx + (on.x - gx) * share * reach, z: gz + (on.z - gz) * share * reach })
  }

  /** Starts looking someone in the face, and comes round to the front if it isn't there. */
  private greet(face: Face | null) {
    if (!face) return

    const { at, front } = face
    const off = around(bearing(front), this.goal.turn)

    this.face = face
    this.last.copy(at)
    this.aim({
      x: at.x,
      z: at.z,
      ...(Math.abs(off) > BEHIND && { turn: this.goal.turn - off + Math.sign(off) * ASIDE }),
    })
  }

  /** Goes around the middle of the screen, and up or down. */
  swing(turn: number, tilt = 0) {
    this.aim({ turn: this.goal.turn + turn, tilt: this.goal.tilt + tilt })
  }

  /** Eases towards where it's going. `tall` says how high the building at a spot is, so it's never inside one. */
  step(seconds: number, tall: (x: number, z: number) => number) {
    const share = seconds ? 1 - Math.exp(-seconds * 11) : 1
    const slower = seconds ? 1 - Math.exp(-seconds * 5) : 1
    const { now, goal } = this

    for (const k of ['x', 'z', 'far', 'tilt'] as const) now[k] += (goal[k] - now[k]) * share
    now.turn += around(now.turn, goal.turn) * share
    this.high += ((this.room ?? 0) - this.high) * slower
    this.aside += (this.covered - this.aside) * share
    this.held += ((this.face ? 1 : 0) - this.held) * slower
    if (this.face) this.flat += (Number(this.face.lying) - this.flat) * slower

    const { camera, closeness } = this
    const level = this.high + CHEST + (this.last.y - this.high - CHEST) * closeness
    const tilt = clamp(now.tilt + closeness * (this.flat * (OVER + DOWN) - DOWN), LEVEL, HIGHEST)
    const way = new Vector3(Math.sin(now.turn) * Math.cos(tilt), Math.sin(tilt), Math.cos(now.turn) * Math.cos(tilt))
    const at = new Vector3(now.x, level, now.z)

    if (this.face) {
      this.free += (clear(at, way, now.far, tall) - this.free) * share
      camera.position.copy(at).addScaledVector(way, Math.min(now.far, this.free))
    } else {
      camera.position.copy(at).addScaledVector(way, now.far)

      const { x, y, z } = camera.position
      const roof = Math.max(...[-3, 0, 3].flatMap((a) => [-3, 0, 3].map((b) => tall(x + a, z + b))))

      this.free = now.far
      camera.position.y = Math.max(y, roof && roof + 2)
    }

    camera.lookAt(at)
    camera.near = Math.min(Math.max(0.5, now.far * 0.02), now.far * 0.3)
    camera.setViewOffset(this.width, this.height, this.aside / 2, this.height * closeness * (camera.aspect < 1 ? RAISED.tall : RAISED.wide), this.width, this.height)

    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }

  /** The spot on the ground, or on the floor of a room, under a spot on the screen. Anything in the sky counts as far away. */
  ground(x: number, y: number) {
    const way = new Vector3((x / this.width) * 2 - 1, 1 - (y / this.height) * 2, 0.5)
      .unproject(this.camera)
      .sub(this.camera.position)
      .normalize()
    const far = (this.camera.position.y - this.high) / Math.max(-way.y, 0.08)

    return { x: this.camera.position.x + way.x * far, z: this.camera.position.z + way.z * far }
  }

  /** Where something in the city is on the screen, or null when it's out of view. */
  screen(at: Vector3) {
    const far = at.distanceTo(this.camera.position)
    const on = at.clone().project(this.camera)

    if (on.z > 1 || Math.abs(on.x) > 1.3 || Math.abs(on.y) > 1.3) return null

    return { x: ((on.x + 1) / 2) * this.width, y: ((1 - on.y) / 2) * this.height, far }
  }

  /** Whether it has got to where it was going. */
  get rested() {
    const { now, goal } = this

    return (
      Math.hypot(goal.x - now.x, goal.z - now.z) < goal.far * 0.004 &&
      Math.abs(goal.far - now.far) < goal.far * 0.004 &&
      Math.abs(around(now.turn, goal.turn)) < 0.004
    )
  }
}
