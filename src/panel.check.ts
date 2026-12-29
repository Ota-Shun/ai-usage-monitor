// `orca plugin check` renders the panel once per scenario. Seed the stored snapshot so the
// worker answers without running the CLIs on the check machine.
import { defineCheck } from 'orca/testing'
import { msg } from './i18n'
import {
  PROVIDER_IDS,
  PROVIDERS,
  type ProviderId,
  type ProviderUsage,
  type ServiceInfo,
  type ServiceState,
  type UsageSnapshot
} from './protocol'

const now = Date.now()
const HOUR = 3600_000

const card = (id: ProviderUsage['id'], rest: Partial<ProviderUsage>): ProviderUsage => ({
  id,
  name: PROVIDERS[id].name,
  source: PROVIDERS[id].source,
  status: 'ok',
  fetchedAt: now,
  windows: [],
  notes: [],
  ...rest
})

const providers: ProviderUsage[] = [
  card('claude', {
    plan: msg('plan.subscription'),
    windows: [
      { id: 's', label: msg('window.session'), usedPercent: 28, startsAt: now - 3 * HOUR, resetsAt: now + 2 * HOUR },
      { id: 'w', label: msg('window.weeklyAll'), usedPercent: 34, startsAt: now - 88 * HOUR, resetsAt: now + 80 * HOUR },
      { id: 'f', label: msg('window.weeklyModel', { model: 'Fable' }), usedPercent: 91, startsAt: now - 88 * HOUR, resetsAt: now + 80 * HOUR }
    ]
  }),
  card('codex', {
    plan: 'Plus',
    notes: [msg('note.resetCredits', { n: 2 })],
    windows: [
      { id: 'p', label: msg('window.hours', { n: 5 }), usedPercent: 75, startsAt: now - 3 * HOUR, resetsAt: now + 2 * HOUR },
      { id: 'q', label: msg('window.weekly'), usedPercent: 72, startsAt: now - 38 * HOUR, resetsAt: now + 130 * HOUR }
    ]
  }),
  card('copilot', {
    plan: 'Free',
    windows: [
      { id: 'chat', label: msg('window.chat'), usedPercent: 0.1, resetsAt: now + 220 * HOUR },
      { id: 'completions', label: msg('window.completions'), usedPercent: 12, resetsAt: now + 220 * HOUR }
    ]
  }),
  card('grok', { status: 'error', error: msg('error.timeout', { cmd: 'grok', n: 60 }) }),
  card('cursor', {
    plan: 'Pro',
    windows: [
      { id: 'total', label: msg('window.plan'), usedPercent: 61, resetsAt: now + 300 * HOUR },
      { id: 'auto', label: msg('window.cursorAuto'), usedPercent: 40, resetsAt: now + 300 * HOUR },
      { id: 'api', label: msg('window.cursorApi'), usedPercent: 90, resetsAt: now + 300 * HOUR }
    ]
  }),
  card('deepseek', { notes: [msg('note.balance', { left: '4.50', currency: 'USD' })] })
]

const states: Partial<Record<ProviderId, ServiceState>> = {
  claude: 'ok',
  codex: 'ok',
  gemini: 'signedOut',
  copilot: 'ok',
  grok: 'error',
  cursor: 'ok',
  kimi: 'signedOut',
  geminiCli: 'signedOut',
  deepseek: 'ok'
}
const services: ServiceInfo[] = PROVIDER_IDS.map((id) => ({
  id,
  shown: true,
  state: states[id] ?? (PROVIDERS[id].access === 'key' ? 'needsKey' : 'missing')
}))

const snapshot: UsageSnapshot = { updatedAt: now, refreshing: false, showFetched: false, showSource: true, language: 'auto', providers, services }
/** The services that start switched off, switched on. */
const all = Object.fromEntries(PROVIDER_IDS.map((id) => [PROVIDERS[id].setting, true]))

export default defineCheck({
  japanese: { storage: { snapshot }, secrets: { 'key.deepseek': 'example-key' }, settings: { ...all, language: 'ja' } },
  english: { storage: { snapshot }, secrets: { 'key.deepseek': 'example-key' }, settings: { ...all, language: 'en', showFetchedAt: true, showSource: false } },
  nothingSignedIn: {
    storage: { snapshot: { ...snapshot, providers: [], services: services.map((s) => ({ ...s, state: 'signedOut' })) } },
    settings: { language: 'en', enableAmp: false }
  }
})
