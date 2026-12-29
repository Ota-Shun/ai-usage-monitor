# AI Usage Monitor (Orca プラグイン)

日本語 | [English](README.en.md)

Orca のサイドバーに、AI サービス 15 種類の使用量上限を表示します。

リセット前に上限に達しそうなときは、ステータスバーでも知らせます。

Windows・macOS・Linux に対応しています。

## 対応サービス

### ログインしていれば自動で表示

| 表示名 | 取得元 | 取得方法 |
| --- | --- | --- |
| Claude | Claude Code | `claude -p /usage --output-format json` |
| ChatGPT | Codex | `codex app-server` の `account/rateLimits/read` |
| Gemini | Antigravity | `agy usage --json` |
| Copilot | GitHub | `gh api copilot_internal/user`<br>`gh` が使えないときは Copilot CLI の `account.getQuota` |
| Grok | Grok CLI | `grok usage --json` |
| Amp | Amp CLI | `amp usage` |
| Muse | Muse CLI | `muse usage --json`（1.4.13 以降） |

どれも各 CLI が、CLI に保存されているログインで問い合わせます。

### オンにすると表示

使用量を出すコマンドがないサービスは、そのサービスのサーバーに直接問い合わせます。

ログイン情報か API キーが必要なので最初はオフとなります。

| 表示名 | 使うもの | 送り先 |
| --- | --- | --- |
| Cursor | Cursor アプリのログイン情報 `state.vscdb`<br>使えなければ Cursor CLI の `auth.json` | `cursor.com` |
| Kimi | Kimi CLI のログイン情報<br>`~/.kimi-code/credentials/kimi-code.json` | `api.kimi.com` |
| Gemini CLI | Gemini CLI のログイン情報<br>`~/.gemini/oauth_creds.json` | `cloudcode-pa.googleapis.com` |
| OpenCode&nbsp;Go | API キー | `opencode.ai` |
| Mistral Vibe | API キー | `api.mistral.ai` |
| Z.ai (GLM) | API キー | `api.z.ai`<br>（中国版は `open.bigmodel.cn`） |
| MiniMax | API キー | `platform.minimax.io`<br>（中国版は `www.minimaxi.com`） |
| DeepSeek | API キー | `api.deepseek.com`<br>（上限がないので残高を表示） |

- ログイン情報は読むだけで、書き換えや期限の更新はしません。
- API キーは、Orca の暗号化された保管場所に入れます。スイッチがオフのときも、パネルから削除できます。
- Z.ai と MiniMax のキーは、海外版と中国版で別々に保管します。中国版は、設定でサイトを切り替えてからキーを入れてください。
- ログイン情報もキーも、送るのは表の送り先だけです。ログや使用量の保存データには残しません。
- ブラウザの Cookie は読みません。

### 確認状況

| サービス | 実際のアカウントでの確認 |
| --- | --- |
| Claude・ChatGPT・Gemini | Windows で確認済み |
| Copilot | Windows と Linux で確認済み |
| Grok・Amp | 未ログイン時の動作だけ確認済み |
| Muse と「オンにすると表示」の 8 サービス | 未確認 |

確認できていない部分は、公開されている出力形式や Orca のソースコードをもとに作っています。macOS の実機では未確認です。

## 表示内容

### パネル「AI 使用量」

サービスごとのカードに、次の内容を表示します。

- 枠（5 時間・週間など）ごとの使用率バー（70% 以上で黄色、90% 以上で赤）
- リセットまでの時間
- 今のペースだと上限に達しそうなときは、その時刻
- プラン

取得に失敗したサービスは赤いメッセージを出し、前回取得できた値とその取得時刻を残します。

全サービスをまとめて取得するので、最終更新の時刻はパネルの一番下に 1 つだけ表示します。サービスごとの取得時刻は、設定でオンにするとカードに出ます。

### ステータスバー

出し方は設定で選べます。クリックすると再取得します。

| 設定 | 表示 |
| --- | --- |
| 上限に達しそうなときだけ（既定） | `Claude 上限まで約45分` |
| 常に表示 | `Claude 36% · GPT 11% · Gemini 11%`<br>（各サービスで一番使っている枠の値） |
| 表示しない | なし |

入りきらないときは、急ぐものや使用率の高いものを優先し、残りの数を `+3` のように表示します。

### コマンドパレット

「AI 使用量: 今すぐ再取得」で、すぐに取得し直せます。

### 上限の予測

枠が始まってから今までの平均ペースが、このまま続くとして計算します。表示するのは、次のどちらかに当てはまる枠だけです。

