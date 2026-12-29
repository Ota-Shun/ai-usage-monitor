/// <reference types="node" />
// The answers below follow the formats Orca's own usage meters read (stablyai/orca, src/main/rate-limits).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { assert, test } from 'orca/testing'
import { UsageError } from './cli'
import { tr } from './i18n'
import type { ProviderId, Reading } from './protocol'
import {
  parseCursorPeriod,
  parseCursorRequests,
  parseCursorSummary,
  parseDeepseekBalance,
  parseGeminiQuota,
  parseKimiUsage,
  parseMinimaxRemains,
  parseMistralBudget,
  parseOpencodeUsage,
  parseZaiQuota,
  readCursorDatabase,
  readCursorToken,
  readFromWeb
} from './web'

const labels = (r: Pick<Reading, 'windows'>) => r.windows.map((w) => [tr('ja', w.label), w.usedPercent])
const stateOf = (state: string) => (e: unknown) => e instanceof UsageError && e.state === state

// ---------------------------------------------------------------- the answers

test('parses the usage of Kimi, with and without a weekly limit', () => {
  const session = { window: { duration: 300, timeUnit: 'TIME_UNIT_MINUTE' }, detail: { limit: '100', remaining: '88', resetTime: '2026-12-25T08:15:12Z' } }
  const usage = { limit: '100', remaining: '60', resetTime: '2026-12-28T07:15:12Z' }
  assert.deepEqual(labels(parseKimiUsage({ usage, limits: [session] })), [
    ['5時間枠', 12],
    ['週間枠', 40]
  ])
  const monthly = parseKimiUsage({
    usage,
    limits: [session],
    usages: { limit_month_total: { used_ratio: 0.0753, reset_time: '2027-01-22T07:15:12Z' } }
  })
  assert.deepEqual(labels(monthly), [
    ['5時間枠', 12],
    ['月間枠', 7.5]
  ])
  assert.equal(monthly.windows[1].resetsAt, Date.UTC(2027, 0, 22, 7, 15, 12))
  assert.throws(() => parseKimiUsage({}), stateOf('unavailable'))
})

test('parses the quota of Gemini CLI, once for models that share a bucket', () => {
  const resetTime = '2026-12-31T00:00:00Z'
  const r = parseGeminiQuota({
    buckets: [
      { modelId: 'gemini-4-pro-preview', remainingFraction: 0.75, resetTime },
      { modelId: 'gemini-4-pro', remainingFraction: 0.75, resetTime },
      { modelId: 'gemini-4-flash', remainingFraction: 1, resetTime },
      { modelId: 'broken' }
    ]
  })
  assert.deepEqual(labels(r), [
    ['gemini-4-pro', 25],
    ['gemini-4-flash', 0]
  ])
  // Right after a reset every model is at 0%: they are still different models.
  const unused = ['gemini-4-pro', 'gemini-4-flash-001', 'gemini-4-flash', 'gemini-4-flash-lite', 'gemini-4-pro-preview-12-01', '']
  assert.deepEqual(labels(parseGeminiQuota({ buckets: unused.map((modelId) => ({ modelId, remainingFraction: 1, resetTime })) })), [
    ['gemini-4-pro', 0],
    ['gemini-4-flash', 0],
    ['gemini-4-flash-lite', 0]
  ])
  assert.throws(() => parseGeminiQuota({ buckets: [] }), stateOf('unavailable'))
})

test('parses the usage of OpenCode Go and Mistral Vibe', () => {
  const go = parseOpencodeUsage({
    usage: { rolling: { percent: 12.34, resetsAt: '2026-12-30T10:00:00Z' }, weekly: { percent: 3 }, monthly: { percent: 1 } }
  })
  assert.deepEqual(labels(go), [
    ['5時間枠', 12.3],
    ['週間枠', 3],
    ['月間枠', 1]
  ])
  const vibe = parseMistralBudget({ vibe_budget: { usage_percentage: 42, initial_budget: 100, reset_at: '2027-01-01T00:00:00Z' } })
  assert.deepEqual(labels(vibe), [['月間枠', 42]])
  assert.throws(() => parseMistralBudget({ vibe_budget: { usage_percentage: 0, initial_budget: 0 } }), stateOf('unavailable'))
})

