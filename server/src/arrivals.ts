import {
  CLOTHES,
  CLUES,
  GUARDIANS,
  LOOKS,
  NAME_MAX,
  NEEDED,
  OLDEST_START,
  PLACES,
  PRESETS,
  SKILLS,
  SKILLS_MAX,
  START_MONEY_MAX,
  STORY_MAX,
  TIES,
  TIES_MAX,
  TRIBES,
  TRUST_MAX,
  buildsFor,
  fromMarkdown,
  isPiece,
  type Draft,
  type GuardianKind,
  type Look,
  type NewLife,
  type PlaceId,
  type Slot,
  type Pronoun,
  type TieKind,
  type Tribe,
} from '@singularity/shared'

import { tidy } from './mind.ts'

import type { Decisions } from './moments.ts'

import { PersonFactory, newLines } from './seed.ts'

import type { Simulation } from './sim.ts'

import { Sorry } from './sorry.ts'

import { bankOf, cashOf, clamp, purseOf, trustOf, type City, type Person } from './world.ts'

/** Where babies with nobody are left. */
const DOORSTEPS: PlaceId[] = ['harbour_row', 'square', 'clinic']

const TIE_CLOSENESS: Record<TieKind, number> = { friend: 55, sibling: 65, partner: 80 }

/** What an elder is called, then what the younger one is called, for she, he and they. */
const FAMILY_WORDS: Record<GuardianKind, [Record<Pronoun, string>, Record<Pronoun, string>]> = {
  parent: [
    { she: 'mum', he: 'dad', they: 'parent' },
    { she: 'daughter', he: 'son', they: 'child' },
  ],
  aunt: [
    { she: 'aunt', he: 'uncle', they: 'aunt or uncle' },
    { she: 'niece', he: 'nephew', they: 'niece or nephew' },
  ],
  grandparent: [
    { she: 'grandmother', he: 'grandfather', they: 'grandparent' },
    { she: 'granddaughter', he: 'grandson', they: 'grandchild' },
  ],
  guardian: [
    { she: 'guardian', he: 'guardian', they: 'guardian' },
    { she: 'ward', he: 'ward', they: 'ward' },
  ],
}

const SIBLING: Record<Pronoun, string> = { she: 'sister', he: 'brother', they: 'sibling' }

const has = (choices: object, key: unknown) => typeof key === 'string' && Object.hasOwn(choices, key)

const whole = (n: unknown, most: number) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= most

/** Brings the characters handlers create into the city. */
export class Arrivals {
  private readonly city: City
  private readonly simulation: Simulation
  private readonly decisions: Decisions
  private readonly limit: number
  private readonly perHandler: number

  constructor(city: City, simulation: Simulation, decisions: Decisions, limit: number, perHandler: number) {
    this.city = city
    this.simulation = simulation
    this.decisions = decisions
    this.limit = limit
    this.perHandler = perHandler
  }

  /** How many more characters there's room for. */
  room() {
    return Math.max(0, this.limit - this.city.living().filter((p) => p.kind === 'character').length)
  }

  /** How many more characters this handler can watch over. */
  slots(handler: string) {
    return Math.max(0, this.perHandler - this.city.living().filter((p) => p.handler === handler).length)
  }

  /** Puts a character nobody is watching over in this handler's care. */
  claim(handler: string, p: Person) {
    if (p.handler === handler) throw new Sorry(`You’re already watching over ${p.name}.`)
    if (p.handler) throw new Sorry(`Someone else is watching over ${p.name}.`)

    this.checkSlots(handler)
    p.handler = handler
  }

  create(handler: string, life: NewLife): Person {
    const draft = this.check(handler, life)
    const guardian = life.guardian && this.resident(handler, life.guardian.id)
    const ties = life.ties.map((t) => ({ as: t.as, to: this.resident(handler, t.id) }))

    const p = this.shape(life, draft)

    p.handler = handler

    if (guardian) this.checkGuardian(p, guardian, life.guardian!.as)

    for (const { as, to } of ties)
      if (as === 'partner' && !this.decisions.mayDate(p, to))
        throw new Sorry(
          `${p.name} and ${to.name} can’t be partners. They both have to be single adults of a similar age.`,
        )

    this.fund(handler, p, life)
    this.city.state.people[p.id] = p

    if (guardian) this.moveIn(p, guardian, life.guardian!.as)

    for (const { as, to } of ties) this.tie(p, to, as)

    if (!guardian && !this.city.isAdult(p)) p.alone = { since: this.city.state.time, asked: [] }

    this.settle(p, guardian)

    return p
  }

