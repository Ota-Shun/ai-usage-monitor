/// <reference types="node" />
// Services whose CLI has no command that reports its limits. They are asked at the service's own
// address, in one of two ways, and never without the person's say-so:
//
//   login : the sign-in the service's own app keeps on this computer. Off until switched on.
//           Read only: it is never refreshed, changed or stored by this plugin.
//             Cursor     : https://cursor.com/api/usage-summary
//             Kimi       : https://api.kimi.com/coding/v1/usages
//             Gemini CLI : https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota
//   key   : an API key typed into the panel, kept in Orca's encrypted store.
//             OpenCode Go: https://opencode.ai/zen/go/v1/usage
//             Mistral    : https://api.mistral.ai/v1/billing/budget
//             Z.ai       : https://api.z.ai/api/monitor/usage/quota/limit
//             MiniMax    : https://platform.minimax.io/v1/api/openplatform/coding_plan/remains
//             DeepSeek   : https://api.deepseek.com/user/balance
//
// Neither ever goes into a message, a log or the stored snapshot.
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { UsageError } from './cli'
import { msg, type Msg } from './i18n'
import { PROVIDERS, type ProviderId, type Reading, type UsageWindow } from './protocol'
import {
  capital,
  durationLabel,
  listOf,
  noLimits,
  numberOf,
  objectOf,
  percent,
  period,
  signedOut,
  timeOf,
  unreadable,
  type Json,
  type Length
} from './reading'

const TIMEOUT_MS = 15_000
/** Far more than any of these answers needs. */
const MAX_ANSWER_BYTES = 256 * 1024

/** Which of a service's two sites an account belongs to. */
export type Region = 'global' | 'cn'

const expired = (id: ProviderId) =>
  new UsageError('signedOut', msg('error.expired', { signIn: PROVIDERS[id].signIn }))
const keyRefused = () => new UsageError('error', msg('error.keyRefused'))
/** Its own text is left out: it may quote the key. */
const codeError = (host: string, code: unknown) =>
  new UsageError('error', msg('error.http', { host, status: numberOf(code) ?? '-' }))

const window = (
  id: string,
  label: Msg,
  used: number,
  resetsAt: number | null,
  length: Length,
  group?: string
): UsageWindow => ({
  id,
  label,
  usedPercent: percent(used),
  ...period(resetsAt, length),
  ...(group ? { group } : {})
})
/** Lengths of windows, in minutes. */
const FIVE_HOURS = 300
const WEEK = 10_080

// ---------------------------------------------------------------- parsers (pure, unit-tested)

/** Reads Kimi's `/coding/v1/usages`. */
export function parseKimiUsage(json: unknown): Reading {
  const r = objectOf(json)
  const windows: UsageWindow[] = []
  const add = (id: string, label: Msg, length: Length, d: Json) => {
    const limit = numberOf(d.limit)
    const left = numberOf(d.remaining)
    const used = numberOf(d.used) ?? (limit !== null && left !== null ? limit - left : null)
    if (limit === null || limit <= 0 || used === null) return
    windows.push(window(id, label, (used / limit) * 100, timeOf(d.resetTime ?? d.resetAt), length))
  }
  for (const [i, limit] of listOf(r.limits).entries()) {
    const { duration, timeUnit } = objectOf(limit.window)
    const unit = String(timeUnit ?? '').toUpperCase()
    const n = numberOf(duration)
    const scale = unit.includes('DAY') ? 1440 : unit.includes('HOUR') ? 60 : unit.includes('SECOND') ? 1 / 60 : 1
    const mins = n === null ? FIVE_HOURS : Math.round(n * scale)
    add(`limit-${i}`, durationLabel(mins), mins, objectOf(limit.detail))
  }
  const ratios = objectOf(r.usages)
  // Kimi still sends the weekly `usage` for plans that no longer have a weekly limit; `usages` then
  // names the limits that count, without `limit_7d`.
  const noWeek = !ratios.limit_7d && (ratios.limit_5h !== undefined || ratios.limit_month_total !== undefined)
  if (!noWeek) add('weekly', msg('window.weekly'), WEEK, objectOf(r.usage))
  const month = objectOf(ratios.limit_month_total)
  const ratio = numberOf(month.used_ratio)
  if (ratio !== null) {
    windows.push(window('monthly', msg('window.monthly'), ratio * 100, timeOf(month.reset_time), 'month'))
  }
  if (windows.length === 0) throw noLimits()
  return { windows, notes: [] }
}

