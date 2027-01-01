import {
  Color,
  DataTexture,
  DoubleSide,
  FrontSide,
  LinearFilter,
  Matrix4,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  type IUniform,
  type Texture,
} from 'three'
import { GROUND } from './town/ground.ts'

/** Where the sun is. At night the moon takes its place. */
export const SUN = new Vector3(-0.7, 1.1, 0.75).normalize()

/** How far from the camera rings from raindrops still show, in metres. */
const RINGS = 55

const nothing = new DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1)

nothing.needsUpdate = true

/** What everything in the city shares: the light, the weather, and the shade. */
export const air = {
  sunWay: { value: SUN },
  night: { value: 0 },
  cloud: { value: 0 },
  wet: { value: 0 },
  snow: { value: 0 },
  hot: { value: 0 },
  flash: { value: 0 },
  clock: { value: 0 },
  mist: { value: 420 },
  ground: { value: nothing as Texture },
  groundAt: { value: new Vector4(GROUND.west, GROUND.north, 1 / GROUND.wide, 1 / GROUND.deep) },
  cityShade: { value: null as Texture | null },
  cityShadeAt: { value: new Matrix4() },
  cityShadeDot: { value: new Vector2(1, 0.1) },
  moverShade: { value: null as Texture | null },
  moverShadeAt: { value: new Matrix4() },
  /** Whether the movers' shade has the buildings in it too, which makes it sharper up close. */
  closeUp: { value: 0 },
  moverShadeDot: { value: new Vector2(1, 0.1) },
} satisfies Record<string, IUniform>

