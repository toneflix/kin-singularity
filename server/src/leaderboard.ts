import { LEADERS_PER_PAGE, STANDINGS, STANDING_AGE, type LeaderPage } from '@singularity/shared'
import type { Accounts } from './accounts.ts'
import type { Game } from './game.ts'
import type { Person } from './world.ts'

interface Tally {
  handler: string
  living: number
  /** How many of them the town has made up its mind about. */
  judged: number
  score: number
  steps: number
  best: Person | null
}

/** Ranks handlers by the average standing of their living characters, so having more of them is no advantage. */
export class Leaderboard {
  private readonly game: Game
  private readonly accounts: Accounts

  constructor(game: Game, accounts: Accounts) {
    this.game = game
    this.accounts = accounts
  }

  async page(me: string, asked: unknown): Promise<LeaderPage> {
    const ranked = this.ranked()
    const pages = Math.max(1, Math.ceil(ranked.length / LEADERS_PER_PAGE))
    const page = Math.min(pages - 1, Math.max(0, Math.trunc(Number(asked)) || 0))
    const start = page * LEADERS_PER_PAGE
    const shown = ranked.slice(start, start + LEADERS_PER_PAGE)
    const names = await this.accounts.namesOf(shown.map((t) => t.handler))
    const mine = ranked.findIndex((t) => t.handler === me)

    return {
      page,
      pages,
      handlers: ranked.length,
      leaders: shown.map((t, i) => ({
        place: start + i + 1,
        name: names.get(t.handler) ?? 'Someone',
        yours: t.handler === me,
        standing: STANDINGS[Math.round(t.steps / t.judged)]!.id,
        best: { id: t.best!.id, name: t.best!.name },
        living: t.living,
      })),
      yours: mine < 0 ? null : mine + 1,
    }
  }

  /** Every handler with a character old enough to be judged, best first. */
  private ranked() {
    return [...this.tallies().values()]
      .filter((t) => t.judged > 0)
      .sort((a, b) => b.score / b.judged - a.score / a.judged || (a.handler < b.handler ? -1 : 1))
  }

  private tallies() {
    const tallies = new Map<string, Tally>()

    for (const p of this.game.city.living()) {
      if (!p.handler) continue

      const tally = tallies.get(p.handler) ?? { handler: p.handler, living: 0, judged: 0, score: 0, steps: 0, best: null }

      tallies.set(p.handler, tally)
      tally.living++

      if (!p.standing || this.game.city.ageOf(p) < STANDING_AGE) continue

      const { id, score } = p.standing

      tally.judged++
      tally.score += score
      tally.steps += STANDINGS.findIndex((s) => s.id === id)
      if (!tally.best || score > tally.best.standing!.score) tally.best = p
    }

    return tallies
  }
}
