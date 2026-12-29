import { assert, test } from 'orca/testing'
import { UsageError } from './cli'
import { tr } from './i18n'
import type { Reading } from './protocol'
import {
  museHasUsage,
  parseAgyUsage,
  parseAmpUsage,
  parseClaudeReset,
  parseClaudeUsage,
  parseCodexRateLimits,
  parseCopilotQuota,
  parseCopilotUser,
  parseGrokUsage,
  parseMuseUsage
} from './sources'

const NOW = Date.UTC(2026, 11, 11, 8, 0) // 2026-12-11 17:00 JST

const labels = (r: Reading) => r.windows.map((w) => [tr('ja', w.label), w.usedPercent])
const stateOf = (state: string) => (e: unknown) => e instanceof UsageError && e.state === state

test('parses Claude Code /usage text', () => {
  const p = parseClaudeUsage(
    {
      local_command: 'usage',
      is_error: false,
      result:
        'You are currently using your subscription to power your Claude Code usage\n\n' +
        'Current session: 28% used · resets Dec 11, 6:49pm (Asia/Tokyo)\n' +
        'Current week (all models): 34% used · resets Dec 15, 4:59am (Asia/Tokyo)\n' +
        "Current week (Fable): 61% used · resets Dec 15, 4:59am (Asia/Tokyo)\n\nWhat's contributing to your usage?\n  79%  Start fresh"
    },
    NOW
  )
  assert.equal(tr('ja', p.plan ?? ''), 'サブスクリプション')
  assert.deepEqual(
    labels(p),
    [
      ['セッション (5時間枠)', 28],
      ['週間 (全モデル)', 34],
      ['週間 (Fable)', 61]
    ]
  )
  assert.equal(p.windows[0].resetsAt, Date.UTC(2026, 11, 11, 9, 49))
  assert.equal(p.windows[0].startsAt, Date.UTC(2026, 11, 11, 4, 49))
  assert.equal(p.windows[1].resetsAt, Date.UTC(2026, 11, 14, 19, 59))
  assert.equal(p.windows[1].startsAt, Date.UTC(2026, 11, 7, 19, 59))
})

test('parses the /usage text of newer Claude Code, with the time left in each window', () => {
  const now = Date.UTC(2026, 11, 22, 4, 30)
  const p = parseClaudeUsage(
    {
      local_command: 'usage',
      is_error: false,
      result:
        'You are currently using your subscription to power your Claude Code usage\n\n' +
        'Current session: 20% used · 4h 46m of 5h · resets Dec 22, 6:20pm (Asia/Tokyo)\n' +
        'Current week (all models): 4% used · day 1 of 7 · resets Dec 29, 5am (Asia/Tokyo)\n' +
        'Current week (Fable): 5% used · resets Dec 29, 5am (Asia/Tokyo)'
    },
    now
  )
  assert.deepEqual(labels(p), [
    ['セッション (5時間枠)', 20],
    ['週間 (全モデル)', 4],
    ['週間 (Fable)', 5]
  ])
  assert.equal(p.windows[0].resetsAt, Date.UTC(2026, 11, 22, 9, 20))
  assert.equal(p.windows[1].resetsAt, Date.UTC(2026, 11, 28, 20, 0))
})

test('tells a signed-out Claude Code from an unreadable one', () => {
  const answer = (result: string) => ({ local_command: 'usage', is_error: false, result })
  assert.throws(() => parseClaudeUsage(answer('Estimated cost: $0.0000 (0 input, 0 output)')), stateOf('signedOut'))
  assert.throws(() => parseClaudeUsage(answer('You are currently using your subscription\n\nTry again')), stateOf('error'))
})

test('refuses a Claude result that was not the local /usage command', () => {
  assert.throws(() => parseClaudeUsage({ result: 'Hello!', is_error: false }))
})

test('parses reset text without a date and across the new year', () => {
  assert.equal(parseClaudeReset('6:49pm (Asia/Tokyo)', NOW), Date.UTC(2026, 11, 11, 9, 49))
  assert.equal(parseClaudeReset('9am (Asia/Tokyo)', NOW), Date.UTC(2026, 11, 12, 0, 0))
  assert.equal(parseClaudeReset('Jan 2, 4:59am (Asia/Tokyo)', Date.UTC(2026, 11, 30)), Date.UTC(2027, 0, 1, 19, 59))
  assert.equal(parseClaudeReset('soon', NOW), null)
})

