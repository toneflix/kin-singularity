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
  type Point,
  type Weather,
} from '@singularity/shared'
import { dressed, stranger } from './dress.ts'
import { Mover } from './movers.ts'
import type { Act, Dressed } from './Pictures.ts'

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

interface Known {
  place: PlaceId
  riding: Riding | null
}

/** Everyone and everything on the move: characters on their way, passers-by, traffic, boats and the tram. */
export class StreetLife {
  readonly travellers = new Map<string, Mover>()
  passersBy: Mover[] = []
  traffic: Mover[] = []
  boats: Mover[] = []
  crawlers = new Map<string, Mover>()
  tram = 0
  private readonly streets = new Streets()
  private readonly known = new Map<string, Known>()
  /** Babies being carried, and who has them. */
  private readonly carried = new Map<string, string>()
  private clock = Math.random() * 60

  constructor(private readonly changed: (travelling: ReadonlySet<string>) => void) {
    this.boats = SAILING.map(({ vehicle, loop }) => this.sailing(vehicle, loop))
  }

  /** Sends off anyone whose place has changed since the last time. */
  update(people: readonly PersonGlance[], still: boolean) {
    const left: { p: PersonGlance; from: Known }[] = []

    for (const p of people) {
      const before = this.known.get(p.id)

      this.known.set(p.id, { place: p.place, riding: p.riding })
      if (!p.alive) this.travellers.delete(p.id)
      else if (before && before.place !== p.place && !still) left.push({ p, from: before })
    }

    const isBaby = (p: PersonGlance) => stageOf(p.age).id === 'baby'

    for (const { p, from } of left.filter((l) => !isBaby(l.p))) {
      const along = left.filter((l) => isBaby(l.p) && l.from.place === from.place && l.p.place === p.place)

      this.send(
        p,
        from,
        along.filter((l) => !this.carried.has(l.p.id)).map((l) => l.p),
      )
    }

    this.crawl(people.filter((p) => p.alive && !p.asleep && p.place === 'beach' && isBaby(p)))
    this.tell()
  }

  step(seconds: number, time: number, weather: Weather) {
    this.clock += seconds
    this.tram = tramAt(this.clock)

    let arrived = false

    for (const [id, mover] of this.travellers) {
      this.advance(mover, seconds)
      if (!mover.done) continue

      this.travellers.delete(id)
      arrived = true
    }

    if (arrived) this.tell()

    const busy = this.business(time, weather)

    this.passersBy = this.refill(this.passersBy, Math.round(26 * busy), () => this.passerBy())
    this.traffic = this.refill(this.traffic, Math.round(13 * busy), () => this.driver())
    for (const mover of [...this.passersBy, ...this.traffic]) this.advance(mover, seconds)

    for (const mover of [...this.boats, ...this.crawlers.values()]) {
      mover.step(seconds)
      if (mover.done) mover.gone = 0
    }
  }

  /** How full the streets are, from 0 to 1. */
  private business(time: number, weather: Weather) {
    const h = hourOf(time)
    const hour = h < 5 ? 0.15 : h < 7 ? 0.5 : h < 20 ? 1 : h < 23 ? 0.55 : 0.3

    return hour * (isWet(weather) ? 0.6 : 1)
  }

  private refill(movers: Mover[], most: number, make: () => Mover) {
    const on = movers.filter((m) => !m.done)

    if (on.length < most) on.push(make())

    return on
  }

  private advance(mover: Mover, seconds: number) {
    if (mover.afloat || !this.blocked(mover)) {
      mover.waited = 0

      return mover.step(seconds)
    }

    mover.age += seconds
    mover.waited += seconds
    if (mover.waited > 4) mover.step(seconds)
  }

  /** Whether the tram, a car or someone crossing is in the way. */
  private blocked(mover: Mover) {
    const { at, heading } = mover
    const reach = mover.vehicle ? 5 : 2.5
    const next = at.z + heading.z * reach

    if (Math.abs(at.z - TRACK.z) > 2 && (at.z - TRACK.z) * (next - TRACK.z) < 0 && Math.abs(at.x - this.tram) < 17)
      return true

    if (!mover.vehicle) return false

    const others = [...this.traffic, ...this.travellers.values(), ...this.passersBy]
    const long = /bicycle|scooter/.test(mover.vehicle) ? 3.5 : 6

    return others.some((o) => {
      if (o === mover || o.afloat) return false

      const [dx, dz] = [o.at.x - at.x, o.at.z - at.z]
      const front = dx * heading.x + dz * heading.z
      const aside = Math.abs(dx * heading.z - dz * heading.x)

      return front > 0.2 && front < (o.vehicle ? long + 1.5 : long) && aside < 1.5
    })
  }

  private send(p: PersonGlance, from: Known, babies: PersonGlance[]) {
    const afloat = p.place === 'sea' || from.place === 'sea'
    const riding = from.place === 'sea' ? (from.riding ?? p.riding) : p.riding
    const ride = afloat ? (riding ?? { model: 'motorboat', colour: 'white' }) : riding
    const vehicle = ride && `${ride.model}-${ride.colour}`
    const now = this.travellers.get(p.id)
    const start = now && now.afloat === afloat && !!now.vehicle === !!vehicle ? now.at : DOORS[from.place]
    const walk = new Walk(this.streets.between(start, DOORS[p.place], afloat ? 'water' : vehicle ? 'road' : 'foot'))

    if (walk.length < 1) return void this.travellers.delete(p.id)

    const usual = ride ? SPEEDS[ride.model] : 1.9
    const speed = Math.max(usual, walk.length / LONGEST)
    const baby = ride ? undefined : babies[0]
    const act: Act = ride ? (riderAct(ride.model) ?? 'sit') : baby ? 'carry' : speed > 3 ? 'run' : 'walk'
    const who = baby ? this.holding(dressed(p), baby) : dressed(p)

    this.travellers.set(p.id, new Mover(walk, speed, who, act, vehicle))
    for (const b of babies) this.carried.set(b.id, p.id)
  }

  private holding = (who: Dressed, baby: PersonGlance): Dressed => ({
    ...who,
    layers: [
      ...who.layers,
      { name: 'bundle', colour: dressed(baby).layers[1]!.colour },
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
    const who = stranger()
    const walk = new Walk(this.streets.wander('foot', 90 + Math.random() * 120))
    const mover = new Mover(walk, 1.3 + Math.random() * 0.5, who, 'walk')

    mover.step((Math.random() * walk.length * 0.7) / mover.speed)
    mover.age = 0

    return mover
  }

  private driver() {
    const vehicle = pick(TRAFFIC)
    const act = riderAct(vehicle)
    let mover: Mover

    do {
      const walk = new Walk(this.streets.wander('road', 300))

      mover = new Mover(
        walk,
        SPEEDS[vehicle.split('-')[0] as Riding['model']] * (0.8 + Math.random() * 0.2),
        this.rider(),
        act ?? 'sit',
        vehicle,
      )
      mover.step((Math.random() * walk.length * 0.5) / mover.speed)
    } while (this.traffic.some((o) => gap(o.at, mover.at) < 8))

    mover.age = 0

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
    for (const [baby, by] of this.carried) if (!this.travellers.has(by)) this.carried.delete(baby)

    this.changed(new Set([...this.travellers.keys(), ...this.carried.keys()]))
  }
}