| 場合 | 表示 |
| --- | --- |
| リセット前に上限に達する | このペースだと 22:40 ごろ上限に達します |
| 90% 以上（赤）でも、リセットまで持つ | リセットまで 17m · 約 95% 使用<br>（リセット時の使用率の見込み） |

あくまで目安なので、急に使い始めたときや、使うのをやめたときは外れます。

- 始まったばかりの枠は、実際より大きく見積もらないように、枠の長さの 10%（1 日より長い枠では 1 日以上）が過ぎたものとして計算します。
- 枠の長さかリセットの時刻が分からないもの（Gemini CLI、Amp Free など）には、予測を出しません。
- 取得に失敗して前回の値を表示しているときも、予測を出しません。

### 表示言語

日本語と英語に対応し、Orca の表示言語に合わせて切り替わります。設定で固定もできます。

- ステータスバーは、Orca の言語を変えたあと、パネルを一度開くと切り替わります。
- 「3 分前」などの経過時間は Orca が表示するので、設定で言語を固定しても Orca の言語のままです。
- パネル名・コマンド名・設定の項目名は切り替えられないので、日本語と英語を並べています。

## 表示するサービスを選ぶ

CLI に問い合わせるサービスは、ログインしていれば自動で表示されます。あとからログインしたサービスも、次の更新で自動的に加わります。

パネルの一番下にある「表示するサービス」を開くと、サービスごとの状態の確認と、表示の切り替えができます。

- 非表示にしたサービスには問い合わせません。
- API キーを使うサービスは、スイッチをオンにすると入力欄が出ます。

| 状態 | 意味 |
| --- | --- |
| ログイン済み | カードを表示しています |
| キーあり | 保存した API キーで取得し、カードを表示しています |
| 未ログイン | ログインしていないか、ログインの期限が切れています。ログインの方法を表示します |
| キー未設定 | API キーがまだ入っていません |
| CLI なし | CLI が見つかりません |
| 上限の情報なし | ログイン済みですが、表示できる上限がないアカウントです |
| エラー | 取得に失敗しました。理由はカードに出ます |
| 非表示 | スイッチがオフです |

使っていたサービスのログインが切れたときは、理由と最後の値を 24 時間表示してから消えます。

## インストール

### 1. Orca の CLI を使えるようにする

| OS | コマンド名 | 準備 |
| --- | --- | --- |
| Windows | `orca` | Settings → General → Orca CLI で登録 |
| macOS | `orca` | Settings → General → Orca CLI で登録 |
| Linux | `orca-ide` | `.deb` / `.rpm` 版は登録不要。AppImage 版は Settings → General → Orca CLI で登録 |

Linux では、画面読み上げソフトの Orca が `orca` という名前を使うため、コマンド名が違います。

以下の `orca` は `orca-ide` に読み替えてください。Orca の中のターミナルでは `orca` のままで動きます。

### 2. プラグインを入れる

```shell
orca plugin install Ota-Shun/ai-usage-monitor
```

コードを実行するプラグインなので、最初に承認が必要です。

1. 上のコマンドを実行すると、Orca が付与する権限を表示します。
2. 内容を確認して、表示された `--approve <fingerprint>` 付きのコマンドを実行します。

付与する権限は次のとおりです。

- 自分のプロセスでの Node 実行
- 自分専用のストレージと設定
- 暗号化されたキーの保管場所

手元のフォルダから入れる場合は `orca plugin install <フォルダのパス>` です。

#### 更新する

`orca plugin list` で名前を確認してから実行します。

```shell
orca plugin update <プラグインの名前>
```

0.3.0 で権限に「暗号化されたキーの保管場所」が加わったので、0.2.0 以前から更新するときは、もう一度承認が必要です。

### 3. 使うサービスの CLI を入れてログインする

使うサービスの分だけ実行してください。

**macOS / Linux**

```shell
# Claude
curl -fsSL https://claude.ai/install.sh | bash

# ChatGPT
curl -fsSL https://chatgpt.com/codex/install.sh | sh

# Gemini
curl -fsSL https://antigravity.google/cli/install.sh | bash

# Copilot (macOS)
brew install gh

# Grok
curl -fsSL https://x.ai/cli/install.sh | bash

# Amp
curl -fsSL https://ampcode.com/install.sh | bash

# Muse
curl -fsSL https://dev.meta.ai/install.sh | bash
```