/** Light, sky, shade and mist, the same for everything that's drawn. */
const LIGHT = /* glsl */ `
  precision highp float;
  precision highp sampler2DShadow;

  uniform vec3 sunWay;
  uniform float night, cloud, wet, snow, hot, flash, clock, mist, closeUp;
  #ifdef INDOORS
    uniform vec4 rooms[BULBS];
    #define wet 0.0
    #define snow 0.0
  #endif

  uniform sampler2D ground;
  uniform vec4 groundAt;
  uniform sampler2DShadow cityShade, moverShade;
  uniform mat4 cityShadeAt, moverShadeAt;
  uniform vec2 cityShadeDot, moverShadeDot;

  vec3 linear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }

  vec3 skyColour(vec3 way) {
    float up = clamp(way.y, 0.0, 1.0);
    vec3 day = mix(vec3(0.66, 0.83, 0.90), vec3(0.20, 0.46, 0.78), pow(up, 0.55));
    vec3 dark = mix(vec3(0.085, 0.13, 0.26), vec3(0.016, 0.028, 0.085), pow(up, 0.5));
    float dusk = night * (1.0 - night) * 4.0;
    vec3 clear = mix(day, dark, night) + vec3(0.55, 0.20, 0.05) * dusk * pow(1.0 - up, 5.0);
    vec3 dull = mix(mix(vec3(0.60, 0.66, 0.72), vec3(0.42, 0.48, 0.56), up), vec3(0.05, 0.065, 0.10), night) * (1.0 - 0.34 * wet);

    return mix(clear, dull, cloud * 0.85) + flash * vec3(0.5, 0.55, 0.7);
  }

  float lit(sampler2DShadow shade, mat4 at, vec2 dot_, vec3 where, vec3 normal) {
    vec3 p = (at * vec4(where + normal * dot_.y, 1.0)).xyz;

    if (any(lessThan(p, vec3(0.002))) || any(greaterThan(p, vec3(0.998)))) return 1.0;

    vec2 d = vec2(dot_.x * 0.75, dot_.x * 0.3);

    return 0.25 * (texture(shade, vec3(p.xy + d, p.z)) + texture(shade, vec3(p.xy - d, p.z))
      + texture(shade, vec3(p.xy + vec2(-d.y, d.x), p.z)) + texture(shade, vec3(p.xy + vec2(d.y, -d.x), p.z)));
  }

  float sunlit(vec3 where, vec3 normal) {
    float near = lit(moverShade, moverShadeAt, moverShadeDot, where, normal);

    if (closeUp > 0.5) {
      vec3 p = abs((moverShadeAt * vec4(where, 1.0)).xyz - 0.5);

      if (max(p.x, max(p.y, p.z)) < 0.49) return near;
    }

    return min(lit(cityShade, cityShadeAt, cityShadeDot, where, normal), near);
  }

  vec3 sunColour() {
    vec3 day = mix(vec3(3.05, 2.62, 2.2), vec3(1.05, 1.08, 1.12) * (1.0 - 0.62 * wet), cloud) * (1.0 + hot * 0.12);
    float dusk = night * (1.0 - night) * 4.0;

    day *= mix(vec3(1.0), vec3(1.05, 0.66, 0.42), dusk * (1.0 - cloud)) * (1.0 - 0.25 * wet);

    return mix(day, vec3(0.11, 0.14, 0.23) * (1.0 - cloud * 0.6), night);
  }

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);

    f = f * f * (3.0 - 2.0 * f);

    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }

  /** Where rain gathers in puddles, from 0 to 1. */
  float pools(vec2 p) { return smoothstep(0.66, 0.71, noise(p * 0.38) * 0.75 + noise(p * 1.3) * 0.25); }

  /** Which way rings from raindrops tip a wet surface. Each patch gets a drop of its own, again and again. */
  vec2 rings(vec2 p) {
    vec2 tip = vec2(0.0);

    for (int i = 0; i < 2; i++) {
      vec2 q = p * (i == 0 ? 2.9 : 4.3) + float(i) * 17.3;
      vec2 patch_ = floor(q);
      float luck = fract(sin(dot(patch_, vec2(127.1, 311.7))) * 43758.5453);
      float round_ = clock * (1.1 + luck * 0.5) + luck * 9.0;
      float age = fract(round_);
      vec2 spot = vec2(0.5) + 0.28 * sin(vec2(1.0, 2.3) * (floor(round_) * 12.9 + luck * 78.0));
      vec2 away = fract(q) - spot;
      float far = length(away);
      float ring = (far - age * 0.42) * 26.0;

      tip += away / max(far, 0.01) * sin(ring) * exp(-ring * ring * 0.12) * (1.0 - age) * (1.0 - smoothstep(0.34, 0.5, max(abs(fract(q.x) - 0.5), abs(fract(q.y) - 0.5))));
    }

    return tip;
  }

  vec3 shone(vec3 base, vec3 where, vec3 normal, float shine, vec3 glow) {
    vec4 near = texture(ground, (where.xz + normal.xz * 1.2 - groundAt.xy) * groundAt.zw);
    vec2 within = step(vec2(0.0), (where.xz - groundAt.xy) * groundAt.zw) * step((where.xz - groundAt.xy) * groundAt.zw, vec2(1.0));
    float here = within.x * within.y;
    float open = mix(1.0, mix(near.r, 1.0, clamp((where.y - 0.5) / 16.0, 0.0, 1.0)), here);
    vec3 toEye = normalize(cameraPosition - where);

    base = mix(base, vec3(0.82, 0.87, 0.95), snow * smoothstep(0.45, 0.8, normal.y) * (1.0 - step(where.y, -2.0)));

    float pool = wet > 0.05 && where.y > -0.5 && where.y < 0.7 ? wet * pools(where.xz) * smoothstep(0.98, 1.0, normal.y) * smoothstep(0.35, 0.75, open) : 0.0;

    base *= 1.0 - wet * (0.34 * smoothstep(0.5, 0.9, normal.y) + 0.2 * pool);

    float facing = max(dot(normal, sunWay), 0.0);
    vec3 sky = mix(mix(vec3(0.62, 0.78, 0.92), vec3(0.70, 0.74, 0.80), cloud), mix(vec3(0.085, 0.098, 0.165), vec3(0.075, 0.08, 0.115), cloud), night);
    vec3 bounce = mix(vec3(0.60, 0.52, 0.42), vec3(0.085, 0.072, 0.075), night);
    vec3 light = mix(bounce, sky, normal.y * 0.5 + 0.5) * open * (1.0 + 0.12 * wet) + flash * vec3(0.9, 1.0, 1.3);

    if (facing > 0.0) light += sunColour() * facing * sunlit(where, normal);

    light += vec3(2.5, 1.55, 0.78) * near.g * here * smoothstep(0.0, 0.5, night) * exp(-max(where.y, 0.0) * 0.13) * (0.55 + 0.45 * normal.y);

    #ifdef INDOORS
      for (int i = 0; i < BULBS; i++) {
        vec3 to = rooms[i].xyz - where;
        float near = max(0.0, 1.0 - dot(to, to) / 30.0);

        light += vec3(1.5, 1.0, 0.58) * rooms[i].w * near * near * (0.2 + 0.8 * max(dot(normal, normalize(to)), 0.0)) * smoothstep(0.1, 0.8, night);
      }
    #endif

    vec3 colour = base * light;
    float polish = max(shine, smoothstep(0.9, 1.0, normal.y) * (wet * 0.5 + pool * 0.45));

    #ifndef BENDS
    if (wet > 0.05 && normal.y > 0.9) {
      float close = 1.0 - smoothstep(${(RINGS / 3).toFixed(1)}, ${RINGS.toFixed(1)}, length(cameraPosition - where));
      vec2 tip = close > 0.0 ? rings(where.xz) * close * wet * smoothstep(0.35, 0.75, open) : vec2(0.0);

      normal = normalize(normal + vec3(tip.x, 0.0, tip.y) * (0.25 + 0.3 * pool));
      colour += light * (0.07 + 0.07 * pool) * max(tip.x - tip.y, 0.0);
    }
    #endif

    if (polish > 0.01) {
      float edge = pow(1.0 - max(dot(normal, toEye), 0.0), 4.0);
      vec3 back = reflect(-toEye, normal);

      colour = mix(colour, skyColour(back), polish * (0.10 + 0.3 * pool + 0.75 * edge));
      colour += sunColour() * pow(max(dot(back, sunWay), 0.0), 60.0) * polish * 0.6 * (1.0 - cloud);
    }

    return colour + glow * smoothstep(0.15, 0.6, night) * 1.9;
  }

  vec3 misted(vec3 colour, vec3 where) {
    vec3 way = where - cameraPosition;
    float far = length(way);

    return mix(colour, skyColour(vec3(way.x, max(way.y, 0.0), way.z) / far), (1.0 - exp(-pow(far / mist, 2.0))) * 0.92);
  }

  /** Soft highlights and rich colours, like film. */
  vec3 film(vec3 x) {
    x *= mix(0.445, 1.05, pow(night, 2.5));
    x = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);

    float grey = dot(x, vec3(0.30, 0.59, 0.11));

    return pow(clamp(mix(vec3(grey), x, 1.05), 0.0, 1.0), vec3(1.0 / 2.2));
  }
`

