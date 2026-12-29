// Asks the services at every refresh interval, keeps the last snapshot in storage, answers the panel
// and keeps the status bar item current. Orca keeps this worker running while the plugin is enabled
// because the plugin has a status bar item.
import type { JsonValue, OrcaWorkerApi } from 'orca/worker'
import { UsageError } from './cli'
import { forecast, roughly } from './forecast'
import { msg, pickLang, tr, type Lang, type LanguageSetting } from './i18n'
import {
  isKey,
  PROVIDER_IDS,
  PROVIDERS,
  type ProviderId,
  type ProviderUsage,
  type Reading,
  type ServiceInfo,
  type UsageSnapshot,
  type UsageWindow
} from './protocol'
import { readUsage, type CliPaths } from './sources'
import type { Region } from './web'

const SNAPSHOT = 'snapshot'
const LOCALE = 'locale'
const STATUS_ID = 'summary'
/** Orca refuses a status bar update with a longer text or tooltip. */
const MAX_TEXT = 64
const MAX_TOOLTIP = 256
/** A service that was signed in until lately keeps its card, with the reason, for this long. */
const KEEP_CARD_MS = 24 * 3600_000
/** When Orca restarts within this time, the stored numbers are still good enough to start with. */
const FRESH_MS = 60_000
/** How often the worker looks whether a refresh is due. */
const TICK_MS = 15_000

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

/** Joins what fits in `max`. The parts with the lowest `used` go first, counted as `+n`. */
function fit(parts: { text: string; used: number | null }[], separator: string, max: number, end?: string): string {
  const kept = parts.map(({ text, used }) => ({ text, used: used ?? -1 }))
  for (;;) {
    const left = parts.length - kept.length
    const line = [...kept.map((p) => p.text), ...(left ? [`+${left}`] : []), ...(end ? [end] : [])].join(separator)
    if (line.length <= max || kept.length === 0) return line.slice(0, max)
    const used = kept.map((p) => p.used)
    kept.splice(used.lastIndexOf(Math.min(...used)), 1)
  }
}

export function statusText(snapshot: UsageSnapshot, lang: Lang): string {
  // A service that sells credit has a balance and no percentage: only the tooltip and the panel show it.
  const parts = snapshot.providers.flatMap((p) => {
    const used = peak(p)
    if (used === null && p.status !== 'error') return []
    return { text: `${PROVIDERS[p.id].short} ${used !== null ? `${Math.round(used)}%` : '!'}`, used }
  })
  if (parts.length === 0) return snapshot.refreshing ? `${tr(lang, msg('title'))}…` : tr(lang, msg('title'))
  const roomy = parts.map((p) => p.text).join(' · ')
  return roomy.length <= MAX_TEXT ? roomy : fit(parts, ' ', MAX_TEXT)
}

export function statusTooltip(snapshot: UsageSnapshot, lang: Lang): string {
  const title = (p: ProviderUsage) => (p.plan ? `${p.name} (${tr(lang, p.plan)})` : p.name)
  const end = tr(lang, msg('clickToRefresh'))
  const full = snapshot.providers.flatMap((p) => [
    p.status === 'error' ? `${title(p)} — ${tr(lang, p.error ?? msg('fetchFailed'))}` : title(p),
    ...p.windows.map((w) => `  ${w.group ? `${w.group} / ` : ''}${tr(lang, w.label)}: ${w.usedPercent}%`),
    ...(p.windows.length === 0 ? p.notes.map((n) => `  ${tr(lang, n)}`) : [])
  ])
  const detailed = [...full, end].join('\n')
  if (detailed.length <= MAX_TOOLTIP) return detailed
  // Too long for every window: name the one closest to its limit.
  const brief = snapshot.providers.map((p) => {
    const used = peak(p)
    const top = p.windows.find((w) => w.usedPercent === used)
    const failed = p.status === 'error' ? ` (${tr(lang, msg('state.error'))})` : ''
    return { text: `${p.name}${top ? `: ${top.usedPercent}% ${tr(lang, top.label)}` : ''}${failed}`, used }
  })
  return fit(brief, '\n', MAX_TOOLTIP, end)
}

