import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import pg from 'pg'
import type { Config } from './config.ts'

export interface Handler {
  id: string
  name: string
  /** The name in the form that has to be unique. */
  key: string
  password: string
  recovery: string
}

export interface Session {
  /** A digest of the token, never the token itself. */
  token: string
  handler: string
  expires: number
}

export interface AccountStore {
  open(): Promise<void>
  find(key: string): Promise<Handler | null>
  /** Returns false if the name has been taken. */
  add(handler: Handler): Promise<boolean>
  /** Swaps the password and recovery code, and signs out everywhere. Returns false if the old code was already used. */
  replaceSecrets(id: string, oldRecovery: string, password: string, recovery: string): Promise<boolean>
  addSession(session: Session, now: number): Promise<void>
  /** Finds who a session belongs to and keeps it going until `expires`. */
  useSession(token: string, now: number, expires: number): Promise<Handler | null>
  dropSession(token: string): Promise<void>
  close(): Promise<void>
}

/** For trying the game on your own computer. */
class FileAccounts implements AccountStore {
  private readonly dir: string
  private readonly file: string
  private handlers: Handler[] = []
  private sessions: Session[] = []
  private writing: Promise<void> = Promise.resolve()

  constructor(cfg: Config) {
    this.dir = cfg.dataDir
    this.file = join(cfg.dataDir, 'handlers.json')
  }

  async open() {
    await mkdir(this.dir, { recursive: true })

    try {
      const saved = JSON.parse(await readFile(this.file, 'utf8')) as { handlers: Handler[]; sessions: Session[] }

      this.handlers = saved.handlers
      this.sessions = saved.sessions
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
  }

  async find(key: string) {
    return this.handlers.find((h) => h.key === key) ?? null
  }

  async add(handler: Handler) {
    if (this.handlers.some((h) => h.key === handler.key)) return false

    this.handlers.push(handler)
    await this.write()

    return true
  }

  async replaceSecrets(id: string, oldRecovery: string, password: string, recovery: string) {
    const handler = this.handlers.find((h) => h.id === id && h.recovery === oldRecovery)

    if (!handler) return false

    Object.assign(handler, { password, recovery })
    this.sessions = this.sessions.filter((s) => s.handler !== id)
    await this.write()

    return true
  }

  async addSession(session: Session, now: number) {
    this.sessions = [...this.sessions.filter((s) => s.expires > now), session]
    await this.write()
  }

  async useSession(token: string, now: number, expires: number) {
    const session = this.sessions.find((s) => s.token === token && s.expires > now)

    if (!session) return null

    session.expires = expires
    await this.write()

    return this.handlers.find((h) => h.id === session.handler) ?? null
  }

  async dropSession(token: string) {
    this.sessions = this.sessions.filter((s) => s.token !== token)
    await this.write()
  }

  async close() {
    await this.writing
  }

  private write() {
    this.writing = this.writing
      .catch(() => {})
      .then(async () => {
        const state = JSON.stringify({ handlers: this.handlers, sessions: this.sessions })

        await writeFile(`${this.file}.new`, state, { mode: 0o600 })
        await rename(`${this.file}.new`, this.file)
      })

    return this.writing
  }
}

const TABLES = `
create table if not exists handlers (id text primary key, name text not null, key text not null unique, password text not null, recovery text not null, created_at timestamptz not null default now());
create table if not exists handler_sessions (token text primary key, handler text not null references handlers (id) on delete cascade, expires bigint not null);
create index if not exists handler_sessions_by_handler on handler_sessions (handler);
create index if not exists handler_sessions_by_expiry on handler_sessions (expires);`

/** Has its own connections, so signing in never gets caught up in saving the world. */
class PostgresAccounts implements AccountStore {
  private readonly pool: pg.Pool

  constructor(cfg: Config) {
    this.pool = new pg.Pool({ connectionString: cfg.databaseUrl, max: 3 })
    this.pool.on('error', (e) => console.error('Lost an accounts connection:', e.message))
  }

  async open() {
    await this.pool.query(TABLES)
  }

  async find(key: string) {
    const { rows } = await this.pool.query<Handler>(
      'select id, name, key, password, recovery from handlers where key = $1',
      [key],
    )

    return rows[0] ?? null
  }

  async add({ id, name, key, password, recovery }: Handler) {
    const { rowCount } = await this.pool.query(
      'insert into handlers (id, name, key, password, recovery) values ($1, $2, $3, $4, $5) on conflict (key) do nothing',
      [id, name, key, password, recovery],
    )

    return rowCount === 1
  }

  async replaceSecrets(id: string, oldRecovery: string, password: string, recovery: string) {
    const { rowCount } = await this.pool.query(
      `with changed as (update handlers set password = $3, recovery = $4 where id = $1 and recovery = $2 returning id),
      gone as (delete from handler_sessions where handler in (select id from changed))
      select id from changed`,
      [id, oldRecovery, password, recovery],
    )

    return rowCount === 1
  }

  async addSession({ token, handler, expires }: Session, now: number) {
    await this.pool.query('delete from handler_sessions where expires <= $1', [now])
    await this.pool.query('insert into handler_sessions (token, handler, expires) values ($1, $2, $3)', [
      token,
      handler,
      expires,
    ])
  }

  async useSession(token: string, now: number, expires: number) {
    const { rows } = await this.pool.query<Handler>(
      `with used as (update handler_sessions set expires = $3 where token = $1 and expires > $2 returning handler)
      select id, name, key, password, recovery from handlers where id in (select handler from used)`,
      [token, now, expires],
    )

    return rows[0] ?? null
  }

  async dropSession(token: string) {
    await this.pool.query('delete from handler_sessions where token = $1', [token])
  }

  async close() {
    await this.pool.end()
  }
}

export const openAccountStore = (cfg: Config): AccountStore =>
  cfg.databaseUrl ? new PostgresAccounts(cfg) : new FileAccounts(cfg)