/** A Gemini model without the ending of one version, such as "-preview", "-001" or "_vertex". */
const geminiModel = (id: string) => id.replace(/(?:_vertex|-latest|-preview(?:-[\d-]+)?|-\d{3,})+$/, '')

/** Reads the answer of Gemini CLI's `retrieveUserQuota`: one bucket for each model. */
export function parseGeminiQuota(json: unknown): Reading {
  const windows: UsageWindow[] = []
  for (const b of listOf(Array.isArray(json) ? json : objectOf(json).buckets)) {
    if (typeof b.remainingFraction !== 'number' || typeof b.modelId !== 'string' || !b.modelId) continue
    // The answer does not say how long the window is.
    const w = window(b.modelId, b.modelId, (1 - b.remainingFraction) * 100, timeOf(b.resetTime), null)
    // Versions of one model share a bucket and differ only in name: the shortest one stands for all.
    const twin = windows.findIndex(
      (o) => geminiModel(o.id) === geminiModel(w.id) && o.usedPercent === w.usedPercent && o.resetsAt === w.resetsAt
    )
    if (twin < 0) windows.push(w)
    else if (w.id.length < windows[twin].id.length) windows[twin] = w
  }
  if (windows.length === 0) throw noLimits()
  return { windows, notes: [] }
}

/** Reads OpenCode Go's `/zen/go/v1/usage`. */
export function parseOpencodeUsage(json: unknown): Reading {
  const usage = objectOf(objectOf(json).usage)
  const windows: UsageWindow[] = []
  for (const [id, label, length] of [
    ['rolling', msg('window.hours', { n: 5 }), FIVE_HOURS],
    ['weekly', msg('window.weekly'), WEEK],
    ['monthly', msg('window.monthly'), 'month']
  ] as const) {
    const w = objectOf(usage[id])
    if (typeof w.percent === 'number') windows.push(window(id, label, w.percent, timeOf(w.resetsAt), length))
  }
  if (windows.length === 0) throw noLimits()
  return { windows, notes: [] }
}

/** Reads Mistral's `/v1/billing/budget`. */
export function parseMistralBudget(json: unknown): Reading {
  const b = objectOf(objectOf(json).vibe_budget)
  if (typeof b.usage_percentage !== 'number' || !(Number(b.initial_budget) > 0)) throw noLimits()
  return { windows: [window('monthly', msg('window.monthly'), b.usage_percentage, timeOf(b.reset_at), 'month')], notes: [] }
}

/** Reads Z.ai's `/api/monitor/usage/quota/limit`. */
export function parseZaiQuota(json: unknown): Reading {
  const r = objectOf(json)
  const data = objectOf(r.data)
  // A failure can come with HTTP 200 and its reason as a code.
  if (r.success !== true) throw r.code === 401 ? keyRefused() : codeError('Z.ai', r.code)
  const minutesPer: Record<number, number> = { 1: 1440, 3: 60, 5: 1, 6: 10080 }
  const windows: UsageWindow[] = []
  for (const [i, l] of listOf(data.limits).entries()) {
    const total = numberOf(l.usage)
    const used = numberOf(l.currentValue) ?? (total !== null ? total - (numberOf(l.remaining) ?? NaN) : NaN)
    const share = total !== null && total > 0 && Number.isFinite(used) ? (used / total) * 100 : numberOf(l.percentage)
    if (share === null) continue
    // The monthly allowance for tools is written as "one minute".
    const tools = l.type === 'TIME_LIMIT'
    const mins = (numberOf(l.number) ?? 0) * (minutesPer[Number(l.unit)] ?? 0)
    const resetsAt = numberOf(l.nextResetTime)
    windows.push(
      window(
        `${l.type}-${i}`,
        tools ? msg('window.tools') : durationLabel(mins),
        share,
        resetsAt && resetsAt > 0 ? resetsAt : null,
        tools ? 'month' : mins
      )
    )
  }
  if (windows.length === 0) throw noLimits()
  return { plan: typeof data.level === 'string' && data.level ? capital(data.level) : undefined, windows, notes: [] }
}

