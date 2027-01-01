import { SHELLS, type RoomKind } from '@singularity/shared'
import type { Kit } from '../town/Kit.ts'

const CABINET = '#2f7f79'
const TOP = '#d2ab7c'
const BRASS = '#d8a247'
const ENAMEL = '#efe4cd'
const DARK = '#2c2c33'
const COPPER = '#cf6a4a'

/** Half a metre, the size of a floor square before the whole home is made a little larger. */
const HALF = 0.5

/** Where the fridge and cooker stand along the far wall, in metres. */
const FRIDGE = { x: 0.31, wide: 0.6, tall: 1.8, deep: 0.48 }
const COOKER = { x: 0.94, wide: 0.58 }

export type Appliance = 'fridge' | 'cooker'

export const hasKitchen = (kind: RoomKind) => SHELLS[kind].fitted.length > 0

/** Where someone stands to use each one, in floor squares. */
export const USING: Record<Appliance, { x: number; y: number }> = {
  fridge: { x: FRIDGE.x / HALF + 0.3, y: 1.95 },
  cooker: { x: COOKER.x / HALF, y: 1.6 },
}

/** Everything along the far wall that doesn't move. */
export function kitchen(k: Kit, kind: RoomKind) {
  const end = SHELLS[kind].fitted[0]!.w * HALF
  const { wide, tall, deep } = FRIDGE
  const [left, right] = [COOKER.x - COOKER.wide / 2, COOKER.x + COOKER.wide / 2]
  const rest = end - right

  // The fridge, open at the front
  for (const s of [-1, 1]) k.box(0.05, tall, deep, FRIDGE.x + s * (wide / 2 - 0.025), 0, deep / 2, ENAMEL)
  k.box(wide, 0.05, deep, FRIDGE.x, tall - 0.05, deep / 2, ENAMEL)
  k.box(wide, 0.09, deep, FRIDGE.x, 0, deep / 2, ENAMEL)
  k.box(wide, tall, 0.04, FRIDGE.x, 0, 0.02, '#f8f6f0')
  for (const y of [0.5, 0.85, 1.2, 1.5]) k.box(wide - 0.1, 0.02, deep - 0.08, FRIDGE.x, y, deep / 2, '#cfe0e4', { shine: 0.5 })
  for (const [x, y, colour] of [
    [-0.14, 0.52, '#cf4232'],
    [0.02, 0.52, '#8fb04a'],
    [0.15, 0.52, '#eba338'],
    [-0.1, 0.87, '#f4f0e8'],
    [0.1, 0.87, '#4a7fc4'],
    [-0.12, 1.22, '#eba338'],
    [0.08, 1.22, '#f4f0e8'],
  ] as const)
    k.post(0.05, 0.05, 0.17, FRIDGE.x + x, y, 0.28, colour, { seg: 9 })

  // The cooker, with an oven behind its door
  for (const x of [left + 0.03, right - 0.03]) k.box(0.05, 0.86, 0.44, x, 0.04, 0.23, ENAMEL)
  k.box(COOKER.wide, 0.14, 0.44, COOKER.x, 0.76, 0.23, ENAMEL)
  k.box(COOKER.wide, 0.16, 0.44, COOKER.x, 0.04, 0.23, ENAMEL)
  k.box(COOKER.wide, 0.8, 0.02, COOKER.x, 0.06, 0.03, DARK)
  k.box(COOKER.wide - 0.1, 0.02, 0.38, COOKER.x, 0.46, 0.23, '#8d8d94')
  k.post(0.13, 0.11, 0.07, COOKER.x, 0.48, 0.25, '#b87a4a', { seg: 14 })
  k.box(COOKER.wide - 0.04, 0.012, 0.42, COOKER.x, 0.9, 0.24, DARK, { shine: 0.5 })
  for (const s of [-1, 1]) {
    k.post(0.08, 0.08, 0.012, COOKER.x + s * 0.13, 0.912, 0.24, '#55555c', { seg: 16 })
    k.post(0.022, 0.022, 0.03, COOKER.x + s * 0.17, 0.8, 0.465, DARK, { seg: 9, rx: Math.PI / 2 })
  }
  k.post(0.1, 0.09, 0.12, COOKER.x + 0.13, 0.924, 0.24, COPPER, { seg: 18, shine: 0.3 })
  k.post(0.03, 0.1, 0.03, COOKER.x + 0.13, 1.044, 0.24, COPPER, { seg: 18, shine: 0.3 })
  k.ball(0.02, COOKER.x + 0.13, 1.09, 0.24, DARK)

  // Cupboards and the sink
  k.box(rest, 0.8, 0.44, right + rest / 2, 0.06, 0.23, CABINET)
  k.box(rest + 0.01, 0.04, 0.49, right + rest / 2, 0.865, 0.235, TOP)

  const doors = Math.max(1, Math.round(rest / 0.46))

  for (let i = 0; i < doors; i++) {
    const x = right + ((i + 0.5) * rest) / doors

    k.box(rest / doors - 0.03, 0.7, 0.02, x, 0.12, 0.455, CABINET)
    k.box(0.12, 0.016, 0.016, x, 0.73, 0.478, BRASS)
  }
  k.box(0.4, 0.014, 0.3, right + Math.min(0.3, rest / 2), 0.903, 0.25, '#b9c3c8', { shine: 0.7 })
  k.box(0.3, 0.006, 0.2, right + Math.min(0.3, rest / 2), 0.917, 0.26, '#7c878d', { shine: 0.5 })
  k.post(0.012, 0.012, 0.22, right + Math.min(0.3, rest / 2), 0.9, 0.08, '#b9c3c8', { seg: 7, shine: 0.7 })
  k.box(0.02, 0.02, 0.14, right + Math.min(0.3, rest / 2), 1.11, 0.14, '#b9c3c8', { shine: 0.7 })
}

