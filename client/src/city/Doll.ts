import { Group, Matrix4, Mesh, Quaternion, Vector3, type BufferGeometry } from 'three'
import type { Act, Dressed, Layer } from './cast.ts'
import type { Face } from './Eye.ts'
import type { Figure } from './Figures.ts'
import { shadow, surface, type Rooms } from './surface.ts'

/** Anything in the city that can be seen, and throws a shadow. */
export interface Visible {
  readonly root: Group
  /** What the sun sees of it. */
  readonly shade: Group
  /** Swaps to simpler shapes when it's small on screen. */
  detail(near: boolean): void
  fade(shown: number): void
  dispose(): void
}

const UP = new Vector3(0, 1, 0)
const ONE = new Vector3(1, 1, 1)

/** How far an umbrella may follow the hand that holds it before it tips over the wrong way. */
const LEAN = 0.3

/** How far someone's knees may bend to fit into a bed, in radians. Their shins go into the mattress, where nobody sees them. */
const TUCKED = 1

/** How far the middle of a face is under and in front of the eyes, in metres. */
const FACE = { under: 0.02, ahead: 0.06 }

/** How far up a face is turned when someone's lying on their back, from 0 to 1. */
const UPWARDS = 0.6

const SIDEWAYS = new Vector3(1, 0, 0)

const turn = new Quaternion()
const other = new Quaternion()
const spot = new Vector3()
const frame = new Matrix4()

/** Someone with a skeleton, in their own clothes. */
export class Doll implements Visible {
  readonly root = new Group()
  readonly shade = new Group()
  private readonly bones: Matrix4[]
  private readonly turns: Quaternion[]
  private readonly spots: Vector3[]
  private readonly shown = { value: 1 }
  private readonly shapes: { near: BufferGeometry; far: BufferGeometry }
  /** Every detail, for when someone's looked in the face. */
  private finest: BufferGeometry | null = null
  private readonly layers: Layer[]
  private readonly head: number
  private readonly solid
  private readonly fading
  private readonly fadingCloth
  private readonly dark
  private readonly body: Mesh
  private readonly cast: Mesh
  private umbrella: Mesh | null = null
  private readonly over = new Group()
  private readonly overShade = new Group()

  /** `grips` is whether their hands close round something, such as handlebars. */
  constructor(
    private readonly figure: Figure,
    readonly who: Dressed,
    private readonly sheltered: boolean,
    grips: boolean,
    /** The light in the rooms around them, when they're at home. */
    rooms?: Rooms,
  ) {
    const count = figure.about.bones!.length
    const layers = who.layers.filter((l) => !(l.name === 'handR' && (sheltered || grips)) && !(l.name === 'handL' && grips))
    const skin = who.layers.find((l) => l.name === 'handR')?.colour

    if (sheltered || grips) layers.push({ name: 'gripR', colour: skin })
    if (grips) layers.push({ name: 'gripL', colour: skin })

    this.bones = Array.from({ length: count }, () => new Matrix4())
    this.turns = this.bones.map(() => new Quaternion())
    this.spots = this.bones.map(() => new Vector3())
    this.layers = layers
    this.head = figure.about.bones!.findIndex((b) => b.name === 'head')
    this.shapes = { near: figure.join(layers, 'near'), far: figure.join(layers, 'far') }
    this.solid = surface({ bones: this.bones, rooms })
    this.fading = surface({ bones: this.bones, shown: this.shown, rooms })
    this.fadingCloth = surface({ shown: this.shown })
    this.dark = shadow(this.bones)
    this.body = new Mesh(this.shapes.near, this.solid)
    this.cast = new Mesh(this.shapes.far, this.dark)
    this.body.frustumCulled = this.cast.frustumCulled = false
    this.root.add(this.body, this.over)
    this.shade.add(this.cast, this.overShade)
    this.pose('stand', 0)

    if (sheltered && who.umbrella) this.shelter(who.umbrella)
  }

  /** How high their eyes are when they stand, in metres. */
  get tall() {
    return this.figure.about.tall! * this.who.size
  }

  /** How high the top of their hair is when they stand, in metres. */
  get crown() {
    const { near } = this.shapes

    if (!near.boundingBox) near.computeBoundingBox()

    return near.boundingBox!.max.y * this.who.size
  }

  /** Where their face is in the city, and where to look at it from. */
  get face(): Face {
    const bone = this.bones[this.head]!

    this.root.updateMatrix()

    const at = new Vector3(0, this.figure.about.tall! - FACE.under, FACE.ahead).applyMatrix4(bone).applyMatrix4(this.root.matrix)
    const towards = (x: number, y: number, z: number) => new Vector3(x, y, z).transformDirection(bone).transformDirection(this.root.matrix)
    const ahead = towards(0, 0, 1)
    const lying = ahead.y > UPWARDS

    return { at, lying, front: lying ? towards(0, -1, 0) : ahead }
  }

  /** How high they are when they sit on the ground, in metres. */
  get perch() {
    const { bones, moves, tall } = this.figure.about
    const frame = moves!.sit?.frames[0]

    return frame ? (bones![0]!.at[1] + frame.at(-2)! - tall! * 0.07) * this.who.size : 0
  }

  /** Whether they're under an umbrella. */
  get open() {
    return !!this.umbrella
  }

  /** How far one round of a movement carries them, in metres. */
  stride = (act: Act) => this.figure.about.moves![act]?.stride || 1.4

