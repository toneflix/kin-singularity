import { COLOURS, LOOKS, stageOf, type Colour, type Look, type Outfit, type Slot } from '@singularity/shared'
import { hairTint } from '../Portrait.tsx'
import type { Body, Dressed, Layer } from './Pictures.ts'

const HEIGHTS: Record<Look['height'], number> = { short: 0.95, average: 1, tall: 1.05 }

/** Turns what someone looks like and wears into the layers they're drawn with on the street. */
export function dressed({ look, age, wearing }: { look: Look; age: number; wearing: Outfit }): Dressed {
  const { id } = stageOf(age)
  const skin: Layer = { name: `skin-${look.skin}` }
  const colour = hairTint(look, age)
  const tint = (slot: Slot) => COLOURS[wearing[slot]!.colour].hex

  if (id === 'baby') {
    const romper = { name: 'romper', colour: wearing.top ? tint('top') : COLOURS.yellow.hex }

    return { body: 'baby', layers: [skin, romper, { name: 'hair-fuzz', colour }], size: 1 }
  }

  const worn = (slot: Slot): Layer[] => {
    const kind = wearing[slot]?.kind

    if (!kind) return []
    if (kind === 'loafers') return [{ name: 'shoes-trainers', colour: tint(slot) }]

    const named = kind === 'apron' || !['top', 'bottom', 'shoes', 'jacket'].includes(slot)

    return [{ name: named ? kind : `${slot}-${kind}`, colour: tint(slot) }]
  }

  const body: Body = id === 'child' ? 'child' : look.face
  const grown = { child: 0.78 + (age - 3) * 0.03, teen: 0.95, adult: 1, elder: 0.97 }[id]

  return {
    body,
    size: grown * HEIGHTS[look.height],
    umbrella: wearing.umbrella && tint('umbrella'),
    layers: [
      skin,
      ...worn('shoes'),
      ...worn('bottom'),
      ...worn('top'),
      ...worn('jacket'),
      ...(wearing.neck?.kind === 'scarf' ? worn('neck') : []),
      ...worn('bag'),
      ...(look.beard && body === 'strong' ? [{ name: 'beard', colour }] : []),
      ...(look.hair === 'none'
        ? []
        : [
            {
              name: `${wearing.hat && !['short', 'crop'].includes(look.hair) ? 'hathair' : 'hair'}-${look.hair}`,
              colour,
            },
          ]),
      ...worn('hat'),
    ],
  }
}

const pick = <T>(from: readonly T[]) => from[Math.floor(Math.random() * from.length)]!

/** Someone passing by, who nobody knows. */
export function stranger(): Dressed {
  const hat = Math.random() < 0.2
  const age = Math.random() < 0.15 ? 9 : 20 + Math.random() * 55
  const look: Look = {
    face: pick(LOOKS.face),
    skin: pick(LOOKS.skin),
    eyes: 'round',
    iris: 'brown',
    nose: 'button',
    hair: pick(['curls', 'short', 'crop', 'long', 'bob', 'bun']),
    hairColour: pick(LOOKS.hairColour),
    height: pick(LOOKS.height),
    build: 'average',
    beard: Math.random() < 0.3,
  }
  const colour = () =>
    pick(['white', 'sand', 'red', 'coral', 'yellow', 'green', 'teal', 'blue', 'denim', 'purple', 'pink'] as const)
  const plain = () => pick(['sand', 'grey', 'black', 'brown', 'denim', 'navy'] as const)
  const piece = (slot: Slot, kinds: readonly string[], colour: Colour) => ({
    [slot]: { slot, kind: pick(kinds), colour },
  })
  const wearing: Outfit = {
    ...piece('top', ['tee', 'stripes', 'shirt', 'sweater', 'hoodie'], colour()),
    ...piece('bottom', ['trousers', 'trousers', 'wide', 'shorts', 'skirt', 'long'], plain()),
    ...piece('shoes', ['trainers', 'boots'], plain()),
    ...piece('umbrella', ['umbrella'], colour()),
    ...(Math.random() < 0.35 && piece('jacket', ['bomber', 'blazer', 'coat'], colour())),
    ...(hat && piece('hat', ['cap', 'beanie'], colour())),
    ...(Math.random() < 0.25 && piece('bag', ['bag'], plain())),
  }

  return dressed({ look, age, wearing })
}
