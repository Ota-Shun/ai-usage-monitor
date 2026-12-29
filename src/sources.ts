/// <reference types="node" />
// How each service's usage is read. Every source here asks the service's own CLI, which uses its own
// sign-in, so no token passes through this plugin. The services without such a command are in web.ts.
//
//   Claude  : `claude -p /usage --output-format json`  (a local command: no model turn, $0)
//   ChatGPT : `codex app-server` JSON-RPC `account/rateLimits/read`
//   Gemini  : `agy usage --json`                        (Antigravity CLI)
//   Copilot : `gh api copilot_internal/user`, or the Copilot CLI's server, `account.getQuota`
//   Grok    : `grok usage --json`
//   Amp     : `amp usage`
//   Muse    : `muse usage --json`
import { findCli, nameOf, run, start, startError, stop, UsageError, type Cli, type RunResult } from './cli'
import { msg, type Msg } from './i18n'
import type { ProviderId, Reading, UsageWindow } from './protocol'
import {
  capital,
  durationLabel,
  noLimits,
  numberOf,
  objectOf,
  percent,
  period,
  quoted,
  signedOut,
  timeOf,
  unreadable
} from './reading'
import { readFromWeb, type Region } from './web'

const TIMEOUT_MS = 60_000
/** Lengths of windows, in minutes. */
const FIVE_HOURS = 300
const WEEK = 10_080

/** What CLIs say when nobody is signed in. */
const SIGNED_OUT = /not (?:logged|signed) in|log ?in to|sign in|auth login|authentication required|unauthori[sz]ed|invalid or missing api key|HTTP 401/i

// ---------------------------------------------------------------- parsers (pure, unit-tested)

/** Offset of `timeZone` from UTC at `epochMs`, in ms. */
function zoneOffset(epochMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric'
  }).formatToParts(new Date(epochMs))
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  return asUtc - Math.floor(epochMs / 1000) * 1000
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/**
 * Parses Claude Code's reset text, such as "Dec 11, 6:49pm (Asia/Tokyo)" or "6:49pm (Asia/Tokyo)".
 * A date in another year comes with that year: "Jan 5, 2027, 5am (Asia/Tokyo)". Returns null when it
 * cannot.
 */
export function parseClaudeReset(text: string, now: number = Date.now()): number | null {
  const m =
    /^(?:([A-Za-z]{3})[a-z]*\s+(\d{1,2})(?:,?\s+(\d{4}))?,?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:\(([^)]+)\))?$/i.exec(
      text.trim()
    )
  if (!m) return null
  const [, mon, day, yyyy, hh, mm, ampm, tzRaw] = m
  const timeZone = tzRaw ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  try {
    new Intl.DateTimeFormat('en-US', { timeZone })
  } catch {
    return null
  }
  let hour = Number(hh) % 12
  if (!ampm) hour = Number(hh)
  else if (ampm.toLowerCase() === 'pm') hour += 12
  const minute = mm ? Number(mm) : 0

  // Today's date in that zone, used when the text has no date.
  const local = new Date(now + zoneOffset(now, timeZone))
  let year = yyyy ? Number(yyyy) : local.getUTCFullYear()
  const month = mon ? MONTHS.indexOf(mon.toLowerCase()) : local.getUTCMonth()
  const date = day ? Number(day) : local.getUTCDate()
  if (month < 0) return null

  const toEpoch = (y: number, d = date) => {
    const wall = Date.UTC(y, month, d, hour, minute)
    // The offset of the moment itself: around a change of summer time the first guess is an hour off.
    return wall - zoneOffset(wall - zoneOffset(wall, timeZone), timeZone)
  }
  let at = toEpoch(year)
  if (!mon && at < now - 60_000) at = toEpoch(year, date + 1) // time only, already passed today → tomorrow
  if (mon && !yyyy && at < now - 2 * 24 * 3600_000) at = toEpoch(++year) // "Jan 2" seen in late December
  return at
}