/** Reads MiniMax's `/coding_plan/remains`. */
export function parseMinimaxRemains(json: unknown, now: number = Date.now()): Reading {
  const r = objectOf(json)
  const code = objectOf(r.base_resp).status_code
  if (code === 1004 || code === 1016) throw keyRefused()
  if (code !== undefined && code !== 0) throw codeError('MiniMax', code)
  const share = (v: unknown) => numberOf(typeof v === 'string' ? v.trim().replace(/%$/, '') : v)
  const moment = (v: unknown) => {
    const at = numberOf(v)
    return at !== null && at > 0 ? at : null
  }
  const used = (item: Json, slot: string): number | null => {
    const left = share(item[`current_${slot}_remaining_percent`])
    if (left !== null && left >= 0) return 100 - left
    // -1 stands for "not reported". An unlimited window has a total of 0, and counts against 100.
    const spent = share(item[`current_${slot}_used_percent`])
    const total = share(item[`current_${slot}_total_percent`]) ?? 100
    return spent === null || spent < 0 || total < 0 ? null : (spent / (total || 100)) * 100
  }
  const windows: UsageWindow[] = []
  const items = listOf(r.model_remains)
  for (const item of items) {
    const model = String(item.model_name ?? '')
    const group = items.length > 1 ? model : undefined
    const session = used(item, 'interval')
    if (session !== null) {
      windows.push(window(`${model}-5h`, msg('window.hours', { n: 5 }), session, moment(item.end_time), FIVE_HOURS, group))
    }
    const week = used(item, 'weekly')
    const left = numberOf(item.weekly_remains_time)
    const end = moment(item.weekly_end_time) ?? (left !== null && left >= 0 ? now + left : null)
    if (week !== null) windows.push(window(`${model}-weekly`, msg('window.weekly'), week, end, WEEK, group))
  }
  if (windows.length === 0) throw noLimits()
  return { windows, notes: [] }
}

/** Reads DeepSeek's `/user/balance`. It sells credit, so there is money left and no percentage. */
export function parseDeepseekBalance(json: unknown): Reading {
  const notes: Msg[] = []
  for (const b of listOf(objectOf(json).balance_infos)) {
    const left = numberOf(b.total_balance)
    if (left !== null) notes.push(msg('note.balance', { left: left.toFixed(2), currency: String(b.currency ?? '') }))
  }
  if (notes.length === 0) throw noLimits()
  return { windows: [], notes }
}

/** Seconds, milliseconds or a date, as Cursor's answers mix them. */
const cursorTime = (v: unknown): number | null => {
  const n = numberOf(v)
  return n === null ? timeOf(v) : n > 1e12 ? n : n * 1000
}

function cursorPool(pool: Json, resetsAt: number | null): UsageWindow[] {
  if (pool.enabled === false) return []
  const limit = numberOf(pool.limit)
  const spent = numberOf(pool.used)
  // `used` of `limit` can say 100% while the plan's bonus usage still has room.
  const total = numberOf(pool.totalPercentUsed) ?? (limit && spent !== null ? (spent / limit) * 100 : null)
  return [
    ['total', 'window.plan', total],
    ['auto', 'window.cursorAuto', numberOf(pool.autoPercentUsed)],
    ['api', 'window.cursorApi', numberOf(pool.apiPercentUsed)]
  ].flatMap(([id, label, used]) =>
    typeof used === 'number' ? [window(String(id), msg(label as 'window.plan'), used, resetsAt, 'month')] : []
  )
}

