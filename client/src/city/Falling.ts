import { seeded, type Building, type Sky, type Weather } from '@singularity/shared'
import {
  BufferAttribute,
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
  Vector3,
  Vector4,
  type PerspectiveCamera,
} from 'three'
import { air } from './surface.ts'

/** How something moves through the air. Sizes are in metres, and speeds in metres a second. */
interface Kind {
  way: readonly [x: number, y: number, z: number]
  long: number
  wide: number
  /** How far it wanders from side to side on its way. */
  sway: number
  /** The share of everything in the air that's used, from 0 to 1. */
  amount: number
  shown: number
  colour: string
}

const KINDS: Partial<Record<Sky, Kind>> = {
  rain: { way: [-1.3, -9, 0.5], long: 0.42, wide: 0.007, sway: 0, amount: 0.7, shown: 0.62, colour: '#dbe6f0' },
  storm: { way: [-4.6, -11, 1.6], long: 0.62, wide: 0.008, sway: 0, amount: 1, shown: 0.66, colour: '#d5e0ec' },
  snow: { way: [-0.5, -1.25, 0.2], long: 0.036, wide: 0.036, sway: 0.35, amount: 0.55, shown: 0.95, colour: '#ffffff' },
  windy: { way: [7, -0.3, 1.2], long: 1.5, wide: 0.01, sway: 0.5, amount: 0.018, shown: 0.4, colour: '#ffffff' },
}

/** Boxes of air in front of the camera, each with its share of drops. Small ones fill the view up close. */
const BOXES = [
  { size: 16, share: 0.12 },
  { size: 44, share: 0.33 },
  { size: 120, share: 0.55 },
]

const MOST = 13000

/** Drops fall at ten different paces, so everything lines up again after they've crossed this many boxes. */
const PACES = 10

/** Seconds it takes to start or stop. */
const SETTLES = 1.5

/** Rain, snow and blown air, falling through the city itself. */
export class Falling {
  readonly mesh: Mesh
  private readonly shape = new InstancedBufferGeometry()
  private readonly look: ShaderMaterial
  private readonly gone = BOXES.map(() => new Vector3())
  private readonly middles = BOXES.map(() => new Vector3())
  private readonly ahead = new Vector3()
  private readonly way = new Vector3()
  private readonly uniforms = {
    gone: { value: this.gone },
    middles: { value: this.middles },
    way: { value: this.way },
    size: { value: new Vector3() },
    dry: { value: new Vector4() },
    amount: { value: 0 },
    shown: { value: 0 },
    tint: { value: new Color() },
    /** How much of a metre one dot covers, a metre from the camera. */
    dot_: { value: 0.001 },
  }
  private kind: Kind | undefined
  private begun = false

  /** `share` is how much of everything to draw, for devices that can't manage it all. */
  constructor(share: number) {
    const most = Math.round(MOST * share)
    const seeds = new Float32Array(most * 4)
    const boxes = new Float32Array(most)

    const random = seeded(most)

    for (let i = 0; i < most; i++) {
      const pick = random()

      seeds.set([random(), random(), random(), random()], i * 4)
      boxes[i] = pick < BOXES[0]!.share ? 0 : pick < BOXES[0]!.share + BOXES[1]!.share ? 1 : 2
    }

    this.shape.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3))
    this.shape.setAttribute('seed', new InstancedBufferAttribute(seeds, 4))
    this.shape.setAttribute('box', new InstancedBufferAttribute(boxes, 1))
    this.shape.setIndex([0, 1, 2, 0, 2, 3])

    this.look = new ShaderMaterial({ vertexShader: DROP, fragmentShader: SHEEN, transparent: true, depthWrite: false, side: DoubleSide })
    this.look.uniforms = { ...air, ...this.uniforms }
    this.mesh = new Mesh(this.shape, this.look)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 2
  }

  /** Moves everything on to this moment on the clock. `tall` is how many dots high the picture is. */
  step(seconds: number, clock: number, { sky }: Weather, camera: PerspectiveCamera, tall: number) {
    const { amount, dot_ } = this.uniforms

    this.change(KINDS[sky], seconds)
    this.mesh.visible = amount.value > 0
    if (!this.mesh.visible) return

    camera.getWorldDirection(this.ahead)
    dot_.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / tall

    for (const [i, { size }] of BOXES.entries()) {
      const round = size * PACES
      const gone = this.gone[i]!.copy(this.way).multiplyScalar(clock)

      gone.set(gone.x % round, gone.y % round, gone.z % round)
      this.middles[i]!.copy(camera.position).addScaledVector(this.ahead, size * 0.42)
    }
  }

  /** Keeps a building dry while its roof is off, or none. */
  spare(building: Building | undefined) {
    const { x = 0, z = 0, wide = 0, deep = 0 } = building ?? {}

    this.uniforms.dry.value.set(x, z, wide / 2, deep / 2)
  }

  dispose() {
    this.shape.dispose()
    this.look.dispose()
  }

  /** Lets one kind of weather stop before the next begins. */
  private change(goal: Kind | undefined, seconds: number) {
    const { amount, shown, size, tint } = this.uniforms
    const step = this.begun ? seconds / SETTLES : 1

    if (goal !== this.kind && amount.value > 0 && this.begun) {
      amount.value = Math.max(0, amount.value - step)

      return
    }

    this.begun = true
    this.kind = goal
    if (!goal) return

    amount.value = Math.min(goal.amount, amount.value + step)
    shown.value = goal.shown
    size.value.set(goal.long, goal.wide, goal.sway)
    tint.value.set(goal.colour).convertLinearToSRGB()
    this.way.set(...goal.way)
  }
}

