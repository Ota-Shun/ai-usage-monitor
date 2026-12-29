import type { OrcaWorkerApi } from 'orca/worker'
import { assert, mockHost, mountWorker, test, type MockHost } from 'orca/testing'
import { UsageError } from './cli'
import { msg, tr } from './i18n'
import { PROVIDER_IDS, PROVIDERS, type ProviderId, type Reading, type UsageSnapshot } from './protocol'
import { alerts, alertView, deactivate, isDue, start, statusText, statusTooltip, type Fetchers } from './worker'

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

/** With `tickMs`, the worker refreshes by itself, as it does in Orca. */
const mountWith = (fetchers: Fetchers, host?: MockHost, tickMs?: number) =>
  mountWorker(
    {
      default: (orca: OrcaWorkerApi) => {
        // The worker hears this as it hears the person changing a setting.
        changeSetting = (key, value) => orca.settings.set(key, value)
        start(orca, { fetchers, tickMs })
      },
      deactivate
    },
    { host: host ?? mockHost() }
  )
let changeSetting: (key: string, value: string | boolean) => Promise<void>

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
      s.services.filter((v) => v.shown).map((v) => [v.id, v.state]),
      [
        ['claude', 'ok'],
        ['codex', 'error'],
        ['gemini', 'signedOut'],
        ['copilot', 'ok'],
        ['grok', 'missing'],
        ['amp', 'unavailable'],
        ['muse', 'missing']
      ]
    )
    assert.deepEqual(s.services.map((v) => v.id), [...PROVIDER_IDS])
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
    // Those without a CLI to ask wait until the person switches them on.
    assert.deepEqual(asked, ['claude', 'codex', 'gemini', 'copilot', 'grok', 'muse'])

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
  const host = mockHost({ storage: { snapshot: old }, settings: { statusBar: 'always' } })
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
  const everything = Object.fromEntries(PROVIDER_IDS.map((id) => [PROVIDERS[id].setting, true]))
  const host = mockHost({ settings: { ...everything, statusBar: 'always' } })
  const worker = await mountWith(Object.fromEntries(PROVIDER_IDS.map((id) => [id, many])) as Fetchers, host)
  try {
    const s = await worker.request('usage.refresh')
    for (const lang of ['ja', 'en'] as const) {
      assert.equal(statusText(s, lang), 'Claude 100% GPT 100% Gemini 100% Copilot 100% Grok 100% +10')
      const tooltip = statusTooltip(s, lang)
      assert.ok(tooltip.length <= 256, String(tooltip.length))
      const lines = tooltip.split('\n')
      assert.equal(lines.at(-1), tr(lang, msg('clickToRefresh')))
      assert.equal(lines.at(-2), `+${PROVIDER_IDS.length - (lines.length - 2)}`)
      for (const line of lines.slice(0, -2)) assert.match(line, /: 100% /)
    }
    // The ones closest to their limit stay, in the usual order.
    s.providers.forEach((p, i) => (p.windows = [{ ...p.windows[0], usedPercent: 10 + i }]))
    assert.equal(statusText(s, 'en'), 'OpenCode 20% Mistral 21% Z.ai 22% MiniMax 23% DeepSeek 24% +10')
    assert.deepEqual(worker.refusals, [])
    assert.deepEqual(worker.logs.filter((l) => l.includes('failed')), [])
  } finally {
    await worker.deactivate()
  }
})

/** A 5-hour window that is `hours` old. */
const session = (usedPercent: number, hours: number) => async (): Promise<Reading> => {
  const startsAt = Date.now() - hours * 3600_000
  const label = msg('window.session')
  return { windows: [{ id: 's', label, usedPercent, startsAt, resetsAt: startsAt + 5 * 3600_000 }], notes: [] }
}

