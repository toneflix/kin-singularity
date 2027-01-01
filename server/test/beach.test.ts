import { DAY, HOUR } from '@singularity/shared'
import { describe, expect, it } from 'vitest'
import { Mind } from '../src/mind.ts'
import { Decisions } from '../src/moments.ts'
import { newCity } from '../src/seed.ts'
import { Simulation } from '../src/sim.ts'
import type { Person } from '../src/world.ts'

function setUp(hour = 11) {
  const city = newCity('t')
  const simulation = new Simulation(city)
  const decisions = new Decisions(city, simulation)
  const w = city.state

  w.time = 5 * DAY + hour * HOUR

  for (const p of city.living()) simulation.start(p, 'rest', 'At home', p.home, 600)

  const free = (...people: Person[]) => {
    for (const p of people) {
      simulation.start(p, 'idle', 'Out and about', 'square', 600)
      Object.assign(p.needs, { food: 90, rest: 90 })
    }
  }

  const pass = (hours: number) => {
    for (let i = 0; i < hours * HOUR; i++) simulation.tick()
  }

  return { city, w, simulation, decisions, free, pass, people: w.people as Record<string, Person> }
}

const low = (p: Person) => {
  p.spirits = { score: 30, id: 'low' }
  Object.assign(p.needs, { calm: 20, company: 20 })
}

describe('the beach', () => {
  it('lifts someone who’s feeling low, and more so with a friend', () => {
    const after = (how: 'home' | 'alone' | 'friend') => {
      const { simulation, free, pass, people } = setUp()
      const { joss, nia } = people

      free(joss!, nia!)
      low(joss!)
      if (how !== 'home') simulation.beach.start(joss!, 'swim', how === 'friend' ? nia : undefined)
      pass(1)

      return { spirits: simulation.spirits.score(joss!), calm: joss!.needs.calm }
    }

    const [home, alone, friend] = [after('home'), after('alone'), after('friend')]

    expect(alone.spirits).toBeGreaterThan(home.spirits + 2)
    expect(friend.spirits).toBeGreaterThan(alone.spirits + 1)
    expect(alone.calm).toBeGreaterThan(home.calm)
  })

  it('brings someone out of a low spell after a few good days', () => {
    const { simulation, w, people } = setUp()
    const joss = people.joss!

    low(joss)
    simulation.spirits.move(joss, 25)
    expect(simulation.spirits.isLow(joss)).toBe(false)
    expect(w.events.at(-1)!.title).toBe('Joss is feeling better')
  })

  it('has different things to do by day and by night', () => {
    const ideas = (hour: number) => {
      const { simulation, free, people } = setUp(hour)

      free(people.nia!)

      return simulation.beach.ideas(people.nia!).map((i) => i.id)
    }

    expect(ideas(11)).toEqual(expect.arrayContaining(['swim', 'surf', 'waves']))
    expect(ideas(11)).not.toContain('bonfire')
    expect(ideas(20)).toEqual(expect.arrayContaining(['bonfire', 'waves']))
    expect(ideas(20)).not.toContain('swim')
    expect(ideas(3)).toEqual([])
  })

  it('keeps young children out of the water unless a grown-up is there', () => {
    const { simulation, free, people } = setUp()
    const { sami, ada } = people
    const swims = () => simulation.beach.ideas(sami!).some((i) => i.id === 'swim')

    free(sami!, ada!)
    expect(swims()).toBe(false)
    ada!.place = 'beach'
    expect(swims()).toBe(true)
  })

  it('has one winner at volleyball, and both players know who', () => {
    const { simulation, free, pass, people } = setUp()
    const { nia, tomas } = people

    free(nia!, tomas!)
    expect(simulation.beach.start(nia!, 'volleyball')).toBe(false)
    expect(simulation.beach.start(nia!, 'volleyball', tomas)).toBe(true)
    pass(1.5)

    const said = [nia!, tomas!].map((p) => p.memories.filter((m) => m.text.includes('volleyball')).map((m) => m.text))

    expect(said.map((x) => x.length)).toEqual([1, 1])
    expect(said.flat().filter((x) => x.startsWith('I beat'))).toHaveLength(1)
  })

  it('charges for a surfboard without losing a handsel', () => {
    const { city, w, simulation, free, people } = setUp()
    const nia = people.nia!
    const before = city.moneyOf('nia')

    free(nia)
    expect(simulation.beach.start(nia, 'surf')).toBe(true)
    expect(city.moneyOf('nia')).toBe(before - 8)
    expect(city.totalSupply()).toBe(w.supply)
  })
})

describe('asking someone along', () => {
  it('offers it, and both go if the other says yes', () => {
    const { simulation, decisions, free, people } = setUp()
    const { iris, ada } = people

    free(iris!, ada!)
    low(ada!)

    const ask = decisions.optionsFor(iris!, { type: 'free' }).find((o) => o.act.do === 'invite')!

    expect(ask.act).toMatchObject({ to: 'ada' })
    expect(decisions.perform(iris!, { act: ask.act, say: 'Come on.', thought: '' })).toBe(true)

    const why = ada!.waiting[0]!
    const yes = decisions.optionsFor(ada!, why).find((o) => o.act.do === 'come_along')!

    expect(decisions.perform(ada!, { act: yes.act, say: 'Go on, then.', thought: '' })).toBe(true)
    expect([iris!.place, ada!.place]).toEqual(['beach', 'beach'])
    expect(ada!.doing.with).toEqual(['iris'])
    expect(ada!.relationships.iris!.mark).toBe('stood_by')
  })

  it('never lets a grown-up who isn’t family take a child', () => {
    const { decisions, free, people } = setUp()
    const { sami, tomas } = people

    free(sami!, tomas!)
    tomas!.relationships.sami = { id: 'sami', label: 'friend', closeness: 90, note: '' }

    const act = { do: 'invite', to: 'sami', activity: 'sandcastle' } as const

    expect(decisions.optionsFor(tomas!, { type: 'free' }).some((o) => o.act.do === 'invite')).toBe(false)
    expect(decisions.perform(tomas!, { act, say: '', thought: '' })).toBe(false)
  })

  it('tells the AI that a friend hasn’t been themselves, and that the beach is an option', () => {
    const { city, decisions, free, people } = setUp()
    const { iris, ada } = people

    free(iris!, ada!)
    low(ada!)

    const why = { type: 'free' } as const
    const ask = new Mind(city, decisions).momentAsk(iris!, why, decisions.optionsFor(iris!, why)).user

    expect(ask).toContain('hasn’t been themselves lately')
    expect(ask).toContain('Ask Ada to come to the beach')
  })
})
