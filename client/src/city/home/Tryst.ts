import { partsAt, type Embrace, type Point } from '@singularity/shared'
import type { Scene, Vector3 } from 'three'
import type { Body, Dressed } from '../cast.ts'
import { between, clinch } from '../clinch.ts'
import { ARMS_LENGTH, stageOfEmbrace } from '../Couple.ts'
import type { Figure } from '../Figures.ts'
import { LoveBubble } from '../LoveBubble.ts'
import type { Goal } from './goals.ts'
import { within, type Plan } from './plan.ts'
import type { Resident } from './Resident.ts'
import type { Ways } from './Ways.ts'

/** How long it takes to get into each other's arms once they've both got there, in seconds. */
const INTO_ARMS = 0.9

/** How long a finished one is kept, in milliseconds, so nobody starts it again. */
const KEPT = 30_000

/** Where it's drawn. */
interface Stage {
  bodies: Record<Body, Figure>
  scene: Scene
  /** Where the far left corner of the floor is in the city. */
  corner: Vector3
  /** The floor that's open. */
  floor: number
  eye: Vector3
}

/** A couple making out at home. */
export class Tryst {
  /** Where each of them goes, or null when there's nowhere to stand. */
  readonly goals: [Goal, Goal] | null
  private readonly middle: Point = { x: 0, z: 0 }
  private bubble: LoveBubble | null = null
  private playing = false

  /** `from` is what the first of them was doing, which is where they meet. */
  constructor(
    readonly embrace: Embrace,
    from: Goal | undefined,
    levels: readonly { plan: Plan; ways: Ways }[],
  ) {
    const level = from && levels[from.floor]
    const room = level?.plan.rooms.find((r) => within(r, from!.by, 0.1))
    const found = room && level!.ways.pair(room, from!.by)

    this.goals = null
    if (!found) return

    const { middle, way } = found
    const goal = (side: 1 | -1): Goal => {
      const at = { x: middle.x - (way.x * side * ARMS_LENGTH) / 2, z: middle.z - (way.z * side * ARMS_LENGTH) / 2 }

      return {
        key: `kiss ${embrace.at} ${side}`,
        floor: from!.floor,
        how: 'stand',
        by: at,
        at,
        ahead: { x: way.x * side, z: way.z * side },
        high: 0,
      }
    }

    this.middle = middle
    this.goals = [goal(1), goal(-1)]
  }

  /** `clock` is the shared time in seconds. */
  isOn = (clock: number) => clock * 1000 >= this.embrace.at && clock * 1000 < partsAt(this.embrace)

  isOver = (clock: number) => clock * 1000 > partsAt(this.embrace) + KEPT

  /** Whether the love bubble has just gone, and they're already at whatever's next. */
  cuts(clock: number) {
    const ends = this.playing && !this.isOn(clock)

    if (ends) this.playing = false

    return ends && this.embrace.further
  }

  play(clock: number, residents: ReadonlyMap<string, Resident>, { bodies, scene, corner, floor, eye }: Stage) {
    const both = this.embrace.who.flatMap((id) => residents.get(id) ?? [])
    const { held, bubble, hidden } = stageOfEmbrace(this.embrace, clock - this.embrace.at / 1000)
    const here = this.isOn(clock) && both.length === 2 && both.every((r, i) => !!this.goals && r.isAt(this.goals[i]!.key))

    this.playing ||= here
    for (const r of both) r.held = null
    if (!here) return this.leave()

    const since = Math.min(...both.map((r) => r.since))
    const share = Math.min(held, since / INTO_ARMS)

    if (share > 0) {
      const who = both.map((r) => r.inArms) as [Dressed, Dressed]
      const { apart, frames } = clinch(bodies, who, since)

      for (const [i, r] of both.entries()) {
        const { at, ahead } = this.goals![i]!
        const closer = ((ARMS_LENGTH - apart) / 2) * share

        r.held = {
          frame: between(bodies[who[i]!.body].about.moves!.stand.frames[0]!, frames[i]!, share),
          at: { x: at.x + ahead.x * closer, z: at.z + ahead.z * closer },
          hidden,
        }
      }
    }

    if (bubble === null || this.goals![0].floor !== floor) return this.leave()

    const at = { x: corner.x + this.middle.x, y: corner.y, z: corner.z + this.middle.z }

    if (!this.bubble) scene.add((this.bubble = new LoveBubble()).root)

    this.bubble.play(at, bubble, Math.atan2(eye.x - at.x, eye.z - at.z))
  }

  leave() {
    this.bubble?.root.removeFromParent()
    this.bubble?.dispose()
    this.bubble = null
  }
}