  private checkSlots(handler: string) {
    if (!this.slots(handler))
      throw new Sorry(
        `You’re already watching over ${this.perHandler} ${this.perHandler === 1 ? 'character' : 'characters'}. That’s as many as you can have at once.`,
      )
  }

  private check(handler: string, life: NewLife): Draft {
    if (!life || typeof life !== 'object' || !life.look || !Array.isArray(life.ties) || !Array.isArray(life.skills))
      throw new Sorry('Something’s missing. Go back a step and try again.')
    if (!this.room()) throw new Sorry('Saltmere is full for now. There’ll be room again when someone’s life ends.')

    this.checkSlots(handler)
    this.checkName(life)
    this.checkBody(life)
    this.checkClothes(life)
    this.checkMoney(handler, life)

    if (life.tribe !== null && !has(TRIBES, life.tribe)) throw new Sorry('Pick one of the four tribes.')
    if (!has(PRESETS, life.preset)) throw new Sorry('Pick a personality to start from.')
    if (life.skills.length > SKILLS_MAX || !life.skills.every((s) => has(SKILLS, s)))
      throw new Sorry(`Pick up to ${SKILLS_MAX} skills.`)
    if (!has(PLACES, life.home) || !PLACES[life.home].home) throw new Sorry('Pick somewhere for them to live.')

    this.checkTies(life)

    const draft = fromMarkdown(typeof life.markdown === 'string' ? life.markdown : '')

    if ('error' in draft) throw new Sorry(draft.error)

    return draft
  }

