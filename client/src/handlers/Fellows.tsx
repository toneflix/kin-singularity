import {
  FELLOW_SEARCH_MIN,
  FELLOW_WORDS,
  HANDLER_NAME_MAX,
  WHO_MAX,
  asFellowsSee,
  type Calendar,
  type FellowLife,
  type FellowList,
  type FellowPage,
  type FromClient,
  type HandlerView,
  type PersonGlance,
  type StoryEvent,
  type TieAct,
} from '@singularity/shared'
import { useEffect, useMemo, useState } from 'react'
import { Button, EventRow, Face, Sheet } from '../ui/bits.tsx'
import { HandlerFace } from './HandlerFace.tsx'
import { PersonRow } from '../people/People.tsx'

type Send = (m: FromClient) => void

export type FellowPages = Partial<Record<FellowList, FellowPage>>

/** How long to wait for someone to finish typing, in milliseconds. */
const PAUSE = 250

/** Adds another page to what's already there, or starts again from the first one. */
export function withPage(pages: FellowPages, page: FellowPage): FellowPages {
  const before = page.after ? pages[page.list] : undefined

  if (page.after && (before?.next !== page.after || before.search !== page.search)) return pages

  return { ...pages, [page.list]: { ...page, handlers: [...(before?.handlers ?? []), ...page.handlers] } }
}

/** The handlers this one is connected to, who's asking, and a way to find more. */
export function FellowsPage({
  pages,
  changes,
  names,
  send,
  onOpen,
  onFellow,
  onProfile,
  onClose,
}: {
  pages: FellowPages
  /** Goes up when something has changed between this handler and another. */
  changes: number
  names: Map<string, string>
  send: Send
  onOpen: (id: string) => void
  onFellow: (name: string) => void
  onProfile: (name: string) => void
  onClose: () => void
}) {
  const [typed, setTyped] = useState('')
  const [search, setSearch] = useState('')
  const searching = search.length >= FELLOW_SEARCH_MIN

  useEffect(() => {
    const t = setTimeout(() => setSearch(typed.trim()), PAUSE)

    return () => clearTimeout(t)
  }, [typed])
  useEffect(() => {
    for (const list of ['asking', 'fellows', 'asked'] as const) send({ t: 'fellows', list, search: '', after: '' })
  }, [send, changes])
  useEffect(() => {
    if (searching) send({ t: 'fellows', list: 'found', search, after: '' })
  }, [send, search, searching, changes])

  const { asking, fellows, asked } = pages
  const found = pages.found?.search === search ? pages.found : undefined
  const rows = (page: FellowPage | undefined) =>
    page && (
      <>
        <ul className="list">
          {page.handlers.map((h) => (
            <HandlerRow key={h.name} handler={h} names={names} send={send} onOpen={onOpen} onFellow={onFellow} onProfile={onProfile} />
          ))}
        </ul>
        {page.next && (
          <Button
            className="wide"
            onClick={() => send({ t: 'fellows', list: page.list, search: page.search, after: page.next! })}
          >
            Show more
          </Button>
        )}
      </>
    )

  return (
    <Sheet title={FELLOW_WORDS.many} onClose={onClose}>
      <input
        type="search"
        aria-label="Find a handler by name"
        placeholder="Find a handler by name"
        maxLength={HANDLER_NAME_MAX}
        autoComplete="off"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
      />
      {searching ? (
        !found ? (
          <p className="dim">One moment…</p>
        ) : found.handlers.length ? (
          rows(found)
        ) : (
          <p className="card dim">No handler’s name starts with that.</p>
        )
      ) : !asking || !fellows || !asked ? (
        <p className="dim">One moment…</p>
      ) : (
        <>
          {asking.handlers.length > 0 && <h3 className="head">Waiting for your answer</h3>}
          {rows(asking)}
          {fellows.handlers.length > 0 ? (
            (asking.handlers.length > 0 || asked.handlers.length > 0) && <h3 className="head">Watching with you</h3>
          ) : (
            <p className="card dim">
              Send another handler a {FELLOW_WORDS.request}. If they say yes, you’ll both see who the other’s watching
              over and how their lives are going. Thoughts, secrets and money stay private.
            </p>
          )}
          {rows(fellows)}
          {asked.handlers.length > 0 && <h3 className="head">Requests you’ve sent</h3>}
          {rows(asked)}
        </>
      )}
    </Sheet>
  )
}

function HandlerRow({
  handler: h,
  names,
  send,
  onOpen,
  onFellow,
  onProfile,
}: {
  handler: HandlerView
  names: Map<string, string>
  send: Send
  onOpen: (id: string) => void
  onFellow: (name: string) => void
  onProfile: (name: string) => void
}) {
  if (h.tie !== 'fellow')
    return (
      <li className="handler">
        <button type="button" className="person-row" onClick={() => onProfile(h.name)}>
          <HandlerFace name={h.name} picture={h.picture} />
          <strong>{h.name}</strong>
        </button>
        <TieButtons handler={h} send={send} />
      </li>
    )

  return (
    <li className="handler">
      <button type="button" className="person-row" onClick={() => onFellow(h.name)}>
        <HandlerFace name={h.name} picture={h.picture} />
        <span>
          <strong>{h.name}</strong>
          {!h.living.length && <span>Nobody to watch over yet</span>}
        </span>
      </button>
      {h.living.length > 0 && <Watched ids={h.living} names={names} onOpen={onOpen} />}
    </li>
  )
}

function Watched({
  ids,
  names,
  onOpen,
}: {
  ids: string[]
  names: Map<string, string>
  onOpen: (id: string) => void
}) {
  return (
    <span className="watched">
      {ids.map((id) => (
        <button key={id} type="button" className="plain" aria-label={`Open ${names.get(id)}`} onClick={() => onOpen(id)}>
          <Face id={id} name={names.get(id) ?? '?'} />
        </button>
      ))}
    </span>
  )
}

