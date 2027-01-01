import {
  BEHIND,
  Streets,
  Walk,
  partsAt,
  rounded,
  seeded,
  stageOf,
  tramAt,
  type CrowdView,
  type Embrace,
  type Kerbed,
  type PersonGlance,
  type Point,
  type Riding,
  type Trip,
} from '@singularity/shared'
import type { Dressed } from './cast.ts'
import { Couple } from './Couple.ts'
import { dressed } from './dress.ts'
import { Errand, type Kerbside } from './Errand.ts'
import { Boarding, Hailing, Mover, Parked, type Placed, type Stage } from './movers.ts'
import { BEAT, SPEEDS, Street, rider } from './Street.ts'

/** The way boats go round out on the water. */
const SAILING: { vehicle: string; loop: Point[] }[] = [
  {
    vehicle: 'sailboat-red',
    loop: [
      { x: -40, z: 60 },
      { x: 8, z: 62 },
      { x: 18, z: 72 },
      { x: -20, z: 76 },
    ],
  },
  {
    vehicle: 'motorboat-white',
    loop: [
      { x: -76, z: 50 },
      { x: -38, z: 52 },
      { x: 0, z: 68 },
      { x: -52, z: 66 },
    ],
  },
]

/** Where babies crawl about on the beach. */
const SANDS = [
  { x: 44, z: 32 },
  { x: 48, z: 31.5 },
  { x: 49, z: 35 },
  { x: 44.5, z: 36 },
  { x: 44, z: 32 },
]

/** After missing this many beats it's quicker to start again. */
const TOO_LATE = 400

const isBaby = (p: PersonGlance) => stageOf(p.age).id === 'baby'

/** Somebody's trips, one after the other. */
interface Traveller {
  p: PersonGlance
  errand: Errand | null
  waiting: Trip[]
  /** When they set off on the last trip that's been heard of. */
  heard: number
  babies: Map<number, PersonGlance[]>
}

/**
 * Everyone and everything on the move: characters on their way, passers-by, traffic, boats and the tram. It's all worked
 * out from the server's clock and the trips it tells of, so it looks the same on every screen.
 */
export class StreetLife {
  /** What characters have left at the kerb or at a pier, by who left it. */
  readonly parked = new Map<string, Parked>()
  readonly boats: Mover[]
  readonly crawlers = new Map<string, Mover>()
  tram = 0
  private readonly streets = new Streets()
  private street = new Street(this.streets)
  private readonly travellers = new Map<string, Traveller>()
  private gone: Parked[] = []
  private couples = new Map<string, Couple>()
  /** Babies being carried, and who has them. */
  private readonly carried = new Map<string, string>()
  private view: CrowdView | null = null
  private beat = 0
  private told = ''

  constructor(private readonly changed: (travelling: ReadonlySet<string>) => void) {
    this.boats = SAILING.map(({ vehicle, loop }, i) => this.sailing(vehicle, loop, seeded(i, 77)))
  }

  /** Everyone and everything that's moving along. */
  get movers(): Mover[] {
    return [...this.street.movers, ...this.taxis, ...this.boats, ...this.crawlers.values(), ...this.stages(Mover)]
  }

  get boarding(): Boarding[] {
    return this.stages(Boarding)
  }

  get hailing(): Hailing[] {
    return this.stages(Hailing)
  }

  get standing(): Parked[] {
    return [...this.parked.values(), ...this.gone]
  }

  /** What everyone who's on their way is doing right now. */
  get journeys(): [id: string, now: Stage][] {
    return [...this.travellers].flatMap(([id, { errand }]) => (errand && !errand.arrived ? [[id, errand.now]] : []))
  }

  /** Whoever's making out in the open right now. */
  get embracing(): Couple[] {
    const now = this.beat * BEAT * 1000

    return [...this.couples.values()].filter(
      (c) => c.isOn(now) && !c.lovers.some(({ id }) => this.travellers.get(id)?.errand?.arrived === false),
    )
  }

  isEmbracing = (id: string) => this.embracing.some((c) => c.lovers.some((l) => l.id === id))

  /** Whoever has this person in their arms, or the person themselves. */
  holderOf(id: string) {
    return this.carried.get(id) ?? id
  }

  /** Where someone on their way is right now, or null if they aren't going anywhere. */
  whereabouts(id: string): Point | null {
    const errand = this.travellers.get(this.holderOf(id))?.errand

    if (errand && !errand.arrived) return errand.now.at

    return this.embracing.find((c) => c.lovers.some((l) => l.id === id))?.middle ?? null
  }

