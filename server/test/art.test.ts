import {
  CLOTHES,
  FURNITURE,
  LOOKS,
  SHELLS,
  VEHICLES,
  furnitureOf,
  garmentOf,
  type FurnitureId,
  type Slot,
} from '@singularity/shared'
import { existsSync } from 'node:fs'
import { expect, it } from 'vitest'

const pictures = new URL('../../client/public/art/looks/', import.meta.url)

const missing = (names: string[]) => names.filter((name) => !existsSync(new URL(`${name}.webp`, pictures)))

const kinds = (slot: Slot) => Object.keys(CLOTHES[slot])

const named = (slot: Slot) =>
  kinds(slot).map((kind) =>
    kind === 'apron' || !['top', 'bottom', 'shoes', 'jacket'].includes(slot) ? kind : `${slot}-${kind}`,
  )

it('has a picture of every garment on every face', () => {
  const faces = ['child', 'teen', 'soft', 'strong', 'eldersoft', 'elderstrong']
  const worn = (['top', 'jacket', 'hat', 'neck', 'glasses', 'bag'] as const).flatMap(named)
  const hair = LOOKS.hair.flatMap((h) => [`hair-${h}`, ...(h === 'none' ? [] : [`hathair-${h}`])])

  expect(missing(faces.flatMap((f) => [...worn, ...hair].map((x) => `${f}/${x}`)))).toEqual([])
})

it('has a picture of every garment on every body', () => {
  const worn = (['top', 'bottom', 'shoes', 'jacket', 'neck', 'bag', 'hands'] as const).flatMap(named)
  const skin = LOOKS.skin.flatMap((s) => [`skin-${s}`, `arms-${s}`])
  const bodies = LOOKS.face.flatMap((f) => LOOKS.build.map((b) => `${f}/${b}`))
  const heads = LOOKS.face.flatMap((f) => ['glasses', 'cap', 'beanie'].map((x) => `${f}/body${x}`))

  expect(missing([...bodies.flatMap((b) => [...worn, ...skin, 'soles'].map((x) => `${b}-${x}`)), ...heads])).toEqual([])
})

it('has a picture of every room, and of all furniture from every side', () => {
  const home = new URL('../home/', pictures)
  const sides = (Object.keys(FURNITURE) as FurnitureId[]).flatMap((kind) =>
    (furnitureOf(kind).hangs ? [0, 1] : [0, 1, 2, 3]).map((turn) => `${kind}-${turn}`),
  )
  const names = [...sides, ...Object.keys(SHELLS).map((room) => `room-${room}`)]
  const files = names.flatMap((name) => [`${name}.webp`, `${name}-tint.webp`])

  expect(files.filter((file) => !existsSync(new URL(file, home)))).toEqual([])
})

it('knows the name and price of everything in the shop', () => {
  for (const slot of Object.keys(CLOTHES) as Slot[])
    for (const kind of kinds(slot)) expect(garmentOf({ slot, kind, colour: 'red' }).price).toBeGreaterThan(0)
})

it('has a picture of every vehicle in every colour', () => {
  const names = Object.entries(VEHICLES).flatMap(([model, { colours }]) =>
    colours.map((c) => `../vehicles/${model}-${c}`),
  )

  expect(missing(names)).toEqual([])
})

it('has everyone, and everything they wear, from every side of the street', () => {
  const worn = (['top', 'bottom', 'jacket', 'hat', 'bag'] as const).flatMap(named)
  const hair = LOOKS.hair.filter((h) => h !== 'none').map((h) => `hair-${h}`)
  const parts = [...worn, ...hair, ...LOOKS.skin.map((s) => `skin-${s}`), 'shoes-trainers', 'shoes-boots', 'scarf']
  const sheets = {
    child: ['walk', 'ride', 'on'],
    soft: ['walk', 'ride', 'carry', 'on'],
    strong: ['walk', 'ride', 'carry', 'on'],
  }
  const grown = Object.entries(sheets).flatMap(([body, all]) =>
    all.flatMap((sheet) => parts.map((part) => `${body}/${sheet}-${part}`)),
  )
  const babies = [...LOOKS.skin.map((s) => `skin-${s}`), 'romper', 'hair-fuzz'].map((part) => `baby/crawl-${part}`)

  expect(missing([...grown, ...babies].map((name) => `../street/${name}`))).toEqual([])
})

it('has every vehicle from every side of the street, and every car with its door open', () => {
  const names = Object.entries(VEHICLES).flatMap(([model, { colours }]) =>
    colours.flatMap((c) => [
      `../street/${model}-${c}`,
      ...(/runabout|tourer|taxi/.test(model) ? [`../street/${model}-${c}-door`] : []),
    ]),
  )

  expect(missing([...names, '../street/tram'])).toEqual([])
})