/** The shelf that hangs over the worktop. */
export function shelf(k: Kit, kind: RoomKind) {
  const end = SHELLS[kind].fitted[0]!.w * HALF
  const wide = end - 0.9

  k.box(wide, 0.03, 0.2, 0.8 + wide / 2, 1.5, 0.11, '#8a5a38')
  for (const [i, colour] of [COPPER, ENAMEL, '#eba338', CABINET].entries())
    k.post(0.045, 0.045, 0.12, 0.95 + i * 0.15, 1.53, 0.1, colour, { seg: 12, shine: 0.3 })
}

/** The doors that open: where each one is hinged, and which way it swings. */
export const LEAVES: Record<Appliance, { at: [x: number, y: number, z: number]; way: 'down' | 'side'; most: number; make: (k: Kit) => void }> = {
  fridge: {
    at: [FRIDGE.x - FRIDGE.wide / 2, 0.06, FRIDGE.deep],
    way: 'side',
    most: -1.75,
    make(k) {
      const { wide, tall } = FRIDGE

      k.cushion(wide, 0.56, 0.07, wide / 2, 0.29, 0.03, ENAMEL, { shine: 0.35 })
      k.cushion(wide, tall - 0.64, 0.07, wide / 2, 0.58 + (tall - 0.64) / 2, 0.03, ENAMEL, { shine: 0.35 })
      k.box(0.024, 0.34, 0.024, wide - 0.08, 0.8, 0.075, BRASS, { shine: 0.5 })
    },
  },
  cooker: {
    at: [COOKER.x, 0.2, 0.455],
    way: 'down',
    most: 1.45,
    make(k) {
      k.box(COOKER.wide - 0.04, 0.54, 0.025, 0, 0, 0.005, ENAMEL)
      k.panel(0.36, 0.26, 0, 0.12, 0.019, DARK, { shine: 0.7 })
      k.box(0.4, 0.018, 0.018, 0, 0.46, 0.04, BRASS, { shine: 0.5 })
    },
  },
}