  /**
   * Everyone at the place where they should be seen. People whose trip hasn't started yet are still where they were,
   * and so are couples who haven't finished making out.
   */
  placed({ people, trips, embraces }: CrowdView): PersonGlance[] {
    const now = this.beat * BEAT * 1000

    if (!now) return people

    return people.map((p) => {
      const trip = trips[p.id]?.find((t) => t.at > now)
      const embrace = embraces.find((e) => e.who.includes(p.id) && partsAt(e) > now)
      const place = embrace && !(trip && trip.at < embrace.at) ? embrace.place : trip?.from

      return place ? { ...p, place } : p
    })
  }

  /** Takes in the latest news. When `still`, nobody is shown on their way. */
  update(view: CrowdView, still: boolean) {
    this.view = view

    const here = new Map(view.people.map((p) => [p.id, p]))

    for (const id of this.travellers.keys()) if (!here.get(id)?.alive) this.travellers.delete(id)

    if (!still)
      for (const p of view.people) {
        const trips = view.trips[p.id]

        if (trips && p.alive && !isBaby(p)) this.hear(p, trips, view)
      }

    this.pair(still ? [] : view.embraces, here)
    this.park(view)
    this.crawl(view.people.filter((p) => p.alive && !p.asleep && p.place === 'beach' && isBaby(p)))
    this.tell()
  }

  /** Moves everything on to this moment on the server's clock, in milliseconds. */
  step(clock: number) {
    const seconds = (clock - BEHIND) / 1000
    const goal = Math.floor(seconds / BEAT)

    for (const placed of this.placedOnes()) placed.settle()

    if (Math.abs(goal - this.beat) > TOO_LATE) this.begin(goal)
    while (this.beat < goal) this.advance()

    const share = Math.min(1, Math.max(0, seconds / BEAT - this.beat))

    for (const placed of this.placedOnes()) placed.blend(share)
    for (const endless of [...this.boats, ...this.crawlers.values()])
      endless.go((seconds * endless.speed) % endless.walk.length)

    for (const couple of this.couples.values()) couple.play(seconds)

    this.tram = tramAt(seconds - BEAT)
    this.tell()
  }

  /** Works out what the streets are like at this beat from scratch. */
  private begin(goal: number) {
    const bustle = this.view?.bustle ?? []

    this.street = new Street(this.streets)
    this.travellers.clear()
    this.parked.clear()
    this.gone = []
    for (let beat = Street.from(goal); beat <= goal; beat++) this.street.step(beat, bustle)

    this.beat = goal
    if (this.view) this.update(this.view, false)
  }

  private advance() {
    const beat = ++this.beat

    for (const mover of this.street.movers) if (mover.vehicle) mover.lean(this.room(mover), BEAT)

    this.street.step(beat, this.view?.bustle ?? [])
    for (const traveller of this.travellers.values()) this.move(traveller, beat)
    for (const parked of this.standing) parked.step(BEAT)

    this.gone = this.gone.filter((p) => !p.gone)
  }

  /** Adds trips that haven't been heard of before. When one has already begun, it goes through all of them again. */
  private hear(p: PersonGlance, trips: Trip[], view: CrowdView) {
    const known = this.travellers.get(p.id)
    const news = trips.filter((t) => t.at > (known?.heard ?? 0))

    if (known) known.p = p
    if (!news.length || !this.beat) return

    const begun = news[0]!.at <= this.beat * BEAT * 1000
    const traveller: Traveller =
      known && !begun ? known : { p, errand: null, waiting: [], heard: 0, babies: known?.babies ?? new Map() }

    for (const trip of begun ? trips : news) {
      traveller.waiting.push(trip)
      traveller.heard = trip.at
      traveller.babies.set(trip.at, this.babiesWith(p, trip, view))
    }

    this.travellers.set(p.id, traveller)

    if (begun) for (let beat = Math.ceil(trips[0]!.at / 1000 / BEAT); beat <= this.beat; beat++) this.move(traveller, beat)
  }

  /** Babies who left with someone, and aren't with anyone else who left at the same time. */
  private babiesWith(p: PersonGlance, trip: Trip, { people, trips }: CrowdView) {
    const same = (id: string) => trips[id]?.some((t) => t.at === trip.at && t.from === trip.from && t.to === trip.to)
    const holder = people.filter((o) => !isBaby(o) && same(o.id)).reduce((a, b) => (b.id < a.id ? b : a), p)

    return holder.id === p.id ? people.filter((b) => isBaby(b) && same(b.id)) : []
  }

  private move(traveller: Traveller, beat: number) {
    const { errand, waiting } = traveller
    const next = waiting[0]
    const turns = !!errand && !errand.arrived && errand.walking && !next?.riding

    if (next && next.at <= beat * BEAT * 1000 && (!errand || turns)) {
      const babies = traveller.babies.get(next.at) ?? []

      waiting.shift()
      traveller.errand = new Errand(next, traveller.p, babies, this.streets, this.kerbside, errand?.now.at)
    }

    traveller.errand?.step(this.street.at(beat))
    if (traveller.errand?.over) traveller.errand = null
  }

