import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import type { FromClient, FromServer } from '@singularity/shared'
import { WebSocketServer, type WebSocket } from 'ws'
import type { Config } from './config.ts'
import { Game, Sorry } from './game.ts'
import type { Store } from './store.ts'
import { city, detail, glance } from './views.ts'

const MAX_MESSAGE = 16 * 1024
const TRIES = 8
const TRY_WINDOW = 10 * 60_000
const same = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest())

interface Viewer {
  socket: WebSocket
  known: boolean
  open: string | null
  lastEvent: number
  tokens: number
  alive: boolean
}

/** Serves /health straight away. People can connect once `start` has been given a world. */
export function serve(cfg: Config) {
  const viewers = new Set<Viewer>()
  const failures = new Map<string, { count: number; since: number }>()
  let game: Game | null = null
  let store: Store | null = null

  const http = createServer((req, res) => {
    const path = req.url?.split('?')[0]
    const ok = req.method === 'GET' && (path === '/health' || path === '/')
    res.writeHead(ok ? 200 : 404, { 'content-type': 'application/json', 'x-content-type-options': 'nosniff' })
    res.end(JSON.stringify(ok ? { ok: true, game: 'Singularity Never', world: game ? 'running' : 'waiting' } : { ok: false }))
  })
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE })
  http.on('upgrade', (req, socket, head) => {
    const origin = req.headers.origin?.replace(/\/$/, '')
    if (cfg.allowedOrigins.length && (!origin || !cfg.allowedOrigins.includes(origin))) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    if (!game || viewers.size >= 200) return socket.end('HTTP/1.1 503 Service Unavailable\r\n\r\n')
    wss.handleUpgrade(req, socket, head, (ws) => welcome(ws, req))
  })

  const send = (v: Viewer, m: FromServer) => {
    // A phone that has stopped listening shouldn't fill up our memory.
    if (v.socket.readyState === 1 && v.socket.bufferedAmount < 1_000_000) v.socket.send(JSON.stringify(m))
  }
  const who = (req: IncomingMessage) => `${req.socket.remoteAddress}|${String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim()}`

  function welcome(socket: WebSocket, req: IncomingMessage) {
    const v: Viewer = { socket, known: false, open: null, lastEvent: 0, tokens: 20, alive: true }
    viewers.add(v)
    const address = who(req)
    const late = setTimeout(() => !v.known && socket.close(4001, 'No access code'), 60_000)
    socket.on('pong', () => (v.alive = true))
    socket.on('error', () => socket.terminate())
    socket.on('close', () => {
      clearTimeout(late)
      viewers.delete(v)
    })
    socket.on('message', (data, binary) => {
      if (binary || --v.tokens < 0) return socket.close(4008, 'Too fast')
      let m: FromClient
      try {
        m = JSON.parse(String(data)) as FromClient
        if (!m || typeof m !== 'object' || typeof m.t !== 'string') throw new Error()
      } catch {
        return socket.close(4000, 'Not understood')
      }
      if (m.t === 'hello') return hello(v, address, m)
      if (!v.known) return socket.close(4001, 'No access code')
      handle(v, m).catch((e) => {
        if (!(e instanceof Sorry)) console.error(e)
        send(v, { t: 'sorry', what: m.t, message: e instanceof Sorry ? e.message : 'Something went wrong on our side. Try again in a moment.' })
      })
    })
  }

  function hello(v: Viewer, address: string, m: Extract<FromClient, { t: 'hello' }>) {
    if (v.known) return
    const now = Date.now()
    const f = failures.get(address)
    if (f && now - f.since > TRY_WINDOW) failures.delete(address)
    if ((failures.get(address)?.count ?? 0) >= TRIES) return send(v, { t: 'denied', reason: 'That’s too many tries. Wait ten minutes and try again.' })
    if (cfg.accessCode && !same(String(m.code ?? ''), cfg.accessCode)) {
      if (m.code) {
        if (failures.size > 10_000) failures.clear()
        const g = failures.get(address) ?? { count: 0, since: now }
        failures.set(address, { ...g, count: g.count + 1 })
      }
      return send(v, { t: 'denied', reason: m.code ? 'That code isn’t right.' : '' })
    }
    v.known = true
    const w = game!.w
    v.lastEvent = w.events.at(-1)?.id ?? 0
    send(v, { t: 'welcome', world: 'Saltmere', people: Object.values(w.people).map((p) => glance(w, p)), city: city(w, cfg, game!.minds), events: w.events.slice(-120) })
  }

  async function handle(v: Viewer, m: FromClient) {
    const g = game!
    const text = (x: unknown) => (typeof x === 'string' ? x : '')
    const done = (message: string) => {
      send(v, { t: 'done', what: m.t, message })
      sendOpen(v)
    }
    switch (m.t) {
      case 'open':
        v.open = typeof m.id === 'string' && Object.hasOwn(g.w.people, m.id) ? m.id : null
        return sendOpen(v)
      case 'story':
        return send(v, { t: 'older', events: await store!.older(g.w, Number(m.before) || 0) })
      case 'whisper':
        return done(g.whisper(text(m.id), text(m.text)))
      case 'gift':
        return done(g.gift(text(m.id), Number(m.amount)))
      case 'personality':
        return done(g.editPersonality(text(m.id), text(m.markdown)))
      case 'undo':
        return done(g.undo(text(m.id), Number(m.change)))
    }
  }
  function sendOpen(v: Viewer) {
    const p = v.open ? game!.w.people[v.open] : undefined
    if (p) send(v, { t: 'person', person: detail(game!.w, p, cfg, game!.minds.now()) })
  }

  function pulse() {
    const g = game
    if (!g || !viewers.size) return
    const people = Object.values(g.w.people).map((p) => glance(g.w, p))
    const c = city(g.w, cfg, g.minds)
    for (const v of viewers) {
      v.tokens = Math.min(20, v.tokens + 4)
      if (!v.known) continue
      const events = g.w.events.filter((e) => e.id > v.lastEvent)
      v.lastEvent = events.at(-1)?.id ?? v.lastEvent
      send(v, { t: 'pulse', people, city: c, events })
      sendOpen(v)
    }
  }
  const timers = [
    setInterval(pulse, 1000),
    setInterval(() => {
      for (const v of viewers) {
        if (!v.alive) v.socket.terminate()
        v.alive = false
        if (v.socket.readyState === 1) v.socket.ping()
      }
    }, 30_000),
  ]

  return {
    http,
    listen: () => new Promise<void>((r) => http.listen(cfg.port, r)),
    start(g: Game, s: Store) {
      game = g
      store = s
    },
    close() {
      timers.forEach(clearInterval)
      for (const v of viewers) v.socket.close(1012, 'Restarting')
      http.close()
    },
  }
}
