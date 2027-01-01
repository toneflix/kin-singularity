import { TRACK, isWet, pictured, type Point, type Weather } from '@singularity/shared'
import type { Hiding } from './Hiding.ts'
import { LARGER, type Mover } from './movers.ts'
import type { Cut, Pictures } from './Pictures.ts'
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

const SEAT = { child: 0.76, grown: 1 }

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
    const movers = [
      ...life.passersBy,
      ...life.traffic,
      ...life.boats,
      ...life.crawlers.values(),
      ...life.travellers.values(),
    ]
    const drawn = movers
      .map((mover) => ({ on: pictured(mover.at), draw: () => this.mover(mover) }))
      .filter(({ on }) => on.x > left && on.x < right && on.y > top && on.y < bottom)

    drawn.push({ on: pictured({ x: life.tram, z: TRACK.z }), draw: () => this.tram(life.tram) })
    for (const { draw } of drawn.sort((a, b) => a.on.metre - b.on.metre)) {
      pen.save()
      draw()
      pen.restore()
    }
  }

  private mover(mover: Mover) {
    const { pen, night } = this
    const { at, vehicle } = mover
    const on = pictured(at)
    const metre = on.metre * LARGER
    const closed = vehicle && /runabout|taxi/.test(vehicle)
    const who = closed ? null : mover.who
    const side = mover.side(who || !vehicle ? 8 : 32)
    const reach = vehicle ? 5.5 * metre : 2.4 * metre

    this.hiding.cut(pen, [at], [on.x - reach, on.y - reach, on.x + reach, on.y + reach / 2])
    pen.globalAlpha = Math.max(0, mover.shown)

    const small = who?.body === 'child' ? SEAT.child : SEAT.grown

    if (vehicle) {
      const turn = who ? side * 4 - 8 : side - 8
      const cut = this.pictures.vehicle(vehicle, (turn + 32) % 32, night)

      if (mover.afloat) this.wake(mover, on.metre)
      else if (night > 0.3 && !vehicle.startsWith('bicycle')) this.headlight(mover, on.metre)
      if (cut) this.stamp(cut, on.x, on.y, (metre * small) / cut.metre)
    }

    if (!who) return

    const size = vehicle ? metre : metre * who.size
    const round = mover.act === 'ride' ? 4.5 : this.pictures.stride(who.body, mover.act) * who.size * LARGER
    const waiting = mover.waited > 0 && !vehicle
    const cut = this.pictures.person(
      who,
      waiting ? 'stand' : mover.act,
      waiting ? 0 : (mover.gone / round) % 1,
      side,
      night,
    )

    if (!cut) return

    if (mover.act === 'sit') {
      const [x, y, w] = cut.from

      cut.from = [x, y, w, LAP]
    }

    if (!vehicle && !this.wet) this.shadow(cut, at, on.metre, size / cut.metre)
    this.stamp(cut, on.x, on.y, size / cut.metre)
    if (this.wet && who.umbrella && !vehicle)
      this.umbrella(who.umbrella, on.x, on.y - size * (who.body === 'child' ? 1.15 : 1.62), size)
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
