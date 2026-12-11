import { assert, test } from 'orca/testing'
import { parseAgyUsage, parseClaudeReset, parseClaudeUsage, parseCodexRateLimits } from './sources'

const NOW = Date.UTC(2026, 11, 11, 8, 0) // 2026-12-11 17:00 JST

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
  assert.equal(p.plan, 'サブスクリプション')
  assert.deepEqual(
    p.windows.map((w) => [w.label, w.usedPercent]),
    [
      ['セッション (5時間枠)', 28],
      ['週間 (全モデル)', 34],
      ['週間 (Fable)', 61]
    ]
  )
  assert.equal(p.windows[0].resetsAt, Date.UTC(2026, 11, 11, 9, 49))
  assert.equal(p.windows[1].resetsAt, Date.UTC(2026, 11, 14, 19, 59))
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
    p.windows.map((w) => [w.label, w.usedPercent, w.resetsAt]),
    [
      ['5時間枠', 25, 1796985640000],
      ['週間枠', 9, 1797505495000]
    ]
  )
  assert.deepEqual(p.notes, ['リセット権が 2 回分あります'])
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
    p.windows.map((w) => [w.group, w.label, w.usedPercent, w.resetsAt]),
    [
      ['Gemini Models', '週間枠', 0.9, Date.parse('2026-12-18T07:01:31Z')],
      ['Gemini Models', '5時間枠', 3.6, Date.parse('2026-12-11T12:01:31Z')],
      ['Claude and GPT models', '5時間枠', 0, null]
    ]
  )
})

test('reports an unreadable agy answer', () => {
  assert.throws(() => parseAgyUsage({ status: 'ERROR', response: 'You are not logged into Antigravity.' }))
})
