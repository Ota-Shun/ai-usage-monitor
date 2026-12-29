// Where a window ends up if the use goes on as it has since the window began. No I/O here.
import { msg, type Msg } from './i18n'
import type { UsageWindow } from './protocol'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** `runsOutAt`: the limit is reached then, before the window refills. `atReset`: the percentage it refills at. */
export type Forecast = { runsOutAt: number } | { atReset: number }

/** The forecast for a window read at `readAt`; null when nothing can be said. */
export function forecast(w: UsageWindow, readAt: number): Forecast | null {
  const { startsAt, resetsAt, usedPercent: used } = w
  if (!startsAt || !resetsAt || startsAt >= resetsAt || readAt >= resetsAt || used <= 0 || used >= 100) return null
  const length = resetsAt - startsAt
  // The first minutes of a window say little about the rest, and the first hours of a week leave out
  // the night: until then, the use so far counts as the use of this much time.
  const least = Math.max(length / 10, length > DAY ? DAY : 0)
  const pace = used / Math.max(readAt - startsAt, least)
  const runsOutAt = Math.round(readAt + (100 - used) / pace)
  if (runsOutAt < resetsAt) return { runsOutAt }
  return { atReset: Math.min(100, Math.round(used + pace * (resetsAt - readAt))) }
}

/**
 * A moment as a person would say it: "22:40" today, "1/2(土) 15時" on another day. It is an estimate,
 * so the odd minutes are left out. `timeZone` is for tests.
 */
export function clock(at: number, now: number, locale: string, timeZone?: string): string {
  const write = (ms: number, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone }).format(ms)
  const date = { year: 'numeric', month: 'numeric', day: 'numeric' } as const
  if (write(at, date) === write(now, date)) {
    return write(Math.floor(at / (5 * MINUTE)) * 5 * MINUTE, { hour: 'numeric', minute: '2-digit' })
  }
  const month = /^ja\b/i.test(locale) ? 'numeric' : 'short'
  return write(at, { weekday: 'short', month, day: 'numeric', hour: 'numeric' })
}

/** A length of time in one rounded unit. */
export function roughly(ms: number): Msg {
  const minutes = Math.max(5, Math.round(ms / MINUTE / 5) * 5)
  if (minutes < 60) return msg('span.minutes', { n: minutes })
  // Half hours matter in a 5-hour window, not in a week.
  if (ms < 5 * HOUR) return msg('span.hours', { n: Math.round((ms / HOUR) * 2) / 2 })
  if (ms < 2 * DAY) return msg('span.hours', { n: Math.round(ms / HOUR) })
  return msg('span.days', { n: Math.round(ms / DAY) })
}
