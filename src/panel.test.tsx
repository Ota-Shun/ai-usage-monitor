import { assert, hostError, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import { msg } from './i18n'
import { PROVIDER_IDS, type ServiceState, type UsageSnapshot } from './protocol'

const states: Partial<Record<string, ServiceState>> = { claude: 'ok', codex: 'error', copilot: 'signedOut' }
const snap = (over: Partial<UsageSnapshot> = {}): UsageSnapshot => ({
  updatedAt: Date.now(),
  refreshing: false,
  showFetched: false,
  showSource: true,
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

test('says where each limit is heading, but not from old numbers', async () => {
  const HOUR = 3600_000
  const now = Date.now()
  const { providers } = snap()
  const label = msg('window.session')
  const windows = [
    { id: 'fast', label, usedPercent: 50, startsAt: now - HOUR, resetsAt: now + 4 * HOUR },
    { id: 'slow', label, usedPercent: 20, startsAt: now - 2 * HOUR, resetsAt: now + 3 * HOUR },
    // Red, but it lasts: only then the panel says so.
    { id: 'red', label, usedPercent: 90, startsAt: now - 4.75 * HOUR, resetsAt: now + 0.25 * HOUR }
  ]
  for (const [status, expected] of [
    ['ok', 1],
    ['error', 0]
  ] as const) {
    const host = mockHost({ requests: { 'usage.get': () => snap({ providers: [{ ...providers[0], status, windows }] }) } })
    const view = await mount(panel, { host, locale: 'ja' })
    assert.equal(view.findAll({ text: /このペースだと .+ ごろ上限に達します/ }).length, expected)
    assert.equal(view.findAll({ text: /約 95% 使用/ }).length, expected)
    assert.equal(view.findAll({ text: /約 \d+% 使用/ }).length, expected)
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.warnings, [])
    await view.unmount()
  }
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

test('says when a service was read only if asked to, or when its numbers are old', async () => {
  const fetched = async (over: Partial<UsageSnapshot>) => {
    const host = mockHost({ requests: { 'usage.get': () => snap(over) } })
    const view = await mount(panel, { host, locale: 'en-US' })
    const found = view.findAll({ text: /^Fetched/ }).length
    await view.unmount()
    return found
  }
  const { providers } = snap()
  assert.equal(await fetched({}), 0)
  assert.equal(await fetched({ showFetched: true }), 2)
  // Numbers left from an earlier refresh.
  assert.equal(await fetched({ providers: [{ ...providers[0], status: 'error' }, providers[1]] }), 1)
})

test('names the source and the plan of a service, unless told not to', async () => {
  for (const showSource of [true, false]) {
    const host = mockHost({ requests: { 'usage.get': () => snap({ showSource }) } })
    const view = await mount(panel, { host, locale: 'ja' })
    const cards = view.findAll({ type: 'Card' }).map(({ props }) => [props.title, props.description])
    const names = view.findAll({ type: 'Heading' }).map((h) => h.text)
    if (showSource) {
      assert.deepEqual(cards, [['Claude', 'Claude Code · サブスクリプション'], ['ChatGPT', 'Codex']])
      assert.deepEqual(names, ['AI 使用量'])
    } else {
      assert.deepEqual(cards, [[undefined, undefined], [undefined, undefined]])
      assert.deepEqual(names, ['AI 使用量', 'Claude', 'ChatGPT'])
    }
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.warnings, [])
    await view.unmount()
  }
})

test('takes an API key, sends it once and forgets it', async () => {
  const asked: unknown[] = []
  const withZai = (state: ServiceState) =>
    snap({
      services: PROVIDER_IDS.map((id) =>
        id === 'zai' ? { id, shown: true, state, hasKey: state === 'ok' } : { id, shown: false, state: 'missing' }
      )
    })
  const host = mockHost({
    requests: {
      'usage.get': () => withZai('needsKey'),
      'usage.key': (input) => {
        asked.push(input)
        return withZai(input.key === null ? 'needsKey' : 'ok')
      }
    }
  })
  const view = await mount(panel, { host, locale: 'en-US' })
  await view.toggle({ type: 'Collapsible' })
  assert.equal(view.findAll({ type: 'Input' }).length, 1)
  await view.type({ label: 'API key for Z.ai' }, 'secret-key-123')
  await view.press({ text: 'Save' })
  assert.deepEqual(asked, [{ id: 'zai', key: 'secret-key-123' }])
  assert.ok(view.find({ text: 'Key set' }))
  assert.equal(view.findAll({ type: 'Input' }).length, 0)
  await view.press({ text: 'Remove key' })
  assert.deepEqual(asked[1], { id: 'zai', key: null })
  assert.equal(view.valueOf({ label: 'API key for Z.ai' }), '')
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  await view.unmount()
})

test('a key that cannot be saved stays in the field, with the reason', async () => {
  const services = PROVIDER_IDS.map((id) => ({ id, shown: id === 'zai', state: 'needsKey' as const }))
  const host = mockHost({
    requests: {
      'usage.get': () => snap({ services }),
      'usage.key': () => {
        throw hostError('unavailable', 'no key store')
      }
    }
  })
  const view = await mount(panel, { host, locale: 'en-US' })
  await view.toggle({ type: 'Collapsible' })
  await view.type({ label: 'API key for Z.ai' }, 'secret-key-123')
  await view.press({ text: 'Save' })
  assert.ok(view.find({ label: 'Could not update the key' }) ?? view.find({ text: 'Could not update the key' }))
  assert.equal(view.valueOf({ label: 'API key for Z.ai' }), 'secret-key-123')
  // An ordinary update does not hide the reason.
  await view.post('usage.changed', snap({ services }))
  assert.ok(view.find({ text: 'no key store' }))
  await view.unmount()
})

test('the warning about the worker goes away once the worker speaks', async () => {
  const host = mockHost({
    requests: {
      'usage.get': () => {
        throw hostError('timeout', 'too slow')
      }
    }
  })
  const view = await mount(panel, { host, locale: 'en-US' })
  assert.ok(view.find({ text: 'too slow' }))
  await view.post('usage.changed', snap())
  assert.equal(view.find({ text: 'too slow' }), null)
  assert.ok(view.find({ text: '28%' }))
  await view.unmount()
})
