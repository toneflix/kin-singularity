import { BUILDINGS, HOMES, findHome, outside } from '@singularity/shared'
import { describe, expect, it } from 'vitest'
import { Views } from '../src/views.ts'
import { ME, makeGame, makeMine } from './fake.ts'

function makeViews(mine: string[]) {
  const game = makeMine(mine)

  return { game, people: game.w.people, views: new Views(game, game.cfg) }
}

describe('the buildings people live in', () => {
  it('have every home in them, with houses on all their floors and everything else on one', () => {
    for (const home of makeGame().simulation.homes.all()) {
      const on = BUILDINGS.flatMap((b) => b.floors.flat()).filter((u) => u.id === home.id)

      expect(on[0], home.id).toMatchObject({ name: home.name, model: home.model })
      expect(on, home.id).toHaveLength(home.model === 'house' ? 4 : 1)
      expect(findHome(home.id)!.building.street).toBe(home.place)
    }

    expect(new Set(BUILDINGS.flatMap((b) => b.floors.flat().map((u) => u.model)))).toEqual(new Set(Object.keys(HOMES)))
  })
  it('don’t stand in each other’s way', () => {
    for (const b of BUILDINGS) {
      const next = BUILDINGS.filter((o) => o !== b && o.z === b.z)

      expect(outside(b, b)).toBe(0)
      for (const o of next) expect(Math.abs(o.x - b.x)).toBeGreaterThanOrEqual((o.wide + b.wide) / 2 - 0.001)
    }
  })
})

describe('looking inside a home', () => {
  it('shows who’s in and what’s there to the handler of someone who lives there', () => {
    const { people, views } = makeViews(['sami'])
    const { ada, sami } = people

    ada!.place = ada!.home
    sami!.place = 'school'

    const [home] = views.indoors(ME, [ada!.address!])

    expect(home!.people.map((p) => p.id)).toEqual(['ada'])
    expect(home!.people[0]!.what).toBe(ada!.doing.what)
    expect(home!.things.length).toBeGreaterThan(0)
    expect(home!.things.every((t) => t.spot)).toBe(true)
  })
  it('leaves out homes where none of their characters live, and ones that don’t exist', () => {
    const { people, views } = makeViews(['sami'])

    expect(views.indoors(ME, [people.edda!.address!, 'harbour_row-99', 'toString'])).toEqual([])
    expect(views.indoors('someone else', [people.sami!.address!])).toEqual([])
  })
  it('stops once the last of their characters has moved out', () => {
    const { game, people, views } = makeViews(['tomas'])
    const before = people.tomas!.address!

    expect(views.indoors(ME, [before])).toHaveLength(1)
    game.simulation.homes.lodge(people.tomas!)
    expect(views.indoors(ME, [before])).toEqual([])
  })
  it('says where someone lives only to their own handler', () => {
    const { people, views } = makeViews(['sami'])

    expect(views.glance(people.sami!, ME).address).toBe(people.sami!.address)
    expect(views.glance(people.edda!, ME).address).toBeNull()
    expect(views.detail(people.edda!, ME).address).toBeNull()
  })
})
