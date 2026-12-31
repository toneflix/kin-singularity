import { Minds } from './ai.ts'
import { readConfig, type Config } from './config.ts'
import { Game } from './game.ts'
import { newWorld } from './seed.ts'
import { serve } from './server.ts'
import { openStore } from './store.ts'

let cfg: Config
try {
  cfg = readConfig(process.env)
} catch (e) {
  console.error(`Check your settings. ${(e as Error).message}`)
  process.exit(1)
}

const server = serve(cfg)
await server.listen()
console.log(`Singularity Never is listening on port ${cfg.port}.`)

const store = openStore(cfg)
let stopping = false
let running = false
const stop = async () => {
  if (stopping) return
  stopping = true
  clearInterval(clock)
  clearInterval(saver)
  server.close()
  try {
    await saving
    if (running) await store.save(game.w)
    await store.close()
    console.log('Saved. Goodbye.')
    process.exit(0)
  } catch (e) {
    console.error('Could not save before stopping:', e)
    process.exit(1)
  }
}
let clock: NodeJS.Timeout | undefined
let saver: NodeJS.Timeout | undefined
let saving: Promise<void> = Promise.resolve()
let game: Game
process.on('SIGTERM', stop)
process.on('SIGINT', stop)

await store.take()
const world = (await store.load()) ?? newWorld(cfg.worldId)
game = new Game(world, cfg, new Minds(cfg))
running = true
server.start(game, store)
if (cfg.databaseUrl === '') console.log(`No DATABASE_URL, so the world is saved in the "${cfg.dataDir}" folder.`)
console.log(cfg.full.provider === 'none' ? 'AI is off, so everyone follows simple rules.' : `Characters think with ${cfg.full.model}.`)
console.log(cfg.speed ? `The world runs at ${cfg.speed} times normal speed.` : 'The world is paused.')

// The world carries on from the moment it was saved. Time spent switched off doesn't count.
let last = performance.now()
clock = setInterval(() => {
  const now = performance.now()
  game.pass(now - last)
  last = now
}, 250)
let failures = 0
saver = setInterval(() => {
  saving = saving.then(() => store.save(game.w)).then(
    () => void (failures = 0),
    (e) => {
      console.error('Could not save:', e)
      if (++failures >= 5) process.exit(1)
    },
  )
}, 15_000)