/** Reads Cursor's `/api/usage-summary`. */
export function parseCursorSummary(json: unknown): Reading & { unlimited: boolean } {
  const r = objectOf(json)
  const own = objectOf(r.individualUsage)
  const resetsAt = cursorTime(r.billingCycleEnd)
  const [plan, overall, extra] = [objectOf(own.plan), objectOf(own.overall), objectOf(own.onDemand)]
  // Members of a team with its own limit have `overall` instead of `plan`.
  const useOverall = !own.plan || (plan.enabled === false && overall.enabled === true)
  const windows = cursorPool(useOverall ? overall : plan, resetsAt)
  const [spent, limit] = [numberOf(extra.used), numberOf(extra.limit)]
  if (extra.enabled === true && spent !== null && limit) {
    windows.push(window('onDemand', msg('window.cursorOnDemand'), (spent / limit) * 100, resetsAt, 'month'))
  }
  const name = typeof r.membershipType === 'string' ? r.membershipType.replace(/_/g, ' ').trim() : ''
  return { plan: name ? capital(name) : undefined, windows, notes: [], unlimited: r.isUnlimited === true }
}

/** Reads Cursor's `/api/dashboard/get-current-period-usage`, which newer plans keep current. */
export function parseCursorPeriod(json: unknown): UsageWindow[] {
  const r = objectOf(json)
  return cursorPool(objectOf(r.planUsage), cursorTime(r.billingCycleEnd))
}

/** Reads Cursor's `/api/usage`, for old plans that count requests. */
export function parseCursorRequests(json: unknown): UsageWindow[] {
  const r = objectOf(json)
  const counted = Object.entries(r).flatMap(([model, v]) => {
    const [used, limit] = [numberOf(objectOf(v).numRequests), numberOf(objectOf(v).maxRequestUsage)]
    return used !== null && limit !== null && limit > 0 ? [{ model, used, limit }] : []
  })
  const main = counted.find((c) => c.model === 'gpt-4') ?? counted.sort((a, b) => b.limit - a.limit)[0]
  if (!main) return []
  const start = cursorTime(r.startOfMonth)
  let resetsAt: number | null = null
  if (start !== null) {
    const d = new Date(start)
    const day = d.getUTCDate()
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth() + 1)
    // The 31st becomes the last day of a shorter month.
    d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()))
    resetsAt = d.getTime()
  }
  return [window('requests', msg('window.premium'), (main.used / main.limit) * 100, resetsAt, 'month')]
}

