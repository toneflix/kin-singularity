import { TRACK, isWet, pictured, type Point, type Weather } from '@singularity/shared'
import type { Hiding } from './Hiding.ts'
import { LARGER, type Boarding, type Mover, type Parked, type Placed } from './movers.ts'
import type { Act, Cut, Dressed, Pictures } from './Pictures.ts'
import type { StreetLife } from './StreetLife.ts'

export interface Look {
  x: number
  y: number
  zoom: number
}

/** Which way the sun throws shadows, for every metre of height. */
const SHADOW: Point = { x: 0.64, z: -0.68 }

/** How much of a seated person shows above the side of what they're in, in pixels of their picture. */
const LAP = 74

/** Children ride a smaller bicycle. */
const SMALL = 0.76

/** Nobody can be seen inside these. */
const CLOSED = /runabout|taxi/

/** Draws the moving city on top of its picture. */
export class Painter {
  private night = 0
  private wet = false

  constructor(
    private readonly pen: CanvasRenderingContext2D,
    private readonly pictures: Pictures,
    private readonly hiding: Hiding,
  ) {}

  draw(life: StreetLife, view: Look, sharp: number, night: number, weather: Weather) {
    const { pen } = this
    const scale = view.zoom * sharp

    this.night = night
    this.wet = isWet(weather)
    pen.setTransform(1, 0, 0, 1, 0, 0)
    pen.clearRect(0, 0, pen.canvas.width, pen.canvas.height)
    pen.setTransform(scale, 0, 0, scale, view.x * sharp, view.y * sharp)
    pen.imageSmoothingQuality = 'high'

    const left = -view.x / view.zoom - 40
    const top = -view.y / view.zoom - 40
    const right = left + pen.canvas.width / scale + 80
    const bottom = top + pen.canvas.height / scale + 80
    const all: [Placed, () => void][] = [
      ...life.movers.map((m): [Placed, () => void] => [m, () => this.mover(m)]),
      ...life.hailing.map((h): [Placed, () => void] => [h, () => this.person(h, h.who, 'stand', 0)]),
      ...life.standing.map((p): [Placed, () => void] => [p, () => this.parked(p, life.boarding)]),
    ]
    const drawn = all
      .map(([placed, draw]) => ({ on: pictured(placed.at), draw }))
      .filter(({ on }) => on.x > left && on.x < right && on.y > top && on.y < bottom)

    drawn.push({ on: pictured({ x: life.tram, z: TRACK.z }), draw: () => this.tram(life.tram) })
    for (const { draw } of drawn.sort((a, b) => a.on.metre - b.on.metre)) {
      pen.save()
      draw()
      pen.restore()
    }
  }

  private mover(mover: Mover) {
    const { vehicle, who } = mover

    if (!vehicle) {
      if (!who) return

      const round = this.pictures.stride(who.body, mover.act) * who.size * LARGER
      const waiting = mover.waited > 0

      return this.person(mover, who, waiting ? 'stand' : mover.act, waiting ? 0 : (mover.gone / round) % 1)
    }

    const rider = CLOSED.test(vehicle) ? null : who
    const on = this.behind(mover, 5.5)

    if (mover.afloat) this.wake(mover, on.metre)
    else if (this.night > 0.3 && !vehicle.startsWith('bicycle')) this.headlight(mover, on.metre)

    this.vehicle(mover, vehicle, rider?.body === 'child')
    if (rider) this.seated(mover, rider, mover.act, (mover.gone / 4.5) % 1)
  }

  /** Something parked, with whoever's getting in or out of it. */
  private parked(parked: Parked, boarding: readonly Boarding[]) {
    const { vehicle, who } = parked
    const getting = boarding.find((b) => b.parked === parked)

    this.behind(parked, 5.5)
    if (getting && !getting.nearer) this.boarding(getting)

    this.vehicle(parked, vehicle, parked.small, parked.door)
    if (who) this.seated(parked, who, 'sit', 0)
    if (getting?.nearer) this.boarding(getting)
  }

