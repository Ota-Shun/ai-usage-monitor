// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.

export type ProviderId = 'claude' | 'codex' | 'gemini'

/** One rate-limit window, e.g. "5-hour" or "weekly". */
export type UsageWindow = {
  id: string
  label: string
  /** 0–100, how much of the window is used. */
  usedPercent: number
  /** Epoch ms when the window refills, if known. */
  resetsAt: number | null
  /** The reset as the CLI wrote it, when it was not machine-readable. */
  resetText?: string
  /** Optional group the window belongs to (Antigravity groups models). */
  group?: string
}

export type ProviderUsage = {
  id: ProviderId
  name: string
  /** Where the numbers come from, e.g. "Claude Code", "Codex", "Antigravity". */
  source: string
  status: 'ok' | 'error'
  plan?: string
  error?: string
  windows: UsageWindow[]
  notes: string[]
  fetchedAt: number
}

export type UsageSnapshot = {
  providers: ProviderUsage[]
  updatedAt: number | null
  refreshing: boolean
}

declare module 'orca' {
  interface PluginRequests {
    /** The last snapshot (refreshes first if there is none yet). */
    'usage.get': { output: UsageSnapshot }
    /** Asks every CLI again and answers the new snapshot. */
    'usage.refresh': { output: UsageSnapshot }
  }
  interface PluginPanelEvents {
    /** Posted to every open panel when a refresh starts or ends. */
    'usage.changed': UsageSnapshot
  }
}
