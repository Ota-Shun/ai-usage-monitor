// Polls each provider's CLI, keeps the last snapshot in storage, answers the panel and keeps the
// status bar item current. Orca keeps this worker running while the plugin is enabled because the
// plugin has a status bar item.
import type { OrcaWorkerApi } from 'orca/worker'
import type { ProviderId, ProviderUsage, UsageSnapshot } from './protocol'
import { fetchClaude, fetchCodex, fetchGemini, resolveBinaries } from './sources'

const SNAPSHOT = 'snapshot'
const STATUS_ID = 'summary'

type Fetcher = () => Promise<Omit<ProviderUsage, 'fetchedAt'>>
export type Fetchers = Record<ProviderId, Fetcher>

const NAMES: Record<ProviderId, { name: string; source: string; short: string }> = {
  claude: { name: 'Claude', source: 'Claude Code', short: 'Claude' },
  codex: { name: 'ChatGPT', source: 'Codex', short: 'GPT' },
  gemini: { name: 'Gemini', source: 'Antigravity', short: 'Gemini' }
}

/** Highest use across a provider's windows: the limit that bites first. */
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

export function statusText(snapshot: UsageSnapshot): string {
  if (snapshot.providers.length === 0) return snapshot.refreshing ? 'AI 使用量: 取得中…' : 'AI 使用量'
  return snapshot.providers
    .map((p) => {
      const v = peak(p)
      return `${NAMES[p.id].short} ${p.status === 'error' && v === null ? '!' : v === null ? '-' : `${Math.round(v)}%`}`
    })
    .join(' · ')
}

export function statusTooltip(snapshot: UsageSnapshot): string {
  const lines = snapshot.providers.flatMap((p) => [
    `${p.name}${p.plan ? ` (${p.plan})` : ''}${p.status === 'error' ? ` — エラー: ${p.error}` : ''}`,
    ...p.windows.map((w) => `  ${w.group ? `${w.group} / ` : ''}${w.label}: ${w.usedPercent}%`)
  ])
  lines.push('クリックで再取得')
  return lines.join('\n')
}

function defaultFetchers(paths: { claude: string; codex: string; agy: string }): Fetchers {
  return {
    claude: () => fetchClaude(paths.claude),
    codex: () => fetchCodex(paths.codex),
    gemini: () => fetchGemini(paths.agy)
  }
}

async function setting<T>(orca: OrcaWorkerApi, key: string, fallback: T): Promise<T> {
  try {
    const v = await orca.settings.get(key)
    return v === undefined || v === null || v === '' ? fallback : (v as T)
  } catch {
    return fallback
  }
}

let stop: (() => void) | null = null

/** Orca's entry point. */
export default function activate(orca: OrcaWorkerApi): void {
  start(orca)
}

/** Tests pass their own fetchers instead of running the CLIs. */
export function start(orca: OrcaWorkerApi, injected?: Fetchers): void {
  let snapshot: UsageSnapshot = { providers: [], updatedAt: null, refreshing: false }
  let inflight: Promise<UsageSnapshot> | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let stopped = false

  const loaded = orca.storage.get(SNAPSHOT).then((v) => {
    if (v && typeof v === 'object' && Array.isArray((v as UsageSnapshot).providers)) {
      snapshot = { ...(v as UsageSnapshot), refreshing: false }
    }
  })

  const publish = async () => {
    orca.panels.post('usage.changed', snapshot)
    try {
      await orca.host.call('statusBar.update', {
        id: STATUS_ID,
        text: statusText(snapshot),
        tone: tone(snapshot.providers.length ? Math.max(...snapshot.providers.map((p) => peak(p) ?? 0)) : null),
        tooltip: statusTooltip(snapshot)
      })
    } catch (e) {
      orca.log(`statusBar.update failed: ${(e as Error).message}`)
    }
  }

  const refresh = (): Promise<UsageSnapshot> => {
    if (inflight) return inflight
    inflight = (async () => {
      await loaded
      snapshot = { ...snapshot, refreshing: true }
      await publish()

      const enabled: Record<ProviderId, boolean> = {
        claude: await setting(orca, 'enableClaude', true),
        codex: await setting(orca, 'enableCodex', true),
        gemini: await setting(orca, 'enableGemini', true)
      }
      const fetchers =
        injected ??
        defaultFetchers(
          resolveBinaries({
            claude: await setting(orca, 'claudePath', ''),
            codex: await setting(orca, 'codexPath', ''),
            agy: await setting(orca, 'agyPath', '')
          })
        )
      const ids = (Object.keys(NAMES) as ProviderId[]).filter((id) => enabled[id])
      const providers = await Promise.all(
        ids.map(async (id): Promise<ProviderUsage> => {
          const fetchedAt = Date.now()
          try {
            return { ...(await fetchers[id]()), fetchedAt }
          } catch (e) {
            const message = e instanceof Error ? e.message : String(e)
            orca.log(`${id}: ${message}`)
            // Keep the last good numbers, marked as stale, so a transient failure doesn't blank the panel.
            const previous = snapshot.providers.find((p) => p.id === id && p.windows.length > 0)
            return {
              id,
              ...NAMES[id],
              status: 'error',
              error: message,
              plan: previous?.plan,
              windows: previous?.windows ?? [],
              notes: previous ? ['前回取得できた値を表示しています'] : [],
              fetchedAt: previous?.fetchedAt ?? fetchedAt
            }
          }
        })
      )
      // A JSON round trip drops `undefined` fields, which the host refuses as invalid input.
      snapshot = JSON.parse(JSON.stringify({ providers, updatedAt: Date.now(), refreshing: false }))
      await orca.storage.set(SNAPSHOT, snapshot)
      await publish()
      return snapshot
    })().finally(() => {
      inflight = null
    })
    return inflight
  }

  const schedule = async () => {
    if (timer) clearInterval(timer)
    const minutes = Math.min(120, Math.max(1, Number(await setting(orca, 'refreshMinutes', 5)) || 5))
    if (timer) clearInterval(timer)
    if (stopped) return
    timer = setInterval(() => void refresh(), minutes * 60_000)
    ;(timer as { unref?: () => void }).unref?.()
  }

  orca.panels.handle('usage.get', async () => {
    await loaded
    return snapshot.updatedAt === null && !inflight ? refresh() : snapshot
  })
  orca.panels.handle('usage.refresh', () => refresh())

  orca.commands.register('aiUsage.refresh', async () => {
    const s = await refresh()
    return statusText(s)
  })

  orca.settings.onDidChange(() => {
    void schedule()
    void refresh()
  })

  void loaded.then(publish)
  void schedule()
  if (!injected) void refresh()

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
