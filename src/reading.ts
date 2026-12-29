// Small helpers for turning a service's answer into a Reading. No I/O here.
import { UsageError } from './cli'
import { msg, type Msg } from './i18n'
import { PROVIDERS, type ProviderId, type UsageWindow } from './protocol'

export const signedOut = (id: ProviderId) =>
  new UsageError('signedOut', msg('error.signedOut', { signIn: PROVIDERS[id].signIn }))
export const noLimits = () => new UsageError('unavailable', msg('error.noLimits'))
/** What a CLI said, fit for a card and the log: one short line, without colours or e-mail addresses. */
export const quoted = (text: string) =>
  text
    .replace(/\u001b\[[0-9;]*[A-Za-z]/g, '')
    .replace(/[\u0000-\u001f\u007f\s]+/g, ' ')
    .replace(/[^\s"'<>(),;:]+@[^\s"'<>(),;:]+/g, '***')
    .trim()
    .slice(0, 200) || '-'
export const unreadable = (cmd: string, text: string) =>
  new UsageError('error', msg('error.unreadable', { cmd, text: quoted(text) }))

/** Rounds to one decimal and keeps the value a percentage. */
export const percent = (n: number) => Math.min(100, Math.max(0, Math.round(n * 10) / 10))

export const timeOf = (iso: unknown): number | null => {
  const at = typeof iso === 'string' ? Date.parse(iso) : NaN
  return Number.isFinite(at) ? at : null
}

/** A number, or text that holds one; services mix the two. */
export const numberOf = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

/** How long a window is: minutes, or a calendar month. */
export type Length = number | 'month' | null | undefined

/** The two ends of a window that refills at `resetsAt`. */
export function period(resetsAt: number | null, length: Length): Pick<UsageWindow, 'startsAt' | 'resetsAt'> {
  if (resetsAt === null || !length) return { startsAt: null, resetsAt }
  if (length !== 'month') return { startsAt: resetsAt - length * 60_000, resetsAt }
  const d = new Date(resetsAt)
  const day = d.getUTCDate()
  // Day 0 is the last day of the month before, which may be a shorter one.
  d.setUTCDate(0)
  d.setUTCDate(Math.min(day, d.getUTCDate()))
  return { startsAt: d.getTime(), resetsAt }
}

export type Json = Record<string, unknown>
/** `v` as an object; anything else reads as an empty one. */
export const objectOf = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {})
export const listOf = (v: unknown): Json[] => (Array.isArray(v) ? v.map(objectOf) : [])

export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function durationLabel(mins: number | null | undefined, slot: 'primary' | 'secondary' = 'primary'): Msg {
  if (!mins) return msg(slot === 'primary' ? 'window.short' : 'window.long')
  if (mins === 10080) return msg('window.weekly')
  if (mins % 1440 === 0) return msg('window.days', { n: mins / 1440 })
  if (mins % 60 === 0) return msg('window.hours', { n: mins / 60 })
  return msg('window.minutes', { n: mins })
}
