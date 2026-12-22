import type { OrcaWorkerApi } from 'orca/worker'
import { assert, mockHost, mountWorker, test, type MockHost } from 'orca/testing'
import { UsageError } from './cli'
import { msg, tr } from './i18n'
import { PROVIDER_IDS, PROVIDERS, type ProviderId, type Reading, type UsageSnapshot } from './protocol'
import { deactivate, start, statusText, statusTooltip, type Fetchers } from './worker'

const ok = (used: number) => async (): Promise<Reading> => ({
  windows: [{ id: 'w', label: msg('window.hours', { n: 5 }), usedPercent: used, resetsAt: null }],
  notes: []
})
const failing = (state: UsageError['state'], text = state) => async (): Promise<Reading> => {
  throw new UsageError(state, text)
}

/** Fetchers for every service; the ones not given are not installed. */
const only = (some: Partial<Fetchers>): Fetchers => ({
  ...(Object.fromEntries(PROVIDER_IDS.map((id) => [id, failing('missing')])) as Fetchers),
  ...some
})

const mountWith = (fetchers: Fetchers, host?: MockHost) =>
  mountWorker({ default: (orca: OrcaWorkerApi) => start(orca, fetchers), deactivate }, { host: host ?? mockHost() })

const ids = (s: UsageSnapshot) => s.providers.map((p) => p.id)
const stateOf = (s: UsageSnapshot, id: ProviderId) => s.services.find((v) => v.id === id)?.state
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