const SHAPE = /* glsl */ `
  precision highp float;

  attribute vec4 finish;
  attribute vec3 colour;
  attribute vec3 glow;
  varying vec3 where, normal_, colour_, glow_;
  varying float shine;

  #ifdef BENDS
    attribute vec3 joints, weights;
    attribute float band;
    uniform mat4 bones[BENDS];
    varying float band_;
  #endif

  void main() {
    vec3 at = position;
    vec3 n = finish.xyz;

    #ifdef BENDS
      mat4 bent = bones[int(joints.x)] * weights.x + bones[int(joints.y)] * weights.y + bones[int(joints.z)] * weights.z;

      at = (bent * vec4(at, 1.0)).xyz;
      n = mat3(bent) * n;
      band_ = band;
    #endif

    vec4 world = modelMatrix * vec4(at, 1.0);

    where = world.xyz;
    normal_ = mat3(modelMatrix) * n;
    colour_ = colour;
    glow_ = glow;
    shine = finish.w;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

const SURFACE = /* glsl */ `
  ${LIGHT}

  varying vec3 where, normal_, colour_, glow_;
  varying float shine;

  #ifdef BENDS
    varying float band_;
  #endif

  #ifdef FADES
    uniform float shown;
  #endif

  #ifdef CUT
    uniform float cut;
  #endif

  void main() {
    #ifdef CUT
      if (where.y > cut) discard;
    #endif

    #ifdef FADES
      if (fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) > shown) discard;
    #endif

    vec3 base = linear(colour_);

    #ifdef BENDS
      if (band_ > 0.01) base *= 1.0 - 0.62 * clamp((0.27 - abs(fract(band_) - 0.5)) / (0.02 + fwidth(band_)), 0.0, 1.0);
    #endif

    vec3 colour = shone(base, where, normalize(normal_), shine, linear(glow_));

    gl_FragColor = vec4(film(misted(colour, where)), 1.0);
  }
