import type { Entry, FromClient, FromServer, Pass } from '@singularity/shared'
import { socketAddress } from './settings.ts'

const PATIENCE = 20_000

/** Signs up, in or back in, over a connection of its own. Fails with something a person can read. */
export function enter(server: string, entry: Entry): Promise<Pass> {
  const address = socketAddress(server)

  if (!address)
    return Promise.reject(
      new Error(server ? 'That address doesn’t look right.' : 'Type in the address of the world you’d like to visit.'),
    )

  return new Promise((done, fail) => {
    const ws = new WebSocket(address)
    const giveUp = () => {
      fail(new Error('We can’t reach this world right now. Try again in a moment.'))
      ws.close()
    }

    const late = setTimeout(giveUp, PATIENCE)

    ws.onopen = () => ws.send(JSON.stringify(entry satisfies FromClient))
    ws.onclose = giveUp

    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as FromServer

      clearTimeout(late)
      if (m.t === 'pass') done(m.pass)
      else fail(new Error(m.t === 'denied' ? m.reason : 'This world speaks a different version of the game.'))
      ws.close()
    }
  })
}