test('the status bar item stays away until a limit is about to run out', async () => {
  let claude = session(20, 2.5)
  const host = mockHost({ settings: { language: 'en' } })
  const worker = await mountWith(only({ claude: () => claude(), codex: session(90, 4.9) }), host)
  const last = () => host.callsOf('statusBar.update').at(-1) as { visible: boolean; text: string; tone: string; tooltip: string }
  try {
    await worker.request('usage.refresh')
    assert.equal(last().visible, false)
    // Half of it in one hour: the rest lasts another hour.
    claude = session(50, 1)
    await worker.request('usage.refresh')
    assert.equal(last().visible, true)
    assert.equal(last().text, 'Claude limit in ~1 h')
    assert.equal(last().tone, 'warning')
    assert.match(last().tooltip, /^At the current pace\nClaude Session \(5-hour\): 50% · limit in ~1 h\nClick to refresh$/)
    claude = session(100, 3)
    await worker.request('usage.refresh')
    assert.equal(last().text, 'Claude limit reached')
    assert.equal(last().tone, 'danger')
    // Numbers that could not be read again raise no alarm.
    claude = failing('error') as typeof claude
    await worker.request('usage.refresh')
    assert.equal(last().visible, false)

    claude = session(50, 1)
    await worker.request('usage.refresh')
    await changeSetting('statusBar', 'never')
    await settle()
    assert.equal(last().visible, false)
    await changeSetting('statusBar', 'always')
    await settle()
    assert.equal(last().visible, true)
    assert.equal(last().text, 'Claude 50% · GPT 90%')
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('warnings fit into the status bar, the soonest first to stay', async () => {
  const everything = Object.fromEntries(PROVIDER_IDS.map((id) => [PROVIDERS[id].setting, true]))
  const fetchers = Object.fromEntries(PROVIDER_IDS.map((id, i) => [id, session(50 + i, 1)])) as Fetchers
  const worker = await mountWith({ ...fetchers, claude: session(100, 1) }, mockHost({ settings: everything }))
  try {
    const list = alerts(await worker.request('usage.refresh'))
    assert.equal(list.length, PROVIDER_IDS.length)
    for (const lang of ['ja', 'en'] as const) {
      const { text, tooltip } = alertView(list, lang)
      assert.ok(text.length <= 64 && tooltip.length <= 256, `${text.length} ${tooltip.length}`)
      assert.match(text, /^Claude .*DeepSeek .*\+1\d$/)
      assert.equal(tooltip.split('\n').at(-1), tr(lang, msg('clickToRefresh')))
    }
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('restarting Orca refreshes at once, unless the numbers are from just now', async () => {
  const stored = (age: number) => ({
    updatedAt: Date.now() - age,
    providers: [],
    services: PROVIDER_IDS.map((id) => ({ id, shown: true, state: 'missing' }))
  })
  for (const [age, expected] of [
    [2 * 60_000, 1],
    [10_000, 0]
  ]) {
    let asked = 0
    const claude = () => {
      asked++
      return ok(9)()
    }
    const host = mockHost({ storage: { snapshot: stored(age) } })
    const worker = await mountWith(only({ claude }), host, 10)
    try {
      await settle()
      await settle()
      // Several ticks have passed: none of them asks again before the interval is over.
      assert.equal(asked, expected, `${age} ms old`)
    } finally {
      await worker.deactivate()
    }
  }
})

test('a refresh is due by the clock', () => {
  const now = Date.UTC(2026, 11, 30)
  assert.equal(isDue(null, 5, now), true)
  assert.equal(isDue(now - 4 * 60_000, 5, now), false)
  assert.equal(isDue(now - 5 * 60_000, 5, now), true)
  assert.equal(isDue(now + 60_000, 5, now), true)
})

test('the worker refreshes by itself when the numbers get old', async () => {
  let asked = 0
  const claude = () => {
    asked++
    return ok(9)()
  }
  const host = mockHost()
  const worker = await mountWith(only({ claude }), host, 5)
  const now = Date.now
  try {
    await settle()
    assert.equal(asked, 1)
    // Five minutes later, or after a sleep of any length.
    Date.now = () => now() + 5 * 60_000
    await settle()
    assert.equal(asked, 2)
  } finally {
    Date.now = now
    await worker.deactivate()
  }
})

test('tells the panel what each card should show', async () => {
  for (const [settings, expected] of [
    [{}, [false, true]],
    [{ showFetchedAt: true, showSource: false }, [true, false]]
  ] as const) {
    const worker = await mountWith(only({ claude: ok(1) }), mockHost({ settings }))
    try {
      const s = await worker.request('usage.refresh')
      assert.deepEqual([s.showFetched, s.showSource], expected)
    } finally {
      await worker.deactivate()
    }
  }
})

test('keeps an API key in the encrypted store only, and removes it again', async () => {
  const KEY = 'secret-key-123'
  const host = mockHost({ settings: { enableDeepseek: true } })
  const deepseek = async () => {
    if (!host.data().secrets['key.deepseek']) throw new UsageError('needsKey', msg('error.needsKey'))
    return { windows: [], notes: [msg('note.balance', { left: '4.50', currency: 'USD' })] }
  }
  const worker = await mountWith(only({ deepseek }), host)
  try {
    const before = await worker.request('usage.refresh')
    assert.equal(stateOf(before, 'deepseek'), 'needsKey')
    assert.deepEqual(ids(before), [])

    await worker.request('usage.key', { id: 'deepseek', key: ` ${KEY} ` })
    await settle()
    const s = await worker.request('usage.get', {})
    assert.deepEqual(ids(s), ['deepseek'])
    // A balance is no percentage: the tooltip tells it, the status bar text does not.
    assert.equal(statusText(s, 'en'), 'AI Usage')
    assert.match(statusTooltip(s, 'en'), /Balance: 4\.50 USD/)
    assert.deepEqual(host.data().secrets, { 'key.deepseek': KEY })
    const seen = JSON.stringify([worker.posts, worker.logs, host.data().storage, host.data().settings, host.callsOf('statusBar.update')])
    assert.ok(!seen.includes(KEY))

    // It can be removed while the service is hidden, without asking the service once more.
    const hidden = await worker.request('usage.show', { id: 'deepseek', shown: false })
    assert.equal(hidden.services.find((v) => v.id === 'deepseek')?.hasKey, true)
    const removed = await worker.request('usage.key', { id: 'deepseek', key: null })
    assert.equal(removed.services.find((v) => v.id === 'deepseek')?.hasKey, undefined)
    assert.deepEqual(host.data().secrets, {})
    await worker.request('usage.show', { id: 'deepseek', shown: true })
    await settle()
    assert.equal(stateOf(await worker.request('usage.get', {}), 'deepseek'), 'needsKey')

    for (const [id, key] of [
      ['claude', KEY],
      ['deepseek', 'two words'],
      ['deepseek', '']
    ] as const) {
      await assert.rejects(worker.request('usage.key', { id, key }))
    }
    assert.deepEqual(host.data().secrets, {})
  } finally {
    await worker.deactivate()
  }
})

test('each site of a service has its own key, and forgets the numbers of the other', async () => {
  const host = mockHost({ settings: { enableZai: true }, secrets: { 'key.zai': 'global-key-123' } })
  const asked: string[] = []
  const zai = async () => {
    asked.push(String(host.data().settings.zaiRegion ?? 'global'))
    if (host.data().settings.zaiRegion === 'cn') throw new UsageError('needsKey', msg('error.needsKey'))
    return ok(50)()
  }
  const worker = await mountWith(only({ zai }), host)
  try {
    const before = await worker.request('usage.refresh')
    assert.deepEqual(ids(before), ['zai'])
    assert.equal(before.services.find((v) => v.id === 'zai')?.hasKey, true)
    await changeSetting('zaiRegion', 'cn')
    await settle()
    const after = await worker.request('usage.get', {})
    assert.deepEqual(ids(after), [])
    assert.equal(after.services.find((v) => v.id === 'zai')?.hasKey, undefined)
    assert.deepEqual(asked, ['global', 'cn'])
    await worker.request('usage.key', { id: 'zai', key: 'china-key-123' })
    assert.deepEqual(host.data().secrets, { 'key.zai': 'global-key-123', 'key.zai.cn': 'china-key-123' })
  } finally {
    await worker.deactivate()
  }
})

test('asking for all again while all are being asked joins in', async () => {
  let quick = 0
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  const worker = await mountWith(
    only({
      claude: () => held.then(ok(5)),
      copilot: () => {
        quick++
        return ok(3)()
      }
    }),
    mockHost(),
    5
  )
  try {
    await settle()
    const again = [worker.request('usage.refresh'), worker.request('usage.refresh')]
    await settle()
    release()
    await Promise.all(again)
    assert.equal(quick, 1)
  } finally {
    await worker.deactivate()
  }
})

test('a slow service does not hold up a change of its path or of another service', async () => {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  let asked = 0
  const claude = () => {
    asked++
    return asked === 1 ? held.then(ok(5)) : ok(6)()
  }
  const worker = await mountWith(only({ claude, copilot: ok(3) }), mockHost({ settings: { enableCopilot: false } }))
  try {
    const first = worker.request('usage.refresh')
    await settle()
    await changeSetting('claudePath', 'C:/other/claude.exe')
    // Answers although Claude's first question is still on its way.
    await worker.request('usage.show', { id: 'copilot', shown: true })
    await settle()
    assert.deepEqual(ids(await worker.request('usage.get', {})), ['copilot'])
    release()
    await first
    await settle()
    const s = await worker.request('usage.get', {})
    assert.equal(asked, 2)
    assert.equal(s.providers.find((p) => p.id === 'claude')?.windows[0].usedPercent, 6)
  } finally {
    await worker.deactivate()
  }
})

test('a failure keeps the last balance, and never looks like room to spare', async () => {
  const host = mockHost({ settings: { enableDeepseek: true, statusBar: 'always' } })
  const tone = () => (host.callsOf('statusBar.update').at(-1) as { tone: string }).tone
  const balance = msg('note.balance', { left: '4.50', currency: 'USD' })
  let answer: () => Promise<Reading> = failing('error')
  const worker = await mountWith(only({ deepseek: () => answer() }), host)
  try {
    await worker.request('usage.refresh')
    assert.equal(tone(), 'warning')
    answer = async () => ({ windows: [], notes: [balance] })
    await worker.request('usage.refresh')
    assert.equal(tone(), 'neutral')
    answer = failing('error')
    await worker.request('usage.refresh')
    const s = await worker.request('usage.refresh')
    assert.equal(s.providers[0].status, 'error')
    assert.deepEqual(s.providers[0].notes, [balance, msg('note.stale')])
  } finally {
    await worker.deactivate()
  }
})

test('the answer to an old key never shows once the key has changed', async () => {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  const host = mockHost({ settings: { enableZai: true }, secrets: { 'key.zai': 'first-key-123' } })
  const zai = () => (host.data().secrets['key.zai'] === 'first-key-123' ? held.then(ok(77)) : failing('needsKey')())
  const worker = await mountWith(only({ zai }), host)
  try {
    const first = worker.request('usage.refresh')
    await settle()
    const after = await worker.request('usage.key', { id: 'zai', key: null })
    assert.equal(after.services.find((v) => v.id === 'zai')?.hasKey, undefined)
    release()
    await first
    await settle()
    assert.equal(stateOf(await worker.request('usage.get', {}), 'zai'), 'needsKey')
    assert.ok(!JSON.stringify([worker.posts, host.data().storage]).includes('"usedPercent":77'))
  } finally {
    await worker.deactivate()
  }
})