`

const own = (uniforms: Record<string, IUniform>) => ({ ...air, ...uniforms }) as Record<string, IUniform>

/** The most ceiling lights on one floor. */
export const BULBS = 5

/** The ceiling lights on a floor: where each one is, then how bright. */
export type Rooms = IUniform<Vector4[]>

/**
 * What buildings, vehicles and people are made of. `bones` is for whatever bends, `rooms` keeps the weather out,
 * and nothing above `cut` is drawn.
 */
export function surface({
  bones,
  shown,
  rooms,
  cut,
}: { bones?: Matrix4[]; shown?: IUniform<number>; rooms?: Rooms; cut?: IUniform<number> } = {}) {
  const made = new ShaderMaterial({
    vertexShader: SHAPE,
    fragmentShader: SURFACE,
    defines: {
      ...(bones && { BENDS: bones.length }),
      ...(shown && { FADES: 1 }),
      ...(rooms && { INDOORS: 1, BULBS }),
      ...(cut && { CUT: 1 }),
    },
    side: FrontSide,
  })

  made.uniforms = own({
    ...(bones && { bones: { value: bones } }),
    ...(shown && { shown }),
    ...(rooms && { rooms }),
    ...(cut && { cut }),
  })

  return made
}

/** The same shapes as the sun sees them. */
export function shadow(bones?: Matrix4[], cut?: IUniform<number>) {
  const made = new ShaderMaterial({
    vertexShader: SHAPE,
    fragmentShader: cut
      ? 'varying vec3 where; uniform float cut; void main() { if (where.y > cut) discard; gl_FragColor = vec4(1.0); }'
      : 'void main() { gl_FragColor = vec4(1.0); }',
    defines: bones ? { BENDS: bones.length } : {},
    side: DoubleSide,
    colorWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 1.5,
    polygonOffsetUnits: 2,
  })

  made.uniforms = { ...(bones && { bones: { value: bones } }), ...(cut && { cut }) }

  return made
}

const SHORE = /* glsl */ `
  /** How far out from the sand this is, in metres. Negative is on the beach. */
  float offshore(vec2 p) {
    float along = clamp((p.x - 29.5) / 37.0, 0.0, 1.0);

    return p.y - (18.15 + 22.5 * pow(max(sin(3.14159 * along), 0.0), 0.55) + 0.7 * sin(p.x * 0.4) + 0.25 * sin(p.x * 1.1 + 1.0));
  }
`

/** The sea, with waves that roll up to the beach. */
export function water() {
  const made = new ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec3 where;

      void main() {
        where = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(where, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${LIGHT}
      ${SHORE}

      varying vec3 where;

      float swell(vec2 p) {
        return noise(p * 0.22 + clock * vec2(0.12, 0.2)) * 0.6 + noise(p * 0.55 - clock * vec2(0.24, 0.1)) * 0.3
          + noise(p * 1.5 + clock * vec2(0.3, 0.4)) * 0.12;
      }

      void main() {
        vec2 p = where.xz;
        float far = length(cameraPosition - where);
        float e = 0.35 + far * 0.004;
        float h = swell(p);
        vec3 normal = normalize(vec3(h - swell(p + vec2(e, 0.0)), e * 2.4, h - swell(p + vec2(0.0, e))));
        float out_ = offshore(p);
        float near = (1.0 - smoothstep(0.0, 11.0, out_)) * step(28.0, p.x) * step(p.x, 68.0);
        vec3 base = mix(vec3(0.075, 0.25, 0.315), vec3(0.13, 0.36, 0.42), h * 0.8);

        base = mix(base, vec3(0.34, 0.68, 0.66), near * 0.85);

        float ripple = noise(p * vec2(0.35, 0.35)) * 2.2;
        float foam = 0.0;

        for (int i = 0; i < 3; i++) {
          float roll = fract(clock * 0.045 + float(i) / 3.0);
          float line = abs(out_ + 0.5 + ripple * 0.4 - (1.0 - roll) * 8.0);

          foam += (1.0 - smoothstep(0.04, 0.20 + 0.25 * roll, line)) * smoothstep(0.0, 0.25, roll);
        }
        foam *= step(28.5, p.x) * step(p.x, 67.5);
        foam = max(foam, (1.0 - smoothstep(0.1, 0.55, p.y - 18.2 + (h - 0.5) * 0.8)) * (1.0 - step(29.0, p.x) * step(p.x, 67.0)) * 0.55);

        vec3 toEye = normalize(cameraPosition - where);
        float sun = sunlit(where, vec3(0.0, 1.0, 0.0));
        vec3 light = mix(mix(vec3(0.62, 0.78, 0.92), vec3(0.62, 0.66, 0.72), cloud), vec3(0.035, 0.055, 0.13), night) + sunColour() * max(dot(normal, sunWay), 0.0) * sun;
        vec3 colour = mix(base, vec3(0.88, 0.95, 0.94), clamp(foam, 0.0, 1.0) * 0.85) * light;
        vec3 back = reflect(-toEye, normal);
        float edge = pow(1.0 - max(dot(normal, toEye), 0.0), 3.5);

        back.y = abs(back.y);
        colour = mix(colour, skyColour(back), 0.05 + 0.60 * edge);
        colour += sunColour() * pow(max(dot(back, sunWay), 0.0), 220.0) * 1.4 * sun * (1.0 - cloud);

        // Lamps along the quay, drawn out across the water at night
        float lane = pow(max(0.0, cos((p.x - 5.0 - (cameraPosition.x - p.x) * (p.y - 13.6) / max(cameraPosition.z - 13.6, 20.0)) * 0.5712)), 10.0);

        colour += vec3(1.0, 0.55, 0.2) * lane * smoothstep(0.3, 0.8, night) * exp(-max(p.y - 18.0, 0.0) * 0.11) * smoothstep(0.5, 0.75, noise(p * vec2(1.1, 2.6) + clock * 0.7)) * 1.1;
        gl_FragColor = vec4(film(misted(colour, where)), 1.0);
      }
    `,
  })

  made.uniforms = own({})

  return made
}

