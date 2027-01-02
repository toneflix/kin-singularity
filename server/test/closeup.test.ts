import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { Eye, type Face } from '../../client/src/city/Eye.ts'

const OPEN = () => 0

/** Someone standing in the square with their back to the camera. */
const someone = (x = 0): Face => ({ at: new Vector3(x, 1.8, 0), front: new Vector3(0, 0, -1), lying: false })

function makeEye(face: Face | null) {
  const eye = new Eye(0, 0)

  eye.fit(360, 614)
  eye.meet = () => face
  eye.aim({ far: 10 })
  eye.step(0, OPEN)

  return eye
}

function zoomIn(eye: Eye) {
  for (let i = 0; i < 12; i++) eye.zoom(1.5)
}

describe('looking someone in the face', () => {
  it('comes close enough for a portrait, at eye level and from the front', () => {
    const eye = makeEye(someone())

    zoomIn(eye)
    eye.step(0, OPEN)

    const { position } = eye.camera

    expect(position.distanceTo(someone().at)).toBeLessThan(1.2)
    expect(Math.abs(position.y - 1.8)).toBeLessThan(0.3)
    expect(position.z).toBeLessThan(-0.9)
  })

  it('keeps its distance when nobody is there', () => {
    const eye = makeEye(null)

    zoomIn(eye)

    expect(eye.goal.far).toBe(4)
  })

  it('stays with someone who walks, and steps back once they are gone', () => {
    const eye = makeEye(someone())

    zoomIn(eye)
    eye.step(0, OPEN)
    eye.follow(someone(0.5))

    expect(eye.now.x).toBeCloseTo(0.5)

    eye.lose()

    expect(eye.face).toBeNull()
    expect(eye.goal.far).toBe(11)
  })

  it('goes around someone when dragged up close, and lets go when it is far off', () => {
    const eye = makeEye(someone())

    zoomIn(eye)

    const { turn } = eye.goal

    eye.drag({ x: 100, y: 0 }, { x: 0, y: 0 })

    expect(eye.goal.turn).toBeGreaterThan(turn)
    expect(eye.goal.x).toBe(0)

    for (let i = 0; i < 12; i++) eye.zoom(1 / 1.5)

    expect(eye.face).toBeNull()
  })

  it('stops short of a wall behind it', () => {
    const eye = makeEye(someone())

    eye.zoom(1.5)
    eye.step(0, (_, z) => (z < -2 ? 20 : 0))

    expect(eye.camera.position.z).toBeGreaterThan(-2)
  })
})