Linux の Copilot は、[GitHub CLI の手順](https://cli.github.com/)で入れてください。

**Windows (PowerShell)**

```powershell
# Claude
irm https://claude.ai/install.ps1 | iex

# ChatGPT
irm https://chatgpt.com/codex/install.ps1 | iex

# Copilot
winget install GitHub.cli

# Grok
irm https://x.ai/cli/install.ps1 | iex

# Amp
irm https://ampcode.com/install.ps1 | iex

# Muse
irm https://dev.meta.ai/install.ps1 | iex
```

Windows の Gemini は、[公式の手順](https://antigravity.google/docs/cli/install)で入れてください。

**ログイン**

| サービス | コマンド |
| --- | --- |
| Claude | `claude auth login` |
| ChatGPT | `codex login` |
| Gemini | `agy login` |
| Copilot | `gh auth login` |
| Grok | `grok login` |
| Amp | `amp login` |
| Muse | `muse login` |

## OS ごとの補足

### CLI を探す場所

CLI は `PATH` に加えて、よく使われるインストール先からも探します。

Dock やアプリ一覧から起動した Orca には、`PATH` の一部しか渡らないことがあります。その場合も、次の場所なら設定なしで見つかります。

- **共通**: `~/.local/bin`、`~/.bun/bin`、`~/.cargo/bin`、`~/.grok/bin`、`~/.amp/bin`、Orca が自動で入れた CLI
- **Windows**: npm・pnpm・Volta・Scoop・WinGet のインストール先、GitHub CLI、Antigravity、Muse
- **macOS**: Homebrew（Apple シリコンと Intel）、MacPorts、npm・pnpm・Volta・nvm・mise・asdf
- **Linux**: `/usr/bin`、`/usr/local/bin`、Snap、Homebrew、npm・pnpm・Volta・nvm・mise・asdf

### WSL

Orca を動かしている側の CLI だけを使います。

Windows 版の Orca からは、WSL の中にだけ入れた CLI は見えません。Windows 側にも CLI を入れてログインしてください。

### 作業フォルダー

CLI は、プラグイン専用の空のフォルダー `orca-ai-usage-monitor` で動かします。プラグインを削除したあとは、消してかまいません。

| OS | フォルダーの場所 |
| --- | --- |
| Windows | `%LOCALAPPDATA%` |
| macOS | `~/Library/Caches` |
| Linux | `~/.cache` |

## 設定

場所は Settings → Plugins → AI Usage Monitor です。

| 項目 | 内容 | 既定 |
| --- | --- | --- |
| 表示言語 | Orca に合わせる・日本語・英語 | Orca に合わせる |
| 更新間隔 | 分で指定。Orca を起動したときにも取得します | 5 分 |
| ステータスバーの表示 | 上限に達しそうなときだけ・常に表示・表示しない<br>（0.3.0 までは常に表示） | 達しそうなときだけ |
| 取得元とプランを表示 | カードに「Codex · Plus」のように表示 | オン |
| サービスごとの取得時刻を表示 | カードごとに取得した時刻を表示 | オフ |
| 各サービスを表示 | パネルのスイッチと同じもの | サービスによる |
| Z.ai と MiniMax のサイト | 海外版・中国版 | 海外版 |
| 実行ファイルの場所 | `claude` `codex` `agy` `gh` `grok` `amp` `muse`<br>（Codex は Orca 同梱の最新版を優先） | 自動で探す |

## うまく表示されないとき

- **「CLI なし」と出る**<br>ターミナルで場所を調べ、設定の「〜の場所」に入れてください。macOS / Linux は `which claude`、Windows は `where.exe claude` で分かります。
- **「未ログイン」と出る**<br>表示されたコマンドでログインし、再取得を押してください。
- **Claude が「未ログイン」のまま**<br>API キーだけで使っている場合、上限がないため表示できません。サブスクリプションでのログインが必要です。
- **Grok や Muse が「上限の情報なし」になる**<br>古い版には使用量のコマンドがありません。更新してください。
- **Kimi や Gemini CLI が「ログインの期限が切れています」になる**<br>ログイン情報の期限は、それぞれの CLI を使ったときに更新されます。CLI を一度起動してください。Gemini CLI の期限は 1 時間ほどです。
- **Cursor が「未ログイン」のまま**<br>Cursor アプリでログインしてください。Cursor の CLI だけを使っていると、ログイン情報が `auth.json` に保存されず、読めないことがあります。
- **「API キーが受け付けられませんでした」と出る**<br>パネルでキーを削除して、入れ直してください。Z.ai と MiniMax は、設定のサイトがアカウントと合っているかも確認してください。
- **ログを見る**<br>`orca plugin logs <プラグインの名前>`

## 対応していないサービス

Kiro と Augment には、モデルを呼ばずに使用量だけを取得する方法が見つかりませんでした。

## 開発

```shell
npm install
orca plugin types .
npm run typecheck
orca plugin test .
orca plugin check .
```
