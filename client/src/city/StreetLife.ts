import {
  DOORS,
  Streets,
  TRACK,
  Walk,
  gap,
  hourOf,
  isWet,
  rounded,
  stageOf,
  tramAt,
  type PersonGlance,
  type PlaceId,
  type Riding,
  type Bay,
  type Parks,
  type Point,
  type Weather,
} from '@singularity/shared'
import { dressed, stranger } from './dress.ts'
import { Boarding, Hailing, Mover, Parked, type Stage } from './movers.ts'
import type { Dressed } from './Doll.ts'
import type { Act } from './Figures.ts'

/** The longest anyone takes to cross the city, in seconds. */
const LONGEST = 60

const SPEEDS: Record<Riding['model'], number> = {
  bicycle: 5,
  scooter: 7.5,
  runabout: 9,
  tourer: 10,
  taxi: 9,
  motorboat: 4,
  sailboat: 2.4,
}

const TRAFFIC = [
  'runabout-red',
  'runabout-blue',
  'runabout-teal',
  'tourer-cream',
  'tourer-blue',
  'taxi-yellow',
  'taxi-yellow',
  'bicycle-teal',
  'bicycle-red',
  'scooter-teal',
]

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

const riderAct = (vehicle: string): Act | null =>
  vehicle.startsWith('bicycle') ? 'ride' : vehicle.startsWith('scooter') ? 'scoot' : null

const pick = <T>(from: readonly T[]) => from[Math.floor(Math.random() * from.length)]!

/** How long something stays at the kerb once its rider has gone on without it, in seconds. */
const LEFT = 600

/** How fast people walk when there's no hurry. */
const STROLL = 1.9

/** What people go out to sea in when they don't have a boat. */
const ROWING: Riding = { model: 'motorboat', colour: 'white' }

/** Which way something points when it gets to the end of its route. */
function ending(way: readonly Point[]): Point {
  const [a, b] = [way.at(-2)!, way.at(-1)!]

  return { x: Math.sign(b.x - a.x) || 1, z: 0 }
}

const parksAs = (vehicle: string): Parks =>
  /boat/.test(vehicle) ? 'boat' : /bicycle|scooter/.test(vehicle) ? 'bike' : 'car'

const isBaby = (p: PersonGlance) => stageOf(p.age).id === 'baby'

/** The taxi belongs to its driver. Anyone else in it is a passenger. */
const isPassenger = (p: PersonGlance, ride: Riding) => ride.model === 'taxi' && !/taxi/.test(p.job)

interface Known {
  place: PlaceId
  riding: Riding | null
}

/** A change of place that still has to be shown. */
interface Trip {
  p: PersonGlance
  from: Known
  babies: PersonGlance[]
}

interface Leg {
  seconds: number
  make: (hurry: number) => Stage
  /** What happens once it's over. */
  then?: () => unknown
}

/** Someone's way from one place to another, one part at a time. */
interface Journey {
  to: PlaceId
  now: Stage
  leg: Leg
  next: Leg[]
  /** How many times faster than usual they go, so it doesn't take all day. */
  hurry: number
  /** Where they'll park. */
  end: Point | null
  /** Nothing but walking, so it can change direction at any moment. */
  walking: boolean
}

/** Everyone and everything on the move: characters on their way, passers-by, traffic, boats and the tram. */
export class StreetLife {
  readonly journeys = new Map<string, Journey>()
  /** What characters have left at the kerb or at a pier, by who left it. */
  readonly parked = new Map<string, Parked>()
  readonly passersBy: Mover[] = []
  readonly traffic: Mover[] = []
  boats: Mover[] = []
  crawlers = new Map<string, Mover>()
  tram = 0
  private started = false
  private gone: Parked[] = []
  /** Taxis on their way to or from someone. */
  private taxis: Mover[] = []
  private readonly streets = new Streets()
  private readonly known = new Map<string, Known>()
  /** Trips that start once the one before is over. */
  private readonly waiting = new Map<string, Trip>()
  /** Babies being carried, and who has them. */
  private readonly carried = new Map<string, string>()
  private clock = Math.random() * 60

  constructor(private readonly changed: (travelling: ReadonlySet<string>) => void) {
    this.boats = SAILING.map(({ vehicle, loop }) => this.sailing(vehicle, loop))
  }