  /** Brings couples together, and lets go of the ones who've finished. */
  private pair(embraces: Embrace[], here: ReadonlyMap<string, PersonGlance>) {
    const before = this.couples

    this.couples = new Map()
    for (const e of embraces) {
      const key = `${e.who} ${e.at}`
      const [a, b] = e.who.map((id) => here.get(id))

      if (a && b) this.couples.set(key, before.get(key) ?? new Couple(e, [a, b]))
    }
  }

  private readonly kerbside: Kerbside = {
    get: (key) => this.parked.get(key),
    put: (key, parked) => {
      if (this.parked.get(key) !== parked) this.retire(key)
      this.parked.set(key, parked)
    },
    drive: (key) => this.parked.delete(key),
  }

  /** Puts out what people have parked, unless they're about to use it or still on their way with it. */
  private park({ people, kerbs }: CrowdView) {
    const keep = new Set<string>()

    for (const p of people) {
      const traveller = this.travellers.get(p.id)
      const busy = !!traveller && (!!traveller.errand || traveller.waiting.length > 0)

      for (const kerbed of kerbs[p.id] ?? []) {
        const key = `${p.id} ${kerbed.parks}`

        keep.add(key)
        if (!busy) this.stand(key, p, kerbed)
      }

      if (busy) for (const key of this.parked.keys()) if (key.startsWith(`${p.id} `)) keep.add(key)
    }

    for (const key of this.parked.keys()) if (!keep.has(key)) this.retire(key)
  }

  private stand(key: string, p: PersonGlance, { vehicle, parks, bay }: Kerbed) {
    const known = this.parked.get(key)

    if (known?.vehicle === vehicle && Math.hypot(known.at.x - bay.x, known.at.z - bay.z) < 0.5) return

    this.retire(key)

    const parked = new Parked(bay, vehicle, false)

    parked.owner = dressed(p)
    if (parks === 'boat' && p.place === 'sea') parked.who = parked.owner

    this.parked.set(key, parked)
  }

  private retire(key: string) {
    const parked = this.parked.get(key)

    if (!parked) return

    parked.leave()
    this.parked.delete(key)
    this.gone.push(parked)
  }

  /** How far to pull out to get past whatever's parked along this side of the road. */
  private room({ lane, heading }: Mover) {
    if (heading.x > -0.9) return 0

    const near = this.standing.some(
      (p) =>
        p.at.z < lane.z &&
        lane.z - p.at.z < 3 &&
        lane.x - p.at.x < 11 &&
        lane.x - p.at.x > -5 &&
        /runabout|tourer|taxi/.test(p.vehicle),
    )

    return near ? 1.5 : 0
  }

  private crawl(babies: PersonGlance[]) {
    for (const id of this.crawlers.keys()) if (!babies.some((b) => b.id === id)) this.crawlers.delete(id)

    for (const baby of babies)
      if (!this.crawlers.has(baby.id))
        this.crawlers.set(baby.id, this.endless(new Mover(new Walk(rounded(SANDS, 1)), 0.28, dressed(baby), 'crawl')))
  }

  private sailing(vehicle: string, loop: Point[], random: () => number) {
    const round = rounded([...loop, ...loop.slice(0, 2)], 9).slice(1, -1)
    const who: Dressed = rider(random)

    return this.endless(
      new Mover(new Walk([...round, round[0]!]), SPEEDS[vehicle.split('-')[0] as Riding['model']], who, 'sit', vehicle),
    )
  }

  private endless(mover: Mover) {
    mover.endless = true

    return mover
  }

  private get taxis() {
    return [...this.travellers.values()].flatMap(({ errand }) => errand?.taxis ?? [])
  }

  private stages<T extends Stage>(kind: abstract new (...args: never[]) => T): T[] {
    return this.journeys.flatMap(([, now]) => (now instanceof kind ? [now] : []))
  }

  private placedOnes(): Placed[] {
    return [...this.street.movers, ...this.taxis, ...this.journeys.map(([, now]) => now)]
  }

  /** Says who's on their way or in someone's arms, when that has changed. */
  private tell() {
    this.carried.clear()
    for (const [id, { errand }] of this.travellers)
      if (errand && !errand.arrived) for (const baby of errand.babies) this.carried.set(baby.id, id)

    const together = this.embracing.flatMap((c) => c.lovers.map((l) => l.id))
    const travelling = [...this.journeys.map(([id]) => id), ...this.carried.keys(), ...together].sort()
    const key = travelling.join()

    if (key === this.told) return

    this.told = key
    this.changed(new Set(travelling))
  }
}