test('parses reset text that names its year', () => {
  const december = Date.UTC(2026, 11, 30)
  assert.equal(parseClaudeReset('Jan 5, 2027, 5am (Asia/Tokyo)', december), Date.UTC(2027, 0, 4, 20))
  assert.equal(parseClaudeReset('Jan 5, 2027, 4:59am (Asia/Tokyo)', december), Date.UTC(2027, 0, 4, 19, 59))
  // The year it names is taken as it is, even when the day has just passed.
  assert.equal(parseClaudeReset('Dec 20, 2026, 5am (Asia/Tokyo)', december), Date.UTC(2026, 11, 19, 20))
})

test('parses reset text around a change of summer time', () => {
  // New York goes from 2:00 to 3:00 on March 8, 2026, and back on November 1.
  const spring = Date.UTC(2026, 2, 8, 4) // March 7, 11pm
  assert.equal(parseClaudeReset('Mar 8, 4am (America/New_York)', spring), Date.UTC(2026, 2, 8, 8))
  assert.equal(parseClaudeReset('4am (America/New_York)', spring), Date.UTC(2026, 2, 8, 8))
  assert.equal(parseClaudeReset('Mar 8, 1am (America/New_York)', spring), Date.UTC(2026, 2, 8, 6))
  assert.equal(parseClaudeReset('Nov 1, 4am (America/New_York)', Date.UTC(2026, 9, 31)), Date.UTC(2026, 10, 1, 9))
  assert.equal(parseClaudeReset('1am (Asia/Tokyo)', Date.UTC(2026, 11, 31, 12)), Date.UTC(2026, 11, 31, 16))
})

test('an unreadable answer is quoted without colours, addresses or endless text', () => {
  const said = (run: () => unknown): string => {
    try {
      run()
    } catch (e) {
      if (e instanceof UsageError) return tr('en', e.text)
    }
    return 'nothing was thrown'
  }
  const amp = said(() => parseAmpUsage('Signed in as Some Name (team)\n\u001b[1mNew format\u001b[0m for me@example.com\n'))
  assert.equal(amp, 'Could not read the response from amp: New format for ***')
  assert.ok(said(() => parseAmpUsage('x'.repeat(5000))).length < 300)
})

test('parses muse usage --json, and knows a version without the command', () => {
  const r = parseMuseUsage({
    schemaVersion: 1,
    allowance: { window: { usedPercent: 12.34, resetsAtMs: 1798186512241 }, weekly: { usedPercent: 40, resetsAtMs: null }, tier: 'pro' }
  })
  assert.equal(r.plan, 'Pro')
  assert.deepEqual(labels(r), [
    ['5時間枠', 12.3],
    ['週間枠', 40]
  ])
  assert.equal(r.windows[0].resetsAt, 1798186512241)
  assert.throws(() => parseMuseUsage({ schemaVersion: 1, allowance: null, reason: 'api_key' }), stateOf('unavailable'))
  assert.throws(() => parseMuseUsage({ schemaVersion: 2 }), stateOf('error'))
  assert.ok(museHasUsage('Usage: muse [prompt]\n\nCommands:\n  login    Sign in\n  usage    Show your usage\n\nOptions:\n  --help'))
  assert.ok(!museHasUsage('Usage: muse [prompt]\n\nCommands:\n  login    Shows usage terms\n\nOptions:\n  usage  no'))
})

test('parses Codex rate limits', () => {
  const p = parseCodexRateLimits({
    rateLimitsByLimitId: {
      codex: {
        limitId: 'codex',
        primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 1796985640 },
        secondary: { usedPercent: 9, windowDurationMins: 10080, resetsAt: 1797505495 },
        planType: 'plus'
      }
    },
    rateLimitResetCredits: { availableCount: 2 }
  })
  assert.equal(p.plan, 'Plus')
  assert.deepEqual(
    p.windows.map((w) => [tr('ja', w.label), w.usedPercent, w.resetsAt]),
    [
      ['5時間枠', 25, 1796985640000],
      ['週間枠', 9, 1797505495000]
    ]
  )
  assert.deepEqual(p.notes.map((n) => tr('ja', n)), ['リセット権が 2 回分あります'])
})

