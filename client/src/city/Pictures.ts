import sizes from './sizes.json'

/** Left, top, width and height inside a frame, and how many frames there are. */
type Box = [number, number, number, number, number]
type Sheet = HTMLCanvasElement | HTMLImageElement

export type Body = 'soft' | 'strong' | 'child' | 'baby'
export type Act = 'stand' | 'walk' | 'run' | 'ride' | 'scoot' | 'sit' | 'carry' | 'crawl' | 'mount' | 'board'

/** One picture in the stack. Anything with a colour is drawn in plain grey, then coloured in. */
export interface Layer {
  name: string
  colour?: string
}

export interface Dressed {
  body: Body
  layers: Layer[]
  /** How big they are next to an average grown-up with this body. */
  size: number
  umbrella?: string
}

/** A picture ready to draw, with the point that touches the ground. */
export interface Cut {
  sheet: Sheet
  from: [number, number, number, number]
  foot: [number, number]
  /** How many of its pixels make a metre. */
  metre: number
}

export const FRAME = { width: 104, height: 128, foot: [52, 104] as [number, number], metre: 60 }

/** Which sheet each movement is on, where it starts, and how many frames it has. */
const ACTS: Record<Act, { sheet: string; from: number; frames: number }> = {
  stand: { sheet: 'walk', from: 0, frames: 1 },
  walk: { sheet: 'walk', from: 1, frames: 12 },
  run: { sheet: 'walk', from: 13, frames: 8 },
  ride: { sheet: 'ride', from: 0, frames: 6 },
  scoot: { sheet: 'ride', from: 6, frames: 1 },
  sit: { sheet: 'ride', from: 7, frames: 1 },
  carry: { sheet: 'carry', from: 0, frames: 6 },
  crawl: { sheet: 'crawl', from: 0, frames: 8 },
  mount: { sheet: 'on', from: 0, frames: 5 },
  board: { sheet: 'on', from: 5, frames: 5 },
}

const boxes = sizes.people as unknown as Record<Body, Record<string, Box>>
const strides = sizes.strides as unknown as Record<Body, Partial<Record<Act, number>>>
const vehicles = sizes.vehicles as unknown as Record<string, [number, number, number, number, number]>
const doors = sizes.doors as unknown as typeof vehicles
const tram = sizes.tram as unknown as { w: number; h: number; at: [number, number, number][] }

/** The sides that cars are drawn from with a door open. */
const OPENED = [13, 14, 15, 16, 17, 18, 19, 29, 30, 31, 0, 1, 2, 3]

/** How dark to draw things, from day to night. */
const SHADES = ['#ffffff', '#d8dae8', '#b8bcd3', '#9ea3c3', '#8b91b5']

const canvas = (width: number, height: number) => {
  const made = document.createElement('canvas')

  made.width = width
  made.height = height

  return made
}

/** Colours a grey picture in, leaving its edges alone. */
function tinted(from: Sheet, [x, y, w, h]: Cut['from'], colour: string) {
  const out = canvas(w, h)
  const pen = out.getContext('2d')!

  pen.drawImage(from, x, y, w, h, 0, 0, w, h)
  pen.globalCompositeOperation = 'multiply'
  pen.fillStyle = colour
  pen.fillRect(0, 0, w, h)
  pen.globalCompositeOperation = 'destination-in'
  pen.drawImage(from, x, y, w, h, 0, 0, w, h)

  return out
}

/** Fetches the street art as it's needed, and remembers what it has coloured in lately. */
export class Pictures {
  private readonly sheets = new Map<string, HTMLImageElement>()
  private readonly made = new Map<string, HTMLCanvasElement>()
  private readonly keys = new WeakMap<Dressed, string>()

  constructor(private readonly most = 1600) {}

