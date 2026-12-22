// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
import type { LanguageSetting, Msg } from './i18n'

/** Every service the plugin knows, in the order it shows them. */
export const PROVIDER_IDS = ['claude', 'codex', 'gemini', 'copilot', 'grok', 'amp'] as const
export type ProviderId = (typeof PROVIDER_IDS)[number]

export type ProviderInfo = {
  name: string
  /** Where the numbers come from. */
  source: string
  /** The name in the status bar. */
  short: string
  /** The boolean setting that shows or hides it. */
  setting: string
  /** The command that signs in. */
  signIn: string
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  claude: { name: 'Claude', source: 'Claude Code', short: 'Claude', setting: 'enableClaude', signIn: 'claude auth login' },
  codex: { name: 'ChatGPT', source: 'Codex', short: 'GPT', setting: 'enableCodex', signIn: 'codex login' },
  gemini: { name: 'Gemini', source: 'Antigravity', short: 'Gemini', setting: 'enableGemini', signIn: 'agy login' },
  copilot: { name: 'Copilot', source: 'GitHub', short: 'Copilot', setting: 'enableCopilot', signIn: 'gh auth login' },
  grok: { name: 'Grok', source: 'Grok CLI', short: 'Grok', setting: 'enableGrok', signIn: 'grok login' },
  amp: { name: 'Amp', source: 'Amp CLI', short: 'Amp', setting: 'enableAmp', signIn: 'amp login' }
}

/** One rate-limit window, e.g. "5-hour" or "weekly". */
export type UsageWindow = {
  id: string
  label: Msg
  /** 0–100, how much of the window is used. */
  usedPercent: number
  /** Epoch ms when the window refills, if known. */
  resetsAt: number | null
  /** The reset as the CLI wrote it, when it was not machine-readable. */
  resetText?: string
  /** Optional group the window belongs to (Antigravity groups models). */
  group?: string
}

/** What a service's CLI answered. */
export type Reading = { plan?: Msg; windows: UsageWindow[]; notes: Msg[] }

/** One card in the panel. */
export type ProviderUsage = Reading & {
  id: ProviderId
  name: string
  source: string
  status: 'ok' | 'error'
  error?: Msg
  fetchedAt: number
}

/**
 * How a service stands. `missing`: its CLI is not installed. `signedOut`: installed, no sign-in.
 * `unavailable`: signed in, but the account has no limits to show. `pending`: not asked yet.
 */
export type ServiceState = 'ok' | 'error' | 'missing' | 'signedOut' | 'unavailable' | 'pending'

/** One line in the panel's list of services. */
export type ServiceInfo = { id: ProviderId; shown: boolean; state: ServiceState; detail?: Msg }

export type UsageSnapshot = {
  /** The services with a card: switched on, and signed in (or failing). */
  providers: ProviderUsage[]
  /** Every service the plugin knows, switched on or not. */
  services: ServiceInfo[]
  language: LanguageSetting
  updatedAt: number | null
  refreshing: boolean
}

declare module 'orca' {
  interface PluginRequests {
    /** The last snapshot (refreshes first if there is none yet). `locale` is Orca's language. */
    'usage.get': { input: { locale?: string }; output: UsageSnapshot }
    /** Asks every CLI again and answers the new snapshot. */
    'usage.refresh': { output: UsageSnapshot }
    /** Shows or hides one service. Answers at once; its numbers follow in `usage.changed`. */
    'usage.show': { input: { id: ProviderId; shown: boolean }; output: UsageSnapshot }
  }
  interface PluginPanelEvents {
    /** Posted to every open panel whenever the snapshot changes. */
    'usage.changed': UsageSnapshot
  }
}
