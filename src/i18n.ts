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
  runsOutAt: 'このペースだと {when} ごろ上限に達します',
  atReset: '約 {n}% 使用',
  ownSignIn: '各サービスに、自分のログインまたは API キーで問い合わせています。',
  emptyTitle: '表示できるサービスがありません',
  emptyText: '各サービスの CLI にログインすると、次の更新で自動的に表示されます。ほかのサービスは、下の「表示するサービス」でオンにできます。',

  'services.title': '表示するサービス',
  'services.signIn': 'ログイン:',
  'services.cli': 'CLI に問い合わせるもの',
  'services.cliText': 'CLI にログインしていれば自動で表示されます。',
  'services.login': 'ログイン情報を読むもの',
  'services.loginText':
    '使用量を出すコマンドがないサービスです。オンにすると、この PC に保存されているログイン情報を読み、そのサービスのサーバーだけに送ります。',
  'services.key': 'API キーを入れるもの',
  'services.keyText': 'オンにしてキーを入れると表示されます。キーは Orca の暗号化された保管場所に入り、そのサービスのサーバーだけに送られます。',
  'key.label': '{name} の API キー',
  'key.placeholder': 'API キー',
  'key.save': '保存',
  'key.remove': 'キーを削除',
  'key.failed': 'キーを変更できませんでした',
  'key.from': 'キーの発行:',
  'state.ok': 'ログイン済み',
  'state.keySet': 'キーあり',
  'state.error': 'エラー',
  'state.missing': 'CLI なし',
  'state.signedOut': '未ログイン',
  'state.needsKey': 'キー未設定',
  'state.unavailable': '上限の情報なし',
  'state.pending': '確認中',
  'state.hidden': '非表示',

  'alert.title': '今のペースでの見込み',
  'alert.runsOut': '上限まで{span}',
  'alert.reached': '上限に到達',
  'span.minutes': '約{n}分',
  'span.hours': '約{n}時間',
  'span.days': '約{n}日',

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
  'window.tools': 'ツール (月間)',
  'window.cursorAuto': 'Cursor のモデル',
  'window.cursorApi': 'その他のモデル',
  'window.cursorOnDemand': '従量課金の上限',
  'window.ampFree': 'Amp Free',
  'window.ampAgent': 'エージェント',
  'window.ampOrb': 'Orb',

  'plan.subscription': 'サブスクリプション',
  'note.stale': '前回取得できた値を表示しています',
  'note.limitReached': '上限に到達: {what}',
  'note.resetCredits': 'リセット権が {n} 回分あります',
  'note.left': '{what}: 残り {left}',
  'note.balance': '残高: {left} {currency}',

  'error.missing': '{cmd} が見つかりません',
  'error.badPath': '設定した場所に実行ファイルがありません: {path}',
  'error.timeout': '{cmd} が {n} 秒以内に応答しませんでした',
  'error.exit': '{cmd} が終了コード {code} で終了: {text}',
  'error.unreadable': '{cmd} の応答を読めませんでした: {text}',
  'error.said': '{cmd}: {text}',
  'error.signedOut': 'ログインしていません ({signIn})',
  'error.noLimits': 'このアカウントには表示できる上限がありません',
  'error.noUsageCommand': 'この {cmd} は使用量の表示に対応していません。更新してください',
  'error.expired': 'ログインの期限が切れています。{signIn} を一度起動すると更新されます',
  'error.loginFile': 'ログイン情報を読めませんでした: {file}',
  'error.needsKey': 'API キーが設定されていません',
  'error.keyRefused': 'API キーが受け付けられませんでした。キーを確認してください',
  'error.noPermission': 'このキーには使用量を見る権限がありません',
  'error.network': '{host} に接続できませんでした',
  'error.busy': '{host} への問い合わせが多すぎます。次の更新でやり直します',
  'error.http': '{host} がエラーを返しました ({status})'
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
  runsOutAt: 'At this pace, you will reach the limit around {when}',
  atReset: 'about {n}% used',
  ownSignIn: 'Usage is read with your own accounts and API keys.',
  emptyTitle: 'Nothing to show yet',
  emptyText: "Sign in to a service's CLI and it will appear on the next refresh. You can turn on other services under “Services” below.",

  'services.title': 'Services',
  'services.signIn': 'Sign in:',
  'services.cli': 'Read through a CLI',
  'services.cliText': 'These appear automatically once you sign in to the CLI.',
  'services.login': 'Read with a saved login',
  'services.loginText':
    "These services have no command that reports usage. When you turn one on, the login saved on this computer is read and sent only to that service's own server.",
  'services.key': 'Read with an API key',
  'services.keyText': "Turn one on and enter its key. Keys are kept in Orca's encrypted storage and sent only to that service's own server.",
  'key.label': 'API key for {name}',
  'key.placeholder': 'API key',
  'key.save': 'Save',
  'key.remove': 'Remove key',
  'key.failed': 'Could not update the key',
  'key.from': 'Get a key at:',
  'state.ok': 'Signed in',
  'state.keySet': 'Key set',
  'state.error': 'Error',
  'state.missing': 'No CLI',
  'state.signedOut': 'Signed out',
  'state.needsKey': 'No key',
  'state.unavailable': 'No limits reported',
  'state.pending': 'Checking',
  'state.hidden': 'Hidden',

  'alert.title': 'At the current pace',
  'alert.runsOut': 'limit in {span}',
  'alert.reached': 'limit reached',
  'span.minutes': '~{n} min',
  'span.hours': '~{n} h',
  'span.days': '~{n} days',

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
  'window.tools': 'Tools (monthly)',
  'window.cursorAuto': 'Cursor models',
  'window.cursorApi': 'Other models',
  'window.cursorOnDemand': 'On-demand limit',
  'window.ampFree': 'Amp Free',
  'window.ampAgent': 'Agent',
  'window.ampOrb': 'Orb',

  'plan.subscription': 'Subscription',
  'note.stale': 'Showing the last values that could be read',
  'note.limitReached': 'Limit reached: {what}',
  'note.resetCredits': 'Limit resets available: {n}',
  'note.left': '{what}: {left} left',
  'note.balance': 'Balance: {left} {currency}',

  'error.missing': '{cmd} was not found',
  'error.badPath': 'No executable at the path in Settings: {path}',
  'error.timeout': '{cmd} did not respond within {n} seconds',
  'error.exit': '{cmd} exited with code {code}: {text}',
  'error.unreadable': 'Could not read the response from {cmd}: {text}',
  'error.said': '{cmd}: {text}',
  'error.signedOut': 'Not signed in ({signIn})',
  'error.noLimits': 'This account has no limits to show',
  'error.noUsageCommand': 'This version of {cmd} cannot report usage. Please update it',
  'error.expired': 'Your login has expired. Start {signIn} once to renew it',
  'error.loginFile': 'Could not read the saved login: {file}',
  'error.needsKey': 'No API key has been entered',
  'error.keyRefused': 'The API key was not accepted. Please check it',
  'error.noPermission': 'This key does not have permission to view usage',
  'error.network': 'Could not reach {host}',
  'error.busy': 'Too many requests to {host}. Trying again on the next refresh',
  'error.http': '{host} returned an error ({status})'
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
