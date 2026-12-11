/// <reference types="node" />
// How each provider's usage is read. Every source asks the provider's own CLI, which uses its
// own sign-in: this plugin never reads or sends any token itself.
//
//   Claude  : `claude -p /usage --output-format json`  (a local command: no model turn, $0)
//   ChatGPT : `codex app-server` JSON-RPC `account/rateLimits/read`
//   Gemini  : `agy usage --json`                        (Antigravity CLI)
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ProviderUsage, UsageWindow } from './protocol'

export type BinaryPaths = { claude?: string; codex?: string; agy?: string }

const TIMEOUT_MS = 60_000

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
 * Returns null when it cannot.
 */
export function parseClaudeReset(text: string, now: number = Date.now()): number | null {
  const m = /^(?:([A-Za-z]{3})[a-z]*\s+(\d{1,2}),?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:\(([^)]+)\))?$/i.exec(
    text.trim()
  )
  if (!m) return null
  const [, mon, day, hh, mm, ampm, tzRaw] = m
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
  let year = local.getUTCFullYear()
  let month = mon ? MONTHS.indexOf(mon.toLowerCase()) : local.getUTCMonth()
  const date = day ? Number(day) : local.getUTCDate()
  if (month < 0) return null

  const toEpoch = (y: number) => {
    const guess = Date.UTC(y, month, date, hour, minute)
    return guess - zoneOffset(guess, timeZone)
  }
  let at = toEpoch(year)
  if (!mon && at < now - 60_000) at += 24 * 3600_000 // time only, already passed today → tomorrow
  if (mon && at < now - 2 * 24 * 3600_000) at = toEpoch(++year) // "Jan 2" seen in late December
  return at
}

function claudeLabel(raw: string): string {
  if (/^current session$/i.test(raw)) return 'セッション (5時間枠)'
  const week = /^current week\s*\((.+)\)$/i.exec(raw)
  if (week) return /^all models$/i.test(week[1]) ? '週間 (全モデル)' : `週間 (${week[1]})`
  if (/^current week$/i.test(raw)) return '週間'
  return raw
}

