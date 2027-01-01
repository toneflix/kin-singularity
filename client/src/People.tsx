import {
  FELLOW_WORDS,
  PEOPLE_GROUPS,
  PEOPLE_SEARCH_MAX,
  type FromClient,
  type PeopleGroup,
  type PeoplePage as Listing,
  type PersonGlance,
} from '@singularity/shared'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Face, Sheet } from './bits.tsx'

const TABS: Record<PeopleGroup, { label: string; none: string }> = {
  watched: { label: 'Handlers’', none: 'No handler is watching over anyone yet.' },
  npcs: { label: 'NPCs', none: 'There are no NPCs in Saltmere.' },
  unassigned: { label: 'Unassigned', none: 'Everyone has a handler right now.' },
}

/** How long to wait for someone to finish typing, in milliseconds. */
const PAUSE = 250

/** Everyone in the city, a page at a time, with a search. */
export function PeoplePage({
  people,
  listing,
  latest,
  asks,
  send,
  onOpen,
  onClose,
  onCreate,
  onAsks,
  requests,
  onFellows,
}: {
  people: PersonGlance[]
  listing: Listing | null
  latest: number
  asks: number
  send: (m: FromClient) => void
  onOpen: (id: string) => void
  onClose: () => void
  onCreate: () => void
  onAsks: () => void
  /** How many watch requests need an answer. */
  requests: number
  onFellows: () => void
}) {
  const [typed, setTyped] = useState('')
  const [query, setQuery] = useState({ group: 'watched' as PeopleGroup, search: '', page: 0 })
  const tabs = useRef<HTMLDivElement>(null)
  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people])

  useEffect(() => {
    const t = setTimeout(() => setQuery((q) => (q.search === typed ? q : { ...q, search: typed, page: 0 })), PAUSE)

    return () => clearTimeout(t)
  }, [typed])
  useEffect(() => send({ t: 'people', ...query }), [send, query, latest])

  const shown = listing?.group === query.group && listing.search === query.search ? listing : null
  const turn = (page: number) => {
    setQuery((q) => ({ ...q, page }))
    tabs.current?.scrollIntoView({ block: 'start' })
  }

  return (
    <Sheet title="People" onClose={onClose}>
      <Button main icon="plus" className="wide" onClick={onCreate}>
        Bring someone new into the world
      </Button>
      <Button icon="talk" className="wide" onClick={onAsks}>
        Questions between handlers{asks > 0 && ` (${asks})`}
      </Button>
      <Button icon="eye" className="wide" onClick={onFellows}>
        {FELLOW_WORDS.many}
        {requests > 0 && ` (${requests})`}
      </Button>
      <input
        type="search"
        aria-label="Search people"
        placeholder="Name, handler, job, tribe or place"
        maxLength={PEOPLE_SEARCH_MAX}
        autoComplete="off"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
      />
      <div className="tabs" role="tablist" ref={tabs}>
        {PEOPLE_GROUPS.map((group) => (
          <button
            key={group}
            type="button"
            role="tab"
            aria-selected={query.group === group}
            onClick={() => setQuery((q) => ({ ...q, group, page: 0 }))}
          >
            {TABS[group].label}{' '}
            {listing && <small>{listing.counts[group]}</small>}
          </button>
        ))}
      </div>
      {!shown && <p className="dim">One moment…</p>}
      {shown && !shown.people.length && (
        <p className="card dim">{shown.search.trim() ? 'Nobody here matches that.' : TABS[shown.group].none}</p>
      )}
      {shown && shown.people.length > 0 && (
        <ul className="list">
          {shown.people.map(({ id, handler }) => {
            const p = byId.get(id)

            return p && <PersonRow key={id} p={p} handler={handler} onOpen={onOpen} />
          })}
        </ul>
      )}
      {shown && shown.pages > 1 && (
        <nav className="pager" aria-label="Pages">
          <Button disabled={!shown.page} onClick={() => turn(shown.page - 1)}>
            Previous
          </Button>
          <span role="status">
            {shown.page + 1} of {shown.pages}
          </span>
          <Button disabled={shown.page + 1 >= shown.pages} onClick={() => turn(shown.page + 1)}>
            Next
          </Button>
        </nav>
      )}
    </Sheet>
  )
}

/** Someone in a list, with what they're doing. */
export function PersonRow({
  p,
  handler,
  onOpen,
}: {
  p: PersonGlance
  handler: string | null
  onOpen: (id: string) => void
}) {
  return (
    <li>
      <button type="button" className="person-row" onClick={() => onOpen(p.id)}>
        <Face id={p.id} name={p.name} />
        <span>
          <strong>
            {p.name}, {p.age || 'newborn'}
          </strong>
          <span>{p.alive ? p.doing : 'Rest in peace'}</span>
          {handler && <small>Watched over by {p.yours ? 'you' : handler}</small>}
        </span>
        {p.kind === 'smart_npc' && <em className="chip">Smart</em>}
        {p.alive && p.alone && <em className="chip hot">Has nobody</em>}
        {p.alive && !p.alone && p.low && <em className="chip hot">Low on {p.low}</em>}
      </button>
    </li>
  )
}
