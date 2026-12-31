import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { StoryEvent } from '@singularity/shared'
import pg from 'pg'
import type { Config } from './config.ts'
import { boxOf, type World } from './world.ts'

export interface Store {
  /** Waits until this server is the only one running the world. */
  take(): Promise<void>
  load(): Promise<World | null>
  save(w: World): Promise<void>
  older(w: World, before: number): Promise<StoryEvent[]>
  close(): Promise<void>
}
const PAGE = 60
const fromState = (w: World, before: number) => w.events.filter((e) => e.id < before).slice(-PAGE)

/** For trying the game on your own computer. */
class FileStore implements Store {
  private readonly file: string
  private readonly dir: string
  constructor(cfg: Config) {
    this.dir = cfg.dataDir
    this.file = join(cfg.dataDir, `${cfg.worldId.replace(/[^\w-]/g, '_')}.json`)
  }
  async take() {
    await mkdir(this.dir, { recursive: true })
  }
  async load() {
    try {
      return JSON.parse(await readFile(this.file, 'utf8')) as World
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw e
    }
  }
  async save(w: World) {
    const box = boxOf(w)
    box.events = []
    box.ledger = []
    await writeFile(`${this.file}.new`, JSON.stringify(w))
    await rename(`${this.file}.new`, this.file)
  }
  async older(w: World, before: number) {
    return fromState(w, before)
  }
  async close() {}
}

const TABLES = `
create table if not exists worlds (id text primary key, state jsonb not null, saved_at timestamptz not null default now());
create table if not exists events (world text not null, id bigint not null, at double precision not null, body jsonb not null, primary key (world, id));
create table if not exists ledger (world text not null, id bigint not null, at double precision not null, from_account text not null, to_account text not null, amount bigint not null check (amount > 0), reason text not null, primary key (world, id));`

class PostgresStore implements Store {
  private client: pg.Client | null = null
  private readonly cfg: Config
  private closing = false
  constructor(cfg: Config) {
    this.cfg = cfg
  }
  private get db() {
    if (!this.client) throw new Error('Not connected to the database.')
    return this.client
  }
  async take() {
    const client = new pg.Client({ connectionString: this.cfg.databaseUrl })
    // Losing the connection also loses our claim on the world, so stop and let the host start us again.
    client.on('error', (e) => this.lost(e))
    client.on('end', () => this.lost(new Error('connection closed')))
    await client.connect()
    this.client = client
    for (let tries = 0; ; tries++) {
      const { rows } = await client.query<{ ok: boolean }>('select pg_try_advisory_lock(hashtext($1)) as ok', [`singularity:${this.cfg.worldId}`])
      if (rows[0]!.ok) break
      if (tries % 15 === 0) console.log('Another server is running this world. Waiting for it to finish.')
      await new Promise((r) => setTimeout(r, 2000))
    }
    await client.query(TABLES)
  }
  private lost(e: Error) {
    if (this.closing) return
    console.error('Lost the database:', e.message)
    process.exit(1)
  }
  async load() {
    const { rows } = await this.db.query<{ state: World }>('select state from worlds where id = $1', [this.cfg.worldId])
    return rows[0]?.state ?? null
  }
  /** The state, the story and every payment are saved together or not at all. */
  async save(w: World) {
    const box = boxOf(w)
    const { events, ledger } = box
    const state = JSON.stringify(w)
    box.events = []
    box.ledger = []
    try {
      await this.db.query('begin')
      if (events.length)
        await this.db.query('insert into events (world, id, at, body) select $1, (e->>\'id\')::bigint, (e->>\'at\')::float8, e from jsonb_array_elements($2::jsonb) e on conflict do nothing', [this.cfg.worldId, JSON.stringify(events)])
      if (ledger.length)
        await this.db.query('insert into ledger (world, id, at, from_account, to_account, amount, reason) select $1, r.id, r.at, r."from", r."to", r.amount, r.reason from jsonb_to_recordset($2::jsonb) as r(id bigint, at float8, "from" text, "to" text, amount bigint, reason text) on conflict do nothing', [this.cfg.worldId, JSON.stringify(ledger)])
      await this.db.query('insert into worlds (id, state) values ($1, $2) on conflict (id) do update set state = excluded.state, saved_at = now()', [this.cfg.worldId, state])
      await this.db.query('commit')
    } catch (e) {
      await this.db.query('rollback').catch(() => {})
      box.events = [...events, ...box.events]
      box.ledger = [...ledger, ...box.ledger]
      throw e
    }
  }
  async older(_w: World, before: number) {
    const { rows } = await this.db.query<{ body: StoryEvent }>('select body from events where world = $1 and id < $2 order by id desc limit $3', [this.cfg.worldId, before, PAGE])
    return rows.map((r) => r.body).reverse()
  }
  async close() {
    this.closing = true
    await this.client?.end()
  }
}

export const openStore = (cfg: Config): Store => (cfg.databaseUrl ? new PostgresStore(cfg) : new FileStore(cfg))
