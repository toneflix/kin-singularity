import { TRACK, isCovered, isWet, stageOf, type PersonGlance, type Weather } from '@singularity/shared'
import { Vector3, type Camera, type Scene } from 'three'
import type { Act, Body, Dressed } from './cast.ts'
import { between, clinch } from './clinch.ts'
import { ARMS_LENGTH, type Couple } from './Couple.ts'
import { Doll, type Visible } from './Doll.ts'
import { dressed } from './dress.ts'
import { Figure } from './Figures.ts'
import { LoveBubble } from './LoveBubble.ts'
import { LARGER, type Boarding, type Mover, type Parked, type Placed } from './movers.ts'
import { Garage, Ride } from './Ride.ts'
import { standingAt } from './standing.ts'
import type { StreetLife } from './StreetLife.ts'
import { WATER, footing } from './town/shape.ts'

/** Children ride a smaller bicycle. */
const SMALL = 0.76

/** Nobody can be seen inside these. */
const CLOSED = /runabout|taxi/

/** Where the driver sits, when that isn't right in the middle: how far to the right, up and back. */
const SEATS: Record<string, { right: number; up: number; back: number }> = { tourer: { right: 0.35, up: 0.4, back: 0.12 } }

/** How deep boats sit in the water. */
const DRAUGHT = 0.2

/** Closer than this many metres, everyone's drawn with all their details. */
const CLOSE = 42

const BODIES: Body[] = ['soft', 'strong', 'child', 'baby']
export const FILES = ['vehicles', ...BODIES]

/** Something on the stage, and whether it still belongs there. */
interface Turn<T> {
  made: T
  used: number
}

/** Somebody at a place outdoors. */
interface Stander {
  who: Dressed
  key: string
  n: number
  person: PersonGlance
  sheltered: boolean
}

/** Puts everyone and everything that StreetLife moves on the stage. */
export class Troupe {
  private readonly dolls = new Map<string, Turn<Doll>>()
  private readonly rides = new Map<object, Turn<Ride>>()
  private readonly bubbles = new Map<object, Turn<LoveBubble>>()
  private readonly names = new WeakMap<Dressed, number>()
  private readonly heads = new Map<string, Vector3>()
  private readonly steps = new WeakMap<object, number>()
  private standers: Stander[] = []
  private readonly tram: Ride
  private round = 0
  private named = 0
  private clock = 0
  private wet = false
  private night = 0

  private constructor(
    private readonly scene: Scene,
    private readonly shades: Scene,
    /** Everyone's bodies, by kind. */
    readonly figures: Record<Body, Figure>,
    private readonly garage: Garage,
  ) {
    this.tram = new Ride(garage, 'tram')
    this.enter(this.tram)
  }

  /** Loads everyone's figures, and calls `arrived` after each one. */
  static async gather(scene: Scene, shades: Scene, arrived: () => void) {
    const load = async (name: string) => {
      const figure = await Figure.load(name)

      arrived()

      return figure
    }
    const [vehicles, ...people] = await Promise.all(FILES.map(load))
    const figures = Object.fromEntries(BODIES.map((body, i) => [body, people[i]!])) as Record<Body, Figure>

    return new Troupe(scene, shades, figures, new Garage(vehicles!))
  }

  /** Decides who's standing about outdoors. Everyone else is indoors or on their way. */
  stand(people: readonly PersonGlance[], travelling: ReadonlySet<string>, spots: Record<string, number>, weather: Weather) {
    const before = new Map(this.standers.map((s) => [s.person.id, s]))

    this.standers = people
      .filter((p) => p.alive && !p.asleep && !travelling.has(p.id) && stageOf(p.age).id !== 'baby')
      .flatMap((person) => {
        const known = before.get(person.id)
        const n = spots[person.id] ?? (known?.person.place === person.place ? known.n : null)

        if (n === null || !standingAt(person.place, n)) return []

        const key = JSON.stringify([person.look, person.wearing, Math.floor(person.age)])

        return {
          person,
          key,
          n,
          who: known?.key === key ? known.who : dressed(person),
          sheltered: isWet(weather) && !isCovered(person.place),
        }
      })
  }

  /** Whether someone can be seen outdoors right now. */
  seen = (id: string) => this.heads.has(id)

  /** Everyone who's out in the city. */
  get out() {
    return [...this.dolls.values()].map(({ made }) => made)
  }

  /** Just above someone's head, or nothing when they're out of sight. */
  headOf = (id: string) => this.heads.get(id) ?? null