  /** Everyone and everything that's moving along. */
  get movers(): Mover[] {
    const travelling = [...this.journeys.values()].flatMap(({ now }) => (now instanceof Mover ? [now] : []))

    return [...this.passersBy, ...this.traffic, ...this.taxis, ...this.boats, ...this.crawlers.values(), ...travelling]
  }

  get boarding(): Boarding[] {
    return [...this.journeys.values()].flatMap(({ now }) => (now instanceof Boarding ? [now] : []))
  }

  get hailing(): Hailing[] {
    return [...this.journeys.values()].flatMap(({ now }) => (now instanceof Hailing ? [now] : []))
  }

  get standing(): Parked[] {
    return [...this.parked.values(), ...this.gone]
  }

  /** Whoever has this person in their arms, or the person themselves. */
  holderOf(id: string) {
    return this.carried.get(id) ?? id
  }

  /** Where someone on their way is right now, or null if they aren't going anywhere. */
  whereabouts(id: string): Point | null {
    return this.journeys.get(this.holderOf(id))?.now.at ?? null
  }

  /**
   * Sends off anyone whose place has changed since the last time, and forgets whoever isn't in view any more.
   * `arriving` says where people who've just come into view set off from.
   */
  update(people: readonly PersonGlance[], still: boolean, arriving: Record<string, PlaceId> = {}) {
    const left: Omit<Trip, 'babies'>[] = []
    const here = new Set(people.map((p) => p.id))

    for (const id of this.known.keys()) if (!here.has(id)) this.lose(id)

    for (const p of people) {
      const from = arriving[p.id]
      const before = this.known.get(p.id) ?? (from && { place: from, riding: p.riding })

      this.known.set(p.id, { place: p.place, riding: p.riding })
      if (!p.alive) this.forget(p.id)
      else if (!before || (still && before.place !== p.place)) this.settle(p)
      else if (before.place !== p.place) left.push({ p, from: before })
    }

    for (const { p, from } of left.filter((l) => !isBaby(l.p))) {
      const along = left.filter((l) => isBaby(l.p) && l.from.place === from.place && l.p.place === p.place)

      this.send({ p, from, babies: along.filter((l) => !this.carried.has(l.p.id)).map((l) => l.p) })
    }

    this.crawl(people.filter((p) => p.alive && !p.asleep && p.place === 'beach' && isBaby(p)))
    this.tell()
  }

  step(seconds: number, time: number, weather: Weather) {
    this.clock += seconds
    this.tram = tramAt(this.clock)

    for (const [id, journey] of this.journeys) this.carryOn(id, journey, seconds)

    const busy = this.business(time, weather)

    this.fill(this.passersBy, Math.round(44 * busy), () => this.passerBy())
    this.fill(this.traffic, Math.round(18 * busy), () => this.driver())
    this.started = true
    for (const mover of [...this.passersBy, ...this.traffic, ...this.taxis]) this.advance(mover, seconds)

    for (const mover of [...this.boats, ...this.crawlers.values()]) {
      mover.step(seconds)
      if (mover.done) mover.gone = 0
    }

    for (const parked of this.standing) parked.step(seconds)
    this.clear()

    this.taxis = this.taxis.filter((t) => !t.done)
    this.gone = this.gone.filter((p) => !p.gone)
  }

  private carryOn(id: string, journey: Journey, seconds: number) {
    const { now } = journey

    if (now instanceof Mover) this.advance(now, seconds)
    else now.step(seconds)

    if (!now.done) return

    journey.leg.then?.()

    const next = journey.next.shift()

    if (next) {
      journey.leg = next
      journey.now = next.make(journey.hurry)

      return
    }

    this.journeys.delete(id)

    const trip = this.waiting.get(id)

    this.waiting.delete(id)
    if (trip && trip.p.place !== journey.to) this.send({ ...trip, from: { ...trip.from, place: journey.to } })

    this.tell()
  }

  /** How full the streets are, from 0 to 1. */
  private business(time: number, weather: Weather) {
    const h = hourOf(time)
    const hour = h < 5 ? 0.15 : h < 7 ? 0.5 : h < 20 ? 1 : h < 23 ? 0.55 : 0.3

    return hour * (isWet(weather) ? 0.6 : 1)
  }

