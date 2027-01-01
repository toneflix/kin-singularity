import { BufferAttribute, BufferGeometry } from 'three'

export type Body = 'soft' | 'strong' | 'child' | 'baby'
export type Act = 'stand' | 'walk' | 'run' | 'ride' | 'scoot' | 'sit' | 'drive' | 'carry' | 'crawl' | 'mount' | 'board'
type Pose = Act | 'hold' | 'shelter'

/** One part of someone or something. Anything with a colour is stored plain, then coloured in. */
export interface Layer {
  name: string
  colour?: string
  glow?: string
}

/** Where a part is in the lists of points and faces. `far` is the simpler shape for when it's small on screen. */
interface Part {
  from: number
  points: number
  near: [number, number]
  far: [number, number]
}

interface Description {
  low: [number, number, number]
  high: [number, number, number]
  arrays: Record<string, [kind: keyof typeof KINDS, length: number, from: number]>
  layers: Record<string, Part>
  over?: string[]
  bones?: { name: string; parent: number; at: [number, number, number] }[]
  moves?: Record<Pose, { stride: number; frames: number[][] }>
  grip?: { at: [number, number, number]; along: [number, number, number] } | null
  tall?: number
}

const KINDS = { u16: Uint16Array, i16: Int16Array, i8: Int8Array, u8: Uint8Array, u32: Uint32Array }

const bright = Array.from({ length: 256 }, (_, v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
const dull = (v: number) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055))

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

/** Shapes from one file, ready to be put together. */
export class Figure {
  private readonly lists: Record<string, InstanceType<(typeof KINDS)[keyof typeof KINDS]>> = {}

  private constructor(
    readonly about: Description,
    raw: ArrayBuffer,
    start: number,
  ) {
    for (const [name, [kind, length, from]] of Object.entries(about.arrays))
      this.lists[name] = new KINDS[kind](raw, start + from, length)
  }

  static async load(name: string) {
    const got = await fetch(`/art/figures/${name}.figure`)

    if (!got.ok || !got.body) throw new Error(`No figure called ${name}`)

    const raw = await new Response(got.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    const long = new DataView(raw).getUint32(0, true)
    const about = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, long))) as Description

    return new Figure(about, raw, 4 + long)
  }

  has = (name: string) => name in this.about.layers

  /** Joins some layers into one shape, leaving out whatever's hidden under clothes. */
  join(layers: readonly Layer[], detail: 'near' | 'far') {
    const { about, lists } = this
    const { low, high, over = [] } = about
    const on = layers.reduce((all, l) => {
      const bit = over.indexOf(/^(cap|beanie)$/.test(l.name) ? 'hat' : l.name)

      return bit < 0 ? all : all | (1 << bit)
    }, 0)
    const worn = layers.filter((l) => this.has(l.name)).map((l) => ({ ...l, part: about.layers[l.name]! }))
    const points = worn.reduce((sum, { part }) => sum + part.points, 0)
    const bends = !!about.bones
    const at = new Float32Array(points * 3)
    const finish = new Int8Array(points * 4)
    const colour = new Uint8Array(points * 4)
    const glow = new Uint8Array(points * 4)
    const joints = new Uint8Array(bends ? points * 4 : 0)
    const weights = new Uint8Array(bends ? points * 4 : 0)
    const band = new Float32Array(bends ? points : 0)
    const faces: number[] = []
    let to = 0

    for (const { part, colour: tint, glow: shine } of worn) {
      const paint = tint ? rgb(tint).map((v) => bright[v]!) : null
      const light = shine ? rgb(shine) : [0, 0, 0]

      for (let i = 0; i < part.points; i++) {
        const [p, q] = [part.from + i, to + i]

        for (let c = 0; c < 3; c++) {
          at[q * 3 + c] = low[c]! + (lists.at![p * 3 + c]! / 65535) * (high[c]! - low[c]!)
          colour[q * 4 + c] = paint
            ? dull(bright[lists.colour![p * 3 + c]!]! * paint[c]!)
            : lists.colour![p * 3 + c]!
          glow[q * 4 + c] = light[c]!
          if (bends) {
            joints[q * 4 + c] = lists.joints![p * 3 + c]!
            weights[q * 4 + c] = lists.weights![p * 3 + c]!
          }
        }
        for (let c = 0; c < 4; c++) finish[q * 4 + c] = lists.normal![p * 4 + c]!

        if (bends) band[q] = lists.band![p]! / 100
      }

      const [first, count] = part[detail]
      const hidden = (i: number) => !!lists.hidden && (lists.hidden[part.from + i]! & on) !== 0

      for (let f = first; f < first + count; f += 3) {
        const [a, b, c] = [lists.faces![f]!, lists.faces![f + 1]!, lists.faces![f + 2]!]

        if (!hidden(a) || !hidden(b) || !hidden(c)) faces.push(to + a, to + b, to + c)
      }
      to += part.points
    }

    const shape = new BufferGeometry()

    shape.setAttribute('position', new BufferAttribute(at, 3))
    shape.setAttribute('finish', new BufferAttribute(finish, 4, true))
    shape.setAttribute('colour', new BufferAttribute(colour, 4, true))
    shape.setAttribute('glow', new BufferAttribute(glow, 4, true))
    if (bends) {
      shape.setAttribute('joints', new BufferAttribute(joints, 4))
      shape.setAttribute('weights', new BufferAttribute(weights, 4, true))
      shape.setAttribute('band', new BufferAttribute(band, 1))
    }
    shape.setIndex(new BufferAttribute(points > 65535 ? new Uint32Array(faces) : new Uint16Array(faces), 1))

    return shape
  }
}
