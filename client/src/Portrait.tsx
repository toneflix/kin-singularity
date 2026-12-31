import { stageOf, type Look } from '@singularity/shared'
import type { CSSProperties } from 'react'

const HAIR: Record<Look['hairColour'], string> = {
  black: '#3a2a22',
  brown: '#7d4c32',
  auburn: '#c0633a',
  blonde: '#f0c070',
  grey: '#f4f1ec',
}

/** Which set of face pictures suits someone's age. */
function frameOf(look: Look, age: number) {
  const { id } = stageOf(age)

  return id === 'adult' ? look.face : id === 'elder' ? `elder${look.face}` : id
}

const hairTint = (look: Look, age: number) => HAIR[age >= 65 ? 'grey' : look.hairColour]

const Layer = ({ src }: { src: string }) => <img src={`/art/looks/${src}.webp`} alt="" draggable={false} />

/** Hair is drawn in plain grey, then coloured in. */
const Tinted = ({ src, colour }: { src: string; colour: string }) => (
  <i style={{ '--art': `url(/art/looks/${src}.webp)`, backgroundColor: colour } as CSSProperties} />
)

/** Someone's head and shoulders, put together from their look. */
export function Portrait({ look, age }: { look: Look; age: number }) {
  const frame = frameOf(look, age)
  const colour = hairTint(look, age)
  const baby = frame === 'baby'
  const eyes = baby ? 'round' : look.eyes

  return (
    <i className="portrait" aria-hidden="true">
      <Layer src={`${frame}/base-${look.skin}`} />
      {!baby && look.nose !== 'button' && <Layer src={`${frame}/nose-${look.nose}-${look.skin}`} />}
      {eyes !== 'round' && <Layer src={`${frame}/eyes-${eyes}-${look.skin}`} />}
      {look.iris !== 'brown' && <Layer src={`${frame}/iris-${eyes}-${look.iris}`} />}
      {look.beard && frame.endsWith('strong') && <Tinted src={`${frame}/beard`} colour={colour} />}
      <Tinted src={`${frame}/hair-${baby ? 'fuzz' : look.hair}`} colour={colour} />
    </i>
  )
}

const SCALE: Record<Look['height'], number> = { short: 0.92, average: 0.97, tall: 1.03 }

/** An adult from head to toe. */
export function Figure({ look, age }: { look: Look; age: number }) {
  const colour = hairTint(look, age)
  const { face } = look

  return (
    <i className="portrait figure" aria-hidden="true" style={{ scale: String(SCALE[look.height]) }}>
      <Layer src={`${face}/body-${look.build}-${look.outfit}-${look.skin}`} />
      {look.beard && face === 'strong' && <Tinted src={`${face}/bodybeard`} colour={colour} />}
      <Tinted src={`${face}/bodyhair-${look.hair}`} colour={colour} />
    </i>
  )
}