function claudeLabel(raw: string): Msg {
  if (/^current session$/i.test(raw)) return msg('window.session')
  const week = /^current week\s*\((.+)\)$/i.exec(raw)
  if (week) return /^all models$/i.test(week[1]) ? msg('window.weeklyAll') : msg('window.weeklyModel', { model: week[1] })
  if (/^current week$/i.test(raw)) return msg('window.weekly')
  return raw
}

/** Reads `claude -p /usage --output-format json`. */
export function parseClaudeUsage(json: unknown, now: number = Date.now()): Reading {
  const r = json as { result?: unknown; local_command?: unknown; is_error?: unknown }
  if (!r || typeof r.result !== 'string') throw unreadable('claude', JSON.stringify(json) ?? '')
  if (SIGNED_OUT.test(r.result) && r.is_error === true) throw signedOut('claude')
  if (r.local_command !== 'usage' || r.is_error === true) throw unreadable('claude', r.result)
  const windows: UsageWindow[] = []
  const notes: Msg[] = []
  let plan: Msg | undefined
  for (const line of r.result.split(/\r?\n/)) {
    // "Current session: 20% used · 4h 46m of 5h · resets Dec 22, 6:20pm (Asia/Tokyo)": what stands
    // between the use and the reset has changed between Claude Code versions.
    const m = /^\s*(Current[^:]*):\s*(\d+(?:\.\d+)?)%\s*used\b(.*)$/i.exec(line)
    if (m) {
      const resetText = /\bresets\s+(.+?)\s*$/i.exec(m[3])?.[1]
      windows.push({
        id: m[1].toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        label: claudeLabel(m[1].trim()),
        usedPercent: percent(Number(m[2])),
        ...period(
          resetText ? parseClaudeReset(resetText, now) : null,
          /^current session/i.test(m[1]) ? FIVE_HOURS : /^current week/i.test(m[1]) ? WEEK : null
        ),
        ...(resetText ? { resetText } : {})
      })
      continue
    }
    if (/^\s*What's contributing/i.test(line)) break
    if (/subscription/i.test(line)) plan = msg('plan.subscription')
    else if (/api (key|usage)|pay.as.you.go/i.test(line)) notes.push(line.trim())
  }
  if (windows.length === 0) {
    // Without a subscription sign-in, /usage prints only the cost of this very session.
    if (!plan) throw signedOut('claude')
    throw unreadable('claude', r.result)
  }
  return { plan, windows, notes }
}

type CodexWindow = { usedPercent?: number; windowDurationMins?: number | null; resetsAt?: number | null } | null
type CodexLimit = {
  limitId?: string
  limitName?: string | null
  primary?: CodexWindow
  secondary?: CodexWindow
  planType?: string | null
  rateLimitReachedType?: string | null
}

/** Reads the `account/rateLimits/read` result of `codex app-server`. */
export function parseCodexRateLimits(result: unknown): Reading {
  const r = result as {
    rateLimits?: CodexLimit
    rateLimitsByLimitId?: Record<string, CodexLimit>
    rateLimitResetCredits?: { availableCount?: number } | null
  }
  const limits: CodexLimit[] = r?.rateLimitsByLimitId
    ? Object.values(r.rateLimitsByLimitId)
    : r?.rateLimits
      ? [r.rateLimits]
      : []
  if (limits.length === 0) throw noLimits()
  const windows: UsageWindow[] = []
  const notes: Msg[] = []
  const many = limits.length > 1
  for (const limit of limits) {
    const group = many ? (limit.limitName ?? limit.limitId ?? undefined) : undefined
    for (const slot of ['primary', 'secondary'] as const) {
      const w = limit[slot]
      if (!w || typeof w.usedPercent !== 'number') continue
      windows.push({
        id: `${limit.limitId ?? 'codex'}-${slot}`,
        label: durationLabel(w.windowDurationMins, slot),
        usedPercent: percent(w.usedPercent),
        ...period(typeof w.resetsAt === 'number' ? w.resetsAt * 1000 : null, w.windowDurationMins),
        ...(group ? { group } : {})
      })
    }
    if (limit.rateLimitReachedType) notes.push(msg('note.limitReached', { what: limit.rateLimitReachedType }))
  }
  const resets = r.rateLimitResetCredits?.availableCount
  if (typeof resets === 'number' && resets > 0) notes.push(msg('note.resetCredits', { n: resets }))
  const plan = limits[0].planType
  return { plan: plan ? capital(plan) : undefined, windows, notes }
}

type AgyBucket = { id?: string; name?: string; window?: string; remaining_fraction?: number; reset_time?: string }
type AgyGroup = { name?: string; buckets?: AgyBucket[] }

/** Reads `agy usage --json`. */
export function parseAgyUsage(json: unknown): Reading {
  const r = json as { status?: string; response?: string; command?: { data?: { groups?: AgyGroup[] } } }
  const groups = r?.command?.data?.groups
  if (!Array.isArray(groups) || groups.length === 0) {
    const said = String(r?.response ?? r?.status ?? '')
    throw SIGNED_OUT.test(said) ? signedOut('gemini') : unreadable('agy', said)
  }
  const windows: UsageWindow[] = []
  for (const g of groups) {
    for (const b of g.buckets ?? []) {
      if (typeof b.remaining_fraction !== 'number') continue
      windows.push({
        id: b.id ?? `${g.name}-${b.window}`,
        label:
          b.window === 'weekly'
            ? msg('window.weekly')
            : b.window === '5h'
              ? msg('window.hours', { n: 5 })
              : (b.name ?? b.window ?? msg('window.plan')),
        usedPercent: percent((1 - b.remaining_fraction) * 100),
        ...period(timeOf(b.reset_time), b.window === 'weekly' ? WEEK : b.window === '5h' ? FIVE_HOURS : null),
        group: g.name
      })
    }
  }
  return { windows, notes: [] }
}

type CopilotQuota = { left?: number; unlimited?: boolean; hasQuota?: boolean; resetsAt: number | null }

function copilotReading(quotas: Record<string, CopilotQuota>, plan?: string): Reading {
  const labels = { premium_interactions: 'window.premium', chat: 'window.chat', completions: 'window.completions' } as const
  const windows: UsageWindow[] = []
  for (const id of ['premium_interactions', 'chat', 'completions'] as const) {
    const q = quotas[id]
    if (!q || typeof q.left !== 'number' || q.unlimited || q.hasQuota === false) continue
    windows.push({ id, label: msg(labels[id]), usedPercent: percent(100 - q.left), ...period(q.resetsAt, 'month') })
  }
  if (windows.length === 0) throw noLimits()
  return { plan, windows, notes: [] }
}

/** Reads `gh api copilot_internal/user`, which GitHub's own editors use for the same display. */
export function parseCopilotUser(json: unknown): Reading {
  const r = json as {
    copilot_plan?: string
    access_type_sku?: string
    quota_reset_date_utc?: string
    quota_snapshots?: Record<string, { percent_remaining?: number; unlimited?: boolean; has_quota?: boolean } | undefined>
  }
  const resetsAt = timeOf(r?.quota_reset_date_utc)
  const quotas = Object.fromEntries(
    Object.entries(r?.quota_snapshots ?? {}).map(([id, q]) => [
      id,
      { left: q?.percent_remaining, unlimited: q?.unlimited, hasQuota: q?.has_quota, resetsAt }
    ])
  )
  const plan = /^free/.test(r?.access_type_sku ?? '') ? 'Free' : r?.copilot_plan && capital(r.copilot_plan.replace(/_/g, ' '))
  return copilotReading(quotas, plan || undefined)
}

/** Reads the `account.getQuota` result of the Copilot CLI's server. */
export function parseCopilotQuota(result: unknown): Reading {
  const r = result as {
    quotaSnapshots?: Record<
      string,
      { remainingPercentage?: number; isUnlimitedEntitlement?: boolean; hasQuota?: boolean; resetDate?: string } | undefined
    >
  }
  return copilotReading(
    Object.fromEntries(
      Object.entries(r?.quotaSnapshots ?? {}).map(([id, q]) => [
        id,
        {
          left: q?.remainingPercentage,
          unlimited: q?.isUnlimitedEntitlement,
          hasQuota: q?.hasQuota,
          resetsAt: timeOf(q?.resetDate)
        }
      ])
    )
  )
}

/** Reads `grok usage --json`. */
export function parseGrokUsage(json: unknown): Reading {
  const r = json as {
    status?: string
    plan?: string | null
    period?: string | null
    usedPercent?: number | null
    resetsAt?: string | null
    partialFailure?: unknown
  }
  if (r?.status === 'modelEndpoint') throw noLimits()
  if (r?.status !== 'ok' || typeof r.usedPercent !== 'number' || r.partialFailure) {
    throw unreadable('grok', JSON.stringify(json) ?? '')
  }
  const [label, length] =
    r.period === 'weekly'
      ? ([msg('window.weekly'), WEEK] as const)
      : r.period === 'monthly'
        ? ([msg('window.monthly'), 'month'] as const)
        : ([msg('window.plan'), null] as const)
  return {
    plan: r.plan ?? undefined,
    windows: [{ id: 'plan', label, usedPercent: percent(r.usedPercent), ...period(timeOf(r.resetsAt), length) }],
    notes: []
  }
}

const amount = (s: string) => Number(s.replace(/,/g, ''))

/** Reads the text of `amp usage`. The account name on its first line is left alone. */
export function parseAmpUsage(text: string, now: number = Date.now()): Reading {
  const plain = text.replace(/\u001b\[[0-9;]*m/g, '').replace(/\*\*/g, '')
  const windows: UsageWindow[] = []
  const notes: Msg[] = []
  let plan: string | undefined
  for (const line of plain.split(/\r?\n/)) {
    const free = /^\s*Amp Free:\s*(?:\$([\d.,]+)\s*\/\s*\$([\d.,]+)|([\d.]+)%)\s*remaining/i.exec(line)
    if (free) {
      const left = free[3] !== undefined ? Number(free[3]) : (amount(free[1]) / amount(free[2])) * 100
      if (Number.isFinite(left)) {
        windows.push({ id: 'free', label: msg('window.ampFree'), usedPercent: percent(100 - left), resetsAt: null })
      }
      continue
    }
    const tier = /^\s*Amp (.+?) Tier:/i.exec(line)
    if (tier) {
      plan = tier[1]
      const [, from, until] = /\bperiod (\S+) to (\d{4}-\d{2}-\d{2})\b/i.exec(line) ?? []
      const days = /\bin (\d+) days?\b/i.exec(line)?.[1]
      const resetsAt = timeOf(until) ?? (days ? now + Number(days) * 86_400_000 : null)
      for (const [id, label, m] of [
        ['agent', 'window.ampAgent', /agent usage \$([\d.,]+) of \$([\d.,]+) remaining/i.exec(line)],
        ['orb', 'window.ampOrb', /orb usage ([\d.,]+)h of ([\d.,]+)h/i.exec(line)]
      ] as const) {
        const left = m ? (amount(m[1]) / amount(m[2])) * 100 : NaN
        if (Number.isFinite(left)) {
          windows.push({ id, label: msg(label), usedPercent: percent(100 - left), startsAt: timeOf(from), resetsAt })
        }
      }
      continue
    }
    // Credits are bought, not refilled, so there is no percentage to show.
    const credits = /^\s*(Individual credits|Workspace [^:]+):\s*(\$[\d.,]+)\s*remaining/i.exec(line)
    if (credits) notes.push(msg('note.left', { what: credits[1], left: credits[2] }))
  }
  if (windows.length === 0 && notes.length === 0) {
    if (SIGNED_OUT.test(plain)) throw signedOut('amp')
    throw unreadable('amp', plain.replace(/^\s*Signed in as .*$/gim, ''))
  }
  return { plan, windows, notes }
}

/** Reads `muse usage --json`. */
export function parseMuseUsage(json: unknown): Reading {
  const r = objectOf(json)
  if (r.schemaVersion !== 1 || !('allowance' in r)) throw unreadable('muse', JSON.stringify(json) ?? '')
  const allowance = objectOf(r.allowance)
  const windows: UsageWindow[] = []
  for (const [id, key, label, length] of [
    ['5h', 'window', msg('window.hours', { n: 5 }), FIVE_HOURS],
    ['weekly', 'weekly', msg('window.weekly'), WEEK]
  ] as const) {
    const w = objectOf(allowance[key])
    if (typeof w.usedPercent === 'number') {
      windows.push({ id, label, usedPercent: percent(w.usedPercent), ...period(numberOf(w.resetsAtMs), length) })
    }
  }
  if (windows.length === 0) throw noLimits()
  return { plan: typeof allowance.tier === 'string' && allowance.tier ? capital(allowance.tier) : undefined, windows, notes: [] }
}

// ---------------------------------------------------------------- asking the CLIs

/** The last JSON object printed on stdout (CLIs may print a banner first), if there is one. */
function lastJson(out: string): unknown {
  const text = out.trim()
  for (const candidate of [text, ...text.split(/\r?\n/).reverse()]) {
    try {
      const value: unknown = JSON.parse(candidate)
      if (value && typeof value === 'object') return value
    } catch {
      // keep looking
    }
  }
  return undefined
}

/** The error for a CLI that printed no usable answer. */
function failed(id: ProviderId, bin: string, r: RunResult): UsageError {
  const said = quoted(r.err.trim() || r.out)
  if (SIGNED_OUT.test(said)) return signedOut(id)
  // "Command not found": a stand-in without the tool behind it, such as the `copilot` VS Code installs.
  if (r.code === 127) return new UsageError('missing', msg('error.missing', { cmd: nameOf(bin) }))
  return new UsageError('error', msg('error.exit', { cmd: nameOf(bin), code: r.code ?? '-', text: said }))
}

export async function fetchClaude(bin: string): Promise<Reading> {
  // /usage is a local command: it never reaches a model. --model haiku and --max-turns 1 only cap
  // the cost if a future Claude Code ever treated it as a prompt; parseClaudeUsage then refuses it.
  const args = ['-p', '/usage', '--output-format', 'json', '--model', 'haiku', '--max-turns', '1', '--no-session-persistence']
  const r = await run(bin, args, TIMEOUT_MS)
  const json = lastJson(r.out)
  if (json === undefined) throw failed('claude', bin, r)
  return parseClaudeUsage(json)
}

type RpcMessage = { id?: number; result?: unknown; error?: { message?: string } }
/** How messages are cut out of a stream: one per line, or behind `Content-Length` headers. */
type Framing = 'lines' | 'headers'

/** Asks a CLI that speaks JSON-RPC on stdin/stdout, step by step, and answers the last result. */
function rpc(
  id: ProviderId,
  bin: string,
  args: string[],
  framing: Framing,
  steps: { method: string; params?: object; before?: object }[]
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = start(bin, args, 'pipe')
    const cmd = nameOf(bin)
    let buffer = Buffer.alloc(0)
    let err = ''
    let step = 0
    let settled = false
    const finish = (done: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.stdin?.end()
      stop(bin, child)
      done()
    }
    const timer = setTimeout(
      () => finish(() => reject(new UsageError('error', msg('error.timeout', { cmd, n: TIMEOUT_MS / 1000 })))),
      TIMEOUT_MS
    )
    const write = (message: object) => {
      const body = JSON.stringify({ jsonrpc: '2.0', ...message })
      child.stdin?.write(framing === 'lines' ? `${body}\n` : `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
    }
    const ask = () => {
      const { before, method, params } = steps[step]
      if (before) write(before)
      write({ id: step + 1, method, ...(params ? { params } : {}) })
    }
    const take = (): string | undefined => {
      if (framing === 'lines') {
        const end = buffer.indexOf('\n')
        if (end < 0) return undefined
        const line = buffer.subarray(0, end).toString('utf8')
        buffer = buffer.subarray(end + 1)
        return line
      }
      const end = buffer.indexOf('\r\n\r\n')
      if (end < 0) return undefined
      const length = Number(/Content-Length:\s*(\d+)/i.exec(buffer.subarray(0, end).toString('latin1'))?.[1] ?? 0)
      if (buffer.length < end + 4 + length) return undefined
      const body = buffer.subarray(end + 4, end + 4 + length).toString('utf8')
      buffer = buffer.subarray(end + 4 + length)
      return body
    }
    child.on('error', (e) => finish(() => reject(startError(bin, e))))
    child.on('close', (code) => finish(() => reject(failed(id, bin, { code, out: '', err }))))
    // Writing to a CLI that has already gone; `close` reports why.
    child.stdin?.on('error', () => {})
    child.stderr?.on('data', (d: Buffer) => (err += d.toString('utf8')))
    child.stdout?.on('data', (d: Buffer) => {
      buffer = Buffer.concat([buffer, d])
      for (let text = take(); text !== undefined && !settled; text = take()) {
        const message = lastJson(text) as RpcMessage | undefined
        if (message?.id !== step + 1) continue
        if (message.error) {
          const said = quoted(message.error.message ?? '')
          return finish(() =>
            reject(SIGNED_OUT.test(said) ? signedOut(id) : new UsageError('error', msg('error.said', { cmd, text: said })))
          )
        }
        step++
        if (step === steps.length) return finish(() => resolve(message.result))
        ask()
      }
    })
    ask()
  })
}

export async function fetchCodex(bin: string): Promise<Reading> {
  const clientInfo = { name: 'orca-ai-usage-monitor', version: '0.4.0' }
  return parseCodexRateLimits(
    await rpc('codex', bin, ['app-server'], 'lines', [
      { method: 'initialize', params: { clientInfo } },
      { before: { method: 'initialized' }, method: 'account/rateLimits/read' }
    ])
  )
}

export async function fetchGemini(bin: string): Promise<Reading> {
  const r = await run(bin, ['usage', '--json'], TIMEOUT_MS)
  const json = lastJson(r.out)
  if (json === undefined) throw failed('gemini', bin, r)
  return parseAgyUsage(json)
}

async function fetchCopilotFromGh(gh: string): Promise<Reading> {
  const r = await run(gh, ['api', 'copilot_internal/user'], TIMEOUT_MS)
  // GitHub answers 403 or 404 for an account that has no Copilot.
  if (/HTTP 40[34]/.test(r.err)) throw noLimits()
  const json = r.code === 0 ? lastJson(r.out) : undefined
  if (json === undefined) throw failed('copilot', gh, r)
  return parseCopilotUser(json)
}

async function fetchCopilotFromCli(copilot: string): Promise<Reading> {
  const args = ['--headless', '--no-auto-update', '--log-level', 'error', '--stdio']
  return parseCopilotQuota(await rpc('copilot', copilot, args, 'headers', [{ method: 'account.getQuota', params: {} }]))
}

/** `gh` answers in a second; the Copilot CLI's server takes several, so it only stands in. */
export async function fetchCopilot(gh: string | null, copilot: () => string | null): Promise<Reading> {
  let reason = new UsageError('missing', msg('error.missing', { cmd: 'gh' }))
  if (gh) {
    try {
      return await fetchCopilotFromGh(gh)
    } catch (e) {
      if (!(e instanceof UsageError) || e.state === 'error') throw e
      reason = e
    }
  }
  const bin = copilot()
  if (!bin) throw reason
  try {
    return await fetchCopilotFromCli(bin)
  } catch (e) {
    // Nothing behind that command either: what `gh` said is the better reason.
    throw e instanceof UsageError && e.state === 'missing' ? reason : e
  }
}

const grokWithUsage = new Set<string>()

export async function fetchGrok(bin: string): Promise<Reading> {
  // An older Grok, or another tool named `grok`, would take "usage" for a prompt and spend the
  // person's quota on it. Its help says whether the command exists, without reaching a model.
  if (!grokWithUsage.has(bin)) {
    const help = await run(bin, ['usage', '--help'], TIMEOUT_MS)
    if (!/usage limit/i.test(help.out) || !/--json\b/.test(help.out)) {
      throw new UsageError('unavailable', msg('error.noUsageCommand', { cmd: 'grok' }))
    }
    grokWithUsage.add(bin)
  }
  const r = await run(bin, ['usage', '--json'], TIMEOUT_MS)
  const json = r.code === 0 ? lastJson(r.out) : undefined
  if (json !== undefined) return parseGrokUsage(json)
  if (/managed by your team/i.test(r.out + r.err)) throw noLimits()
  // What it says without a sign-in; it has no message of its own for that.
  if (/can't show your plan's usage here/i.test(r.err)) throw signedOut('grok')
  throw failed('grok', bin, r)
}

export async function fetchAmp(bin: string): Promise<Reading> {
  const r = await run(bin, ['usage'], TIMEOUT_MS)
  if (r.code !== 0) throw failed('amp', bin, r)
  return parseAmpUsage(r.out)
}

/** Whether `muse --help` lists the `usage` command. */
export function museHasUsage(help: string): boolean {
  const plain = help.replace(/\u001b\[[0-9;]*m/g, '')
  const commands = plain.split(/^Commands:\s*$/m)[1]?.split(/^\S/m)[0]
  return commands !== undefined && /^\s+usage(?:\s{2,}|\s*$)/m.test(commands)
}

const museWithUsage = new Set<string>()

export async function fetchMuse(bin: string): Promise<Reading> {
  // As with Grok: before 1.4.13, Muse takes "usage" for a prompt.
  if (!museWithUsage.has(bin)) {
    const help = await run(bin, ['--help'], TIMEOUT_MS)
    if (help.code !== 0) throw failed('muse', bin, help)
    if (!museHasUsage(help.out)) throw new UsageError('unavailable', msg('error.noUsageCommand', { cmd: 'muse' }))
    museWithUsage.add(bin)
  }
  const r = await run(bin, ['usage', '--json'], TIMEOUT_MS)
  const json = r.code === 0 ? lastJson(r.out) : undefined
  if (json === undefined) throw failed('muse', bin, r)
  return parseMuseUsage(json)
}

/** The person's own paths, by CLI; an empty one means "look for it". */
export type CliPaths = Partial<Record<Cli, string>>
/** What `readUsage` needs besides the CLIs, for the services that have none. */
export type WebOptions = { key: () => Promise<string | null>; region: Region }

/** Reads one service: from this computer's CLIs, or from its own server. */
export async function readUsage(id: ProviderId, paths: CliPaths, web: WebOptions): Promise<Reading> {
  const find = (cli: Cli): string => {
    const bin = findCli(cli, paths[cli])
    if (!bin) throw new UsageError('missing', msg('error.missing', { cmd: paths[cli] || cli }))
    return bin
  }
  switch (id) {
    case 'claude':
      return fetchClaude(find('claude'))
    case 'codex':
      return fetchCodex(find('codex'))
    case 'gemini':
      return fetchGemini(find('agy'))
    case 'copilot':
      return fetchCopilot(findCli('gh', paths.gh), () => findCli('copilot'))
    case 'grok':
      return fetchGrok(find('grok'))
    case 'amp':
      return fetchAmp(find('amp'))
    case 'muse':
      return fetchMuse(find('muse'))
    default:
      return readFromWeb(id, web.key, web.region)
  }
}
