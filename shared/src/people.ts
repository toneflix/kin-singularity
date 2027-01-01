export const PEOPLE_PER_PAGE = 12
export const PEOPLE_SEARCH_MAX = 80

/** Characters with a handler, NPCs, and characters nobody is watching over. */
export const PEOPLE_GROUPS = ['watched', 'npcs', 'unassigned'] as const

export type PeopleGroup = (typeof PEOPLE_GROUPS)[number]

export interface PeopleQuery {
  group: PeopleGroup
  search: string
  /** Counted from 0. */
  page: number
}

/** One page of the people who match a search. */
export interface PeoplePage extends PeopleQuery {
  pages: number
  /** How many people match in every group. */
  counts: Record<PeopleGroup, number>
  people: { id: string; /** The name of the handler watching over them. */ handler: string | null }[]
}