test('parses the quota of Z.ai, and never repeats what it said about a failure', () => {
  const r = parseZaiQuota({
    success: true,
    data: {
      level: 'pro',
      limits: [
        { type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 20, nextResetTime: 1798186512241 },
        { type: 'TOKENS_LIMIT', unit: 6, number: 1, usage: 1000, currentValue: 50 },
        { type: 'TIME_LIMIT', unit: 5, number: 1, usage: 100, currentValue: 7 }
      ]
    }
  })
  assert.equal(r.plan, 'Pro')
  assert.deepEqual(labels(r), [
    ['5時間枠', 20],
    ['週間枠', 5],
    ['ツール (月間)', 7]
  ])
  assert.equal(r.windows[0].resetsAt, 1798186512241)
  assert.throws(
    () => parseZaiQuota({ success: false, code: 500, msg: 'bad key secret-123' }),
    (e) => e instanceof UsageError && !JSON.stringify(e.text).includes('secret-123')
  )
})

test('parses the limits of MiniMax', () => {
  const now = Date.UTC(2026, 11, 30)
  const r = parseMinimaxRemains(
    {
      base_resp: { status_code: 0 },
      model_remains: [
        {
          model_name: 'MiniMax-M3',
          current_interval_remaining_percent: 70,
          end_time: now + 1000,
          current_weekly_remaining_percent: '95%',
          weekly_remains_time: 5000
        }
      ]
    },
    now
  )
  assert.deepEqual(labels(r), [
    ['5時間枠', 30],
    ['週間枠', 5]
  ])
  assert.deepEqual(r.windows.map((w) => w.resetsAt), [now + 1000, now + 5000])
  const noTime = { current_interval_remaining_percent: 70, end_time: 0, current_weekly_remaining_percent: 95, weekly_end_time: -1, weekly_remains_time: -1 }
  assert.deepEqual(parseMinimaxRemains({ model_remains: [noTime] }, now).windows.map((w) => w.resetsAt), [null, null])
  assert.throws(() => parseMinimaxRemains({ base_resp: { status_code: 1004 } }), stateOf('error'))
  assert.throws(() => parseMinimaxRemains({ model_remains: [{ current_interval_remaining_percent: -1 }] }), stateOf('unavailable'))
})

test('shows the balance of DeepSeek, which has no limit', () => {
  const r = parseDeepseekBalance({ is_available: true, balance_infos: [{ currency: 'USD', total_balance: '4.5' }] })
  assert.deepEqual(r.windows, [])
  assert.deepEqual(r.notes.map((n) => tr('ja', n)), ['残高: 4.50 USD'])
})

test('parses the plans of Cursor', () => {
  const r = parseCursorSummary({
    membershipType: 'pro_plus',
    billingCycleEnd: '2027-01-15T00:00:00Z',
    individualUsage: {
      plan: { enabled: true, used: 2000, limit: 2000, totalPercentUsed: 61, autoPercentUsed: 40, apiPercentUsed: 90 },
      onDemand: { enabled: true, used: 5, limit: 50 }
    }
  })
  assert.equal(r.plan, 'Pro plus')
  assert.deepEqual(labels(r), [
    ['プラン枠', 61],
    ['Cursor のモデル', 40],
    ['その他のモデル', 90],
    ['従量課金の上限', 10]
  ])
  assert.equal(r.windows[0].resetsAt, Date.UTC(2027, 0, 15))
  const team = parseCursorSummary({ individualUsage: { overall: { enabled: true, used: 1, limit: 4 } } })
  assert.deepEqual(labels(team), [['プラン枠', 25]])
  const period = parseCursorPeriod({ billingCycleEnd: '1800000000000', planUsage: { totalPercentUsed: 8 } })
  assert.deepEqual(period.map((w) => [w.usedPercent, w.resetsAt]), [[8, 1800000000000]])
  const old = parseCursorRequests({ 'gpt-4': { numRequests: 125, maxRequestUsage: 500 }, startOfMonth: '2026-12-31T00:00:00Z' })
  assert.deepEqual(old.map((w) => [w.usedPercent, w.resetsAt]), [[25, Date.UTC(2027, 0, 31)]])
})

// ---------------------------------------------------------------- asking

