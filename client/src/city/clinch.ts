import { Quaternion, Vector3 } from 'three'
import type { Body, Dressed } from './cast.ts'
import type { Figure } from './Figures.ts'
import { LARGER } from './movers.ts'

type Bones = NonNullable<Figure['about']['bones']>

/** Two people with their arms round each other. */
export interface Clinch {
  /** How far apart they stand, in metres. */
  apart: number
  /** How each of them bends, as a frame of a movement. */
  frames: [number[], number[]]
}

/** Where someone's mouth is from the joint at the bottom of their head, on a figure. */
const MOUTH = new Vector3(0, 0.096, 0.122)

/** How far from the ankle the ball of the foot is, on a figure. */
const BALL = 0.095

/** The furthest someone rises on their toes, in metres. */
const TIPTOE = 0.055

const DEGREE = Math.PI / 180
const SIDEWAYS = new Vector3(1, 0, 0)
const FORWARD = new Vector3(0, 0, 1)
const UP = new Vector3(0, 1, 0)

/** Someone's skeleton, and how each bone is turned. */
class Pose {
  readonly frame: number[]
  private turns: Quaternion[] = []
  private spots: Vector3[] = []

  constructor(
    private readonly bones: Bones,
    stand: readonly number[],
    /** How much larger than the figure they are. */
    readonly size: number,
  ) {
    this.frame = [...stand]
    this.settle()
  }

  private index = (name: string) => this.bones.findIndex((b) => b.name === name)

  /** Turns a bone further round one of its parent's axes, in radians. */
  turn(name: string, axis: Vector3, by: number) {
    const i = this.index(name)

    this.set(i, new Quaternion().setFromAxisAngle(axis, by).multiply(new Quaternion().fromArray(this.frame, i * 4)))

    return this
  }

  /** Lifts them onto their toes, in metres. */
  rise(by: number) {
    const up = by / this.size

    this.frame[this.frame.length - 2]! += up
    for (const foot of ['footL', 'footR']) this.turn(foot, SIDEWAYS, up / BALL)
  }

  settle() {
    const last = this.frame.length - 2

    this.turns = []
    this.spots = []
    for (const [i, { parent, at }] of this.bones.entries()) {
      const own = new Quaternion().fromArray(this.frame, i * 4)

      if (parent < 0) {
        this.turns.push(own)
        this.spots.push(new Vector3(at[0], at[1] + this.frame[last]!, at[2] + this.frame[last + 1]!))
        continue
      }

      this.turns.push(this.turns[parent]!.clone().multiply(own))
      this.spots.push(this.rest(i).sub(this.rest(parent)).applyQuaternion(this.turns[parent]!).add(this.spots[parent]!))
    }
  }

  /** Where a point on a bone is now, in metres, given where it is on the figure. */
  where(name: string, point: Vector3) {
    const i = this.index(name)

    return point.clone().sub(this.rest(i)).applyQuaternion(this.turns[i]!).add(this.spots[i]!).multiplyScalar(this.size)
  }

  get mouth() {
    return this.where('head', this.rest(this.index('head')).add(MOUTH))
  }

  /** How high a joint is on the figure. */
  high = (name: string) => this.rest(this.index(name)).y

  /** Puts a hand somewhere, pointing one way with the thumb up. Everything is in metres from where they stand. */
  reach(side: 'L' | 'R', to: Vector3, way: Vector3) {
    const [upper, fore, hand] = [this.index(`upperarm${side}`), this.index(`forearm${side}`), this.index(`hand${side}`)]
    const out = side === 'L' ? 1 : -1
    const top = this.spots[upper]!
    const [a, b] = [this.rest(fore).distanceTo(this.rest(upper)), this.rest(hand).distanceTo(this.rest(fore))]
    const aim = to.clone().divideScalar(this.size).sub(top)
    const far = Math.min(aim.length(), (a + b) * 0.995)

    aim.normalize()

    const cos = Math.min(1, (a * a + far * far - b * b) / (2 * a * far))
    const bend = new Vector3(out, -0.9, -0.1)

    bend.addScaledVector(aim, -bend.dot(aim)).normalize()

    const elbow = aim.clone().multiplyScalar(a * cos).addScaledVector(bend, a * Math.sqrt(1 - cos * cos))
    const wrist = aim.clone().multiplyScalar(far)
    const along = this.rest(hand).sub(this.rest(fore)).normalize()
    const arm = new Quaternion().setFromUnitVectors(this.rest(fore).sub(this.rest(upper)).normalize(), elbow.clone().normalize())
    const lower = wrist.sub(elbow).normalize()
    const forearm = new Quaternion().setFromUnitVectors(along.clone().applyQuaternion(arm), lower).multiply(arm)
    const held = turned(along, FORWARD, way, UP)
    const twist = held.clone().multiply(forearm.clone().invert())
    const round = lower.dot(new Vector3(twist.x, twist.y, twist.z))

    twist.set(lower.x * round, lower.y * round, lower.z * round, twist.w).normalize()
    if (twist.w < 0) twist.set(-twist.x, -twist.y, -twist.z, -twist.w)

    forearm.premultiply(new Quaternion().slerp(twist, 0.6))

    this.set(upper, this.turns[this.bones[upper]!.parent]!.clone().invert().multiply(arm))
    this.set(fore, arm.clone().invert().multiply(forearm))
    this.set(hand, forearm.clone().invert().multiply(held))
  }