const DROP = /* glsl */ `
  precision highp float;

  attribute vec4 seed;
  attribute float box;
  uniform vec3 gone[3], middles[3];
  uniform vec3 way, size;
  uniform float amount, shown, clock, dot_, night, mist;
  uniform sampler2D ground;
  uniform vec4 groundAt;
  /** The middle of a building where nothing falls, and how far it goes each way. */
  uniform vec4 dry;
  varying vec2 at;
  varying float seen, lamp;

  void main() {
    int i = int(box + 0.5);
    float across = i == 0 ? 16.0 : i == 1 ? 44.0 : 120.0;
    float pace = 0.8 + floor(seed.w * 5.0) * 0.1;
    vec3 middle = middles[i];
    vec3 where = middle + mod(seed.xyz * across + gone[i] * pace - middle + across * 0.5, across) - across * 0.5;

    where.xz += size.z * vec2(sin(clock * 1.3 + seed.x * 40.0), cos(clock * 1.1 + seed.y * 40.0));

    vec3 toEye = cameraPosition - where;
    float far = length(toEye);
    vec3 along = normalize(way);
    vec3 side = cross(along, toEye / far);
    float flat_ = length(side);

    side = flat_ > 0.01 ? side / flat_ : vec3(1.0, 0.0, 0.0);
    if (size.x <= size.y) along = normalize(cross(side, toEye));

    float dotted = dot_ * far;
    float wide = max(size.y, dotted * 1.1);
    vec3 edge = abs(where - middle) / (across * 0.5);

    at = position.xy;
    seen = fract(seed.w * 97.0) < amount ? shown : 0.0;
    seen *= mix(1.0, sqrt(size.y / wide), step(size.y * 1.5, size.x)) * smoothstep(1.2, 3.5, far);
    seen *= 1.0 - smoothstep(0.75, 1.0, max(edge.x, max(edge.y, edge.z)));
    seen *= mix(1.0, 0.45, night);
    if (all(lessThan(abs(where.xz - dry.xy), dry.zw))) seen = 0.0;
    lamp = texture2D(ground, (where.xz - groundAt.xy) * groundAt.zw).g * smoothstep(0.2, 0.7, night) * exp(-max(where.y, 0.0) * 0.16);
    where += along * (position.y - 0.5) * max(size.x, size.x <= size.y ? wide * 2.0 : 0.0) + side * position.x * wide * (size.x <= size.y ? 1.0 : 0.5);
    gl_Position = seen > 0.0 ? projectionMatrix * viewMatrix * vec4(where, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  }
`

const SHEEN = /* glsl */ `
  precision highp float;

  uniform vec3 tint, size;
  uniform float night, flash;
  varying vec2 at;
  varying float seen, lamp;

  void main() {
    vec2 p = vec2(at.x, at.y * 2.0 - 1.0);
    float a = size.x <= size.y ? 1.0 - smoothstep(0.5, 1.0, length(p)) : (1.0 - p.x * p.x) * smoothstep(0.0, 0.35, at.y) * (1.0 - smoothstep(0.7, 1.0, at.y));
    vec3 colour = mix(tint, tint * vec3(0.55, 0.64, 0.85), night) + lamp * vec3(0.5, 0.25, 0.0) + flash * 0.3;

    gl_FragColor = vec4(colour, a * min(1.0, seen * (1.0 + lamp * 2.0)));
  }
`
