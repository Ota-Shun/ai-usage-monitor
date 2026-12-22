// Every sentence the plugin shows, in Japanese and English. The worker sends messages, not finished
// sentences, so the panel and the status bar can each show them in the person's language.

export type Lang = 'ja' | 'en'
/** The `language` setting; `auto` follows Orca's own display language. */
export type LanguageSetting = 'auto' | Lang

const ja = {
  title: 'AI 使用量',
  refresh: '再取得',
  refreshNow: '今すぐ再取得',
  loading: '使用量を取得中',
  clickToRefresh: 'クリックで再取得',
  workerFailed: 'ワーカーに接続できませんでした',
  fetchFailed: '取得できませんでした',
  fetched: '取得',
  lastUpdated: '最終更新',
  resetsIn: 'リセットまで',
  resetsAt: 'リセット {when}',
  ownSignIn: '各サービスの CLI に、自分のログインで問い合わせています。',
  emptyTitle: '表示できるサービスがありません',
  emptyText: '各サービスの CLI にログインすると、次の更新で自動的に表示されます。',

  'services.title': '表示するサービス',
  'services.text': 'オンのサービスは、ログインしていれば自動で表示されます。',
  'services.signIn': 'ログイン:',
  'state.ok': 'ログイン済み',
  'state.error': 'エラー',
  'state.missing': 'CLI なし',
  'state.signedOut': '未ログイン',
  'state.unavailable': '上限の情報なし',
  'state.pending': '確認中',
  'state.hidden': '非表示',

  'window.session': 'セッション (5時間枠)',
  'window.weeklyAll': '週間 (全モデル)',
  'window.weeklyModel': '週間 ({model})',
  'window.weekly': '週間枠',
  'window.monthly': '月間枠',
  'window.days': '{n}日枠',
  'window.hours': '{n}時間枠',
  'window.minutes': '{n}分枠',
  'window.short': '短期枠',
  'window.long': '長期枠',
  'window.plan': 'プラン枠',
  'window.chat': 'チャット',
  'window.completions': 'コード補完',
  'window.premium': 'プレミアムリクエスト',
  'window.ampFree': 'Amp Free',
  'window.ampAgent': 'エージェント',
  'window.ampOrb': 'Orb',

  'plan.subscription': 'サブスクリプション',
  'note.stale': '前回取得できた値を表示しています',
  'note.limitReached': '上限に到達: {what}',
  'note.resetCredits': 'リセット権が {n} 回分あります',
  'note.left': '{what}: 残り {left}',

  'error.missing': '{cmd} が見つかりません',
  'error.badPath': '設定した場所に実行ファイルがありません: {path}',
  'error.timeout': '{cmd} が {n} 秒以内に応答しませんでした',
  'error.exit': '{cmd} が終了コード {code} で終了: {text}',
  'error.unreadable': '{cmd} の出力を読めませんでした: {text}',
  'error.said': '{cmd}: {text}',
  'error.signedOut': 'ログインしていません ({signIn})',
  'error.noLimits': 'このアカウントには表示できる上限がありません',
  'error.noUsageCommand': 'この {cmd} は使用量の表示に対応していません。更新してください'
} as const

export type MessageKey = keyof typeof ja

const en: Record<MessageKey, string> = {
  title: 'AI Usage',
  refresh: 'Refresh',
  refreshNow: 'Refresh now',
  loading: 'Loading usage',
  clickToRefresh: 'Click to refresh',
  workerFailed: 'Could not reach the plugin worker',
  fetchFailed: 'Could not read the usage',
  fetched: 'Fetched',
  lastUpdated: 'Last updated',
  resetsIn: 'Resets in',
  resetsAt: 'Resets {when}',
  ownSignIn: "Each service's own CLI is asked, with your own sign-in.",
  emptyTitle: 'Nothing to show yet',
  emptyText: "Sign in to a service's CLI and it appears here on the next refresh.",

  'services.title': 'Services',
  'services.text': 'A service that is on appears by itself once you are signed in.',
  'services.signIn': 'Sign in:',
  'state.ok': 'Signed in',
  'state.error': 'Error',
  'state.missing': 'No CLI',
  'state.signedOut': 'Signed out',
  'state.unavailable': 'No limits reported',
  'state.pending': 'Checking',
  'state.hidden': 'Hidden',

  'window.session': 'Session (5-hour)',
  'window.weeklyAll': 'Weekly (all models)',
  'window.weeklyModel': 'Weekly ({model})',
  'window.weekly': 'Weekly',
  'window.monthly': 'Monthly',
  'window.days': '{n}-day',
  'window.hours': '{n}-hour',
  'window.minutes': '{n}-minute',
  'window.short': 'Short-term',
  'window.long': 'Long-term',
  'window.plan': 'Plan limit',
  'window.chat': 'Chat',
  'window.completions': 'Code completions',
  'window.premium': 'Premium requests',
  'window.ampFree': 'Amp Free',
  'window.ampAgent': 'Agent',
  'window.ampOrb': 'Orb',

  'plan.subscription': 'Subscription',
  'note.stale': 'Showing the last values that could be read',
  'note.limitReached': 'Limit reached: {what}',
  'note.resetCredits': 'Limit resets available: {n}',
  'note.left': '{what}: {left} left',

  'error.missing': '{cmd} was not found',
  'error.badPath': 'No executable at the path in Settings: {path}',
  'error.timeout': '{cmd} did not answer within {n} seconds',
  'error.exit': '{cmd} exited with code {code}: {text}',
  'error.unreadable': 'Could not read the output of {cmd}: {text}',
  'error.said': '{cmd}: {text}',
  'error.signedOut': 'Not signed in ({signIn})',
  'error.noLimits': 'This account has no limits to show',
  'error.noUsageCommand': 'This {cmd} cannot report usage. Please update it'
}

const TABLES: Record<Lang, Record<MessageKey, string>> = { ja, en }

/** A message to show in either language, or text to show as it is. */
export type Msg = string | { k: MessageKey; v?: Record<string, string | number> }

export function msg(k: MessageKey, v?: Record<string, string | number>): Msg {
  return v ? { k, v } : { k }
}

export function tr(lang: Lang, m: Msg): string {
  if (typeof m === 'string') return m
  // A snapshot stored by another version may name a message this one does not have.
  const template: string = TABLES[lang][m.k] ?? m.k
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => String(m.v?.[name] ?? whole))
}

/** The language to use: the setting, or the one that fits `locale` (BCP-47). */
export function pickLang(setting: LanguageSetting | undefined, locale: string): Lang {
  if (setting === 'ja' || setting === 'en') return setting
  return /^ja\b/i.test(locale) ? 'ja' : 'en'
}