/** What this handler can do about another one right now. */
export function TieButtons({ handler: { name, tie }, send }: { handler: Pick<HandlerView, 'name' | 'tie'>; send: Send }) {
  const act = (act: TieAct) => send({ t: 'tie', name, act })

  if (tie === 'asking')
    return (
      <span className="tie">
        <Button aria-label={`Say no to ${name}`} onClick={() => act('decline')}>
          No
        </Button>
        <Button main aria-label={`Say yes to ${name}`} onClick={() => act('accept')}>
          Yes
        </Button>
      </span>
    )
  if (tie === 'asked') return <Button onClick={() => act('takeBack')}>Take it back</Button>
  if (tie === 'none')
    return (
      <Button main onClick={() => act('ask')}>
        Send a {FELLOW_WORDS.request}
      </Button>
    )

  return null
}

/** Who watches over the character on the screen, and a way to connect with them. */
export function Watcher({
  name,
  watcher,
  send,
  onFellow,
  onProfile,
}: {
  /** The character's name. */
  name: string
  watcher: HandlerView | null
  send: Send
  onFellow: (name: string) => void
  onProfile: (name: string) => void
}) {
  if (!watcher) return <p className="card dim">Another handler is watching over {name}.</p>

  return (
    <div className="card watcher">
      <p>
        <button type="button" className="handler-name" onClick={() => onProfile(watcher.name)}>
          {watcher.name}
        </button>{' '}
        is watching over {name}
        {watcher.tie === 'asking' && ` and has sent you a ${FELLOW_WORDS.request}`}.
      </p>
      {watcher.tie === 'fellow' ? (
        <Button onClick={() => onFellow(watcher.name)}>See who else they watch over</Button>
      ) : (
        <TieButtons handler={watcher} send={send} />
      )}
    </div>
  )
}

/** One fellow's characters, and what they've been up to. */
export function FellowPageOf({
  name,
  life,
  changes,
  known,
  latest,
  now,
  calendar,
  names,
  send,
  onOpen,
  onProfile,
  onBack,
}: {
  name: string
  life: FellowLife | null
  changes: number
  known: ReadonlyMap<string, PersonGlance>
  /** What has happened since this handler signed in. */
  latest: StoryEvent[]
  now: number
  calendar: Calendar
  names: Map<string, string>
  send: Send
  onOpen: (id: string) => void
  onProfile: (name: string) => void
  onBack: () => void
}) {
  const [leaving, setLeaving] = useState(false)

  useEffect(() => send({ t: 'fellow', name, before: null }), [send, name, changes])

  const shown = life?.name === name ? life : null
  const theirs = useMemo(() => new Set([...(shown?.living ?? []), ...(shown?.gone ?? [])]), [shown])
  const events = useMemo(() => {
    const last = shown?.events.at(-1)?.id ?? 0
    const fresh = latest.flatMap((e) =>
      e.id > last && e.who.some((id) => theirs.has(id)) ? (asFellowsSee(e) ?? []) : [],
    )

    return [...(shown?.events ?? []), ...fresh].reverse()
  }, [shown, latest, theirs])

  const news = events[0]?.id ?? 0

  useEffect(() => {
    const ids = [...theirs]

    for (let i = 0; i < ids.length; i += WHO_MAX) send({ t: 'who', ids: ids.slice(i, i + WHO_MAX) })
  }, [send, theirs, news])

  if (!shown)
    return (
      <Sheet title={name} onClose={onBack}>
        <p className="dim">One moment…</p>
      </Sheet>
    )

  const list = [...theirs].flatMap((id) => known.get(id) ?? []).sort((a, b) => Number(b.alive) - Number(a.alive))

  return (
    <Sheet title={name} onClose={onBack}>
      <Button icon="ppl" className="wide" onClick={() => onProfile(name)}>
        Open their profile
      </Button>
      {theirs.size ? (
        <ul className="list">
          {list.map((p) => (
            <PersonRow key={p.id} p={p} handler={null} onOpen={onOpen} />
          ))}
        </ul>
      ) : (
        <p className="card dim">{name} isn’t watching over anyone yet.</p>
      )}
      {list.length > 0 && <h3 className="head">What they’ve been up to</h3>}
      {list.length > 0 && !events.length && <p className="card dim">It’s quiet so far.</p>}
      <ul className="list">
        {events.map((e) => (
          <EventRow key={e.id} event={e} now={now} calendar={calendar} names={names} onOpen={onOpen} />
        ))}
      </ul>
      {shown.more && (
        <Button className="wide" onClick={() => send({ t: 'fellow', name, before: shown.events[0]!.id })}>
          Further back
        </Button>
      )}
      {leaving ? (
        <div className="card ask-card">
          <p>You’ll stop seeing each other’s characters here. We won’t tell {name}.</p>
          <div className="two">
            <Button onClick={() => setLeaving(false)}>Keep watching</Button>
            <Button main onClick={() => (send({ t: 'tie', name, act: 'part' }), onBack())}>
              Remove {name}
            </Button>
          </div>
        </div>
      ) : (
        <Button className="wide" onClick={() => setLeaving(true)}>
          Remove {name}
        </Button>
      )}
    </Sheet>
  )
}

/** The button on the map for requests that need an answer. */
export const RequestsButton = ({ requests, onClick }: { requests: number; onClick: () => void }) => (
  <Button main icon="eye" onClick={onClick}>
    {requests === 1 ? `A ${FELLOW_WORDS.request}` : `${requests} ${FELLOW_WORDS.request}s`}
  </Button>
)
