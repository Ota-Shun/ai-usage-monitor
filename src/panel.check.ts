// `orca plugin check` renders the panel once per scenario. Seed the stored snapshot so the
// worker answers without running the CLIs on the check machine.
import { defineCheck } from 'orca/testing'

const now = Date.now()
export default defineCheck({
  loaded: {
    storage: {
      snapshot: {
        updatedAt: now,
        refreshing: false,
        providers: [
          {
            id: 'claude', name: 'Claude', source: 'Claude Code', plan: 'サブスクリプション', status: 'ok', fetchedAt: now, notes: [],
            windows: [
              { id: 's', label: 'セッション (5時間枠)', usedPercent: 28, resetsAt: now + 6_000_000 },
              { id: 'w', label: '週間 (全モデル)', usedPercent: 34, resetsAt: now + 300_000_000 },
              { id: 'f', label: '週間 (Fable)', usedPercent: 91, resetsAt: now + 300_000_000 }
            ]
          },
          {
            id: 'codex', name: 'ChatGPT', source: 'Codex', plan: 'Plus', status: 'ok', fetchedAt: now, notes: ['リセット権が 2 回分あります'],
            windows: [
              { id: 'p', label: '5時間枠', usedPercent: 25, resetsAt: now + 7_000_000 },
              { id: 'q', label: '週間枠', usedPercent: 72, resetsAt: now + 500_000_000 }
            ]
          },
          {
            id: 'gemini', name: 'Gemini', source: 'Antigravity', status: 'error', error: 'You are not logged into Antigravity.', fetchedAt: now, notes: [],
            windows: []
          }
        ]
      }
    }
  }
})
