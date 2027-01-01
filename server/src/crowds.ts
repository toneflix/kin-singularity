import { CLOSENESS, DOORS, gap, isOutdoors, type CrowdView, type Gaze, type PlaceId } from '@singularity/shared'
import type { Person } from './world.ts'

/** The most people sent at once for each reason. */
const MOST = { yours: 60, matter: 24, busy: 8, moving: 40, outdoors: 24, indoors: 9, street: 160 }

/** How long after setting off someone is still shown where they left from, and when they count as just leaving. */
const ON_THE_WAY = 60_000
const JUST_LEFT = 3_000

/** Someone this close to one of the handler's own, or this far out with them, matters to them. */
const STRONG = 20

interface Move {
  from: PlaceId
  at: number
}

/** Remembers where everyone was, to tell who's on their way somewhere. */
export class Crowds {
  private readonly places = new Map<string, PlaceId>()
  private readonly moves = new Map<string, Move>()
  private readonly clock: () => number

  constructor(clock = Date.now) {
    this.clock = clock
  }

  now(people: Record<string, Person>) {
    const at = this.clock()

    for (const p of Object.values(people)) {
      const from = this.places.get(p.id)

      if (from && from !== p.place) this.moves.set(p.id, { from, at })
      this.places.set(p.id, p.place)
    }

    for (const [id, move] of this.moves) if (at - move.at > ON_THE_WAY) this.moves.delete(id)

    return new Crowd(people, this.moves, at)
  }
}

/** Where everyone is at one moment, and who can be seen from where. */
export class Crowd {
  readonly living: number
  private readonly people: Record<string, Person>
  private readonly moves: ReadonlyMap<string, Move>
  private readonly at: number
  private readonly here = new Map<PlaceId, Person[]>()
  private readonly watched = new Map<string, Person[]>()

  constructor(people: Record<string, Person>, moves: ReadonlyMap<string, Move>, at: number) {
    this.people = people
    this.moves = moves
    this.at = at

    let living = 0

    for (const p of Object.values(people)) {
      if (p.handler) this.add(this.watched, p.handler, p)
      if (!p.alive) continue

      living++
      this.add(this.here, p.place, p)
    }

    this.living = living
  }

  /** Who a handler sees from where they're looking. `always` are shown wherever they are, and `busy` have something going on. */
  from(
    look: Gaze,
    handler: string,
    always: (string | null)[],
    busy: string[],
  ): Omit<CrowdView, 'people'> & { people: Person[] } {
    const yours = (this.watched.get(handler) ?? [])
      .toSorted((a, b) => Number(b.alive) - Number(a.alive))
      .slice(0, MOST.yours)
    const seen = new Set<Person>([...yours, ...this.find(always)])
    const near = new Set([...this.here.keys()].filter((place) => gap(DOORS[place], look) < look.far * 1.1 + 20))
    const isNear = (p: Person) => p.alive && (near.has(p.place) || near.has(this.moves.get(p.id)?.from ?? p.place))

    if (look.far <= CLOSENESS.neighbourhood)
      for (const [people, most] of [
        [this.closeTo(yours), MOST.matter],
        [this.find(busy), MOST.busy],
      ] as const)
        people
          .filter((p) => isNear(p) && !seen.has(p))
          .slice(0, most)
          .forEach((p) => seen.add(p))

    if (look.far <= CLOSENESS.street) this.fill(seen, near, look)

    return { people: [...seen], arriving: this.arriving(seen), rest: this.rest(seen) }
  }

  /** Adds everyone who can be seen or has a handler, nearest places first, until there are too many to show. */
  private fill(seen: Set<Person>, near: ReadonlySet<PlaceId>, look: Gaze) {
    const places = [...near].sort((a, b) => gap(DOORS[a], look) - gap(DOORS[b], look))

    let moving = 0

    for (const [id, { from }] of this.moves) {
      if (moving >= MOST.moving) break

      const p = this.people[id]

      if (!p?.alive || seen.has(p) || !(near.has(from) || near.has(p.place))) continue

      seen.add(p)
      moving++
    }

    for (const place of places) {
      const here = this.here.get(place)!
      const most = isOutdoors(place) ? MOST.outdoors : MOST.indoors
      let shown = here.reduce((n, p) => n + Number(seen.has(p)), 0)

      for (const p of here) {
        if (shown >= most) break
        if (seen.size >= MOST.street) return
        if (seen.has(p) || (!p.handler && !isOutdoors(place))) continue

        seen.add(p)
        shown++
      }
    }
  }

  /** Family, partners, friends and rivals, with the strongest feelings first. */
  private closeTo(yours: Person[]) {
    const bonds = yours
      .filter((p) => p.alive)
      .flatMap((p) => Object.values(p.relationships))
      .filter((r) => r.label !== 'neighbour' || Math.abs(r.closeness) >= STRONG)
      .sort((a, b) => Math.abs(b.closeness) - Math.abs(a.closeness))

    return this.find(bonds.map((r) => r.id))
  }

  private find(ids: (string | null)[]) {
    return [...new Set(ids)].flatMap((id) => (id && Object.hasOwn(this.people, id) ? this.people[id]! : []))
  }

  private arriving(seen: ReadonlySet<Person>) {
    const arriving: CrowdView['arriving'] = {}

    for (const p of seen) {
      const move = this.moves.get(p.id)

      if (move && this.at - move.at < JUST_LEFT) arriving[p.id] = move.from
    }

    return arriving
  }

  private rest(seen: ReadonlySet<Person>) {
    const rest: CrowdView['rest'] = {}

    for (const [place, here] of this.here) rest[place] = here.length
    for (const p of seen) if (p.alive) rest[p.place]!--
    for (const place of this.here.keys()) if (!rest[place]) delete rest[place]

    return rest
  }

  private add<K>(to: Map<K, Person[]>, key: K, p: Person) {
    const all = to.get(key)

    if (all) all.push(p)
    else to.set(key, [p])
  }
}
