import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Duplex } from 'node:stream'
import type { FromClient, FromServer } from '@singularity/shared'
import { WebSocketServer, type RawData, type WebSocket } from 'ws'
import type { Config } from './config.ts'
import { Sorry, type Game } from './game.ts'
import type { Store } from './store.ts'
import { Views } from './views.ts'

const MAX_MESSAGE = 16 * 1024
const TRIES = 8
const TRY_WINDOW = 10 * 60_000
const MOST_VIEWERS = 200
const RECENT_EVENTS = 120
/** Messages someone can send in a burst, and how many they earn back each second. */
const BURST = 20
const REFILL = 4
/** Bytes that can wait for a slow connection before it misses a message. */
const MOST_WAITING = 1_000_000
const same = (a: string, b: string) =>
  timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest())

interface Viewer {
  socket: WebSocket
  known: boolean
  open: string | null
  lastEvent: number
  tokens: number
  alive: boolean
}

interface Running {
  game: Game
  store: Store
  views: Views
}

/** Counts wrong access codes from each address. */
class CodeGuard {
  private readonly failures = new Map<string, { count: number; since: number }>()
  private readonly code: string

  constructor(code: string) {
    this.code = code
  }

  /** Returns why someone can't come in, or null if they can. */
  problem(address: string, code: string): string | null {
    const now = Date.now()
    const past = this.failures.get(address)
    const count = past && now - past.since <= TRY_WINDOW ? past.count : 0

    if (count >= TRIES) return 'That’s too many tries. Wait ten minutes and try again.'
    if (!this.code || same(code, this.code)) return null
    if (!code) return ''

    if (this.failures.size > 10_000) this.failures.clear()
    this.failures.set(address, { count: count + 1, since: count ? past!.since : now })

    return 'That code isn’t right.'
  }
}