  private boarding(getting: Boarding) {
    const { who, seated, act, parked } = getting
    const on = pictured(getting.at)
    const metre = on.metre * LARGER
    const cut =
      seated <= 0
        ? this.pictures.person(who, 'stand', 0, getting.side(8), this.night)
        : this.pictures.person(who, act, Math.min(0.99, seated), getting.side(8), this.night)

    if (!cut) return

    // Once they're in, the side of the car or boat hides their legs.
    if (act === 'board' && seated > 0.6) cut.from = [cut.from[0], cut.from[1], cut.from[2], LAP]

    this.pen.globalAlpha = Math.max(0, parked.shown * getting.shown)
    this.stamp(cut, on.x, on.y, metre / cut.metre)
  }

  /** Keeps to what isn't hidden by something closer, and gives its spot on the picture. */
  private behind(placed: Placed, reach: number) {
    const on = pictured(placed.at)
    const by = reach * on.metre * LARGER

    this.hiding.cut(this.pen, [placed.at], [on.x - by, on.y - by, on.x + by, on.y + by / 2])
    this.pen.globalAlpha = Math.max(0, placed.shown)

    return on
  }

  /** Bikes turn with their riders, who are only drawn from eight sides. */
  private vehicle(placed: Placed, vehicle: string, small: boolean, door = 0) {
    const on = pictured(placed.at)
    const turn = ((/bicycle|scooter/.test(vehicle) ? placed.side(8) * 4 - 8 : placed.side(32) - 8) + 32) % 32
    const open = door ? this.pictures.open(vehicle, turn, door, this.night) : null
    const cut = open ?? this.pictures.vehicle(vehicle, turn, this.night)
    const size = small && vehicle.startsWith('bicycle') ? SMALL : 1

    if (cut) this.stamp(cut, on.x, on.y, (on.metre * LARGER * size) / cut.metre)
  }

  private seated(placed: Placed, who: Dressed, act: Act, phase: number) {
    const on = pictured(placed.at)
    const cut = this.pictures.person(who, act, phase, placed.side(8), this.night)

    if (!cut) return

    if (act === 'sit') cut.from = [cut.from[0], cut.from[1], cut.from[2], LAP]

    this.stamp(cut, on.x, on.y, (on.metre * LARGER) / cut.metre)
  }

  private person(placed: Placed, who: Dressed, act: Act, phase: number) {
    const on = this.behind(placed, 2.4)
    const size = on.metre * LARGER * who.size
    const cut = this.pictures.person(who, act, phase, placed.side(8), this.night)

    if (!cut) return

    if (!this.wet) this.shadow(cut, placed.at, on.metre, size / cut.metre)
    this.stamp(cut, on.x, on.y, size / cut.metre)
    if (this.wet && who.umbrella) {
      const tall = who.body === 'child' ? 1.15 : 1.62

      this.umbrella(who.umbrella, on.x, on.y - size * tall, size)
    }
  }

  private tram(x: number) {
    const tram = this.pictures.tram(x, this.night)

    if (!tram) return

    const [drawn, now] = [pictured({ x: tram.there, z: TRACK.z }), pictured({ x, z: TRACK.z })]
    const scale = now.metre / drawn.metre
    const [left, top] = [now.x + (tram.left - drawn.x) * scale, now.y + (tram.top - drawn.y) * scale]
    const [, , w, h] = tram.from
    const box: [number, number, number, number] = [left, top, left + (w / 2) * scale, top + (h / 2) * scale]

    this.hiding.cut(
      this.pen,
      [-9, -4.5, 0, 4.5, 9].map((by) => ({ x: x + by, z: TRACK.z + 1 })),
      box,
    )
    this.pen.drawImage(tram.sheet, ...tram.from, left, top, (w / 2) * scale, (h / 2) * scale)
  }