  /** `clock` is in seconds, and the same on every screen. */
  play(life: StreetLife, clock: number, night: number, weather: Weather, camera: Camera) {
    this.round++
    this.clock = clock
    this.night = night
    this.wet = isWet(weather)
    this.heads.clear()

    for (const mover of life.movers) this.mover(mover, camera)
    for (const h of life.hailing) this.doll(h.who, h, 'stand', 0, camera)
    for (const parked of life.standing) this.parked(parked, camera)
    for (const boarding of life.boarding) this.boarding(boarding, camera)
    for (const [id, now] of life.journeys) this.over(id, now, this.wet ? 3.2 : 2.5)
    for (const [id, crawler] of life.crawlers) this.over(id, crawler, 0.9)
    for (const [key, parked] of life.parked) if (parked.who) this.over(key.replace(/ boat$/, ''), parked, 2.2)
    for (const couple of life.embracing) this.couple(couple, camera)
    for (const s of this.standers) this.stander(s, camera)

    this.tram.put(life.tram, 0.06, TRACK.z, { x: 1, z: 0 }, 1)
    this.tram.detail(camera.position.distanceTo(this.tram.root.position) < CLOSE * 2)
    this.sweep()
  }

  dispose() {
    for (const { made } of [...this.dolls.values(), ...this.rides.values(), ...this.bubbles.values()]) this.leave(made)
    this.leave(this.tram)
    this.garage.dispose()
  }

  private mover(mover: Mover, camera: Camera) {
    const { vehicle, who } = mover

    if (!vehicle) {
      if (!who) return

      const waiting = mover.waited > 0
      const doll = this.doll(who, mover, waiting ? 'stand' : mover.act, 0, camera)

      if (!waiting) doll.pose(mover.act, mover.gone / (doll.stride(mover.act) * who.size * LARGER))

      return
    }

    const ride = this.ride(mover, vehicle, who, camera)
    const near = Math.min(1, mover.gone / 4)

    ride.going(mover.afloat ? near : this.night)
    if (who && !CLOSED.test(vehicle)) this.seated(mover, who, mover.act, mover.gone / 4.5, ride, camera, vehicle)
  }

  private parked(parked: Parked, camera: Camera) {
    const ride = this.ride(parked, parked.vehicle, parked.owner, camera)

    ride.going(0)
    ride.open(parked.door)
    if (parked.who) this.seated(parked, parked.who, 'sit', 0, ride, camera, parked.vehicle)
  }

  private seated(placed: Placed, who: Dressed, act: Act, share: number, ride: Ride, camera: Camera, vehicle: string) {
    const drives = vehicle.split('-')[0]! in SEATS
    const doll = this.doll(who, placed, drives ? 'drive' : act, share, camera, ride.root.position.y)

    this.settle(doll, placed, vehicle, 1)

    doll.root.rotation.z = ride.root.rotation.x
  }

  private boarding(boarding: Boarding, camera: Camera) {
    const { who, seated, act, parked, at } = boarding
    const deck = this.floor(parked, parked.vehicle)
    const doll = this.doll(who, boarding, seated > 0 ? act : 'stand', seated, camera, footing(at.x, at.z) * (1 - seated) + deck * seated)

    this.settle(doll, boarding, parked.vehicle, seated)
    doll.fade(Math.max(0, parked.shown * boarding.shown))
  }

  /** Moves someone over to the driver's seat, from 0 for not yet to 1 for all the way. */
  private settle(doll: Doll, { heading }: Placed, vehicle: string, share: number) {
    const seat = SEATS[vehicle.split('-')[0]!]

    if (!seat) return

    const [right, up, back] = [seat.right, seat.up, seat.back].map((by) => by * LARGER * share) as [number, number, number]

    for (const group of [doll.root, doll.shade]) {
      group.position.x -= heading.z * right + heading.x * back
      group.position.z += heading.x * right - heading.z * back
      group.position.y += up
    }
  }

  /** Two people walking up to each other, in each other's arms, or behind their love bubble. */
  private couple(couple: Couple, camera: Camera) {
    const { lovers, middle, held, bubble, hidden, since } = couple
    const ground = footing(middle.x, middle.z)

    if (bubble !== null) {
      const known = this.bubbles.get(couple)
      const made = known?.made ?? new LoveBubble()

      if (!known) this.enter(made)

      this.bubbles.set(couple, { made, used: this.round })
      made.play({ ...middle, y: ground }, bubble, Math.atan2(camera.position.x - middle.x, camera.position.z - middle.z))
    }

    const arms = held > 0 ? clinch(this.figures, [lovers[0].shut, lovers[1].shut], since) : null

    for (const [i, lover] of lovers.entries()) {
      const { who, shut, act, gone, at, heading } = lover
      const floor = footing(at.x, at.z)
      const doll = arms ? this.figure(shut, false, false) : this.doll(who, lover, act, 0, camera)

      if (arms) {
        const closer = ((ARMS_LENGTH - arms.apart) / 2) * held

        doll.bend(between(this.figures[who.body].about.moves!.stand.frames[0]!, arms.frames[i]!, held))
        doll.put(at.x + heading.x * closer, floor + (ground - floor) * held, at.z + heading.z * closer, heading, LARGER)
        doll.detail(camera.position.distanceTo(doll.root.position) < CLOSE)
        doll.fade(hidden ? 0 : 1)
      } else if (act === 'walk') doll.pose('walk', gone / (doll.stride('walk') * who.size * LARGER))

      this.heads.set(lover.id, new Vector3(at.x, floor + doll.tall * LARGER + (doll.open ? 0.75 : 0.35), at.z))
    }
  }