  private checkName(life: NewLife) {
    for (const name of [life.name, life.surname])
      if (typeof name !== 'string' || name.length > NAME_MAX || !/^\p{L}[\p{L}\p{M}' ’-]*$/u.test(name))
        throw new Sorry(`Give them a first name and a surname, up to ${NAME_MAX} letters each.`)

    if (this.city.living().some((p) => p.name.toLowerCase() === life.name.toLowerCase()))
      throw new Sorry(`There’s already someone called ${life.name} in Saltmere. Try another name.`)
    if (!['she', 'he', 'they'].includes(life.pronoun)) throw new Sorry('Pick she, he or they.')
  }

  private checkBody(life: NewLife) {
    if (!whole(life.age, OLDEST_START)) throw new Sorry(`Pick an age from 0 to ${OLDEST_START}.`)

    const options = Object.entries(LOOKS) as [keyof typeof LOOKS, readonly string[]][]

    if (!options.every(([part, choices]) => choices.includes(life.look[part])))
      throw new Sorry('Something about how they look isn’t right. Pick it again.')
    if (!buildsFor(life.age).includes(life.look.build)) throw new Sorry('Nobody under 18 can have a muscular build.')
  }

  private checkClothes(life: NewLife) {
    const { outfit } = life

    if (
      !outfit ||
      typeof outfit !== 'object' ||
      !Object.entries(outfit).every(([slot, piece]) => has(CLOTHES, slot) && isPiece(piece, slot as Slot))
    )
      throw new Sorry('Something about what they’re wearing isn’t right. Pick it again.')
    if (life.age >= 3 && !NEEDED.every((slot) => outfit[slot])) throw new Sorry('Give them a top, bottoms and shoes.')
  }

  private checkMoney(handler: string, life: NewLife) {
    if (
      !whole(life.bank, START_MONEY_MAX) ||
      !whole(life.cash, START_MONEY_MAX) ||
      life.bank + life.cash > START_MONEY_MAX
    )
      throw new Sorry(`Give them up to ${START_MONEY_MAX.toLocaleString('en')} handsels to start with.`)
    if (life.age < 18 && life.bank + life.cash > 0) throw new Sorry('Only adults can start with money.')

    const { trust } = life

    if (trust) {
      if (life.age > 2) throw new Sorry('Only a baby can have a hidden trust fund.')
      if (!whole(trust.amount, TRUST_MAX) || trust.amount < 1)
        throw new Sorry(`Put between 1 and ${TRUST_MAX.toLocaleString('en')} handsels in the trust fund.`)
      if (!has(CLUES, trust.clue)) throw new Sorry('Leave a clue, so someone can find the trust fund.')
    }

    if (life.bank + life.cash + (trust?.amount ?? 0) > this.city.balance(purseOf(handler)))
      throw new Sorry('You don’t have that many handsels left.')
  }

  private checkTies(life: NewLife) {
    const { guardian, ties } = life

    if (guardian && life.age >= 18) throw new Sorry('Adults look after themselves.')
    if (guardian && !has(GUARDIANS, guardian.as)) throw new Sorry('Pick how they’re related.')
    if (ties.length > TIES_MAX) throw new Sorry(`They can start out knowing up to ${TIES_MAX} people.`)
    if (!ties.every((t) => t && has(TIES, t.as))) throw new Sorry('Pick how they know each other.')
    if (ties.filter((t) => t.as === 'partner').length > 1) throw new Sorry('They can only have one partner.')
    if (life.age < 3 && ties.some((t) => t.as === 'friend')) throw new Sorry('Babies haven’t made friends yet.')

    const known = [...ties, ...(guardian ? [guardian] : [])].map((t) => t.id)

    if (new Set(known).size < known.length) throw new Sorry('Pick each person only once.')
  }

  private resident(handler: string, id: string): Person {
    const { people } = this.city.state
    const p = typeof id === 'string' && Object.hasOwn(people, id) ? people[id] : undefined

    if (!p?.alive) throw new Sorry('Someone you picked isn’t in Saltmere any more. Pick someone else.')
    if (p.handler && p.handler !== handler)
      throw new Sorry(`${p.name} belongs to another handler. Pick someone else for now.`)

    return p
  }

  private checkGuardian(p: Person, guardian: Person, as: GuardianKind) {
    if (!this.city.isAdult(guardian)) throw new Sorry(`${guardian.name} is too young to look after anyone.`)

    const { gap } = GUARDIANS[as]

    if (this.city.ageOf(guardian) - this.city.ageOf(p) < gap)
      throw new Sorry(`${guardian.name} is too young to be ${p.name}’s ${FAMILY_WORDS[as][0][guardian.pronoun]}.`)
  }

  private shape(life: NewLife, draft: Draft): Person {
    const w = this.city.state
    const id = () => w.nextId++
    const [kind, bold, honest, social, faith, ambition] = PRESETS[life.preset].traits.map(
      (t) => Math.round(clamp(t + this.city.random() * 0.16 - 0.08, 0.03, 0.97) * 100) / 100,
    ) as [number, number, number, number, number, number]

    const slug = life.name.toLowerCase().replace(/[^a-z]+/g, '') || 'someone'
    const p = new PersonFactory(this.city).create(
      {
        id: `${slug}-${id()}`,
        name: life.name,
        surname: life.surname,
        pronoun: life.pronoun,
        age: life.age,
        tribe: life.tribe ?? this.city.pick(Object.keys(TRIBES) as Tribe[]),
        home: life.home,
        job: null,
        bank: 0,
        cash: 0,
        traits: [kind, bold, honest, social, faith, ambition],
      },
      'character',
    )

    p.personality = {
      sections: {
        core: draft.core.flatMap((l) => newLines([l.text], true, id)),
        traits: draft.traits.flatMap((l) => newLines([l.text], l.locked, id)),
        beliefs: draft.beliefs.flatMap((l) => newLines([l.text], l.locked, id)),
        goals: draft.goals.flatMap((l) => newLines([l.text], l.locked, id)),
      },
      changes: [],
    }

    const look = Object.fromEntries(Object.keys(LOOKS).map((part) => [part, life.look[part as keyof Look]]))

    p.look = { ...(look as Look), beard: life.look.beard === true && life.age >= 18 }
    if (life.age >= 3)
      this.simulation.wardrobe.start(
        p,
        Object.fromEntries(Object.values(life.outfit).map(({ slot, kind, colour }) => [slot, { slot, kind, colour }])),
      )
    p.skills = life.age >= 13 ? [...new Set(life.skills)] : []
    p.lastReflection = w.time

    return p
  }

  private fund(handler: string, p: Person, life: NewLife) {
    const { accounts } = this.city.state
    const purse = purseOf(handler)

    accounts[bankOf(p.id)] = 0
    accounts[cashOf(p.id)] = 0

    if (life.bank) this.city.transfer(purse, bankOf(p.id), life.bank, 'savings they arrived with')
    if (life.cash) this.city.transfer(purse, cashOf(p.id), life.cash, 'cash they arrived with')

    if (life.trust) {
      this.city.transfer(purse, trustOf(p.id), life.trust.amount, 'a hidden trust fund')
      p.trust = { clue: life.trust.clue, story: tidy(life.trust.story, STORY_MAX), found: false }
    }
  }

  private know(p: Person, other: Person, label: string, closeness: number) {
    p.relationships[other.id] = { id: other.id, label, closeness, note: '' }
  }

  private moveIn(p: Person, guardian: Person, as: GuardianKind) {
    const [elder, younger] = FAMILY_WORDS[as]

    p.guardian = guardian.id
    this.simulation.homes.join(p, guardian)
    this.know(p, guardian, elder[guardian.pronoun], 85)
    this.know(guardian, p, younger[p.pronoun], 85)
    this.city.remember(guardian, `${p.name} came to live with me.`, 9, [p.id], 'Someone needs me now.')
  }

  private tie(p: Person, other: Person, as: TieKind) {
    const words = as === 'sibling' ? [SIBLING[other.pronoun], SIBLING[p.pronoun]] : [as, as]

    this.know(p, other, words[0]!, TIE_CLOSENESS[as])
    this.know(other, p, words[1]!, TIE_CLOSENESS[as])
    this.city.remember(other, `${p.name} is in Saltmere now.`, 6, [p.id])
  }

  /** Puts them where their story starts, and tells it. */
  private settle(p: Person, guardian: Person | null) {
    const baby = this.city.ageOf(p) < 3
    const { name } = p
    const { homes } = this.simulation

    if (guardian) {
      this.simulation.start(p, 'idle', 'Getting used to a new home', guardian.home, 60)
      this.city.tell(
        'change',
        [p.id, guardian.id],
        baby ? `${guardian.name} brings ${name} home` : `${name} moves in with ${guardian.name}`,
        baby ? 'Nobody on that floor will sleep much this week.' : 'One bag, one new key, and a lot of questions.',
        4,
      )
    } else if (baby) {
      p.home = this.city.pick(DOORSTEPS)
      this.simulation.start(p, 'idle', 'Crying, wrapped in a blanket', p.home, 30)
      this.city.tell(
        'trouble',
        [p.id],
        `A baby’s been left at ${PLACES[p.home].name}`,
        `There’s a blanket, and a note with one word on it: ${name}. Nobody has stopped yet.`,
        5,
      )
    } else {
      const young = !this.city.isAdult(p)

      if (!young) homes.settleIn(p)
      else if (this.city.ageOf(p) < 13) p.home = 'station'
      this.simulation.start(p, 'idle', 'Looking around with a bag in one hand', 'station', 60)
      this.city.remember(p, 'I got off the train in Saltmere. I can’t remember anywhere before it.', 8)
      this.city.tell(
        young ? 'trouble' : 'news',
        [p.id],
        young ? `${name} gets off the train alone` : `${name} gets off the train`,
        young
          ? `${name} is ${this.city.ageOf(p)}, and there’s nobody waiting on the platform.`
          : `${name} ${p.surname} has one bag, no memories of anywhere else, and a whole city to get to know.`,
        young ? 5 : 4,
      )
    }

    homes.things.settle(p)
    p.nextMoment = this.city.state.time + 60
  }
}