  /** Replaces whoever has left. The first time, everyone's already out and about. */
  private fill(movers: Mover[], most: number, make: () => Mover) {
    for (const mover of movers.filter((m) => m.done)) movers.splice(movers.indexOf(mover), 1)

    for (let tries = this.started ? 1 : most; tries && movers.length < most; tries--) {
      const mover = make()

      if (!this.started) mover.step((Math.random() * 0.8 * mover.walk.length) / mover.speed)
      if (!mover.vehicle || movers.every((o) => gap(o.at, mover.at) > 10)) movers.push(mover)
    }
  }

  private advance(mover: Mover, seconds: number) {
    if (mover.vehicle && !mover.afloat) mover.lean(this.room(mover), seconds)

    if (mover.afloat || !this.blocked(mover)) {
      mover.waited = 0

      return mover.step(seconds)
    }

    mover.age += seconds
    mover.waited += seconds
    if (mover.waited > 6) mover.step(seconds)
  }

  /** How far to pull out to get past whatever's parked along this side of the road. */
  private room({ at, heading }: Mover) {
    if (heading.x > -0.9) return 0

    const near = [...this.standing, ...this.movers.filter((m) => m.leaving)].some(
      (p) =>
        p.at.z < at.z &&
        at.z - p.at.z < 3 &&
        at.x - p.at.x < 11 &&
        at.x - p.at.x > -5 &&
        /runabout|tourer|taxi/.test(p.vehicle ?? ''),
    )

    return near ? 1.5 : 0
  }

  /** Whether the tram, a car or someone crossing is in the way. */
  private blocked(mover: Mover) {
    const { at, heading } = mover
    const reach = mover.vehicle ? 5 : 2.5
    const next = at.z + heading.z * reach

    if (Math.abs(at.z - TRACK.z) > 2 && (at.z - TRACK.z) * (next - TRACK.z) < 0 && Math.abs(at.x - this.tram) < 17)
      return true

    if (!mover.vehicle) return false

    const others: (Mover | Boarding)[] = [...this.movers, ...this.boarding]
    const long = /bicycle|scooter/.test(mover.vehicle) ? 3.5 : 6

    return others.some((o) => {
      if (o === mover || (o instanceof Mover && o.afloat)) return false

      const driven = o instanceof Mover && o.vehicle

      const [dx, dz] = [o.at.x - at.x, o.at.z - at.z]
      const coming = driven && !o.leaving && dx * o.heading.x < 3

      if (mover.leaving && coming && Math.hypot(dx, dz) < 10 && Math.abs(dz) < 4) return true

      const front = dx * heading.x + dz * heading.z
      const aside = Math.abs(dx * heading.z - dz * heading.x)

      return front > 0.2 && front < (driven ? long + 1.5 : long) && aside < 1.5
    })
  }

  private send(trip: Trip) {
    const { p, from, babies } = trip
    const ride = this.rideFor(p, from)
    const now = this.journeys.get(p.id)

    for (const baby of babies) this.carried.set(baby.id, p.id)

    if (now && (ride || !now.walking)) {
      const first = this.waiting.get(p.id)?.from ?? from

      return void this.waiting.set(p.id, { ...trip, from: first })
    }

    const who = babies[0] ? this.holding(dressed(p), babies[0]) : dressed(p)
    const walk = () => [this.onFoot(this.streets.between(now?.now.at ?? DOORS[from.place], DOORS[p.place]), who)]
    const { legs, end } = ride ? this.riding(p, from.place, ride, who) : { legs: walk(), end: null }
    const hurry = Math.max(1, legs.reduce((sum, leg) => sum + leg.seconds, 0) / LONGEST)
    const [first, ...next] = legs

    this.journeys.set(p.id, { to: p.place, now: first!.make(hurry), leg: first!, next, hurry, end, walking: !ride })
  }

  private rideFor(p: PersonGlance, from: Known): Riding | null {
    if (from.place === 'sea') return from.riding ?? ROWING

    return p.riding ?? (p.place === 'sea' ? ROWING : null)
  }