/** A limit that has been reached (null), or will be before it refills if the use goes on like this. */
export type Alert = { p: ProviderUsage; w: UsageWindow; runsOutAt: number | null }

/** The most pressing limit of each service. Numbers left from an earlier refresh say nothing about now. */
export function alerts(snapshot: UsageSnapshot, now: number = Date.now()): Alert[] {
  return snapshot.providers.flatMap((p) => {
    if (p.status !== 'ok') return []
    const found = p.windows.flatMap((w): Alert[] => {
      if (w.resetsAt !== null && w.resetsAt <= now) return []
      if (w.usedPercent >= 100) return [{ p, w, runsOutAt: null }]
      const f = forecast(w, p.fetchedAt)
      return f && 'runsOutAt' in f ? [{ p, w, runsOutAt: f.runsOutAt }] : []
    })
    return found.sort((a, b) => (a.runsOutAt ?? 0) - (b.runsOutAt ?? 0)).slice(0, 1)
  })
}

/** The status bar's text and tooltip for limits that need attention; the soonest stay when space is short. */
export function alertView(list: Alert[], lang: Lang, now: number = Date.now()): { text: string; tooltip: string } {
  const parts = list.map(({ p, w, runsOutAt }) => {
    const left =
      runsOutAt === null
        ? tr(lang, msg('alert.reached'))
        : tr(lang, msg('alert.runsOut', { span: tr(lang, roughly(runsOutAt - now)) }))
    const window = `${w.group ? `${w.group} / ` : ''}${tr(lang, w.label)}`
    return {
      text: `${PROVIDERS[p.id].short} ${left}`,
      line: `${p.name} ${window}: ${w.usedPercent}% · ${left}`,
      used: runsOutAt === null ? 0 : now - runsOutAt
    }
  })
  const title = tr(lang, msg('alert.title'))
  const lines = parts.map(({ line, used }) => ({ text: line, used }))
  return {
    text: fit(parts, ' · ', MAX_TEXT),
    tooltip: `${title}\n${fit(lines, '\n', MAX_TOOLTIP - title.length - 1, tr(lang, msg('clickToRefresh')))}`
  }
}

/** Whether the numbers are older than the refresh interval, by the clock: a sleeping computer counts. */
export function isDue(updatedAt: number | null, minutes: number, now: number = Date.now()): boolean {
  const age = now - (updatedAt ?? 0)
  // A clock that was set back must not stop the refreshes.
  return age < 0 || age >= minutes * 60_000
}

/** When the status bar item shows. Orca has a usage display of its own, so by default only to warn. */
type StatusBar = 'warning' | 'always' | 'never'

type Settings = {
  minutes: number
  statusBar: StatusBar
  language: LanguageSetting
  showFetched: boolean
  showSource: boolean
  shown: Record<ProviderId, boolean>
  paths: CliPaths
  regions: Partial<Record<ProviderId, Region>>
}

const PATHS: Partial<Record<ProviderId, { cli: keyof CliPaths; setting: string }>> = {
  claude: { cli: 'claude', setting: 'claudePath' },
  codex: { cli: 'codex', setting: 'codexPath' },
  gemini: { cli: 'agy', setting: 'agyPath' },
  copilot: { cli: 'gh', setting: 'ghPath' },
  grok: { cli: 'grok', setting: 'grokPath' },
  amp: { cli: 'amp', setting: 'ampPath' },
  muse: { cli: 'muse', setting: 'musePath' }
}
/** Services with a site of their own for China, where an account of the other site does not work. */
const REGIONS: Partial<Record<ProviderId, string>> = { zai: 'zaiRegion', minimax: 'minimaxRegion' }