/** The sky, with clouds by day and stars by night. */
export function heavens() {
  const made = new ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec3 way;

      void main() {
        way = position;
        gl_Position = (projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0)).xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      ${LIGHT}

      varying vec3 way;

      void main() {
        vec3 w = normalize(way);
        vec3 colour = skyColour(w);

        if (w.y > 0.0) {
          vec2 p = w.xz / (w.y + 0.12) * 1.6 + clock * 0.006;
          float puff = noise(p) * 0.55 + noise(p * 2.3) * 0.28 + noise(p * 5.1) * 0.17;
          float thick = smoothstep(0.55 - cloud * 0.35, 0.85, puff) * smoothstep(0.02, 0.25, w.y);

          colour = mix(colour, mix(vec3(1.05, 1.02, 0.98) * (1.0 - cloud * 0.35), vec3(0.09, 0.11, 0.18), night), thick * 0.75);

          vec2 star = floor(w.xz / (w.y + 0.4) * 130.0);

          colour += step(0.9965, hash(star)) * night * (1.0 - cloud) * (1.0 - thick) * vec3(0.8, 0.85, 1.0) * smoothstep(0.05, 0.3, w.y);
        }

        float disc = smoothstep(0.9990, 0.9994, dot(w, sunWay));

        colour = mix(colour, mix(vec3(6.0, 5.2, 3.6), vec3(1.1, 1.12, 1.2), night), disc * (1.0 - cloud));
        gl_FragColor = vec4(film(colour), 1.0);
      }
    `,
    depthWrite: false,
    side: DoubleSide,
  })

  made.uniforms = own({})

  return made
}

/** Something see-through that only adds light or foam, such as a wake or a headlight on the road. */
export function haze(colour: string, shape: 'wake' | 'beam') {
  const made = new ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec2 at;
      varying vec3 where;

      void main() {
        at = uv;
        where = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(where, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      uniform vec3 tint;
      uniform float night, clock, strength;
      varying vec2 at;
      varying vec3 where;

      void main() {
        float aside = abs(at.y - 0.5) * 2.0;
        float along = at.x;
        ${
          shape === 'wake'
            ? `float edge = smoothstep(0.35, 0.0, abs(aside - along * 0.9)) + 0.35 * (1.0 - aside) * (1.0 - along);
               float a = edge * (1.0 - along) * (0.65 + 0.35 * sin(where.x * 3.0 + where.z * 4.0 + clock * 5.0)) * mix(0.75, 0.3, night);`
            : `float a = smoothstep(along * 0.85 + 0.12, along * 0.3, aside) * (1.0 - along) * smoothstep(0.0, 0.06, along) * 0.55 * night;`
        }

        gl_FragColor = vec4(tint, a * strength);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  })

  made.uniforms = { tint: { value: new Color(colour) }, strength: { value: 1 }, night: air.night, clock: air.clock }

  return made
}

/** Turns a picture of the ground into something the light can read. */
export function picture(dots: Uint8Array, width: number, height: number) {
  const made = new DataTexture(dots as Uint8Array<ArrayBuffer>, width, height)

  made.minFilter = made.magFilter = LinearFilter
  made.needsUpdate = true

  return made
}