  /** Walking to a vehicle, getting in, riding, parking, getting out and walking on. */
  private riding(p: PersonGlance, from: PlaceId, ride: Riding, who: Dressed): { legs: Leg[]; end: Bay } {
    const { streets } = this
    const vehicle = `${ride.model}-${ride.colour}`
    const rider = dressed(p)
    const passenger = isPassenger(p, ride)
    const key = this.keyOf(p.id, passenger ? 'taxi' : parksAs(vehicle))
    const start = passenger ? this.called(from, vehicle) : this.fetched(key, from, vehicle)
    const end = streets.bay(p.place, parksAs(vehicle), [...this.taken(), start.bay])
    const way = parksAs(vehicle) === 'boat' ? streets.sail(start.bay, end) : streets.ride(start.bay, end)
    const speed = SPEEDS[ride.model]

    end.heading = ending(way)

    const parked = new Parked(end, vehicle, false)
    const legs: Leg[] = []

    start.owner = parked.owner = rider

    if (from !== 'sea') {
      legs.push(this.onFoot(this.toward(DOORS[from], start), who, { vanishes: false }))
      if (passenger) legs.push(this.waitingFor(key, start, who))

      legs.push({ seconds: 2, make: () => new Boarding(rider, start, false) })
    }

    legs.push({
      seconds: new Walk(way).length / speed,
      make: (hurry) => {
        this.parked.delete(key)

        return this.onRoad(way, speed * hurry, rider, vehicle)
      },
      then: () => this.parked.set(key, parked),
    })

    if (p.place === 'sea') {
      parked.who = rider

      return { legs, end }
    }

    legs.push({
      seconds: 2,
      make: () => new Boarding(rider, parked, true),
      then: () => passenger && this.driveOff(key, parked),
    })
    legs.push(this.onFoot(this.toward(DOORS[p.place], parked).reverse(), who, { appears: false }))

    return { legs, end }
  }

  /** From a door to where someone gets into something. */
  private toward(door: Point, { beside: { at, round } }: Parked): Point[] {
    return [...this.streets.between(door, round[0] ?? at), ...round.slice(1), ...(round.length ? [at] : [])]
  }

  private onFoot(way: Point[], who: Dressed, { appears = true, vanishes = true } = {}): Leg {
    const walk = new Walk(way)
    const carrying = who.layers.some((l) => l.name === 'bundle')

    return {
      seconds: walk.length / STROLL,
      make: (hurry) => {
        const speed = STROLL * hurry
        const mover = new Mover(walk, speed, who, carrying ? 'carry' : speed > 3 ? 'run' : 'walk')

        return Object.assign(mover, { appears, vanishes })
      },
    }
  }

  private onRoad(way: Point[], speed: number, rider: Dressed | null, vehicle: string) {
    const mover = new Mover(new Walk(way), speed, rider, riderAct(vehicle) ?? 'sit', vehicle)

    return Object.assign(mover, { appears: false, vanishes: false, parks: true })
  }

  /** A taxi that will stop outside. */
  private called(from: PlaceId, vehicle: string) {
    const bay = this.streets.bay(from, 'car', this.taken())

    bay.heading = ending(this.streets.arrive(bay))

    return new Parked(bay, vehicle, false)
  }

  private waitingFor(key: string, start: Parked, who: Dressed): Leg {
    return {
      seconds: 10,
      make: () => {
        const taxi = this.onRoad(this.streets.arrive(start.bay), SPEEDS.taxi * 1.4, null, start.vehicle)

        this.taxis.push(taxi)

        return new Hailing(who, start.beside.round[0]!, taxi)
      },
      then: () => this.parked.set(key, start),
    }
  }

  private driveOff(key: string, { bay, vehicle }: Parked) {
    this.parked.delete(key)
    this.taxis.push(this.onRoad(this.streets.leave(bay), SPEEDS.taxi, null, vehicle))
  }

  /** Whatever someone parked last time, or the same thing at the nearest kerb if that's too far to walk. */
  private fetched(key: string, from: PlaceId, vehicle: string) {
    const known = this.parked.get(key)

    if (known?.vehicle === vehicle && (from === 'sea' || gap(known.at, DOORS[from]) < 90)) return known

    this.retire(key)

    const parked = new Parked(this.streets.bay(from, parksAs(vehicle), this.taken()), vehicle, true)

    this.parked.set(key, parked)

    return parked
  }