  private stander({ who, n, person, sheltered }: Stander, camera: Camera) {
    const spot = standingAt(person.place, n)!
    const look = Math.sin(this.clock * 0.23 + n * 2.1) * 0.5
    const [dx, dz] = [spot.to.x - spot.x, spot.to.z - spot.z]
    const way = { x: dx * Math.cos(look) - dz * Math.sin(look), z: dx * Math.sin(look) + dz * Math.cos(look) }
    const doll = this.figure(who, sheltered, false)

    doll.pose('stand', 0)
    doll.put(spot.x, footing(spot.x, spot.z), spot.z, way, LARGER)
    doll.detail(camera.position.distanceTo(doll.root.position) < CLOSE)
    doll.fade(1)
    this.heads.set(person.id, doll.root.position.clone().setY(doll.root.position.y + doll.tall * LARGER + (doll.open ? 0.75 : 0.35)))
  }

  private doll(who: Dressed, placed: Placed, act: Act, share: number, camera: Camera, floor?: number) {
    const open = this.wet && /stand|walk|run|carry/.test(act)
    const doll = this.figure(who, open, /ride|scoot|mount|drive/.test(act))
    const { x, z } = placed.at

    doll.pose(act, share)
    doll.root.rotation.z = 0
    doll.put(x, floor ?? this.underfoot(placed), z, placed.heading, LARGER)
    doll.detail(camera.position.distanceTo(doll.root.position) < CLOSE)
    doll.fade(Math.max(0, placed.shown))

    return doll
  }

  private ride(placed: Placed, vehicle: string, owner: Dressed | null, camera: Camera) {
    const known = this.rides.get(placed)
    const [model, colour] = vehicle.split('-') as [string, string]
    const made = known?.made ?? new Ride(this.garage, model, colour)

    if (!known) this.enter(made)

    this.rides.set(placed, { made, used: this.round })

    const { x, z } = placed.at
    const size = owner && /bicycle|scooter/.test(model) ? owner.size * (owner.body === 'child' ? SMALL : 1) : 1

    made.put(x, this.floor(placed, vehicle), z, placed.heading, LARGER * size)
    if (/boat/.test(model)) made.rock(Math.sin(this.clock * 0.9 + x) * 0.035, Math.sin(this.clock * 0.7 + z) * 0.018)

    made.detail(camera.position.distanceTo(made.root.position) < CLOSE * 1.3)
    made.fade(Math.max(0, placed.shown))

    return made
  }

  private floor(placed: Placed, vehicle: string) {
    return /boat/.test(vehicle)
      ? WATER - DRAUGHT * LARGER + Math.sin(this.clock * 1.1 + placed.at.x) * 0.05
      : this.underfoot(placed)
  }

  /** How high the ground is, climbing kerbs and steps smoothly. */
  private underfoot(placed: Placed) {
    const ground = footing(placed.at.x, placed.at.z)
    const before = this.steps.get(placed) ?? ground
    const next = before + Math.max(-0.05, Math.min(0.05, ground - before))

    this.steps.set(placed, next)

    return next
  }

  private over(id: string, placed: Placed, up: number) {
    if (placed.shown > 0.01 || !('vanishes' in placed))
      this.heads.set(id, new Vector3(placed.at.x, footing(placed.at.x, placed.at.z) + up, placed.at.z))
  }

  /** Someone's figure, made again when they open an umbrella or take hold of something. */
  private figure(who: Dressed, open: boolean, grips: boolean) {
    let name = this.names.get(who)

    if (!name) this.names.set(who, (name = ++this.named))

    const sheltered = open && !!who.umbrella
    const key = `${name} ${sheltered} ${grips}`
    const made = this.dolls.get(key)?.made ?? new Doll(this.figures[who.body], who, sheltered, grips)

    if (!this.dolls.has(key)) this.enter(made)

    this.dolls.set(key, { made, used: this.round })

    return made
  }

  private enter({ root, shade }: Visible) {
    this.scene.add(root)
    this.shades.add(shade)
  }

  private leave(visible: Visible) {
    this.scene.remove(visible.root)
    this.shades.remove(visible.shade)
    visible.dispose()
  }

  /** Sends off whoever wasn't needed this time. */
  private sweep() {
    for (const all of [this.dolls, this.rides, this.bubbles] as Map<unknown, Turn<Visible>>[])
      for (const [key, { made, used }] of all) {
        if (used === this.round) continue

        this.leave(made)
        all.delete(key)
      }
  }
}