test('shows the services that are signed in, and lists the others with the reason', async () => {
  const worker = await mountWith(
    only({
      claude: ok(28),
      codex: async () => {
        throw new Error('network down')
      },
      gemini: failing('signedOut'),
      copilot: ok(12),
      amp: failing('unavailable')
    })
  )
  try {
    const s = await worker.request('usage.refresh')
    assert.deepEqual(ids(s), ['claude', 'codex', 'copilot'])
    assert.equal(s.providers[1].error, 'network down')
    assert.deepEqual(
      s.services.map((v) => [v.id, v.state]),
      [
        ['claude', 'ok'],
        ['codex', 'error'],
        ['gemini', 'signedOut'],
        ['copilot', 'ok'],
        ['grok', 'missing'],
        ['amp', 'unavailable']
      ]
    )
    assert.equal(statusText(s, 'en'), 'Claude 28% · GPT ! · Copilot 12%')
    assert.equal(s.refreshing, false)
    assert.equal(worker.posts.at(-1)?.event, 'usage.changed')
    assert.equal((worker.posts.at(-1)?.payload as UsageSnapshot).refreshing, false)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('a service appears by itself once it is signed in', async () => {
  let signedIn = false
  const worker = await mountWith(only({ grok: () => (signedIn ? ok(7) : failing('signedOut'))() }))
  try {
    assert.deepEqual(ids(await worker.request('usage.refresh')), [])
    signedIn = true
    assert.deepEqual(ids(await worker.request('usage.refresh')), ['grok'])
  } finally {
    await worker.deactivate()
  }
})

test('a failure keeps the last good numbers, a lost sign-in for a day', async () => {
  const day = 24 * 3600_000
  let answer = ok(40)
  const host = mockHost()
  const worker = await mountWith(only({ claude: () => answer() }), host)
  try {
    await worker.request('usage.refresh')
    for (const state of ['error', 'signedOut'] as const) {
      answer = failing(state)
      const s = await worker.request('usage.refresh')
      assert.equal(s.providers[0].status, 'error')
      assert.equal(s.providers[0].windows[0].usedPercent, 40)
    }
  } finally {
    await worker.deactivate()
  }
  const stored = host.data().storage.snapshot as UsageSnapshot
  stored.providers[0].fetchedAt -= day
  const later = await mountWith(only({ claude: failing('signedOut') }), mockHost({ storage: { snapshot: stored } }))
  try {
    assert.deepEqual(ids(await later.request('usage.refresh')), [])
  } finally {
    await later.deactivate()
  }
})

test('hiding a service stops asking it, and showing it asks at once', async () => {
  const asked: ProviderId[] = []
  const counted = Object.fromEntries(
    PROVIDER_IDS.map((id) => [
      id,
      () => {
        asked.push(id)
        return ok(10)()
      }
    ])
  ) as Fetchers
  const host = mockHost({ settings: { enableAmp: false } })
  const worker = await mountWith(counted, host)
  try {
    await worker.request('usage.refresh')
    assert.deepEqual(asked, ['claude', 'codex', 'gemini', 'copilot', 'grok'])

    const hidden = await worker.request('usage.show', { id: 'codex', shown: false })
    assert.ok(!ids(hidden).includes('codex'))
    assert.equal(hidden.services.find((v) => v.id === 'codex')?.shown, false)
    assert.equal(host.data().settings.enableCodex, false)

    asked.length = 0
    await worker.request('usage.refresh')
    assert.ok(!asked.includes('codex') && !asked.includes('amp'))

    asked.length = 0
    await worker.request('usage.show', { id: 'amp', shown: true })
    await settle()
    assert.deepEqual(asked, ['amp'])
    assert.ok(ids(await worker.request('usage.get', {})).includes('amp'))
    await assert.rejects(worker.request('usage.show', { id: 'other' as ProviderId, shown: true }))
  } finally {
    await worker.deactivate()
  }
})

test('a change made during a refresh is not lost', async () => {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  const worker = await mountWith(only({ claude: () => held.then(ok(5)), copilot: ok(3) }), mockHost({ settings: { enableCopilot: false } }))
  try {
    const refreshing = worker.request('usage.refresh')
    await worker.request('usage.show', { id: 'copilot', shown: true })
    await settle()
    // Copilot does not wait for the slow one.
    assert.deepEqual(ids(await worker.request('usage.get', {})), ['copilot'])
    await worker.request('usage.show', { id: 'claude', shown: false })
    release()
    assert.deepEqual(ids(await refreshing), ['copilot'])
  } finally {
    await worker.deactivate()
  }
})

test("speaks Orca's language unless the setting says otherwise, and reads 0.1 snapshots", async () => {
  const old = {
    updatedAt: Date.now(),
    refreshing: false,
    providers: [
      { id: 'claude', name: 'Claude', source: 'Claude Code', plan: 'サブスクリプション', status: 'ok', fetchedAt: Date.now(), notes: [], windows: [] }
    ]
  }
  const host = mockHost({ storage: { snapshot: old } })
  const worker = await mountWith(only({}), host)
  const tooltip = () => (host.callsOf('statusBar.update').at(-1) as { tooltip: string }).tooltip
  try {
    const s = await worker.request('usage.get', { locale: 'ja' })
    assert.deepEqual(ids(s), ['claude'])
    assert.equal(s.services.length, PROVIDER_IDS.length)
    await settle()
    assert.match(tooltip(), /クリックで再取得/)
    await worker.request('usage.get', { locale: 'en-US' })
    await settle()
    assert.match(tooltip(), /Click to refresh/)
  } finally {
    await worker.deactivate()
  }
})

test('the status bar text and tooltip stay within what Orca accepts', async () => {
  const many = async (): Promise<Reading> => ({
    plan: msg('plan.subscription'),
    windows: [1, 2, 3].map((n) => ({
      id: String(n),
      label: msg('window.weeklyModel', { model: `Model ${n}` }),
      usedPercent: 97 + n,
      resetsAt: null,
      group: 'A group of models with a long name'
    })),
    notes: []
  })
  const host = mockHost()
  const worker = await mountWith(Object.fromEntries(PROVIDER_IDS.map((id) => [id, many])) as Fetchers, host)
  try {
    const s = await worker.request('usage.refresh')
    for (const lang of ['ja', 'en'] as const) {
      assert.equal(statusText(s, lang), 'Claude 100% GPT 100% Gemini 100% Copilot 100% Grok 100% Amp 100%')
      const tooltip = statusTooltip(s, lang)
      assert.ok(tooltip.length <= 256, String(tooltip.length))
      for (const id of PROVIDER_IDS) assert.ok(tooltip.includes(`${PROVIDERS[id].name}: 100%`))
      assert.ok(tooltip.endsWith(tr(lang, msg('clickToRefresh'))))
    }
    assert.deepEqual(worker.refusals, [])
    assert.deepEqual(worker.logs.filter((l) => l.includes('failed')), [])
  } finally {
    await worker.deactivate()
  }
})