  /** Someone doing something, or nothing while their clothes are still on the way. */
  person(who: Dressed, act: Act, gone: number, turn: number, night: number): Cut | null {
    const { sheet, from, frames } = ACTS[act]
    const row = from + (Math.floor(gone * frames) % frames)
    const shade = this.shade(night)
    const key = `${this.keyOf(who)}|${sheet}|${row}|${turn}|${shade}`
    const known = this.recall(key)

    if (known) return this.whole(known)

    const parts = who.layers.flatMap(({ name, colour }) => {
      const box = boxes[who.body]?.[`${sheet}-${name}`]

      return box && row < box[4] ? [{ box, colour, image: this.sheet(`${who.body}/${sheet}-${name}`) }] : []
    })

    if (!parts.length || parts.some((p) => !p.image)) return null

    const out = canvas(FRAME.width, FRAME.height)
    const pen = out.getContext('2d')!

    for (const { box, colour, image } of parts) {
      const [x, y, w, h] = box
      const cell: Cut['from'] = [turn * w, row * h, w, h]

      if (colour) pen.drawImage(tinted(image!, cell, colour), x, y)
      else pen.drawImage(image!, ...cell, x, y, w, h)
    }

    return this.whole(this.keep(key, shade ? tinted(out, [0, 0, FRAME.width, FRAME.height], SHADES[shade]!) : out))
  }

  /** The same picture filled in with black, for a shadow. */
  shadow(of: Cut): HTMLCanvasElement {
    const sheet = of.sheet as HTMLCanvasElement
    const known = this.shadows.get(sheet)

    if (known) return known

    const made = tinted(sheet, of.from, '#000')

    this.shadows.set(sheet, made)

    return made
  }

  private readonly shadows = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>()

  vehicle(name: string, turn: number, night: number): Cut | null {
    const size = vehicles[name]
    const image = this.sheet(name)

    if (!size || !image) return null

    const [w, h, x, y, metre] = size
    const from: Cut['from'] = [(turn % 8) * w, Math.floor(turn / 8) * h, w, h]

    return { ...this.shaded(name + turn, image, from, night), foot: [x, y], metre }
  }

  /** A car with the door nearest us half open (1) or wide open (2). Only drawn facing roughly east or west. */
  open(name: string, turn: number, door: number, night: number): Cut | null {
    const size = doors[name]
    const image = this.sheet(`${name}-door`)
    const column = OPENED.indexOf(turn)

    if (!size || !image || column < 0) return null

    const [w, h, x, y, metre] = size
    const from: Cut['from'] = [(column % 7) * w, (Math.floor(column / 7) + (door - 1) * 2) * h, w, h]

    return { ...this.shaded(`${name}-door${door}${turn}`, image, from, night), foot: [x, y], metre }
  }

  /** The tram at the nearest drawn spot, with how far along the track that is and its corner on the city picture. */
  tram(x: number, night: number) {
    const image = this.sheet('tram')

    if (!image) return null

    const { w, h, at } = tram
    const i = at.reduce((best, [there], n) => (Math.abs(there - x) < Math.abs(at[best]![0] - x) ? n : best), 0)
    const [there, left, top] = at[i]!

    return { ...this.shaded(`tram${i}`, image, [(i % 6) * w, Math.floor(i / 6) * h, w, h], night), there, left, top }
  }

  /** How many metres one round of a movement covers. */
  stride = (body: Body, act: Act) => strides[body]?.[act] ?? 1.4

  private shaded(key: string, image: HTMLImageElement, from: Cut['from'], night: number): Pick<Cut, 'sheet' | 'from'> {
    const shade = this.shade(night)

    if (!shade) return { sheet: image, from }

    const name = `${key}|${shade}`
    const sheet = this.recall(name) ?? this.keep(name, tinted(image, from, SHADES[shade]!))

    return { sheet, from: [0, 0, from[2], from[3]] }
  }

  private shade = (night: number) => Math.round(night * (SHADES.length - 1))

  private whole = (sheet: HTMLCanvasElement): Cut => ({
    sheet,
    from: [0, 0, FRAME.width, FRAME.height],
    foot: FRAME.foot,
    metre: FRAME.metre,
  })

  private sheet(name: string) {
    let image = this.sheets.get(name)

    if (!image) {
      image = new Image()
      image.src = `/art/street/${name}.webp`
      this.sheets.set(name, image)
    }

    return image.complete && image.naturalWidth ? image : null
  }

  private keyOf(who: Dressed) {
    let key = this.keys.get(who)

    if (!key) {
      key = who.body + who.layers.map((l) => l.name + (l.colour ?? '')).join()
      this.keys.set(who, key)
    }

    return key
  }

  private recall(key: string) {
    const known = this.made.get(key)

    if (known) {
      this.made.delete(key)
      this.made.set(key, known)
    }

    return known
  }

  private keep(key: string, made: HTMLCanvasElement) {
    this.made.set(key, made)
    if (this.made.size > this.most) this.made.delete(this.made.keys().next().value!)

    return made
  }
}
