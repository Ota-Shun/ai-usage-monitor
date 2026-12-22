// Polls each service's CLI, keeps the last snapshot in storage, answers the panel and keeps the
// status bar item current. Orca keeps this worker running while the plugin is enabled because the
// plugin has a status bar item.
import type { JsonValue, OrcaWorkerApi } from 'orca/worker'
import { UsageError } from './cli'
import { msg, pickLang, tr, type Lang, type LanguageSetting } from './i18n'
import {
  PROVIDER_IDS,
  PROVIDERS,
  type ProviderId,
  type ProviderUsage,
  type Reading,
  type ServiceInfo,
  type UsageSnapshot
} from './protocol'
import { readUsage, type CliPaths } from './sources'

const SNAPSHOT = 'snapshot'
const LOCALE = 'locale'
const STATUS_ID = 'summary'
/** Orca refuses a status bar update with a longer text or tooltip. */
const MAX_TEXT = 64
const MAX_TOOLTIP = 256
/** A service that was signed in until lately keeps its card, with the reason, for this long. */
const KEEP_CARD_MS = 24 * 3600_000
/** When Orca restarts within this time, the stored numbers are still good enough to start with. */
const FRESH_MS = 5 * 60_000

export type Fetchers = Record<ProviderId, () => Promise<Reading>>

/** Highest use across a service's windows: the limit that bites first. */
export function peak(p: ProviderUsage): number | null {
  if (p.windows.length === 0) return null
  return Math.max(...p.windows.map((w) => w.usedPercent))
}

export function tone(percent: number | null): 'neutral' | 'success' | 'warning' | 'danger' {
  if (percent === null) return 'neutral'
  if (percent >= 90) return 'danger'
  if (percent >= 70) return 'warning'
  return 'success'
}

export function statusText(snapshot: UsageSnapshot, lang: Lang): string {
  if (snapshot.providers.length === 0) {
    return snapshot.refreshing ? `${tr(lang, msg('title'))}…` : tr(lang, msg('title'))
  }
  const parts = snapshot.providers.map((p) => {
    const v = peak(p)
    return `${PROVIDERS[p.id].short} ${v !== null ? `${Math.round(v)}%` : p.status === 'error' ? '!' : '-'}`
  })
  const roomy = parts.join(' · ')
  return roomy.length <= MAX_TEXT ? roomy : parts.join(' ').slice(0, MAX_TEXT)
}

export function statusTooltip(snapshot: UsageSnapshot, lang: Lang): string {
  const title = (p: ProviderUsage) => (p.plan ? `${p.name} (${tr(lang, p.plan)})` : p.name)
  const end = tr(lang, msg('clickToRefresh'))
  const full = snapshot.providers.flatMap((p) => [
    p.status === 'error' ? `${title(p)} — ${tr(lang, p.error ?? msg('fetchFailed'))}` : title(p),
    ...p.windows.map((w) => `  ${w.group ? `${w.group} / ` : ''}${tr(lang, w.label)}: ${w.usedPercent}%`)
  ])
  const detailed = [...full, end].join('\n')
  if (detailed.length <= MAX_TOOLTIP) return detailed
  // Too long for every window: name the one closest to its limit.
  const brief = snapshot.providers.map((p) => {
    const top = p.windows.find((w) => w.usedPercent === peak(p))
    const failed = p.status === 'error' ? ` (${tr(lang, msg('state.error'))})` : ''
    return `${p.name}${top ? `: ${top.usedPercent}% ${tr(lang, top.label)}` : ''}${failed}`
  })
  return [...brief, end].join('\n').slice(0, MAX_TOOLTIP)
}

type Settings = { minutes: number; language: LanguageSetting; shown: Record<ProviderId, boolean>; paths: CliPaths }

const PATHS: Record<ProviderId, { cli: keyof CliPaths; setting: string }> = {
  claude: { cli: 'claude', setting: 'claudePath' },
  codex: { cli: 'codex', setting: 'codexPath' },
  gemini: { cli: 'agy', setting: 'agyPath' },
  copilot: { cli: 'gh', setting: 'ghPath' },
  grok: { cli: 'grok', setting: 'grokPath' },
  amp: { cli: 'amp', setting: 'ampPath' }
}

