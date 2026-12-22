import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import { msg } from './i18n'
import { PROVIDER_IDS, type ServiceState, type UsageSnapshot } from './protocol'

const states: Partial<Record<string, ServiceState>> = { claude: 'ok', codex: 'error', copilot: 'signedOut' }
const snap = (over: Partial<UsageSnapshot> = {}): UsageSnapshot => ({
  updatedAt: Date.now(),
  refreshing: false,
  language: 'auto',
  services: PROVIDER_IDS.map((id) => ({ id, shown: id !== 'grok', state: states[id] ?? 'missing' })),
  providers: [
    {
      id: 'claude',
      name: 'Claude',
      source: 'Claude Code',
      plan: msg('plan.subscription'),
      status: 'ok',
      fetchedAt: Date.now(),
      notes: [],
      windows: [{ id: 's', label: msg('window.session'), usedPercent: 28, resetsAt: Date.now() + 3600_000 }]
    },
    {
      id: 'codex',
      name: 'ChatGPT',
      source: 'Codex',
      status: 'error',
      error: 'network down',
      fetchedAt: Date.now(),
      notes: [],
      windows: []
    }
  ],
  ...over
})

test('shows each service and refreshes on press', async () => {
  let refreshes = 0
  const host = mockHost({
    requests: {
      'usage.get': () => snap(),
      'usage.refresh': () => {
        refreshes++
        return snap()
      }
    }
  })
  const view = await mount(panel, { host, locale: 'ja' })
  assert.ok(view.find({ text: '28%' }))
  assert.ok(view.find({ text: 'セッション (5時間枠)' }))
  assert.ok(view.find({ text: 'network down' }))
  await view.press({ label: '再取得' })
  assert.equal(refreshes, 1)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  await view.unmount()
})

test('lists every service with a switch and how to sign in', async () => {
  const asked: unknown[] = []
  const host = mockHost({
    requests: {
      'usage.get': () => snap(),
      'usage.show': (input) => {
        asked.push(input)
        return snap({ providers: [] })
      }
    }
  })
  const view = await mount(panel, { host, locale: 'en-US' })
  await view.toggle({ type: 'Collapsible' })
  assert.equal(view.findAll({ type: 'Switch' }).length, PROVIDER_IDS.length)
  assert.equal(view.valueOf({ label: 'Grok (Grok CLI)' }), false)
  assert.ok(view.find({ text: 'gh auth login' }))
  assert.ok(view.find({ text: 'Hidden' }))
  await view.toggle({ label: 'Claude (Claude Code)' })
  assert.deepEqual(asked, [{ id: 'claude', shown: false }])
  assert.ok(view.find({ label: 'Nothing to show yet' }))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  await view.unmount()
})

test('the language setting wins over the language of Orca', async () => {
  const host = mockHost({ requests: { 'usage.get': () => snap({ language: 'en' }) } })
  const view = await mount(panel, { host, locale: 'ja' })
  assert.ok(view.find({ text: 'Session (5-hour)' }))
  assert.ok(view.find({ text: 'AI Usage' }))
  await view.unmount()
})
