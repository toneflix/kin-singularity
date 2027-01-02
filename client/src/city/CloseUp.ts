import type { Body, Dressed } from './cast.ts'
import type { Doll } from './Doll.ts'
import type { Eye } from './Eye.ts'
import { Figure } from './Figures.ts'

/** How far from the camera people get every detail, and how far before they lose it again, in metres. */
const SHARP = 5
const BLUNT = 8

/** How far a passer-by may have got since the last picture and still be the same one, in metres. */
const SAME = 0.8

/** How far from a finger someone can be and still be meant, in pixels. */
const FINGER = 110

/** How much of the picture counts as the middle, when there's no finger. */
const MIDDLE = 0.5

/** Finds someone to look in the face, stays with them, and shows them in every detail. */
export class CloseUp {
  private who: Dressed | null = null
  private readonly finer: Partial<Record<Body, Figure | 'loading' | 'missing'>> = {}

  /** `people` is everyone who's in the picture, and `clear` whether nothing stands between the camera and a doll's face. */
  constructor(
    private readonly eye: Eye,
    private readonly people: () => readonly Doll[],
    private readonly clear: (doll: Doll) => boolean,
  ) {
    eye.meet = (spot) => this.find(spot)
  }

  /** Keeps the eye on whoever it's looking at, and lets go once they've gone. */
  step() {
    const { eye } = this
    const people = this.people().filter((d) => d.root.visible)

    if (eye.face) {
      const { at } = eye.face
      const near = (d: Doll) => d.face.at.distanceTo(at)
      const known = people.find((d) => this.isSame(d.who)) ?? people.filter((d) => near(d) < SAME).sort((a, b) => near(a) - near(b))[0]

      this.who = known?.who ?? null
      if (known) eye.follow(known.face)
      else eye.lose()
    }

    for (const d of people) {
      const far = d.root.position.distanceTo(eye.camera.position)

      if (far < SHARP) d.sharpen(this.finerOf(d.who.body))
      else if (far > BLUNT) d.sharpen(null)
    }
  }

  private isSame = (who: Dressed) => who === this.who || (!!who.id && who.id === this.who?.id)

  /** The face closest to a finger, or to the middle of the picture. */
  private find(spot: { x: number; y: number } | null) {
    const { eye } = this
    const { x, y } = spot ?? { x: eye.width / 2, y: eye.height / 2 }
    const most = spot ? FINGER : Math.min(eye.width, eye.height) * MIDDLE
    const found = this.people()
      .flatMap((doll) => {
        const on = doll.root.visible && eye.screen(doll.face.at)

        return on ? { doll, far: Math.hypot(on.x - x, on.y - y) } : []
      })
      .filter((f) => f.far < most)
      .sort((a, b) => a.far - b.far)
      .find((f) => this.clear(f.doll))

    if (!found) return null

    this.who = found.doll.who

    return found.doll.face
  }

  /** Every detail of a body. It's only fetched once someone is looked at this closely. */
  private finerOf(body: Body) {
    const known = this.finer[body]

    if (!known) {
      this.finer[body] = 'loading'
      Figure.load(`${body}-close`).then(
        (figure) => (this.finer[body] = figure),
        () => (this.finer[body] = 'missing'),
      )
    }

    return known instanceof Figure ? known : null
  }
}
