import {
  DepthTexture,
  LessEqualCompare,
  LinearFilter,
  Matrix4,
  OrthographicCamera,
  UnsignedIntType,
  Vector3,
  WebGLRenderTarget,
  type Scene,
  type WebGLRenderer,
} from 'three'
import { SUN } from './surface.ts'

const HALF = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)

/** Far enough away to have every roof in front of it, in metres. */
const TALL = 48

/** What the sun can see, so everything behind it is in the shade. */
export class Shade {
  readonly picture: DepthTexture
  readonly at = new Matrix4()
  private readonly target: WebGLRenderTarget
  private readonly eye = new OrthographicCamera()

  constructor(private readonly dots: number) {
    this.picture = new DepthTexture(dots, dots, UnsignedIntType)
    this.picture.compareFunction = LessEqualCompare
    this.picture.minFilter = this.picture.magFilter = LinearFilter
    this.target = new WebGLRenderTarget(dots, dots, { depthTexture: this.picture })
  }

  /** How wide a dot is on the picture, and how far to step off a surface so it doesn't shade itself. */
  dot(reach: number): [number, number] {
    return [1 / this.dots, Math.max(0.03, (reach / this.dots) * 2.2)]
  }

  /** Looks at everything within reach of a spot, and at whatever tall stands between there and the sun. */
  draw(pen: WebGLRenderer, scenes: Scene[], middle: Vector3, reach: number) {
    const { eye } = this
    const away = Math.max(reach * 2, TALL)

    eye.left = eye.bottom = -reach
    eye.right = eye.top = reach
    eye.near = 1
    eye.far = away * 2
    eye.position.copy(middle).addScaledVector(SUN, away)
    eye.lookAt(middle)
    eye.updateMatrixWorld()

    // Moves in whole dots, so edges don't shimmer as the view moves.
    const step = (reach * 2) / this.dots
    const from = new Vector3().applyMatrix4(eye.matrixWorldInverse)

    eye.left -= from.x % step
    eye.right -= from.x % step
    eye.top -= from.y % step
    eye.bottom -= from.y % step
    eye.updateProjectionMatrix()
    this.at.copy(HALF).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse)
    pen.setRenderTarget(this.target)
    pen.clear()
    for (const scene of scenes) pen.render(scene, eye)

    pen.setRenderTarget(null)
  }

  dispose() {
    this.target.dispose()
    this.picture.dispose()
  }
}