/** What a Cursor sign-in token says about itself; null when it is not one. */
export function readCursorToken(token: string): { subject: string; expiresAt: number | null } | null {
  // It goes into a cookie, where any other character could start another one.
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return null
  try {
    const claims = objectOf(JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')))
    if (typeof claims.sub !== 'string' || !claims.sub) return null
    return { subject: claims.sub, expiresAt: typeof claims.exp === 'number' ? claims.exp * 1000 : null }
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- asking the services

type Answer = { status: number; json: unknown }

/** Sends one request. What went wrong is told by status only: a server's text may quote the key. */
async function request(url: string, headers: Record<string, string>, body?: object): Promise<Answer> {
  let status: number
  let text: string
  try {
    const res = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body && JSON.stringify(body),
      // Following a redirect could carry the sign-in to another address.
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
    status = res.status
    const parts: Uint8Array[] = []
    let size = 0
    for (const reader = res.body?.getReader(); reader; ) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > MAX_ANSWER_BYTES) {
        await reader.cancel()
        return { status, json: undefined }
      }
      parts.push(value)
    }
    text = Buffer.concat(parts).toString('utf8')
  } catch {
    throw new UsageError('error', msg('error.network', { host: new URL(url).host }))
  }
  try {
    return { status, json: JSON.parse(text) }
  } catch {
    return { status, json: undefined }
  }
}

/** The answer's JSON, or the error its status stands for. */
function good(url: string, a: Answer, refused: () => UsageError): unknown {
  const { host } = new URL(url)
  if (a.status === 401 || a.status === 403) throw refused()
  if (a.status === 429) throw new UsageError('error', msg('error.busy', { host }))
  if (a.status < 200 || a.status > 299) throw new UsageError('error', msg('error.http', { host, status: a.status }))
  if (a.json === undefined) throw unreadable(host, '')
  return a.json
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` })

async function askWithKey(url: string, headers: Record<string, string>): Promise<unknown> {
  return good(url, await request(url, headers), keyRefused)
}

async function fetchOpencode(key: string): Promise<Reading> {
  const url = 'https://opencode.ai/zen/go/v1/usage'
  const a = await request(url, bearer(key))
  // The key is fine, but the account has no Go plan.
  if (objectOf(objectOf(a.json).error).type === 'EntitlementError') throw noLimits()
  return parseOpencodeUsage(good(url, a, keyRefused))
}

async function fetchMistral(key: string): Promise<Reading> {
  const url = 'https://api.mistral.ai/v1/billing/budget'
  const a = await request(url, bearer(key))
  if (a.status === 404) throw noLimits()
  if (a.status === 403) throw new UsageError('error', msg('error.noPermission'))
  return parseMistralBudget(good(url, a, keyRefused))
}

/** A JSON file of another program, or null when it is not there. */
async function readJson(file: string): Promise<Json | null> {
  try {
    return objectOf(JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, '')))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    // The reason may quote the file, so only its name is told.
    throw new UsageError('error', msg('error.loginFile', { file: path.basename(file) }))
  }
}

async function fetchKimi(): Promise<Reading> {
  const login = await readJson(path.join(os.homedir(), '.kimi-code', 'credentials', 'kimi-code.json'))
  if (!login || typeof login.access_token !== 'string' || !login.access_token) throw signedOut('kimi')
  if ((numberOf(login.expires_at) ?? 0) * 1000 <= Date.now()) throw expired('kimi')
  const url = 'https://api.kimi.com/coding/v1/usages'
  return parseKimiUsage(good(url, await request(url, bearer(login.access_token)), () => expired('kimi')))
}

async function fetchGeminiCli(): Promise<Reading> {
  const login = await readJson(path.join(os.homedir(), '.gemini', 'oauth_creds.json'))
  if (!login || typeof login.access_token !== 'string' || !login.access_token) throw signedOut('geminiCli')
  if ((numberOf(login.expiry_date) ?? 0) <= Date.now()) throw expired('geminiCli')
  const headers = bearer(login.access_token)
  const ask = async (method: string, body: object) => {
    const url = `https://cloudcode-pa.googleapis.com/v1internal:${method}`
    return good(url, await request(url, headers, body), () => expired('geminiCli'))
  }
  const account = objectOf(await ask('loadCodeAssist', { metadata: { ideType: 'GEMINI_CLI', pluginType: 'GEMINI' } }))
  if (typeof account.cloudaicompanionProject !== 'string') throw noLimits()
  return parseGeminiQuota(await ask('retrieveUserQuota', { project: account.cloudaicompanionProject }))
}

/** Cursor's folder for settings; its command-line tool writes `cursor` in lower case on Linux. */
function cursorDir(app: boolean): string {
  const home = os.homedir()
  if (process.platform === 'win32') return path.join(process.env.APPDATA ?? path.join(home, 'AppData', 'Roaming'), 'Cursor')
  if (process.platform === 'darwin') {
    return app ? path.join(home, 'Library', 'Application Support', 'Cursor') : path.join(home, '.cursor')
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), app ? 'Cursor' : 'cursor')
}

/** The token the Cursor app keeps in its own database. */
export async function readCursorDatabase(file: string): Promise<string | null> {
  try {
    await fs.access(file)
  } catch {
    return null
  }
  try {
    const { DatabaseSync } = await import('node:sqlite')
    // Cursor may be writing to it just now: wait a moment for that.
    const db = new DatabaseSync(file, { readOnly: true, timeout: 1000 })
    try {
      const row = db.prepare('SELECT value FROM ItemTable WHERE key = ?').get('cursorAuth/accessToken')
      const value = row?.value
      return typeof value === 'string' ? value : value instanceof Uint8Array ? Buffer.from(value).toString('utf8') : null
    } finally {
      db.close()
    }
  } catch {
    throw new UsageError('error', msg('error.loginFile', { file: path.basename(file) }))
  }
}

