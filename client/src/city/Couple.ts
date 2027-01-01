import { EMBRACE, Walk, gap, partsAt, type Embrace, type PersonGlance, type PlaceId, type Point } from '@singularity/shared'
import type { Act, Dressed } from './cast.ts'
import { dressed, eyesShut } from './dress.ts'
import { Placed } from './movers.ts'
import { standingAt } from './standing.ts'

/** How fast people walk over to each other, in metres a second. They hurry when it's far. */
const STROLL = 1.3

/** How far apart they stop, in metres, and how long it takes to get into each other's arms, in seconds. */
export const ARMS_LENGTH = 0.9
const INTO_ARMS = 0.9

/** When the bubble has grown enough to hide them, in seconds. */
const COVERED = 0.42

/** What's in the way at a place, and how far round it people go. */
const AVOID: Partial<Record<PlaceId, (Point & { core: number; round: number })[]>> = {
  square: [{ x: 0, z: -13, core: 4.3, round: 4.9 }],
  beach: [
    { x: 49, z: 24.2, core: 2.5, round: 3.9 },
    { x: 53.4, z: 33.2, core: 2.7, round: 3.2 },
    { x: 44.2, z: 37.4, core: 1.5, round: 1.9 },
    { x: 36.6, z: 35.4, core: 1.7, round: 2.1 },
  ],
}

const ramp = (value: number, from: number, to: number) => Math.min(1, Math.max(0, (value - from) / (to - from)))

/** What a couple is up to some seconds after they began. */
export function stageOfEmbrace({ home, further }: Pick<Embrace, 'home' | 'further'>, seconds: number) {
  const parts = EMBRACE.meet + EMBRACE.kiss
  const bubble = further && seconds >= parts && seconds < parts + EMBRACE.bubble ? seconds - parts : null

  return {
    /** From 0, standing apart, to 1, in each other's arms. */
    held: Math.min(ramp(seconds, EMBRACE.meet - INTO_ARMS, EMBRACE.meet), further || home ? 1 : 1 - ramp(seconds, parts - INTO_ARMS, parts)),
    /** How old the love bubble round them is, in seconds, or null when there isn't one. */
    bubble,
    hidden: bubble !== null && bubble > COVERED,
  }
}

/** One half of a couple. */
export class Lover extends Placed {
  act: Act = 'stand'
  /** How far they've walked, in metres. */
  gone = 0
  /** What they look like with their eyes shut. */
  readonly shut: Dressed

  constructor(
    readonly id: string,
    readonly who: Dressed,
  ) {
    super()
    this.shut = eyesShut(who)
  }

  get shown() {
    return 1
  }

  step() {}

  /** Stands them somewhere, looking towards a spot. */
  stand(at: Point, to: Point, act: Act, gone = this.gone) {
    const long = gap(at, to) || 1

    this.at = at
    this.face({ x: (to.x - at.x) / long, z: (to.z - at.z) / long })
    this.act = act
    this.gone = gone
  }
}

/** Two people out in the city who walk up to each other and kiss. It's worked out from the time alone. */
export class Couple {
  readonly lovers: [Lover, Lover]
  readonly middle: Point
  held = 0
  bubble: number | null = null
  hidden = false
  /** How long they've been at it, in seconds. */
  since = 0
  private readonly walk: Walk

  constructor(
    readonly embrace: Embrace,
    people: readonly [PersonGlance, PersonGlance],
  ) {
    const [a, b] = embrace.spots!.map((n): Point => standingAt(embrace.place, n)!) as [Point, Point]

    this.walk = new Walk(wayBetween(embrace.place, a, b))
    this.middle = this.walk.at(this.walk.length / 2)
    this.lovers = people.map((p) => new Lover(p.id, dressed(p))) as [Lover, Lover]
    this.play(embrace.at / 1000)
  }

  /** Whether they're busy with each other at this moment, in milliseconds on the server's clock. */
  isOn = (clock: number) => clock >= this.embrace.at && clock < partsAt(this.embrace)

  play(clock: number) {
    const { walk, embrace, lovers } = this
    const seconds = clock - embrace.at / 1000
    const far = Math.max(0, (walk.length - ARMS_LENGTH) / 2)
    const time = EMBRACE.meet - INTO_ARMS
    const pace = Math.max(STROLL, far / time)
    const back = seconds - EMBRACE.meet - EMBRACE.kiss
    const returns = back > 0 && !embrace.further
    const gone = returns ? Math.max(0, far - back * pace) : Math.min(far, Math.max(0, seconds - (time - far / pace)) * pace)
    const act: Act = gone > 0 && gone < far ? 'walk' : 'stand'
    const metres = [gone, walk.length - gone] as const

    this.since = Math.max(0, seconds - time)
    Object.assign(this, stageOfEmbrace(embrace, seconds))
    for (const [i, lover] of lovers.entries()) {
      const forward = (i ? -1 : 1) * (returns && act === 'walk' ? -1 : 1)
      const at = walk.at(metres[i]!)
      const to = act === 'walk' ? walk.at(metres[i]! + forward * 0.4) : walk.at(metres[1 - i]!)

      lover.stand(at, to, act, returns ? far * 2 - gone : gone)
    }
  }
}

/** The way from one spot to another at a place, round whatever stands in between. */
function wayBetween(place: PlaceId, a: Point, b: Point): Point[] {
  const long = gap(a, b)

  if (long < 0.05) return [a, { x: a.x + 1, z: a.z }]

  const block = AVOID[place]?.find((o) => {
    const share = Math.min(1, Math.max(0, ((o.x - a.x) * (b.x - a.x) + (o.z - a.z) * (b.z - a.z)) / long ** 2))

    return gap(o, { x: a.x + (b.x - a.x) * share, z: a.z + (b.z - a.z) * share }) < o.core
  })

  if (!block) return [a, b]

  const [from, to] = [a, b].map((p) => Math.atan2(p.z - block.z, p.x - block.x)) as [number, number]
  const sweep = Math.atan2(Math.sin(to - from), Math.cos(to - from))
  const steps = Math.ceil(Math.abs(sweep) / 0.25)
  const arc = Array.from({ length: steps + 1 }, (_, i) => {
    const angle = from + (sweep * i) / steps

    return { x: block.x + Math.cos(angle) * block.round, z: block.z + Math.sin(angle) * block.round }
  })

  return [a, ...arc.filter((p) => gap(p, a) > 0.2 && gap(p, b) > 0.2), b]
}
