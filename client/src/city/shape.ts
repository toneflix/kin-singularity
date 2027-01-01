import { BufferAttribute, BufferGeometry } from 'three'
import type { Block } from './town/Kit.ts'

/** Turns a part of the city into something that can be drawn. */
export function shapeOf({ at, normal, colour, glow, faces }: Block) {
  const shape = new BufferGeometry()

  shape.setAttribute('position', new BufferAttribute(at, 3))
  shape.setAttribute('finish', new BufferAttribute(normal, 4, true))
  shape.setAttribute('colour', new BufferAttribute(colour, 4, true))
  shape.setAttribute('glow', new BufferAttribute(glow, 4, true))
  shape.setIndex(new BufferAttribute(faces, 1))

  return shape
}