  private stamp({ sheet, from, foot }: Cut, x: number, y: number, scale: number) {
    this.pen.drawImage(sheet, ...from, x - foot[0] * scale, y - foot[1] * scale, from[2] * scale, from[3] * scale)
  }

  /** Lays someone's outline down on the ground, away from the sun. */
  private shadow(cut: Cut, at: Point, metre: number, scale: number) {
    const { pen } = this
    const on = pictured(at)
    const tip = pictured({ x: at.x + SHADOW.x, z: at.z + SHADOW.z })
    const up = { x: (tip.x - on.x) / metre, y: (tip.y - on.y) / metre }

    pen.save()
    pen.globalAlpha *= 0.3 * (1 - this.night * 0.8)
    pen.transform(1, 0, -up.x, -up.y, on.x, on.y)
    this.stamp({ ...cut, sheet: this.pictures.shadow(cut), from: [0, 0, cut.from[2], cut.from[3]] }, 0, 0, scale)
    pen.restore()
  }

  private headlight({ at, heading }: Mover, metre: number) {
    const { pen } = this
    const front = pictured({ x: at.x + heading.x * 5, z: at.z + heading.z * 5 })
    const glow = pen.createRadialGradient(0, 0, 0, 0, 0, metre * 3.4)

    glow.addColorStop(0, 'rgb(255 222 150 / 55%)')
    glow.addColorStop(1, 'rgb(255 222 150 / 0%)')
    pen.save()
    pen.globalAlpha *= this.night
    pen.translate(front.x, front.y)
    pen.scale(1, 0.55)
    pen.fillStyle = glow
    pen.fillRect(-metre * 4, -metre * 4, metre * 8, metre * 8)
    pen.restore()
  }

  private wake({ at, heading, speed }: Mover, metre: number) {
    const { pen } = this

    pen.save()
    pen.strokeStyle = '#fff'
    pen.lineCap = 'round'
    for (const aside of [-1, 1]) {
      const from = pictured({
        x: at.x - heading.x * 2 - heading.z * aside * 0.55,
        z: at.z - heading.z * 2 + heading.x * aside * 0.55,
      })
      const long = 3 + speed * 1.6
      const to = pictured({
        x: at.x - heading.x * long - heading.z * aside * 1.5,
        z: at.z - heading.z * long + heading.x * aside * 1.5,
      })
      const fade = pen.createLinearGradient(from.x, from.y, to.x, to.y)

      fade.addColorStop(0, `rgb(255 255 255 / ${55 - this.night * 35}%)`)
      fade.addColorStop(1, 'rgb(255 255 255 / 0%)')
      pen.strokeStyle = fade
      pen.lineWidth = metre * 0.13
      pen.beginPath()
      pen.moveTo(from.x, from.y)
      pen.lineTo(to.x, to.y)
      pen.stroke()
    }
    pen.restore()
  }

  private umbrella(colour: string, x: number, y: number, metre: number) {
    const { pen } = this

    pen.save()
    pen.translate(x, y)
    pen.scale(metre, metre)
    pen.beginPath()
    pen.moveTo(-0.62, 0.02)
    pen.bezierCurveTo(-0.55, -0.55, 0.55, -0.55, 0.62, 0.02)
    pen.quadraticCurveTo(0.42, -0.1, 0.22, 0.05)
    pen.quadraticCurveTo(0, -0.1, -0.22, 0.05)
    pen.quadraticCurveTo(-0.42, -0.1, -0.62, 0.02)
    pen.fillStyle = colour
    pen.fill()
    pen.fillStyle = `rgb(20 24 60 / ${this.night * 45}%)`
    pen.fill()
    pen.strokeStyle = 'rgb(0 0 0 / 22%)'
    pen.lineWidth = 0.03
    for (const by of [-0.22, 0.22]) {
      pen.moveTo(by, 0.05)
      pen.quadraticCurveTo(by, -0.25, 0, -0.41)
    }
    pen.stroke()
    pen.restore()
  }
}