/** Answers /health, and connects people to the world once it's running. */
export class GameServer {
  private readonly cfg: Config
  private readonly guard: CodeGuard
  private readonly viewers = new Set<Viewer>()
  private readonly sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE })
  private readonly timers: NodeJS.Timeout[]
  private running: Running | null = null
  readonly http = createServer((req, res) => this.health(req, res))

  constructor(cfg: Config) {
    this.cfg = cfg
    this.guard = new CodeGuard(cfg.accessCode)
    this.http.on('upgrade', (req, socket, head) => this.upgrade(req, socket, head))
    this.timers = [setInterval(() => this.pulse(), 1000), setInterval(() => this.dropSilent(), 30_000)]
  }

  listen() {
    return new Promise<void>((done) => this.http.listen(this.cfg.port, done))
  }

  start(game: Game, store: Store) {
    this.running = { game, store, views: new Views(game, this.cfg) }
  }

  close() {
    this.timers.forEach(clearInterval)

    for (const v of this.viewers) v.socket.close(1012, 'Restarting')

    this.http.close()
  }

  private health(req: IncomingMessage, res: ServerResponse) {
    const path = req.url?.split('?')[0]
    const ok = req.method === 'GET' && (path === '/health' || path === '/')
    const body = ok ? { ok, game: 'Singularity Never', world: this.running ? 'running' : 'waiting' } : { ok }

    res.writeHead(ok ? 200 : 404, { 'content-type': 'application/json', 'x-content-type-options': 'nosniff' })
    res.end(JSON.stringify(body))
  }

  private upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    const origin = req.headers.origin?.replace(/\/$/, '')
    const { allowedOrigins } = this.cfg

    if (allowedOrigins.length && (!origin || !allowedOrigins.includes(origin)))
      return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    if (!this.running || this.viewers.size >= MOST_VIEWERS)
      return socket.end('HTTP/1.1 503 Service Unavailable\r\n\r\n')

    this.sockets.handleUpgrade(req, socket, head, (ws) => this.welcome(ws, this.addressOf(req)))
  }

  private addressOf(req: IncomingMessage) {
    const forwarded = String(req.headers['x-forwarded-for'] ?? '')
      .split(',')
      .at(-1)!
      .trim()

    return `${req.socket.remoteAddress}|${forwarded}`
  }

  private welcome(socket: WebSocket, address: string) {
    const v: Viewer = { socket, known: false, open: null, lastEvent: 0, tokens: BURST, alive: true }
    const late = setTimeout(() => !v.known && socket.close(4001, 'No access code'), 60_000)

    this.viewers.add(v)
    socket.on('pong', () => (v.alive = true))
    socket.on('error', () => socket.terminate())
    socket.on('message', (data, binary) => this.receive(v, address, data, binary))
    socket.on('close', () => {
      clearTimeout(late)
      this.viewers.delete(v)
    })
  }

  private receive(v: Viewer, address: string, data: RawData, binary: boolean) {
    if (binary || --v.tokens < 0) return v.socket.close(4008, 'Too fast')

    const m = this.read(data)

    if (!m) return v.socket.close(4000, 'Not understood')
    if (m.t === 'hello') return this.hello(v, address, String(m.code ?? ''))
    if (!v.known) return v.socket.close(4001, 'No access code')

    this.handle(v, m).catch((e) => {
      if (!(e instanceof Sorry)) console.error(e)
      this.send(v, {
        t: 'sorry',
        what: m.t,
        message: e instanceof Sorry ? e.message : 'Something went wrong on our side. Try again in a moment.',
      })
    })
  }

  private read(data: RawData): FromClient | null {
    try {
      const m = JSON.parse(String(data)) as FromClient | null

      return m && typeof m === 'object' && typeof m.t === 'string' ? m : null
    } catch {
      return null
    }
  }

  private send(v: Viewer, m: FromServer) {
    if (v.socket.readyState === 1 && v.socket.bufferedAmount < MOST_WAITING) v.socket.send(JSON.stringify(m))
  }

  private hello(v: Viewer, address: string, code: string) {
    if (v.known) return

    const reason = this.guard.problem(address, code)

    if (reason !== null) return this.send(v, { t: 'denied', reason })

    const { game, views } = this.running!
    const events = game.w.events.slice(-RECENT_EVENTS)

    v.known = true
    v.lastEvent = events.at(-1)?.id ?? 0
    this.send(v, { t: 'welcome', world: 'Saltmere', people: views.everyone(), city: views.cityGlance(), events })
  }

  private async handle(v: Viewer, m: FromClient) {
    const { game, store } = this.running!
    const text = (x: unknown) => (typeof x === 'string' ? x : '')

    switch (m.t) {
      case 'open':
        v.open = Object.hasOwn(game.w.people, text(m.id)) ? text(m.id) : null

        return this.sendOpen(v)
      case 'homes':
        return this.send(v, { t: 'homes', homes: this.running!.views.homes() })
      case 'story':
        return this.send(v, { t: 'older', events: await store.older(game.city, Number(m.before) || 0) })
      case 'whisper':
        return this.done(v, m.t, game.whisper(text(m.id), text(m.text)))
      case 'gift':
        return this.done(v, m.t, game.gift(text(m.id), Number(m.amount)))
      case 'personality':
        return this.done(v, m.t, game.editPersonality(text(m.id), text(m.markdown)))
      case 'create': {
        const born = game.create(m.life)

        v.open = born.id
        this.send(v, { t: 'born', ...born })

        return this.pulse()
      }
      case 'undo':
        return this.done(v, m.t, game.undo(text(m.id), Number(m.change)))
    }
  }

  private done(v: Viewer, what: FromClient['t'], message: string) {
    this.send(v, { t: 'done', what, message })
    this.sendOpen(v)
  }

  private sendOpen(v: Viewer) {
    const { game, views } = this.running!
    const p = v.open ? game.w.people[v.open] : undefined

    if (p) this.send(v, { t: 'person', person: views.detail(p) })
  }

  /** Tells everyone watching what has changed in the last second. */
  private pulse() {
    if (!this.running || !this.viewers.size) return

    const { game, views } = this.running
    const people = views.everyone()
    const city = views.cityGlance()

    for (const v of this.viewers) {
      v.tokens = Math.min(BURST, v.tokens + REFILL)
      if (!v.known) continue

      const events = game.w.events.filter((e) => e.id > v.lastEvent)

      v.lastEvent = events.at(-1)?.id ?? v.lastEvent
      this.send(v, { t: 'pulse', people, city, events })
      this.sendOpen(v)
    }
  }

  private dropSilent() {
    for (const v of this.viewers) {
      if (!v.alive) v.socket.terminate()
      v.alive = false
      if (v.socket.readyState === 1) v.socket.ping()
    }
  }
}
