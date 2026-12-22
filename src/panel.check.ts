// `orca plugin check` renders the panel once per scenario. Seed the stored snapshot so the
// worker answers without running the CLIs on the check machine.
import { defineCheck } from 'orca/testing'
import { msg } from './i18n'
import { PROVIDER_IDS, PROVIDERS, type ProviderUsage, type ServiceInfo, type UsageSnapshot } from './protocol'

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
      { id: 's', label: msg('window.session'), usedPercent: 28, resetsAt: now + 2 * HOUR },
      { id: 'w', label: msg('window.weeklyAll'), usedPercent: 34, resetsAt: now + 80 * HOUR },
      { id: 'f', label: msg('window.weeklyModel', { model: 'Fable' }), usedPercent: 91, resetsAt: now + 80 * HOUR }
    ]
  }),
  card('codex', {
    plan: 'Plus',
    notes: [msg('note.resetCredits', { n: 2 })],
    windows: [
      { id: 'p', label: msg('window.hours', { n: 5 }), usedPercent: 25, resetsAt: now + 2 * HOUR },
      { id: 'q', label: msg('window.weekly'), usedPercent: 72, resetsAt: now + 130 * HOUR }
    ]
  }),
  card('copilot', {
    plan: 'Free',
    windows: [
      { id: 'chat', label: msg('window.chat'), usedPercent: 0.1, resetsAt: now + 220 * HOUR },
      { id: 'completions', label: msg('window.completions'), usedPercent: 12, resetsAt: now + 220 * HOUR }
    ]
  }),
  card('grok', { status: 'error', error: msg('error.timeout', { cmd: 'grok', n: 60 }) })
]

const services: ServiceInfo[] = PROVIDER_IDS.map((id) => ({
  id,
  shown: true,
  state: id === 'gemini' ? 'signedOut' : id === 'amp' ? 'missing' : id === 'grok' ? 'error' : 'ok'
}))

const snapshot: UsageSnapshot = { updatedAt: now, refreshing: false, language: 'auto', providers, services }

export default defineCheck({
  japanese: { storage: { snapshot }, settings: { language: 'ja' } },
  english: { storage: { snapshot }, settings: { language: 'en' } },
  nothingSignedIn: {
    storage: { snapshot: { ...snapshot, providers: [], services: services.map((s) => ({ ...s, state: 'signedOut' })) } },
    settings: { language: 'en', enableAmp: false }
  }
})