/** Reads `claude -p /usage --output-format json`. */
export function parseClaudeUsage(json: unknown, now: number = Date.now()): Omit<ProviderUsage, 'fetchedAt'> {
  const base = { id: 'claude' as const, name: 'Claude', source: 'Claude Code' }
  const r = json as { result?: unknown; local_command?: unknown; is_error?: unknown }
  if (!r || typeof r.result !== 'string') throw new Error('Claude Code の出力を読めませんでした')
  if (r.local_command !== 'usage' || r.is_error === true) {
    throw new Error(`Claude Code が /usage を処理しませんでした: ${String(r.result).slice(0, 200)}`)
  }
  const windows: UsageWindow[] = []
  const notes: string[] = []
  let plan: string | undefined
  for (const line of r.result.split(/\r?\n/)) {
    const m = /^\s*(Current[^:]*):\s*(\d+(?:\.\d+)?)%\s*used(?:\s*[·•-]\s*resets\s+(.+))?\s*$/i.exec(line)
    if (m) {
      const resetText = m[3]?.trim()
      windows.push({
        id: m[1].toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        label: claudeLabel(m[1].trim()),
        usedPercent: Number(m[2]),
        resetsAt: resetText ? parseClaudeReset(resetText, now) : null,
        ...(resetText ? { resetText } : {})
      })
      continue
    }
    if (/subscription/i.test(line)) plan = 'サブスクリプション'
    else if (/api (key|usage)|pay.as.you.go/i.test(line)) notes.push(line.trim())
    if (/^\s*What's contributing/i.test(line)) break
  }
  if (windows.length === 0) throw new Error(`使用量の行が見つかりませんでした: ${r.result.slice(0, 200)}`)
  return { ...base, status: 'ok', plan, windows, notes }
}

type CodexWindow = { usedPercent?: number; windowDurationMins?: number | null; resetsAt?: number | null } | null
type CodexLimit = {
  limitId?: string
  limitName?: string | null
  primary?: CodexWindow
  secondary?: CodexWindow
  planType?: string | null
  rateLimitReachedType?: string | null
  credits?: { hasCredits?: boolean; unlimited?: boolean; balance?: string } | null
}

function durationLabel(mins: number | null | undefined, fallback: string): string {
  if (!mins) return fallback
  if (mins === 10080) return '週間'
  if (mins % 1440 === 0) return `${mins / 1440}日`
  if (mins % 60 === 0) return `${mins / 60}時間`
  return `${mins}分`
}

/** Reads the `account/rateLimits/read` result of `codex app-server`. */
export function parseCodexRateLimits(result: unknown): Omit<ProviderUsage, 'fetchedAt'> {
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
  if (limits.length === 0) throw new Error('Codex がレート制限を返しませんでした')
  const windows: UsageWindow[] = []
  const notes: string[] = []
  const many = limits.length > 1
  for (const limit of limits) {
    const group = many ? (limit.limitName ?? limit.limitId ?? undefined) : undefined
    for (const [slot, w] of [
      ['primary', limit.primary],
      ['secondary', limit.secondary]
    ] as const) {
      if (!w || typeof w.usedPercent !== 'number') continue
      windows.push({
        id: `${limit.limitId ?? 'codex'}-${slot}`,
        label: `${durationLabel(w.windowDurationMins, slot === 'primary' ? '短期' : '長期')}枠`,
        usedPercent: w.usedPercent,
        resetsAt: typeof w.resetsAt === 'number' ? w.resetsAt * 1000 : null,
        ...(group ? { group } : {})
      })
    }
    if (limit.rateLimitReachedType) notes.push(`上限に到達: ${limit.rateLimitReachedType}`)
  }
  const resets = r.rateLimitResetCredits?.availableCount
  if (typeof resets === 'number' && resets > 0) notes.push(`リセット権が ${resets} 回分あります`)
  const plan = limits[0].planType ?? undefined
  return {
    id: 'codex',
    name: 'ChatGPT',
    source: 'Codex',
    status: 'ok',
    plan: plan ? plan.charAt(0).toUpperCase() + plan.slice(1) : undefined,
    windows,
    notes
  }
}

type AgyBucket = { id?: string; name?: string; window?: string; remaining_fraction?: number; reset_time?: string }
type AgyGroup = { name?: string; buckets?: AgyBucket[] }

/** Reads `agy usage --json`. */
export function parseAgyUsage(json: unknown): Omit<ProviderUsage, 'fetchedAt'> {
  const r = json as { status?: string; response?: string; command?: { data?: { groups?: AgyGroup[] } } }
  const groups = r?.command?.data?.groups
  if (!Array.isArray(groups) || groups.length === 0) {
    throw new Error(`Antigravity の使用量を読めませんでした: ${String(r?.response ?? r?.status ?? '').slice(0, 200)}`)
  }
  const windows: UsageWindow[] = []
  for (const g of groups) {
    for (const b of g.buckets ?? []) {
      if (typeof b.remaining_fraction !== 'number') continue
      const label = b.window === 'weekly' ? '週間枠' : b.window === '5h' ? '5時間枠' : (b.name ?? b.window ?? '枠')
      const reset = b.reset_time ? Date.parse(b.reset_time) : NaN
      windows.push({
        id: b.id ?? `${g.name}-${b.window}`,
        label,
        usedPercent: Math.round((1 - b.remaining_fraction) * 1000) / 10,
        resetsAt: Number.isFinite(reset) ? reset : null,
        group: g.name
      })
    }
  }
  return { id: 'gemini', name: 'Gemini', source: 'Antigravity', status: 'ok', windows, notes: [] }
}

// ---------------------------------------------------------------- running the CLIs

function exists(p: string): boolean {
  try {
    return fs.statSync(p).isFile()
  } catch {
    return false
  }
}

function versionKey(v: string): number[] {
  return v.split(/[.+-]/).map((n) => Number(n) || 0)
}

function newestOrcaRuntime(agent: string, exe: string): string | null {
  const appData = process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming')
  const root = path.join(appData, 'orca', 'agent-runtimes', agent)
  try {
    const versions = fs
      .readdirSync(root)
      .sort((a, b) => {
        const ka = versionKey(a)
        const kb = versionKey(b)
        for (let i = 0; i < Math.max(ka.length, kb.length); i++) {
          if ((ka[i] ?? 0) !== (kb[i] ?? 0)) return (kb[i] ?? 0) - (ka[i] ?? 0)
        }
        return 0
      })
    for (const v of versions) {
      for (const candidate of [path.join(root, v, 'bin', exe), path.join(root, v, exe)]) {
        if (exists(candidate)) return candidate
      }
    }
  } catch {
    // no Orca-managed runtime
  }
  return null
}

const EXE = process.platform === 'win32' ? '.exe' : ''

/** The executable to run for each CLI: the user's setting, a known install, or the bare name. */
export function resolveBinaries(overrides: BinaryPaths = {}): Required<BinaryPaths> {
  const home = os.homedir()
  const localAppData = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local')
  const first = (...c: (string | null | undefined)[]) => c.find((p): p is string => !!p && exists(p))
  return {
    claude:
      overrides.claude ||
      first(path.join(home, '.local', 'bin', `claude${EXE}`), newestOrcaRuntime('claude', `claude${EXE}`)) ||
      'claude',
    codex:
      overrides.codex ||
      first(newestOrcaRuntime('codex', `codex${EXE}`), path.join(home, '.local', 'bin', `codex${EXE}`)) ||
      'codex',
    agy: overrides.agy || first(path.join(localAppData, 'agy', 'bin', `agy${EXE}`)) || 'agy'
  }
}

function notFound(cmd: string, e: NodeJS.ErrnoException): Error {
  return e.code === 'ENOENT'
    ? new Error(`${path.basename(cmd)} が見つかりません。設定で実行ファイルのパスを指定してください`)
    : e
}

/** Runs `cmd args` without a shell and answers its stdout. */
function run(cmd: string, args: string[], timeoutMs = TIMEOUT_MS): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: os.tmpdir(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error(`${path.basename(cmd)} が ${timeoutMs / 1000} 秒以内に応答しませんでした`))
    }, timeoutMs)
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))
    child.on('error', (e) => {
      clearTimeout(timer)
      reject(notFound(cmd, e))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0 || out.trim()) resolve(out)
      else reject(new Error(`${path.basename(cmd)} が終了コード ${code} で終了: ${err.trim().slice(0, 300)}`))
    })
  })
}