  /** Bends them into a moment of a movement, from 0 to 1. Some movements end, and others go round and round. */
  pose(act: Act, share: number) {
    const { moves } = this.figure.about
    const { frames } = moves![act] ?? moves!.stand ?? moves!.crawl
    const ends = act === 'mount' || act === 'board'
    const along = ends ? Math.min(1, Math.max(0, share)) * (frames.length - 1) : (((share % 1) + 1) % 1) * frames.length
    const first = Math.min(frames.length - 1, Math.floor(along))
    const next = ends ? Math.min(frames.length - 1, first + 1) : (first + 1) % frames.length

    this.bend(frames[first]!, frames[next]!, along - first, this.sheltered ? (act === 'carry' ? 'shelter' : 'hold') : null)
  }

  /** Lies them flat, with their knees bent if they're longer than `most` metres from head to toe. */
  lie(most: number) {
    const { bones, moves } = this.figure.about
    const frame = [...moves!.stand.frames[0]!]
    const shin = bones!.find((b) => b.name === 'shinL')!.at[1] * this.who.size
    const bend = Math.min(TUCKED, Math.acos(Math.min(1, Math.max(0, 1 - (this.crown - most) / shin))))

    other.setFromAxisAngle(SIDEWAYS, bend)
    for (const [i, { name }] of bones!.entries())
      if (name.startsWith('shin')) turn.fromArray(frame, i * 4).multiply(other).toArray(frame, i * 4)

    this.bend(frame)
  }

  /** Bends them into one frame, or part of the way to another. */
  bend(a: readonly number[], b = a, t = 0, umbrella: 'hold' | 'shelter' | null = null) {
    const { bones, moves } = this.figure.about
    const held = umbrella ? moves![umbrella]?.frames[0] : undefined
    const last = a.length - 2

    for (const [i, { name, parent, at }] of bones!.entries()) {
      const from = held && (/(arm|hand)R$/.test(name) || (umbrella === 'shelter' && /(arm|hand)L$/.test(name))) ? held : null

      turn.fromArray(from ?? a, i * 4)
      if (!from) turn.slerp(other.fromArray(b, i * 4), t)

      if (parent < 0) {
        this.turns[i]!.copy(turn)
        this.spots[i]!.set(at[0], at[1] + a[last]! + (b[last]! - a[last]!) * t, at[2] + a[last + 1]! + (b[last + 1]! - a[last + 1]!) * t)
      } else {
        const up = bones![parent]!.at

        this.turns[i]!.multiplyQuaternions(this.turns[parent]!, turn)
        this.spots[i]!
          .set(at[0] - up[0], at[1] - up[1], at[2] - up[2])
          .applyQuaternion(this.turns[parent]!)
          .add(this.spots[parent]!)
      }

      this.bones[i]!.compose(this.spots[i]!, this.turns[i]!, ONE).multiply(frame.makeTranslation(-at[0], -at[1], -at[2]))
    }

    if (this.umbrella) this.hold()
  }

  /** Stands or sits them somewhere, facing along x and z. */
  put(x: number, y: number, z: number, way: { x: number; z: number }, scale: number) {
    for (const group of [this.root, this.shade]) {
      group.position.set(x, y, z)
      group.rotation.y = Math.atan2(way.x, way.z)
      group.scale.setScalar(scale * this.who.size)
    }
  }

  detail(near: boolean) {
    this.body.geometry = this.finest ?? (near ? this.shapes.near : this.shapes.far)
  }

  /** Shows every detail out of a finer figure of the same body, or goes back to the usual shape. */
  sharpen(finer: Figure | null) {
    if (!finer === !this.finest) return

    this.finest?.dispose()
    this.finest = finer && finer.join(this.layers, 'near')
    this.detail(true)
  }

  fade(shown: number) {
    this.shown.value = shown
    this.root.visible = this.shade.visible = shown > 0.01
    this.body.material = shown < 1 ? this.fading : this.solid
    if (this.umbrella) this.umbrella.material = shown < 1 ? this.fadingCloth : CLOTH
  }

  dispose() {
    for (const thing of [this.shapes.near, this.shapes.far, this.solid, this.fading, this.fadingCloth, this.dark]) thing.dispose()
    this.umbrella?.geometry.dispose()
    this.finest?.dispose()
  }

  private shelter(colour: string) {
    const shape = this.figure.join([{ name: 'umbrella', colour }, { name: 'umbrella-rod' }], 'near')

    for (const name of ['joints', 'weights', 'band']) shape.deleteAttribute(name)

    this.umbrella = new Mesh(shape, CLOTH)
    this.over.add(this.umbrella)
    this.overShade.add(new Mesh(shape, CLOTH_SHADE))
    this.hold()
  }

  /** Runs the handle through the closed hand, leaning a little back over the head. */
  private hold() {
    const { bones, grip } = this.figure.about
    const hand = this.bones[bones!.findIndex((b) => b.name === 'handR')]!

    spot.set(...grip!.along).transformDirection(hand)
    if (spot.y < 0) spot.negate()

    turn.setFromUnitVectors(UP, spot)
    other.identity().rotateTowards(turn, LEAN)
    for (const group of [this.over, this.overShade]) {
      group.position.set(...grip!.at).applyMatrix4(hand)
      group.quaternion.copy(other)
    }
  }
}

const CLOTH = surface()
const CLOTH_SHADE = shadow()
