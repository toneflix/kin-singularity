import {
  PEOPLE_GROUPS,
  PEOPLE_PER_PAGE,
  PEOPLE_SEARCH_MAX,
  PLACES,
  lifeStage,
  type PeopleGroup,
  type PeoplePage,
  type PeopleQuery,
} from '@singularity/shared'
import type { Accounts } from './accounts.ts'
import type { Game } from './game.ts'
import type { Views } from './views.ts'
import type { Person } from './world.ts'

/** Splits text into plain lowercase words without accents. */
const wordsIn = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

const groupOf = (p: Person): PeopleGroup => (p.kind !== 'character' ? 'npcs' : p.handler ? 'watched' : 'unassigned')

/** Finds people by what everyone in town can see about them. */
export class Directory {
  private readonly game: Game
  private readonly views: Views
  private readonly accounts: Accounts

  constructor(game: Game, views: Views, accounts: Accounts) {
    this.game = game
    this.views = views
    this.accounts = accounts
  }

  async find(handler: string, asked: Partial<PeopleQuery>): Promise<PeoplePage> {
    const group = PEOPLE_GROUPS.find((g) => g === asked.group) ?? 'watched'
    const search = typeof asked.search === 'string' ? asked.search.slice(0, PEOPLE_SEARCH_MAX) : ''

    const groups = Object.groupBy(await this.matching(wordsIn(search)), groupOf)
    const found = this.inOrder(groups[group] ?? [], handler)

    const pages = Math.max(1, Math.ceil(found.length / PEOPLE_PER_PAGE))
    const page = Math.min(pages - 1, Math.max(0, Math.trunc(Number(asked.page)) || 0))
    const shown = found.slice(page * PEOPLE_PER_PAGE, (page + 1) * PEOPLE_PER_PAGE)
    const names = await this.handlersOf(shown)

    return {
      group,
      search,
      page,
      pages,
      counts: {
        watched: groups.watched?.length ?? 0,
        npcs: groups.npcs?.length ?? 0,
        unassigned: groups.unassigned?.length ?? 0,
      },
      people: shown.map((p) => ({ id: p.id, handler: names.get(p.handler ?? '') ?? null })),
    }
  }

  /** Everyone with a word starting with each of the words typed. */
  private async matching(typed: string[]) {
    const everyone = Object.values(this.game.w.people)

    if (!typed.length) return everyone

    const names = await this.handlersOf(everyone)

    return everyone.filter((p) => {
      const words = wordsIn(this.describe(p, names.get(p.handler ?? '') ?? ''))

      return typed.every((t) => words.some((w) => w.startsWith(t)))
    })
  }

  private describe(p: Person, handler: string) {
    const age = this.game.city.ageOf(p)

    return [
      p.name,
      p.surname,
      handler,
      p.tribe,
      `${age}`,
      lifeStage(age),
      p.kind === 'smart_npc' ? 'smart' : '',
      ...(p.alive
        ? [this.views.occupation(p), PLACES[p.place].name, this.game.simulation.homes.addressOf(p)]
        : ['gone']),
    ].join(' ')
  }

  private handlersOf(people: Person[]) {
    return this.accounts.namesOf([...new Set(people.flatMap((p) => p.handler ?? []))])
  }

  /** The living come first, then the handler's own, then by name. */
  private inOrder(people: Person[], handler: string) {
    return people.sort(
      (a, b) =>
        Number(b.alive) - Number(a.alive) ||
        Number(b.handler === handler) - Number(a.handler === handler) ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    )
  }
}