  /** Puts someone straight where they are, with whatever they came in. */
  private settle(p: PersonGlance) {
    const ride = p.riding ?? (p.place === 'sea' ? ROWING : null)

    this.journeys.delete(p.id)
    this.waiting.delete(p.id)
    if (!ride || isPassenger(p, ride)) return

    const vehicle = `${ride.model}-${ride.colour}`
    const key = this.keyOf(p.id, parksAs(vehicle))

    this.parked.delete(key)

    const parked = new Parked(this.streets.bay(p.place, parksAs(vehicle), this.taken()), vehicle, false)

    parked.owner = dressed(p)
    if (p.place === 'sea') parked.who = parked.owner

    this.parked.set(key, parked)
  }

  private lose(id: string) {
    this.forget(id)
    this.known.delete(id)
    this.carried.delete(id)
    this.crawlers.delete(id)
  }

  private forget(id: string) {
    this.journeys.delete(id)
    this.waiting.delete(id)
    for (const parks of ['car', 'bike', 'boat', 'taxi'] as const) this.retire(this.keyOf(id, parks))
  }

  /** Takes away what's been left behind for a long time. */
  private clear() {
    for (const [id, { riding }] of this.known) {
      if (this.journeys.has(id)) continue

      const using = riding && `${riding.model}-${riding.colour}`

      for (const parks of ['car', 'bike', 'boat'] as const) {
        const key = this.keyOf(id, parks)
        const parked = this.parked.get(key)

        if (parked && parked.vehicle !== using && !parked.who && parked.age > LEFT) this.retire(key)
      }
    }
  }

  private retire(key: string) {
    const parked = this.parked.get(key)

    if (!parked) return

    parked.leave()
    this.parked.delete(key)
    this.gone.push(parked)
  }

  private keyOf = (id: string, parks: Parks | 'taxi') => `${id} ${parks}`

  /** Every spot where something's parked, or about to be. */
  private taken(): Point[] {
    return [...this.standing.map((p) => p.at), ...[...this.journeys.values()].flatMap(({ end }) => (end ? [end] : []))]
  }

  private holding = (who: Dressed, baby: PersonGlance): Dressed => ({
    ...who,
    layers: [
      ...who.layers,
      { name: 'bundle', colour: dressed(baby).layers.find((l) => l.name === 'romper')!.colour },
      { name: `bundle-${baby.look.skin}` },
    ],
  })

  private crawl(babies: PersonGlance[]) {
    for (const id of this.crawlers.keys()) if (!babies.some((b) => b.id === id)) this.crawlers.delete(id)

    for (const baby of babies) {
      if (this.crawlers.has(baby.id)) continue

      const loop = [
        { x: 44, z: 32 },
        { x: 48, z: 31.5 },
        { x: 49, z: 35 },
        { x: 44.5, z: 36 },
        { x: 44, z: 32 },
      ]

      this.crawlers.set(baby.id, this.endless(new Mover(new Walk(rounded(loop, 1)), 0.28, dressed(baby), 'crawl')))
    }
  }

  private passerBy() {
    return new Mover(new Walk(this.streets.outing()), 1.3 + Math.random() * 0.5, stranger(), 'walk')
  }

  private driver() {
    const vehicle = pick(TRAFFIC)
    const speed = SPEEDS[vehicle.split('-')[0] as Riding['model']] * (0.8 + Math.random() * 0.2)
    const mover = new Mover(new Walk(this.streets.drive()), speed, this.rider(), riderAct(vehicle) ?? 'sit', vehicle)

    mover.appears = mover.vanishes = false

    return mover
  }

  /** Children only ride bicycles they fit, so traffic is all grown-ups. */
  private rider() {
    let who = stranger()

    while (who.body === 'child') who = stranger()

    return who
  }

  private sailing(vehicle: string, loop: Point[]) {
    const round = rounded([...loop, ...loop.slice(0, 2)], 9).slice(1, -1)

    return this.endless(
      new Mover(
        new Walk([...round, round[0]!]),
        SPEEDS[vehicle.split('-')[0] as Riding['model']],
        this.rider(),
        'sit',
        vehicle,
      ),
    )
  }

  private endless(mover: Mover) {
    mover.endless = true

    return mover
  }

  private tell() {
    for (const [baby, by] of this.carried) if (!this.journeys.has(by)) this.carried.delete(baby)

    this.changed(new Set([...this.journeys.keys(), ...this.carried.keys()]))
  }
}