const HOUR = 3600_000
const jwt = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`
type Sent = { url: string; headers: Record<string, string>; redirect?: string }

/** Answers every request from `answers`, by the start of its address; nothing leaves this computer. */
async function online(answers: Record<string, { status?: number; body?: unknown }>, run: () => Promise<void>): Promise<Sent[]> {
  const sent: Sent[] = []
  const real = globalThis.fetch
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, headers: init.headers as Record<string, string>, redirect: init.redirect })
    const key = Object.keys(answers).find((k) => url.startsWith(k))
    if (!key) throw new TypeError('fetch failed')
    return new Response(JSON.stringify(answers[key].body ?? {}), { status: answers[key].status ?? 200 })
  }) as typeof fetch
  try {
    await run()
  } finally {
    globalThis.fetch = real
  }
  return sent
}

/** Runs with a home folder of its own, holding `files`. */
async function atHome(files: Record<string, unknown>, run: (home: string) => Promise<void>): Promise<void> {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-usage-monitor-'))
  const names = ['HOME', 'USERPROFILE', 'APPDATA', 'XDG_CONFIG_HOME'] as const
  const before = names.map((n) => process.env[n])
  Object.assign(process.env, { HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'config'), XDG_CONFIG_HOME: path.join(home, 'config') })
  try {
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(home, name)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, JSON.stringify(content))
    }
    await run(home)
  } finally {
    names.forEach((n, i) => (before[i] === undefined ? delete process.env[n] : (process.env[n] = before[i])))
    fs.rmSync(home, { recursive: true, force: true })
  }
}

const noKey = async () => null
const ask = (id: ProviderId, key: string | null = null) => readFromWeb(id, async () => key, 'global')
/** What the person would read when asking fails. */
async function reasonOf(job: Promise<unknown>): Promise<{ state: string; text: string }> {
  const e = await job.then(() => null, (reason: unknown) => reason)
  assert(e instanceof UsageError, `expected a UsageError, not ${String(e)}`)
  return { state: e.state, text: tr('en', e.text) }
}

test('a service that needs a key is not asked without one', async () => {
  const sent = await online({}, async () => {
    for (const id of ['opencode', 'mistral', 'zai', 'minimax', 'deepseek'] as const) {
      assert.equal((await reasonOf(readFromWeb(id, noKey, 'global'))).state, 'needsKey')
    }
  })
  assert.deepEqual(sent, [])
})

test('a key goes only to its own service, never after a redirect, and never into a message', async () => {
  const KEY = 'secret-key-123'
  const sent = await online(
    {
      'https://api.deepseek.com/': { body: { balance_infos: [{ currency: 'CNY', total_balance: 1 }] } },
      'https://api.mistral.ai/': { status: 401, body: { message: `wrong key ${KEY}` } },
      'https://opencode.ai/': { status: 302 },
      'https://api.z.ai/': { status: 500, body: { message: KEY } },
      'https://www.minimaxi.com/': { status: 429 }
    },
    async () => {
      assert.equal((await ask('deepseek', KEY)).notes.length, 1)
      const failures = [
        await reasonOf(ask('mistral', KEY)),
        await reasonOf(ask('opencode', KEY)),
        await reasonOf(ask('zai', KEY)),
        await reasonOf(readFromWeb('minimax', async () => KEY, 'cn')),
        await reasonOf(ask('minimax', KEY))
      ]
      assert.deepEqual(failures.map((f) => f.text), [
        'The API key was not accepted. Please check it',
        'opencode.ai returned an error (302)',
        'api.z.ai returned an error (500)',
        'Too many requests to www.minimaxi.com. Trying again on the next refresh',
        'Could not reach platform.minimax.io'
      ])
      assert.ok(failures.every((f) => f.state === 'error'))
    }
  )
  assert.ok(sent.every((s) => s.redirect === 'manual' && !s.url.includes(KEY)))
  assert.equal(sent.length, 6)
})

test('an endless answer is given up, and its status still counts', async () => {
  const body = { balance_infos: [], filler: 'x'.repeat(300_000) }
  for (const [status, text] of [
    [200, 'Could not read the response from api.deepseek.com: -'],
    [401, 'The API key was not accepted. Please check it']
  ] as const) {
    await online({ 'https://api.deepseek.com/': { status, body } }, async () => {
      assert.deepEqual(await reasonOf(ask('deepseek', 'secret-key-123')), { state: 'error', text })
    })
  }
})

test('an OpenCode account without the Go plan has no limits', async () => {
  await online({ 'https://opencode.ai/': { status: 403, body: { error: { type: 'EntitlementError' } } } }, async () => {
    assert.equal((await reasonOf(ask('opencode', 'secret-key-123'))).state, 'unavailable')
  })
})

test('Kimi and Gemini CLI: uses the saved sign-in while it lasts', async () => {
  const later = Date.now() + HOUR
  await atHome(
    {
      '.kimi-code/credentials/kimi-code.json': { access_token: 'kimi-token', expires_at: later / 1000 },
      '.gemini/oauth_creds.json': { access_token: 'gemini-token', expiry_date: later }
    },
    async () => {
      const sent = await online(
        {
          'https://api.kimi.com/': { body: { usage: { limit: 10, used: 1 } } },
          'https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist': { body: { cloudaicompanionProject: 'p' } },
          'https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota': {
            body: { buckets: [{ modelId: 'gemini-4-pro', remainingFraction: 0.5 }] }
          }
        },
        async () => {
          assert.deepEqual(labels(await ask('kimi')), [['週間枠', 10]])
          assert.deepEqual(labels(await ask('geminiCli')), [['gemini-4-pro', 50]])
        }
      )
      assert.deepEqual(
        sent.map((s) => [new URL(s.url).host, s.headers.Authorization]),
        [
          ['api.kimi.com', 'Bearer kimi-token'],
          ['cloudcode-pa.googleapis.com', 'Bearer gemini-token'],
          ['cloudcode-pa.googleapis.com', 'Bearer gemini-token']
        ]
      )
    }
  )
})

test('an expired or missing sign-in is never sent', async () => {
  const past = Date.now() - HOUR
  await atHome(
    {
      '.kimi-code/credentials/kimi-code.json': { access_token: 'kimi-token', expires_at: past / 1000 },
      '.gemini/oauth_creds.json': { access_token: 'gemini-token', expiry_date: past }
    },
    async () => {
      const sent = await online({}, async () => {
        const kimi = await reasonOf(ask('kimi'))
        assert.deepEqual(kimi, { state: 'signedOut', text: 'Your login has expired. Start kimi once to renew it' })
        assert.equal((await reasonOf(ask('geminiCli'))).state, 'signedOut')
        assert.deepEqual(await reasonOf(ask('cursor')), { state: 'signedOut', text: 'Not signed in (Cursor)' })
      })
      assert.deepEqual(sent, [])
    }
  )
})

test('Cursor: reads the sign-in from its database and asks only cursor.com', async () => {
  const token = jwt({ sub: 'auth0|user_1', exp: Math.floor((Date.now() + HOUR) / 1000) })
  assert.equal(readCursorToken(token)?.subject, 'auth0|user_1')
  assert.equal(readCursorToken('not a token'), null)
  assert.equal(readCursorToken(`${token}; other=1`), null)
  await atHome({}, async (home) => {
    const file = path.join(home, 'state.vscdb')
    assert.equal(await readCursorDatabase(file), null)
    const db = new DatabaseSync(file)
    db.exec('CREATE TABLE ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB)')
    db.prepare('INSERT INTO ItemTable VALUES (?, ?)').run('cursorAuth/accessToken', token)
    db.close()
    assert.equal(await readCursorDatabase(file), token)
    fs.writeFileSync(file, 'not a database, with secret-123 inside')
    const broken = await reasonOf(readCursorDatabase(file))
    assert.deepEqual(broken, { state: 'error', text: 'Could not read the saved login: state.vscdb' })
  })
  // The command-line tool's file, found by the same lookup the plugin uses.
  const auth = process.platform === 'win32' ? 'config/Cursor/auth.json' : process.platform === 'darwin' ? '.cursor/auth.json' : 'config/cursor/auth.json'
  await atHome({ [auth]: { accessToken: token } }, async () => {
    const plan = (used: number) => ({ individualUsage: { plan: { enabled: true, totalPercentUsed: used } } })
    const sent = await online({ 'https://cursor.com/api/usage-summary': { body: plan(33) } }, async () => {
      assert.deepEqual(labels(await ask('cursor')), [['プラン枠', 33]])
    })
    assert.deepEqual(sent.map((s) => s.url), ['https://cursor.com/api/usage-summary'])
    assert.equal(sent[0].headers.Cookie, `WorkosCursorSessionToken=auth0%7Cuser_1%3A%3A${token}`)
    // A newer plan whose summary stays at zero.
    await online(
      {
        'https://cursor.com/api/usage-summary': { body: plan(0) },
        'https://cursor.com/api/dashboard/get-current-period-usage': { body: { planUsage: { totalPercentUsed: 12 } } }
      },
      async () => assert.deepEqual(labels(await ask('cursor')), [['プラン枠', 12]])
    )
    // The sign-in page instead of an answer.
    await online({ 'https://cursor.com/': { status: 307 } }, async () => {
      assert.equal((await reasonOf(ask('cursor'))).state, 'signedOut')
    })
  })
})