function readSettings(all: Record<string, JsonValue>): Settings {
  const minutes = Number(all.refreshMinutes ?? 5)
  return {
    minutes: Number.isFinite(minutes) ? Math.min(120, Math.max(1, minutes)) : 5,
    language: all.language === 'ja' || all.language === 'en' ? all.language : 'auto',
    shown: Object.fromEntries(PROVIDER_IDS.map((id) => [id, all[PROVIDERS[id].setting] !== false])) as Settings['shown'],
    paths: Object.fromEntries(PROVIDER_IDS.map((id) => [PATHS[id].cli, String(all[PATHS[id].setting] ?? '')]))
  }
}

let stop: (() => void) | null = null

/** Orca's entry point. */
export default function activate(orca: OrcaWorkerApi): void {
  start(orca)
}

/** Tests pass their own fetchers instead of running the CLIs. */
export function start(orca: OrcaWorkerApi, injected?: Fetchers): void {
  const usage = new Map<ProviderId, ProviderUsage>()
  const states = new Map<ProviderId, Pick<ServiceInfo, 'state' | 'detail'>>()
  const running = new Map<ProviderId, Promise<void>>()
  let settings = readSettings({})
  let locale = Intl.DateTimeFormat().resolvedOptions().locale
  let updatedAt: number | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let stopped = false

  const lang = () => pickLang(settings.language, locale)

  const snapshot = (): UsageSnapshot => {
    const current: UsageSnapshot = {
      providers: PROVIDER_IDS.flatMap((id) => (settings.shown[id] && usage.get(id)) || []),
      services: PROVIDER_IDS.map((id) => ({ id, shown: settings.shown[id], ...(states.get(id) ?? { state: 'pending' }) })),
      language: settings.language,
      updatedAt,
      refreshing: running.size > 0
    }
    // A JSON round trip drops `undefined` fields, which the host refuses as invalid input.
    return JSON.parse(JSON.stringify(current))
  }

  const publish = async () => {
    const s = snapshot()
    orca.panels.post('usage.changed', s)
    try {
      await orca.host.call('statusBar.update', {
        id: STATUS_ID,
        text: statusText(s, lang()),
        tone: tone(s.providers.length ? Math.max(...s.providers.map((p) => peak(p) ?? 0)) : null),
        tooltip: statusTooltip(s, lang())
      })
    } catch (e) {
      orca.log(`statusBar.update failed: ${(e as Error).message}`)
    }
  }

  const schedule = () => {
    if (timer) clearInterval(timer)
    timer = null
    if (stopped) return
    timer = setInterval(() => void refresh(), settings.minutes * 60_000)
    ;(timer as { unref?: () => void }).unref?.()
  }

  const loadStored = async () => {
    const [stored, known] = await Promise.all([orca.storage.get(SNAPSHOT), orca.storage.get(LOCALE)])
    if (typeof known === 'string') locale = known
    const s = stored as Partial<UsageSnapshot> | null
    if (!s || !Array.isArray(s.providers)) return
    for (const p of s.providers) if (PROVIDERS[p.id]) usage.set(p.id, p)
    // Version 0.1 stored no `services`: every service is then asked again at start, as it should be,
    // because that version left out some of Claude's windows.
    for (const { id, state, detail } of s.services ?? []) if (PROVIDERS[id]) states.set(id, { state, detail })
    updatedAt = s.updatedAt ?? null
  }

  /** Reads the settings and answers which services must be asked because of what changed. */
  const loadSettings = async (): Promise<ProviderId[]> => {
    const next = readSettings((await orca.settings.get()) ?? {})
    const before = settings
    settings = next
    if (next.minutes !== before.minutes) schedule()
    const moved = PROVIDER_IDS.filter((id) => next.paths[PATHS[id].cli] !== before.paths[PATHS[id].cli])
    // A question already on its way went to the old program: let it end, then ask the new one.
    await Promise.all(moved.map((id) => running.get(id)))
    return PROVIDER_IDS.filter((id) => next.shown[id] && (!before.shown[id] || moved.includes(id)))
  }

  const fail = (id: ProviderId, e: unknown) => {
    const { state, text } = e instanceof UsageError ? e : new UsageError('error', e instanceof Error ? e.message : String(e))
    const error = tr('en', text)
    if (states.get(id)?.state !== state) orca.log(`${id}: ${state}: ${error}`)
    states.set(id, { state, detail: text })
    const before = usage.get(id)
    const kept = before?.windows.length ? before : undefined
    const lately = kept !== undefined && Date.now() - kept.fetchedAt < KEEP_CARD_MS
    if (state !== 'error' && (state === 'unavailable' || !lately)) {
      // Not in use here: the list of services says why, and there is nothing to put on a card.
      usage.delete(id)
      return
    }
    // Keep the last good numbers, marked as stale, so a transient failure doesn't blank the panel.
    usage.set(id, {
      id,
      name: PROVIDERS[id].name,
      source: PROVIDERS[id].source,
      status: 'error',
      error: text,
      plan: kept?.plan,
      windows: kept?.windows ?? [],
      notes: kept ? [msg('note.stale')] : [],
      fetchedAt: kept?.fetchedAt ?? Date.now()
    })
  }

  /** Asks one service, unless a question to it is already on its way. */
  const ask = (id: ProviderId): Promise<void> => {
    const current = running.get(id)
    if (current) return current
    const job = (async () => {
      try {
        const reading = await (injected ? injected[id]() : readUsage(id, settings.paths))
        const { name, source } = PROVIDERS[id]
        usage.set(id, { ...reading, id, name, source, status: 'ok', fetchedAt: Date.now() })
        states.set(id, { state: 'ok' })
      } catch (e) {
        fail(id, e)
      }
      running.delete(id)
      if (!stopped) void publish()
    })()
    running.set(id, job)
    return job
  }

  const refresh = async (ids?: ProviderId[]): Promise<UsageSnapshot> => {
    await ready
    const jobs = (ids ?? PROVIDER_IDS.filter((id) => settings.shown[id])).map(ask)
    void publish()
    await Promise.all(jobs)
    if (!ids) updatedAt = Date.now()
    await orca.storage.set(SNAPSHOT, { ...snapshot(), refreshing: false })
    await publish()
    return snapshot()
  }

  const ready = (async () => {
    // The worker still works with the defaults when either store cannot be read.
    await loadStored().catch((e) => orca.log(`stored snapshot: ${(e as Error).message}`))
    await loadSettings().catch((e) => orca.log(`settings: ${(e as Error).message}`))
  })()

  // One at a time, so an answer read earlier never replaces a later one.
  let settling: Promise<unknown> = ready
  const applySettings = (): Promise<void> => {
    const next = settling.then(async () => {
      const ids = await loadSettings()
      if (ids.length > 0) void refresh(ids)
      else await publish()
    })
    settling = next.catch((e) => orca.log(`settings: ${(e as Error).message}`))
    return next
  }

  orca.panels.handle('usage.get', async (input) => {
    await ready
    if (input?.locale && input.locale !== locale) {
      locale = input.locale
      await orca.storage.set(LOCALE, locale)
      void publish()
    }
    return updatedAt === null && running.size === 0 ? refresh() : snapshot()
  })
  orca.panels.handle('usage.refresh', () => refresh())
  orca.panels.handle('usage.show', async ({ id, shown }) => {
    if (!PROVIDERS[id]) throw Object.assign(new Error(`unknown service: ${id}`), { code: 'invalid_params' })
    await orca.settings.set(PROVIDERS[id].setting, shown)
    await applySettings()
    return snapshot()
  })

  orca.commands.register('aiUsage.refresh', async () => statusText(await refresh(), lang()))

  orca.settings.onDidChange(() => void applySettings().catch(() => {}))

  schedule()
  void ready.then(() => {
    const fresh = updatedAt !== null && Date.now() - updatedAt < FRESH_MS
    const due = PROVIDER_IDS.filter((id) => settings.shown[id] && !(fresh && states.has(id)))
    // Tests ask for their own refreshes.
    if (injected || due.length === 0) void publish()
    else void refresh(fresh ? due : undefined)
  })

  stop = () => {
    stopped = true
    if (timer) clearInterval(timer)
    timer = null
  }
}

export function deactivate(): void {
  stop?.()
  stop = null
}