/** Asks Cursor with one sign-in; exported for tests. */
export async function askCursor(token: string, subject: string): Promise<Reading> {
  const site = 'https://cursor.com'
  const headers = {
    Cookie: `WorkosCursorSessionToken=${encodeURIComponent(subject)}%3A%3A${token}`,
    Origin: site,
    Referer: `${site}/dashboard`
  }
  const ask = async (route: string, body?: object) => {
    const a = await request(site + route, headers, body)
    // Without a valid sign-in it sends the browser to the sign-in page.
    if (a.status >= 300 && a.status < 400) throw expired('cursor')
    return good(site, a, () => expired('cursor'))
  }
  const { unlimited, ...summary } = parseCursorSummary(await ask('/api/usage-summary'))
  if (unlimited) throw noLimits()
  const extra = summary.windows.filter((w) => w.id === 'onDemand')
  const own = summary.windows.filter((w) => w.id !== 'onDemand')
  // For newer plans the summary can stay at 0%, or leave the plan out: the other two then know more.
  if (own.every((w) => w.usedPercent === 0)) {
    const period = await ask('/api/dashboard/get-current-period-usage', {}).then(parseCursorPeriod, () => [])
    if (period.length > 0) return { ...summary, windows: [...period, ...extra] }
  }
  if (summary.windows.length > 0) return summary
  const windows = parseCursorRequests(await ask(`/api/usage?user=${encodeURIComponent(subject)}`))
  if (windows.length === 0) throw noLimits()
  return { ...summary, windows }
}

async function fetchCursor(): Promise<Reading> {
  let reason = signedOut('cursor')
  const cli = async () => (await readJson(path.join(cursorDir(false), 'auth.json')))?.accessToken
  const app = () => readCursorDatabase(path.join(cursorDir(true), 'User', 'globalStorage', 'state.vscdb'))
  // The app's sign-in is the one kept current when both are there.
  for (const read of [app, cli]) {
    try {
      const token = await read()
      const about = typeof token === 'string' ? readCursorToken(token) : null
      if (typeof token !== 'string' || !about) continue
      if (about.expiresAt !== null && about.expiresAt <= Date.now()) throw expired('cursor')
      return await askCursor(token, about.subject)
    } catch (e) {
      // Without a limit to show, the other sign-in would only repeat it; otherwise that one may work.
      if (!(e instanceof UsageError) || e.state === 'unavailable') throw e
      reason = e
    }
  }
  throw reason
}

/** Reads a service that has no command of its own for this. `key` answers the key the person entered. */
export async function readFromWeb(id: ProviderId, key: () => Promise<string | null>, region: Region): Promise<Reading> {
  if (id === 'cursor') return fetchCursor()
  if (id === 'kimi') return fetchKimi()
  if (id === 'geminiCli') return fetchGeminiCli()
  const secret = await key()
  if (!secret) throw new UsageError('needsKey', msg('error.needsKey'))
  switch (id) {
    case 'opencode':
      return fetchOpencode(secret)
    case 'mistral':
      return fetchMistral(secret)
    case 'zai': {
      const site = region === 'cn' ? 'https://open.bigmodel.cn' : 'https://api.z.ai'
      return parseZaiQuota(await askWithKey(`${site}/api/monitor/usage/quota/limit`, { Authorization: secret }))
    }
    case 'minimax': {
      const site = region === 'cn' ? 'https://www.minimaxi.com' : 'https://platform.minimax.io'
      return parseMinimaxRemains(await askWithKey(`${site}/v1/api/openplatform/coding_plan/remains`, bearer(secret)))
    }
    case 'deepseek':
      return parseDeepseekBalance(await askWithKey('https://api.deepseek.com/user/balance', bearer(secret)))
  }
  throw noLimits()
}