  private rest = (i: number) => new Vector3(...this.bones[i]!.at)

  private set(i: number, turn: Quaternion) {
    turn.normalize().toArray(this.frame, i * 4)
  }
}

/** The turn that takes one pair of directions to another. The second of each pair gives way. */
function turned(from: Vector3, fromUp: Vector3, to: Vector3, toUp: Vector3) {
  const first = new Quaternion().setFromUnitVectors(from, to.clone().normalize())
  const now = fromUp.clone().applyQuaternion(first)
  const goal = toUp.clone()
  const axis = to.clone().normalize()

  for (const v of [now, goal]) v.addScaledVector(axis, -v.dot(axis)).normalize()

  const round = Math.atan2(now.clone().cross(goal).dot(axis), now.dot(goal))

  return new Quaternion().setFromAxisAngle(axis, round).multiply(first)
}

/** Works out how two people kiss, whatever their heights. `seconds` is how long they've been at it. */
export function clinch(figures: Record<Body, Figure>, who: readonly [Dressed, Dressed], seconds: number): Clinch {
  const standing = who.map(({ body, size }) => {
    const { bones, moves } = figures[body].about

    return () => new Pose(bones!, moves!.stand.frames[0]!, size * LARGER)
  }) as [() => Pose, () => Pose]
  const heights = standing.map((make) => make().mouth.y) as [number, number]
  const tall = heights[1] > heights[0] ? 1 : 0
  const more = heights[tall] - heights[1 - tall]!
  const tilt = Math.min(24, 6 + more * 90) + Math.sin(seconds * 1.1) * 2
  const roll = (17 + Math.sin(seconds * 0.8) * 4) * DEGREE

  /** Leans from the waist, and turns the face up or down. Everything is in degrees. */
  const lean = (pose: Pose, back: number, face: number) => {
    pose.turn('spine', SIDEWAYS, back * 0.55 * DEGREE).turn('chest', SIDEWAYS, back * 0.45 * DEGREE)
    pose.turn('head', FORWARD, roll).turn('head', SIDEWAYS, (face - back) * DEGREE)
    pose.settle()

    return pose
  }
  const short = standing[1 - tall]!()

  short.rise(Math.min(TIPTOE, Math.max(0, more - 0.1) * 0.5))
  lean(short, 7, -tilt)

  const { y } = short.mouth
  let [low, high] = [5, 46]

  for (let i = 0; i < 9; i++) {
    const middle = (low + high) / 2

    if (lean(standing[tall]!(), middle, tilt).mouth.y > y) low = middle
    else high = middle
  }

  const long = lean(standing[tall]!(), low, tilt)
  const apart = long.mouth.z + short.mouth.z
  /** Where a spot on one of them is, from where the other stands. */
  const across = (at: Vector3) => new Vector3(-at.x, at.y, apart - at.z)

  for (const side of ['L', 'R'] as const) {
    const out = side === 'L' ? 1 : -1
    const hold = (by: Pose, other: Pose, bone: string, wrist: Vector3, tip: Vector3) => {
      const [from, to] = [wrist, tip].map((at) => across(other.where(bone, at))) as [Vector3, Vector3]

      by.reach(side, from, to.sub(from))
    }
    const waist = short.high('spine') + 0.05
    const neck = long.high('head')

    hold(long, short, 'spine', new Vector3(-out * 0.17, waist, -0.05), new Vector3(0, waist + 0.02, -0.17))
    hold(short, long, 'chest', new Vector3(-out * 0.13, neck + 0.01, -0.03), new Vector3(0, neck, -0.14))
  }

  return { apart, frames: tall ? [short.frame, long.frame] : [long.frame, short.frame] }
}

/** A frame part of the way from one to another. */
export function between(from: readonly number[], to: readonly number[], share: number) {
  const out: number[] = []
  const last = from.length - 2
  const [a, b] = [new Quaternion(), new Quaternion()]

  for (let i = 0; i < last; i += 4) out.push(...a.fromArray(from, i).slerp(b.fromArray(to, i), share).toArray())
  for (let i = last; i < from.length; i++) out.push(from[i]! + (to[i]! - from[i]!) * share)

  return out
}
