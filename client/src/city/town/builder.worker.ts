import { ground, type Ground } from './ground.ts'
import { Kit, type Block } from './Kit.ts'
import { saltmere } from './Saltmere.ts'

export interface Town {
  blocks: Block[]
  ground: Ground
}

const kit = new Kit()

saltmere(kit)

const town: Town = { blocks: kit.blocks, ground: ground(kit.solids, kit.lamps) }

postMessage(town, {
  transfer: [
    town.ground.dots.buffer,
    ...town.blocks.flatMap((b) => [b.at, b.normal, b.colour, b.glow, b.faces].map((a) => a.buffer)),
  ],
})
