import { assert, test } from 'orca/testing'
import { clock, forecast, roughly } from './forecast'
import { msg, tr } from './i18n'
import type { UsageWindow } from './protocol'
import { period } from './reading'

const HOUR = 3600_000
const DAY = 24 * HOUR
const START = Date.UTC(2026, 11, 30, 0, 0)
/** A window that began at START, by its length in hours. */
const used = (usedPercent: number, hours: number): UsageWindow => ({
  id: 'w',
  label: msg('window.weekly'),
  usedPercent,
  startsAt: START,
  resetsAt: START + hours * HOUR
})

test('tells when the limit is reached, if that is before it refills', () => {
  // 50% in 2 of 5 hours: the other half lasts 2 hours more.
  assert.deepEqual(forecast(used(50, 5), START + 2 * HOUR), { runsOutAt: START + 4 * HOUR })
  assert.deepEqual(forecast(used(60, 168), START + 3 * DAY), { runsOutAt: START + 5 * DAY })
})

test('tells the percentage at the reset, if the limit lasts until then', () => {
  assert.deepEqual(forecast(used(20, 5), START + 2 * HOUR), { atReset: 50 })
  assert.deepEqual(forecast(used(40, 5), START + 2 * HOUR), { atReset: 100 })
  assert.deepEqual(forecast(used(30, 168), START + 5 * DAY), { atReset: 42 })
})

test('does not raise an alarm over the first minutes, or the first day of a week', () => {
  assert.deepEqual(forecast(used(3, 5), START + 60_000), { atReset: 33 })
  // 8% in the first 3 hours is no 64% a day.
  assert.deepEqual(forecast(used(8, 168), START + 3 * HOUR), { atReset: 63 })
  // But most of a week's limit gone on the first day is worth one.
  assert.deepEqual(forecast(used(80, 168), START + 12 * HOUR), { runsOutAt: START + 18 * HOUR })
})

test('says nothing without a length or a reset, and at 0% or 100%', () => {
  const now = START + 2 * HOUR
  assert.equal(forecast({ ...used(50, 5), startsAt: null }, now), null)
  assert.equal(forecast({ ...used(50, 5), startsAt: undefined }, now), null)
  assert.equal(forecast({ ...used(50, 5), resetsAt: null }, now), null)
  assert.equal(forecast(used(50, 5), START + 5 * HOUR), null)
  assert.equal(forecast(used(0, 5), now), null)
  assert.equal(forecast(used(100, 5), now), null)
})

test('finds the start of a window, also of a month', () => {
  const at = Date.UTC(2027, 0, 15, 3)
  assert.deepEqual(period(at, 300), { startsAt: at - 5 * HOUR, resetsAt: at })
  assert.deepEqual(period(at, 'month'), { startsAt: Date.UTC(2026, 11, 15, 3), resetsAt: at })
  assert.equal(period(Date.UTC(2027, 2, 31), 'month').startsAt, Date.UTC(2027, 1, 28))
  assert.equal(period(Date.UTC(2027, 2, 1), 'month').startsAt, Date.UTC(2027, 1, 1))
  assert.deepEqual(period(at, null), { startsAt: null, resetsAt: at })
  assert.deepEqual(period(null, 300), { startsAt: null, resetsAt: null })
})

test('writes a moment and a length of time without false precision', () => {
  const zone = 'Asia/Tokyo'
  const now = Date.UTC(2026, 11, 30, 11, 0) // 20:00 in Tokyo
  const later = Date.UTC(2026, 11, 30, 13, 43)
  assert.equal(clock(later, now, 'ja', zone), '22:40')
  assert.match(clock(later, now, 'en-US', zone), /^10:40\sPM$/)
  const other = Date.UTC(2027, 0, 2, 6, 20)
  assert.match(clock(other, now, 'ja', zone), /1\/2.*土.*15時/)
  assert.match(clock(other, now, 'en-US', zone), /Sat.*Jan 2.*3\sPM/)

  const both = (ms: number) => [tr('ja', roughly(ms)), tr('en', roughly(ms))]
  assert.deepEqual(both(0), ['約5分', '~5 min'])
  assert.deepEqual(both(43 * 60_000), ['約45分', '~45 min'])
  assert.deepEqual(both(58 * 60_000), ['約1時間', '~1 h'])
  assert.deepEqual(both(2.6 * HOUR), ['約2.5時間', '~2.5 h'])
  assert.deepEqual(both(20.4 * HOUR), ['約20時間', '~20 h'])
  assert.deepEqual(both(3 * DAY), ['約3日', '~3 days'])
})
