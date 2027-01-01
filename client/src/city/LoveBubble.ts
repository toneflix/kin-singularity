import { EMBRACE } from '@singularity/shared'
import { ExtrudeGeometry, Group, Mesh, ShaderMaterial, Shape, SphereGeometry } from 'three'
import type { Visible } from './Doll.ts'
import { air } from './surface.ts'

/** How big it is, in metres, and how high its middle is above the floor. */
const WIDE = 1.45
const MIDDLE = 1.12

/** How long it takes to grow, and to burst, in seconds. */
const GROWS = 0.45
const BURSTS = 0.35

/** How many little hearts fly round it. */
const HEARTS = 14

const ramp = (value: number, from: number, to: number) => Math.min(1, Math.max(0, (value - from) / (to - from)))

/** Overshoots a little, then settles. */
const bounce = (t: number) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2

const ball = new SphereGeometry(1, 48, 32)
const heart = (() => {
  const shape = new Shape()

  shape.moveTo(0, -0.9)
  shape.bezierCurveTo(-0.5, -0.45, -1, -0.1, -1, 0.35)
  shape.bezierCurveTo(-1, 0.95, -0.2, 1, 0, 0.45)
  shape.bezierCurveTo(0.2, 1, 1, 0.95, 1, 0.35)
  shape.bezierCurveTo(1, -0.1, 0.5, -0.45, 0, -0.9)

  return new ExtrudeGeometry(shape, { depth: 0.25, bevelSize: 0.16, bevelThickness: 0.16, bevelSegments: 3, curveSegments: 10 }).translate(0, 0, -0.125)
})()

const made = (colour: string, shown: { value: number }, age: { value: number }) =>
  new ShaderMaterial({
    uniforms: { shown, age, night: air.night },
    vertexShader: /* glsl */ `
      varying vec3 on, normal_, where;

      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);

        on = position;
        normal_ = normalize(mat3(modelMatrix) * normal);
        where = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      uniform float shown, age, night;
      varying vec3 on, normal_, where;

      float heartAt(vec2 p) {
        p.y -= 0.12;
        p.x = abs(p.x);

        return length(vec2(p.x, p.y * 1.15 - sqrt(p.x) * 0.72));
      }

      void main() {
        if (fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) > shown) discard;

        vec3 eye = normalize(cameraPosition - where);
        float facing = max(dot(normal_, eye), 0.0);
        vec3 colour;

        ${colour}

        colour += pow(max(dot(reflect(-eye, normal_), normalize(vec3(-0.5, 0.9, 0.45))), 0.0), 40.0) * 0.55;
        gl_FragColor = vec4(colour * mix(1.0, 0.82, night), 1.0);
      }
    `,
  })

/** Rows of hearts drifting up over pink, with a pale rim. */
const SKIN = /* glsl */ `
  float round_ = atan(on.x, on.z) / 6.28318 * 14.0;
  float up = asin(clamp(on.y, -1.0, 1.0)) * 2.3 - age * 0.9;
  float row = floor(up);
  vec2 cell = vec2(fract(round_ + 0.5 * mod(row, 2.0)), fract(up)) * 2.0 - 1.0;
  float wide = max(cos(asin(clamp(on.y, -1.0, 1.0))), 0.05);
  float mark = 1.0 - smoothstep(0.44, 0.5, heartAt(vec2(cell.x * wide, cell.y) * 1.15));

  colour = mix(vec3(0.91, 0.33, 0.50), vec3(1.0, 0.66, 0.74), smoothstep(-0.9, 0.9, on.y + 0.25 * sin(on.x * 4.0 + age * 3.0)));
  colour = mix(colour, vec3(1.0, 0.86, 0.89), mark * 0.8 * smoothstep(0.1, 0.4, wide));
  colour = mix(colour, vec3(1.0, 0.95, 0.97), pow(1.0 - facing, 2.5) * 0.85);
`

const LITTLE = /* glsl */ `
  colour = vec3(0.86, 0.16, 0.34) * (0.7 + 0.45 * facing);
`

/** A bubble full of hearts that hides a couple, then bursts. */
export class LoveBubble implements Visible {
  readonly root = new Group()
  readonly shade = new Group()
  private readonly shown = { value: 1 }
  private readonly age = { value: 0 }
  private readonly skin = made(SKIN, this.shown, this.age)
  private readonly little = made(LITTLE, this.shown, this.age)
  private readonly body = new Mesh(ball, this.skin)
  private readonly hearts = Array.from({ length: HEARTS }, () => new Mesh(heart, this.little))

  constructor() {
    this.root.add(this.body, ...this.hearts)
  }

  /** Puts it somewhere on a floor, this many seconds after it began to grow. `face` turns its hearts towards the camera. */
  play(at: { x: number; y: number; z: number }, age: number, face: number) {
    const burst = ramp(age, EMBRACE.bubble - BURSTS, EMBRACE.bubble)
    const size = WIDE * Math.max(0.01, bounce(ramp(age, 0, GROWS))) * (1 + burst * 0.2)

    this.age.value = age
    this.shown.value = 1 - burst
    this.root.position.set(at.x, at.y + MIDDLE, at.z)
    this.body.scale.setScalar(size)
    this.body.rotation.y = face + age * 0.25
    for (const [i, h] of this.hearts.entries()) {
      const turn = i * 2.39996 + age * 1.1
      const high = (((i * 0.618) % 1) - 0.4) * 1.9
      const far = size * (Math.sqrt(Math.max(0.1, 1 - (high / 1.5) ** 2)) + 0.16 + burst * 0.7)

      h.position.set(Math.cos(turn) * far, high * (size / WIDE) + age * 0.25 + burst * 0.3, Math.sin(turn) * far)
      h.rotation.set(0, face, Math.sin(age * 4 + i) * 0.25)
      h.scale.setScalar((0.1 + (i % 3) * 0.035) * ramp(age, 0.1, GROWS) * (1 - burst * 0.5))
    }
  }

  detail() {}

  fade() {}

  dispose() {
    this.skin.dispose()
    this.little.dispose()
  }
}
