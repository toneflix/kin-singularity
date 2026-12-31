/** All game time is a whole number of game minutes since the world began (day 1, 00:00). */
export const HOUR = 60
export const DAY = 24 * HOUR
/** At speed 1 a game day lasts two real hours, so one real day is twelve game days. */
export const GAME_MINUTES_PER_REAL_MINUTE = 12
/** One real day at speed 1 ages everyone by a year. */
export const YEAR = 12 * DAY

export const hourOf = (t: number) => Math.floor((t % DAY) / HOUR)
export const dayOf = (t: number) => Math.floor(t / DAY) + 1

const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const

export const weekday = (t: number) => WEEK[Math.floor(t / DAY) % 7]!

export function clockText(t: number) {
  const h = hourOf(t)
  const m = Math.floor(t % HOUR)

  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

export const isNight = (t: number) => hourOf(t) < 6 || hourOf(t) >= 20