/** The name of a service's API key in Orca's encrypted store. Each site has its own accounts, so its own key. */
const secretOf = (s: Settings, id: ProviderId) => `key.${id}${s.regions[id] === 'cn' ? '.cn' : ''}`

function readSettings(all: Record<string, JsonValue>): Settings {
  const minutes = Number(all.refreshMinutes ?? 5)
  return {
    minutes: Number.isFinite(minutes) ? Math.min(120, Math.max(1, minutes)) : 5,
    statusBar: all.statusBar === 'always' || all.statusBar === 'never' ? all.statusBar : 'warning',
    language: all.language === 'ja' || all.language === 'en' ? all.language : 'auto',
    showFetched: all.showFetchedAt === true,
    showSource: all.showSource !== false,
    shown: Object.fromEntries(
      PROVIDER_IDS.map((id) => [id, (all[PROVIDERS[id].setting] ?? PROVIDERS[id].access === 'cli') === true])
    ) as Settings['shown'],
    paths: Object.fromEntries(Object.values(PATHS).map(({ cli, setting }) => [cli, String(all[setting] ?? '')])),
    regions: Object.fromEntries(
      Object.entries(REGIONS).map(([id, setting]) => [id, all[setting] === 'cn' ? 'cn' : 'global'])
    )
  }
}

const pathOf = (s: Settings, id: ProviderId): string => {
  const cli = PATHS[id]?.cli
  return (cli && s.paths[cli]) ?? ''
}

let stop: (() => void) | null = null

/** Orca's entry point. */
export default function activate(orca: OrcaWorkerApi): void {
  start(orca)
}

/** Tests pass their own fetchers, and ask for the refreshes themselves unless `tickMs` is set. */
export type TestOptions = { fetchers: Fetchers; tickMs?: number }

