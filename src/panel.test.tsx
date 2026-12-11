import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { UsageSnapshot } from './protocol'

const snap: UsageSnapshot = {
  updatedAt: Date.now(),
  refreshing: false,
  providers: [
    {
      id: 'claude',
      name: 'Claude',
      source: 'Claude Code',
      plan: 'サブスクリプション',
      status: 'ok',
      fetchedAt: Date.now(),
      notes: [],
      windows: [{ id: 's', label: 'セッション (5時間枠)', usedPercent: 28, resetsAt: Date.now() + 3600_000 }]
    },
    {
      id: 'gemini',
      name: 'Gemini',
      source: 'Antigravity',
      status: 'error',
      error: 'not signed in',
      fetchedAt: Date.now(),
      notes: [],
      windows: []
    }
  ]
}

test('shows each provider and refreshes on press', async () => {
  let refreshes = 0
  const host = mockHost({
    requests: {
      'usage.get': () => snap,
      'usage.refresh': () => {
        refreshes++
        return snap
      }
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: '28%' }))
  assert.ok(view.find({ text: 'not signed in' }))
  await view.press({ label: '再取得' })
  assert.equal(refreshes, 1)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})