/** The last JSON object printed on stdout (CLIs may print a banner first). */
function lastJson(out: string): unknown {
  const trimmed = out.trim()
  try {
    return JSON.parse(trimmed)
  } catch {
    const lines = trimmed.split(/\r?\n/).reverse()
    for (const l of lines) {
      try {
        return JSON.parse(l)
      } catch {
        // keep looking
      }
    }
    throw new Error(`JSON を読めませんでした: ${trimmed.slice(0, 200)}`)
  }
}

export async function fetchClaude(bin: string): Promise<Omit<ProviderUsage, 'fetchedAt'>> {
  // /usage is a local command: it never reaches a model. --model haiku and --max-turns 1 only cap
  // the cost if a future Claude Code ever treated it as a prompt; parseClaudeUsage then refuses it.
  const out = await run(bin, [
    '-p',
    '/usage',
    '--output-format',
    'json',
    '--model',
    'haiku',
    '--max-turns',
    '1',
    '--no-session-persistence'
  ])
  return parseClaudeUsage(lastJson(out))
}

export function fetchCodex(bin: string, timeoutMs = TIMEOUT_MS): Promise<Omit<ProviderUsage, 'fetchedAt'>> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ['app-server'], { cwd: os.tmpdir(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let buf = ''
    let err = ''
    let settled = false
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.stdin.end()
      child.kill()
      fn()
    }
    const send = (msg: object) => child.stdin.write(JSON.stringify(msg) + '\n')
    const timer = setTimeout(
      () => finish(() => reject(new Error(`codex app-server が ${timeoutMs / 1000} 秒以内に応答しませんでした`))),
      timeoutMs
    )
    child.on('error', (e) => finish(() => reject(notFound(bin, e))))
    child.on('close', (code) =>
      finish(() => reject(new Error(`codex app-server が終了しました (${code}): ${err.trim().slice(0, 300)}`)))
    )
    child.stderr.on('data', (d) => (err += d))
    child.stdout.on('data', (d) => {
      buf += d
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (!line) continue
        let msg: { id?: number; result?: unknown; error?: { message?: string } }
        try {
          msg = JSON.parse(line)
        } catch {
          continue
        }
        if (msg.id === 1) {
          if (msg.error) return finish(() => reject(new Error(`codex: ${msg.error?.message}`)))
          send({ method: 'initialized' })
          send({ id: 2, method: 'account/rateLimits/read' })
        } else if (msg.id === 2) {
          if (msg.error) return finish(() => reject(new Error(`codex: ${msg.error?.message ?? 'エラー'}`)))
          const result = msg.result
          finish(() => {
            try {
              resolve(parseCodexRateLimits(result))
            } catch (e) {
              reject(e)
            }
          })
        }
      }
    })
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'orca-ai-usage-monitor', version: '0.1.0' } } })
  })
}

export async function fetchGemini(bin: string): Promise<Omit<ProviderUsage, 'fetchedAt'>> {
  return parseAgyUsage(lastJson(await run(bin, ['usage', '--json'])))
}
