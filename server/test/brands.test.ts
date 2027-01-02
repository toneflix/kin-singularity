import { BUNDLES, PLACES, VEHICLES, contentsOf, thingName, vehicleBrand, type VehicleModelId } from '@singularity/shared'
import { describe, expect, it } from 'vitest'
import { Game } from '../src/game.ts'
import { bankOf } from '../src/world.ts'
import { makeGame } from './fake.ts'

const MAKERS = /Tafi|Sauri|Ijeva|Solafe|Ruwa|Olavela/
const COLOURED = /\b(red|yellow|teal|blue|cream|white) (bicycle|scooter|car|open-top)/

const find = (g: Game, model: VehicleModelId) =>
  g.simulation.vehicles.all().find((v) => v.model === model && v.asking !== null)!

describe('brands', () => {
  it('has a maker for every vehicle in every colour', () => {
    for (const [model, { colours, brands }] of Object.entries(VEHICLES)) {
      expect(brands).toHaveLength(colours.length)
      for (const colour of colours) expect(vehicleBrand({ model: model as VehicleModelId, colour })).toMatch(MAKERS)
    }
  })

  it('offers a choice of makers for the same kind of vehicle', () => {
    expect(new Set(VEHICLES.scooter.brands).size).toBe(3)
  })

  it('names the maker when someone’s choosing, and not in the story', () => {
    const g = makeGame()
    const joss = g.w.people.joss!
    const v = find(g, 'scooter')
    const told = g.w.events.length

    g.city.transfer('handler', bankOf('joss'), 800, 'test')
    expect(g.simulation.vehicles.branded(v)).toBe(`a scooter by ${vehicleBrand(v)}`)
    expect(
      g.decisions.perform(joss, {
        act: { do: 'ride', ride: { step: 'buy', vehicle: v.id, amount: v.asking! } },
        say: '',
        thought: '',
      }),
    ).toBe(true)

    const story = g.w.events.slice(told).map((e) => `${e.title} ${e.text}`).join('\n')

    expect(story).toContain('a scooter')
    expect(story).not.toMatch(MAKERS)
    expect(story).not.toMatch(COLOURED)
    expect(joss.memories.at(-1)!.text).toMatch(/^I bought a scooter for/)
    expect(g.simulation.vehicles.describe(joss)).toMatch(/^You own a scooter by \w+\.$/)
  })

  it('renames vehicles and beliefs in worlds saved before', () => {
    const g = makeGame()
    const [v, belief] = [find(g, 'bicycle'), g.w.people.edda!.personality!.sections.beliefs[1]!]

    v.name = 'the yellow bicycle'
    belief.text = 'The Unseen Hand helps those who are on time.'
    new Game(g.city, g.cfg, g.ai)

    expect(v.name).toBe('the bicycle')
    expect(belief.text).toBe('The Watcher helps those who are on time.')
  })
})

describe('names', () => {
  it('only mentions a colour where people would', () => {
    expect(thingName({ kind: 'sofa', colour: 'green' })).toBe('green sofa')
    expect(thingName({ kind: 'plant', colour: 'white' })).toBe('plant in a white pot')
    expect(thingName({ kind: 'desk', colour: 'brown' })).toBe('desk')
    expect(thingName({ kind: 'tv', colour: 'black' })).toBe('TV')
    expect(contentsOf(BUNDLES.golden_lounge)).toContain('a gold floor lamp')
  })

  it('calls places by their names', () => {
    expect(PLACES.chapel.name).toBe('the Velonian chapel')
    expect(PLACES.beach.name).toBe('Okun Beach')
    expect(PLACES.showroom.name).toBe('the Rueda showroom')
  })
})
