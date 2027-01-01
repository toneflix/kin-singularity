import {
  START_CONTENT,
  type CityGlance,
  type ContentSettings,
  type FellowLife,
  type FromClient,
  type FromServer,
  type HandlerView,
  type HomeView,
  type Methods,
  type NewLife,
  type PeoplePage,
  type PersonDetail,
  type PersonGlance,
  type StoryEvent,
  type VehicleView,
} from '@singularity/shared'
import { useCallback, useEffect, useRef, useState } from 'react'
import { withPage, type FellowPages } from './Fellows.tsx'
import { socketAddress } from './settings.ts'

export interface World {
  state: 'connecting' | 'door' | 'lost' | 'live'
  problem: string
  name: string
  /** The name of the handler who's signed in. */
  handler: string
  people: PersonGlance[]
  city: CityGlance | null
  events: StoryEvent[]
  person: PersonDetail | null
  /** The page of the People list this handler last asked for. */
  listing: PeoplePage | null
  /** Who watches over the character whose page is open. */
  watcher: { of: string; watcher: HandlerView } | null
  fellows: FellowPages
  /** The fellow this handler last looked at. */
  fellow: FellowLife | null
  /** How many handlers are waiting for an answer. */
  requests: number
  /** Goes up when something has changed between this handler and another. */
  tiesChanged: number
  homes: HomeView[] | null
  vehicles: VehicleView[] | null
  /** The character who has just been created. */
  born: string | null
  /** A character to change, who couldn't arrive the first time. */
  draft: NewLife | null
  /** The ways this handler can sign in, once they've asked. */
  methods: Methods | null
  /** What this handler has asked to see. */
  content: ContentSettings
  /** No more old story to fetch. */
  beginning: boolean
}

const EMPTY: World = {
  state: 'connecting',
  problem: '',
  name: '',
  handler: '',
  people: [],
  city: null,
  events: [],
  person: null,
  listing: null,
  watcher: null,
  fellows: {},
  fellow: null,
  requests: 0,
  tiesChanged: 0,
  homes: null,
  vehicles: null,
  born: null,
  draft: null,
  methods: null,
  content: START_CONTENT,
  beginning: false,
}

export interface Note {
  text: string
  bad: boolean
  /** What it's an answer to. */
  what: FromClient['t'] | null
  id: number
}

/** Puts an older page in front of what's already there. */
function withOlder(now: FellowLife | null, page: FellowLife): FellowLife | null {
  if (!page.before) return page
  if (now?.name !== page.name || now.events[0]?.id !== page.before) return now

  return { ...now, events: [...page.events, ...now.events], more: page.more }
}

export function useWorld(server: string, token: string) {
  const [world, setWorld] = useState<World>(EMPTY)
  const [note, setNote] = useState<Note | null>(null)
  const socket = useRef<WebSocket | null>(null)
  const opened = useRef<string | null>(null)

  const send = useCallback((m: FromClient) => {
    if (socket.current?.readyState !== WebSocket.OPEN)
      return setNote({ text: 'You’re offline. Hang on while we reconnect.', bad: true, what: null, id: Date.now() })
    socket.current.send(JSON.stringify(m))
  }, [])

  const open = useCallback(
    (id: string | null) => {
      opened.current = id
      setWorld((w) => (w.person?.id === id ? w : { ...w, person: null }))
      if (socket.current?.readyState === WebSocket.OPEN) send({ t: 'open', id })
    },
    [send],
  )

  useEffect(() => {
    const address = socketAddress(server)

    if (!address)
      return setWorld({
        ...EMPTY,
        state: 'door',
        problem: server ? 'That address doesn’t look right.' : 'Type in the address of the world you’d like to visit.',
      })

    let over = false
    let tries = 0
    let again: ReturnType<typeof setTimeout> | undefined
    const connect = () => {
      const ws = new WebSocket(address)

      socket.current = ws

      let denied = false

      ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', token } satisfies FromClient))

      ws.onmessage = (e) => {
        const m = JSON.parse(String(e.data)) as FromServer

        switch (m.t) {
          case 'denied':
            denied = true
            setWorld({ ...EMPTY, state: 'door', problem: m.reason })

            return ws.close()
          case 'welcome':
            tries = 0
            setWorld((w) => ({
              ...w,
              state: 'live',
              problem: '',
              name: m.world,
              handler: m.handler,
              content: m.content,
              people: m.people,
              city: m.city,
              events: m.events,
              requests: m.requests,
              tiesChanged: w.tiesChanged + 1,
              beginning: false,
            }))
            if (opened.current) ws.send(JSON.stringify({ t: 'open', id: opened.current } satisfies FromClient))

            return
          case 'pulse':
            return setWorld((w) => ({
              ...w,
              people: m.people,
              city: m.city,
              events: m.events.length ? [...w.events, ...m.events].slice(-600) : w.events,
            }))
          case 'person':
            return setWorld((w) => (m.person.id === opened.current ? { ...w, person: m.person } : w))
          case 'people':
            return setWorld((w) => ({ ...w, listing: m.page }))
          case 'watcher':
            return setWorld((w) => ({ ...w, watcher: m }))
          case 'fellows':
            return setWorld((w) => ({ ...w, fellows: withPage(w.fellows, m.page) }))
          case 'ties':
            if (m.news) setNote({ text: m.news, bad: false, what: null, id: Date.now() })

            return setWorld((w) => ({ ...w, requests: m.requests, tiesChanged: w.tiesChanged + 1 }))
          case 'fellow':
            return setWorld((w) => ({ ...w, fellow: withOlder(w.fellow, m.life) }))
          case 'homes':
            return setWorld((w) => ({ ...w, homes: m.homes }))
          case 'vehicles':
            return setWorld((w) => ({ ...w, vehicles: m.vehicles }))
          case 'older':
            return setWorld((w) => {
              const first = w.events[0]?.id ?? Infinity
              const fresh = m.events.filter((x) => x.id < first)

              return { ...w, events: [...fresh, ...w.events], beginning: !fresh.length }
            })
          case 'content':
            return setWorld((w) => ({ ...w, content: m.content }))
          case 'methods':
            return setWorld((w) => ({ ...w, methods: m.methods }))
          case 'draft':
            return setWorld((w) => ({ ...w, draft: m.life }))
          case 'born':
            setWorld((w) => ({ ...w, born: m.id }))

            return setNote({ text: m.message, bad: false, what: null, id: Date.now() })
          case 'done':
          case 'sorry':
            return setNote({ text: m.message, bad: m.t === 'sorry', what: m.t === 'done' ? m.what : null, id: Date.now() })
        }
      }

      ws.onclose = () => {
        if (over || denied) return
        setWorld((w) => ({ ...w, state: 'lost' }))
        again = setTimeout(connect, Math.min(15_000, 800 * 2 ** tries++))
      }
    }

    setWorld((w) => ({ ...EMPTY, person: w.person }))
    connect()

    return () => {
      over = true
      clearTimeout(again)
      socket.current?.close()
    }
  }, [server, token])

  useEffect(() => {
    if (!note) return

    const t = setTimeout(() => setNote(null), 5000)

    return () => clearTimeout(t)
  }, [note])

  return { world, note, send, open }
}