export function start(orca: OrcaWorkerApi, test?: TestOptions): void {
  const usage = new Map<ProviderId, ProviderUsage>()
  const states = new Map<ProviderId, Pick<ServiceInfo, 'state' | 'detail'>>()
  const running = new Map<ProviderId, Promise<void>>()
  const withKey = new Set<ProviderId>()
  /** Rises when a service's account changes: an answer to an earlier question then no longer counts. */
  const account = new Map<ProviderId, number>()
  let settings = readSettings({})
  let locale = Intl.DateTimeFormat().resolvedOptions().locale
  let updatedAt: number | null = null
  let stopped = false

  const lang = () => pickLang(settings.language, locale)

  const snapshot = (): UsageSnapshot => {
    const current: UsageSnapshot = {
      providers: PROVIDER_IDS.flatMap((id) => (settings.shown[id] && usage.get(id)) || []),
      services: PROVIDER_IDS.map((id) => ({
        id,
        shown: settings.shown[id],
        ...(states.get(id) ?? { state: 'pending' }),
        ...(withKey.has(id) ? { hasKey: true } : {})
      })),
      language: settings.language,
      showFetched: settings.showFetched,
      showSource: settings.showSource,
      updatedAt,
      refreshing: running.size > 0
    }
    // A JSON round trip drops `undefined` fields, which the host refuses as invalid input.
    return JSON.parse(JSON.stringify(current))
  }

  const statusBar = (s: UsageSnapshot) => {
    if (settings.statusBar === 'always') {
      const peaks = s.providers.flatMap((p) => peak(p) ?? [])
      const failed = s.providers.some((p) => p.status === 'error')
      return {
        visible: true,
        text: statusText(s, lang()),
        // Without any number, a service that could not be read must not look like one with room left.
        tone: peaks.length > 0 ? tone(Math.max(...peaks)) : failed ? ('warning' as const) : ('neutral' as const),
        tooltip: statusTooltip(s, lang())
      }
    }
    const list = settings.statusBar === 'warning' ? alerts(s) : []
    if (list.length === 0) return { visible: false }
    const reached = list.some((a) => a.runsOutAt === null)
    return { visible: true, tone: reached ? ('danger' as const) : ('warning' as const), ...alertView(list, lang()) }
  }

  const publish = async () => {
    const s = snapshot()
    orca.panels.post('usage.changed', s)
    try {
      await orca.host.call('statusBar.update', { id: STATUS_ID, ...statusBar(s) })
    } catch (e) {
      orca.log(`statusBar.update failed: ${(e as Error).message}`)
    }
  }

  /** The key the person entered. A store that cannot be read counts as "none": entering it again fixes that. */
  const keyOf = async (id: ProviderId): Promise<string | null> => {
    try {
      return await orca.secrets.get(secretOf(settings, id))
    } catch (e) {
      orca.log(`${id}: secrets.get failed: ${(e as Error).message}`)
      return null
    }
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

  const findKeys = async (ids: ProviderId[]) => {
    for (const id of ids) {
      if (await keyOf(id)) withKey.add(id)
      else withKey.delete(id)
    }
  }

  /** Reads the settings and answers which services must be asked because of what changed. */
  const loadSettings = async (): Promise<{ shown: ProviderId[]; moved: ProviderId[]; otherSite: ProviderId[] }> => {
    const next = readSettings((await orca.settings.get()) ?? {})
    const before = settings
    settings = next
    const otherSite = PROVIDER_IDS.filter((id) => next.regions[id] !== before.regions[id])
    await findKeys(otherSite)
    return {
      shown: PROVIDER_IDS.filter((id) => next.shown[id] && !before.shown[id]),
      moved: PROVIDER_IDS.filter((id) => pathOf(next, id) !== pathOf(before, id)),
      otherSite
    }
  }

  const fail = (id: ProviderId, e: unknown) => {
    const { state, text } = e instanceof UsageError ? e : new UsageError('error', e instanceof Error ? e.message : String(e))
    const error = tr('en', text)
    if (states.get(id)?.state !== state) orca.log(`${id}: ${state}: ${error}`)
    states.set(id, { state, detail: text })
    const before = usage.get(id)
    const kept = before?.windows.length || before?.notes.length ? before : undefined
    // Without a percentage the notes are the numbers: a balance stays, too.
    const balance = kept?.windows.length ? [] : (kept?.notes ?? []).filter((n) => typeof n === 'string' || n.k !== 'note.stale')
    const lately = kept !== undefined && Date.now() - kept.fetchedAt < KEEP_CARD_MS
    if (state !== 'error' && (state === 'unavailable' || state === 'needsKey' || !lately)) {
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
      notes: kept ? [...balance, msg('note.stale')] : [],
      fetchedAt: kept?.fetchedAt ?? Date.now()
    })
  }

  /** Asks one service, unless a question to it is already on its way. */
  const ask = (id: ProviderId): Promise<void> => {
    const current = running.get(id)
    if (current) return current
    const asked = account.get(id)
    const job = (async () => {
      try {
        const web = { key: () => keyOf(id), region: settings.regions[id] ?? 'global' }
        const reading = await (test ? test.fetchers[id]() : readUsage(id, settings.paths, web))
        const { name, source } = PROVIDERS[id]
        if (account.get(id) === asked) {
          usage.set(id, { ...reading, id, name, source, status: 'ok', fetchedAt: Date.now() })
          states.set(id, { state: 'ok' })
        }
      } catch (e) {
        if (account.get(id) === asked) fail(id, e)
      }
      running.delete(id)
      if (!stopped) void publish()
    })()
    running.set(id, job)
    return job
  }

  const askAll = async (ids?: ProviderId[]): Promise<UsageSnapshot> => {
    await ready
    const jobs = (ids ?? PROVIDER_IDS.filter((id) => settings.shown[id])).map(ask)
    void publish()
    await Promise.all(jobs)
    if (!ids) updatedAt = Date.now()
    await orca.storage.set(SNAPSHOT, { ...snapshot(), refreshing: false })
    await publish()
    return snapshot()
  }

  let sweep: Promise<UsageSnapshot> | null = null
  /** Asks the given services, or all. While all are being asked, asking for all again joins in. */
  const refresh = (ids?: ProviderId[]): Promise<UsageSnapshot> => {
    if (ids) return askAll(ids)
    sweep ??= askAll().finally(() => (sweep = null))
    return sweep
  }
  /** For refreshes nobody waits for. */
  const refreshQuietly = (ids?: ProviderId[]) =>
    void refresh(ids).catch((e) => orca.log(`refresh: ${(e as Error).message}`))

  /** Asks anew once the questions already on their way, which went to the old place, have ended. */
  const askAgain = async (ids: ProviderId[], otherAccount: boolean): Promise<void> => {
    if (otherAccount) {
      for (const id of ids) {
        account.set(id, (account.get(id) ?? 0) + 1)
        usage.delete(id)
        states.delete(id)
      }
      void publish()
    }
    await Promise.all(ids.map((id) => running.get(id)))
    if (!stopped) refreshQuietly(ids.filter((id) => settings.shown[id]))
  }

  const ready = (async () => {
    // The worker still works with the defaults when either store cannot be read.
    await loadStored().catch((e) => orca.log(`stored snapshot: ${(e as Error).message}`))
    await loadSettings().catch((e) => orca.log(`settings: ${(e as Error).message}`))
    await findKeys(PROVIDER_IDS.filter((id) => PROVIDERS[id].access === 'key'))
  })()

  // One at a time, so an answer read earlier never replaces a later one.
  let settling: Promise<unknown> = ready
  const inTurn = (job: () => Promise<void>): Promise<void> => {
    const next = settling.then(job)
    settling = next.catch((e) => orca.log(`settings: ${(e as Error).message}`))
    return next
  }
  const applySettings = () =>
    inTurn(async () => {
      const { shown, moved, otherSite } = await loadSettings()
      if (shown.length > 0) refreshQuietly(shown)
      if (moved.length > 0) void askAgain(moved, false)
      if (otherSite.length > 0) void askAgain(otherSite, true)
      if (shown.length + moved.length + otherSite.length === 0) await publish()
    })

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

  orca.panels.handle('usage.key', async ({ id, key }) => {
    if (PROVIDERS[id]?.access !== 'key' || (key !== null && !(typeof key === 'string' && isKey(key)))) {
      throw Object.assign(new Error('not an API key'), { code: 'invalid_params' })
    }
    await inTurn(async () => {
      if (key === null) await orca.secrets.delete(secretOf(settings, id))
      else await orca.secrets.set(secretOf(settings, id), key.trim())
      await findKeys([id])
    })
    // The old key's numbers may be of another account.
    void askAgain([id], true)
    return snapshot()
  })

  orca.commands.register('aiUsage.refresh', async () => statusText(await refresh(), lang()))

  orca.settings.onDidChange(() => void applySettings().catch(() => {}))

  const byItself = !test || test.tickMs !== undefined
  let started = false
  const timer = setInterval(() => {
    if (byItself && started && !stopped && !sweep && isDue(updatedAt, settings.minutes)) refreshQuietly()
  }, test?.tickMs ?? TICK_MS)
  ;(timer as { unref?: () => void }).unref?.()
  void ready.then(() => {
    started = true
    const fresh = !isDue(updatedAt, FRESH_MS / 60_000)
    const due = PROVIDER_IDS.filter((id) => settings.shown[id] && !(fresh && states.has(id)))
    if (!byItself || due.length === 0) void publish()
    else refreshQuietly(fresh ? due : undefined)
  })

  stop = () => {
    stopped = true
    clearInterval(timer)
  }
}

export function deactivate(): void {
  stop?.()
  stop = null
}
