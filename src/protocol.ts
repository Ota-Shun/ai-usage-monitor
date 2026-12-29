// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
import type { LanguageSetting, Msg } from './i18n'

/** Every service the plugin knows, in the order it shows them. */
export const PROVIDER_IDS = [
  'claude',
  'codex',
  'gemini',
  'copilot',
  'grok',
  'amp',
  'muse',
  'cursor',
  'kimi',
  'geminiCli',
  'opencode',
  'mistral',
  'zai',
  'minimax',
  'deepseek'
] as const
export type ProviderId = (typeof PROVIDER_IDS)[number]

/**
 * How a service is asked. `cli`: its command-line tool answers, with its own sign-in. `login`: it has
 * no command for this, so the sign-in its app keeps on this computer is read. `key`: the person
 * enters an API key. Only `cli` services start switched on: the others need the person's say-so.
 */
export type Access = 'cli' | 'login' | 'key'
export const ACCESS_KINDS: readonly Access[] = ['cli', 'login', 'key']

export type ProviderInfo = {
  name: string
  /** Where the numbers come from. */
  source: string
  /** The name in the status bar. */
  short: string
  /** The boolean setting that shows or hides it. */
  setting: string
  /** The command, or the app, that signs in; for `key`, the page that hands out keys. */
  signIn: string
  access: Access
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  claude: { name: 'Claude', source: 'Claude Code', short: 'Claude', setting: 'enableClaude', signIn: 'claude auth login', access: 'cli' },
  codex: { name: 'ChatGPT', source: 'Codex', short: 'GPT', setting: 'enableCodex', signIn: 'codex login', access: 'cli' },
  gemini: { name: 'Gemini', source: 'Antigravity', short: 'Gemini', setting: 'enableGemini', signIn: 'agy login', access: 'cli' },
  copilot: { name: 'Copilot', source: 'GitHub', short: 'Copilot', setting: 'enableCopilot', signIn: 'gh auth login', access: 'cli' },
  grok: { name: 'Grok', source: 'Grok CLI', short: 'Grok', setting: 'enableGrok', signIn: 'grok login', access: 'cli' },
  amp: { name: 'Amp', source: 'Amp CLI', short: 'Amp', setting: 'enableAmp', signIn: 'amp login', access: 'cli' },
  muse: { name: 'Muse', source: 'Muse CLI', short: 'Muse', setting: 'enableMuse', signIn: 'muse login', access: 'cli' },
  cursor: { name: 'Cursor', source: 'cursor.com', short: 'Cursor', setting: 'enableCursor', signIn: 'Cursor', access: 'login' },
  kimi: { name: 'Kimi', source: 'kimi.com', short: 'Kimi', setting: 'enableKimi', signIn: 'kimi', access: 'login' },
  geminiCli: { name: 'Gemini CLI', source: 'googleapis.com', short: 'GemCLI', setting: 'enableGeminiCli', signIn: 'gemini', access: 'login' },
  opencode: { name: 'OpenCode Go', source: 'opencode.ai', short: 'OpenCode', setting: 'enableOpencode', signIn: 'opencode.ai', access: 'key' },
  mistral: { name: 'Mistral Vibe', source: 'mistral.ai', short: 'Mistral', setting: 'enableMistral', signIn: 'console.mistral.ai', access: 'key' },
  zai: { name: 'Z.ai', source: 'GLM', short: 'Z.ai', setting: 'enableZai', signIn: 'z.ai', access: 'key' },
  minimax: { name: 'MiniMax', source: 'minimax.io', short: 'MiniMax', setting: 'enableMinimax', signIn: 'platform.minimax.io', access: 'key' },
  deepseek: { name: 'DeepSeek', source: 'deepseek.com', short: 'DeepSeek', setting: 'enableDeepseek', signIn: 'platform.deepseek.com', access: 'key' }
}

/** Whether text can be an API key: one word that fits in a request header. */
export const isKey = (text: string) => /^[\x21-\x7e]{8,512}$/.test(text.trim())

/** One rate-limit window, e.g. "5-hour" or "weekly". */
export type UsageWindow = {
  id: string
  label: Msg
  /** 0–100, how much of the window is used. */
  usedPercent: number
  /** Epoch ms when the window refills, if known. */
  resetsAt: number | null
  /** Epoch ms when the window began, if its length is known. The forecast needs it. */
  startsAt?: number | null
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
 * `needsKey`: no API key entered yet.
 * `unavailable`: signed in, but the account has no limits to show. `pending`: not asked yet.
 */
export type ServiceState = 'ok' | 'error' | 'missing' | 'signedOut' | 'needsKey' | 'unavailable' | 'pending'

/** One line in the panel's list of services. */
export type ServiceInfo = {
  id: ProviderId
  shown: boolean
  state: ServiceState
  detail?: Msg
  /** An API key is stored for it, even while it is hidden. */
  hasKey?: boolean
}

export type UsageSnapshot = {
  /** The services with a card: switched on, and signed in (or failing). */
  providers: ProviderUsage[]
  /** Every service the plugin knows, switched on or not. */
  services: ServiceInfo[]
  language: LanguageSetting
  updatedAt: number | null
  refreshing: boolean
  /** Whether each card says when it was read. */
  showFetched: boolean
  /** Whether each card names its source and the plan, below the service. */
  showSource: boolean
}

declare module 'orca' {
  interface PluginRequests {
    /** The last snapshot (refreshes first if there is none yet). `locale` is Orca's language. */
    'usage.get': { input: { locale?: string }; output: UsageSnapshot }
    /** Asks every CLI again and answers the new snapshot. */
    'usage.refresh': { output: UsageSnapshot }
    /** Shows or hides one service. Answers at once; its numbers follow in `usage.changed`. */
    'usage.show': { input: { id: ProviderId; shown: boolean }; output: UsageSnapshot }
    /** Stores a service's API key, or removes it with null. Answers at once, like `usage.show`. */
    'usage.key': { input: { id: ProviderId; key: string | null }; output: UsageSnapshot }
  }
  interface PluginPanelEvents {
    /** Posted to every open panel whenever the snapshot changes. */
    'usage.changed': UsageSnapshot
  }
}