test('parses agy usage --json', () => {
  const p = parseAgyUsage({
    status: 'SUCCESS',
    command: {
      data: {
        groups: [
          {
            name: 'Gemini Models',
            buckets: [
              { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.991, reset_time: '2026-12-18T07:01:31Z' },
              { id: 'gemini-5h', window: '5h', remaining_fraction: 0.964, reset_time: '2026-12-11T12:01:31Z' }
            ]
          },
          { name: 'Claude and GPT models', buckets: [{ id: '3p-5h', window: '5h', remaining_fraction: 1 }] }
        ]
      }
    }
  })
  assert.deepEqual(
    p.windows.map((w) => [w.group, tr('ja', w.label), w.usedPercent, w.resetsAt]),
    [
      ['Gemini Models', '週間枠', 0.9, Date.parse('2026-12-18T07:01:31Z')],
      ['Gemini Models', '5時間枠', 3.6, Date.parse('2026-12-11T12:01:31Z')],
      ['Claude and GPT models', '5時間枠', 0, null]
    ]
  )
})

test('reports an unreadable agy answer', () => {
  assert.throws(() => parseAgyUsage({ status: 'ERROR', response: 'Something else' }), stateOf('error'))
  assert.throws(
    () => parseAgyUsage({ status: 'ERROR', response: 'You are not logged into Antigravity.' }),
    stateOf('signedOut')
  )
})

test('parses the Copilot quota from gh and from the Copilot CLI', () => {
  const reset = '2027-01-01T00:00:00.000Z'
  const gh = parseCopilotUser({
    copilot_plan: 'individual',
    access_type_sku: 'free_limited_copilot',
    quota_reset_date_utc: reset,
    quota_snapshots: {
      chat: { percent_remaining: 99.9, unlimited: false, has_quota: true },
      completions: { percent_remaining: 75, unlimited: false, has_quota: true },
      premium_interactions: { percent_remaining: 0, unlimited: false, has_quota: false }
    }
  })
  assert.equal(gh.plan, 'Free')
  assert.deepEqual(labels(gh), [
    ['チャット', 0.1],
    ['コード補完', 25]
  ])
  assert.equal(gh.windows[0].resetsAt, Date.parse(reset))
  const cli = parseCopilotQuota({
    quotaSnapshots: {
      premium_interactions: { remainingPercentage: 40, isUnlimitedEntitlement: false, hasQuota: true, resetDate: reset },
      chat: { remainingPercentage: 100, isUnlimitedEntitlement: true, hasQuota: true }
    }
  })
  assert.deepEqual(labels(cli), [['プレミアムリクエスト', 60]])
  assert.throws(() => parseCopilotQuota({ quotaSnapshots: {} }), stateOf('unavailable'))
})

test('parses grok usage --json', () => {
  const p = parseGrokUsage({
    status: 'ok',
    plan: 'Super',
    period: 'weekly',
    usedPercent: 68.31,
    resetsAt: '2026-12-08T01:56:22Z',
    partialFailure: null
  })
  assert.equal(p.plan, 'Super')
  assert.deepEqual(labels(p), [['週間枠', 68.3]])
  assert.equal(p.windows[0].resetsAt, Date.parse('2026-12-08T01:56:22Z'))
  assert.throws(() => parseGrokUsage({ status: 'modelEndpoint' }), stateOf('unavailable'))
  assert.throws(() => parseGrokUsage({ status: 'ok', partialFailure: 'billing' }), stateOf('error'))
})

test('parses amp usage without keeping the account name', () => {
  const free = parseAmpUsage(
    'Signed in as user@example.com (team)\n' +
      '\u001b[1m**Amp Free:**\u001b[0m $4/$10 remaining (replenishes +$0.42/hour) - https://ampcode.com\n' +
      'Individual credits: $25.64 remaining (set up automatic top-up)\n' +
      'Workspace meow: $10.22 remaining'
  )
  assert.deepEqual(labels(free), [['Amp Free', 60]])
  assert.deepEqual(free.notes.map((n) => tr('en', n)), ['Individual credits: $25.64 left', 'Workspace meow: $10.22 left'])
  assert.ok(!JSON.stringify(free).includes('user@example.com'))
  assert.deepEqual(labels(parseAmpUsage('Amp Free: 61% remaining today (resets daily)')), [['Amp Free', 39]])

  const tier = parseAmpUsage(
    'Amp Megawatt Tier: agent usage $18 of $20 remaining (90%), orb usage 1,200h of 1,500h a1.small orb hours remaining (80%) - ' +
      'period 2026-12-01 to 2027-01-01, resets upon renewal in 21 days',
    NOW
  )
  assert.equal(tier.plan, 'Megawatt')
  assert.deepEqual(labels(tier), [
    ['エージェント', 10],
    ['Orb', 20]
  ])
  assert.equal(tier.windows[0].resetsAt, Date.UTC(2027, 0, 1))
  assert.throws(() => parseAmpUsage("Error: Invalid or missing API key. Run 'amp login' to authenticate."), stateOf('signedOut'))
})
