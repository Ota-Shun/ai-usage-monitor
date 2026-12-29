# AI Usage Monitor (Orca プラグイン)

日本語 | [English](README.en.md)

Orca のサイドバーに、AI サービス 15 種類の使用量上限を表示します。
今のペースだとリセット前に上限に達しそうなときは、ステータスバーでも知らせます。

Windows・macOS・Linux に対応しています。

## 対応サービス

### ログインしていれば自動で表示

| 表示名 | 取得元 | 取得方法 |
| --- | --- | --- |
| Claude | Claude Code | `claude -p /usage --output-format json`（ローカルコマンドなのでモデルは呼ばれず、費用は 0） |
| ChatGPT | Codex | `codex app-server` の `account/rateLimits/read` |
| Gemini | Antigravity | `agy usage --json` |
| Copilot | GitHub | `gh api copilot_internal/user`。`gh` が使えないときは Copilot CLI の `account.getQuota` |
| Grok | Grok CLI | `grok usage --json` |
| Amp | Amp CLI | `amp usage` |
| Muse | Muse CLI | `muse usage --json`（1.4.13 以降） |

どれも各 CLI が、CLI に保存されているログインで問い合わせます。
これらのサービスでは、プラグインがトークンやパスワードを読み取ることも送ることもありません。

### オンにすると表示

使用量を出すコマンドがないサービスは、そのサービスのサーバーに直接問い合わせます。
ログイン情報か API キーが必要なので、最初はオフです。

| 表示名 | 使うもの | 送り先 |
| --- | --- | --- |
| Cursor | Cursor アプリのログイン情報（`state.vscdb`）。使えなければ Cursor CLI の `auth.json` | `cursor.com` |
| Kimi | Kimi CLI のログイン情報（`~/.kimi-code/credentials/kimi-code.json`） | `api.kimi.com` |
| Gemini CLI | Gemini CLI のログイン情報（`~/.gemini/oauth_creds.json`） | `cloudcode-pa.googleapis.com` |
| OpenCode Go | API キー | `opencode.ai` |
| Mistral Vibe | API キー | `api.mistral.ai` |
| Z.ai (GLM) | API キー | `api.z.ai`（中国版は `open.bigmodel.cn`） |
| MiniMax | API キー | `platform.minimax.io`（中国版は `www.minimaxi.com`） |
| DeepSeek | API キー | `api.deepseek.com`（上限がないので残高を表示） |

- ログイン情報は読むだけです。書き換えや期限の更新はしません。
- API キーは Orca の暗号化された保管場所に入れます。スイッチがオフのときも、パネルから削除できます。
- Z.ai と MiniMax のキーは、海外版と中国版で別々に保管します。中国版は、設定でサイトを切り替えてからキーを入れてください。
- ログイン情報もキーも表の送り先だけに送り、ログや使用量の保存データには残しません。
- ブラウザの Cookie は読みません。


## 表示内容

- **パネル「AI 使用量」**: サービスごとのカードに、枠（5 時間・週間など）ごとの使用率バー、リセットまでの時間、プランを表示。70% 以上で黄色、90% 以上で赤。今のペースだと上限に達しそうな枠には、その時刻も出します。
- **ステータスバー**: 上限に達したときと、リセット前に達しそうなときだけ、`Claude 上限まで約45分` のように表示します。クリックで再取得。
  - 設定で「常に表示」にすると、`Claude 36% · GPT 11% · Gemini 11%`（各サービスで一番使っている枠の値）が出ます。「表示しない」も選べます。
  - 入りきらないときは急ぐものや使用率の高いものを優先し、残りの数を `+3` のように表示します。
- **コマンドパレット**: 「AI 使用量: 今すぐ再取得」
- 取得に失敗したサービスは赤いメッセージを出し、前回取得できた値とその取得時刻を残します。

全サービスをまとめて取得するので、最終更新の時刻はパネルの一番下に 1 つだけ表示します。
サービスごとの取得時刻は、設定でオンにするとカードに出ます。

### 上限の予測

枠が始まってから今までの平均ペースがこのまま続くとして計算し、必要な枠にだけ表示します。

- リセット前に上限に達する場合: 「このペースだと 22:40 ごろ上限に達します」
- 使用率が 90% 以上（赤）でも、リセットまで持つ場合: 「リセットまで 17m · 約 95% 使用」（リセット時の使用率の見込み）

どちらでもない枠には何も出しません。

目安なので、急に使い始めたときや使うのをやめたときは外れます。
始まったばかりの枠は、実際より大きく見積もらないように、枠の長さの 10%（1 日より長い枠では 1 日以上）が過ぎたものとして計算します。
枠の長さかリセットの時刻が分からないもの（Gemini CLI、Amp Free など）と、取得に失敗して前回の値を表示しているものには、予測を出しません。

### 表示言語

日本語と英語に対応し、Orca の表示言語に合わせて切り替わります。設定で固定もできます。

- ステータスバーは、Orca の言語を変えたあと、パネルを一度開くと切り替わります。
- 「3 分前」などの経過時間は Orca が表示するので、設定で言語を固定しても Orca の言語のままです。
- パネル名・コマンド名・設定の項目名は切り替えられないので、日本語と英語を並べています。

## 表示するサービスを選ぶ

CLI に問い合わせるサービスは、ログインしていれば自動で表示されます。
あとからログインしたサービスも、次の更新で自動的に加わります。

パネルの一番下にある「表示するサービス」を開くと、サービスごとの状態を確認でき、スイッチで表示と非表示を切り替えられます。
非表示にしたサービスには問い合わせません。
API キーを使うサービスは、スイッチをオンにすると入力欄が出ます。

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

コードを実行するプラグインなので、Orca が付与する権限（自分のプロセスでの Node 実行、自分専用のストレージと設定、暗号化されたキーの保管場所）を表示して承認を求めます。内容を確認してから、表示された `--approve <fingerprint>` 付きのコマンドを実行してください。

手元のフォルダから入れる場合は `orca plugin install <フォルダのパス>` です。

更新するときは、`orca plugin list` で名前を確認してから実行します。

```shell
orca plugin update <プラグインの名前>
```

0.3.0 で権限に「暗号化されたキーの保管場所」が加わったので、0.2.0 以前から更新するときは、もう一度承認が必要です。

### 3. 使うサービスの CLI を入れてログインする

使うサービスの分だけで構いません。

| サービス | macOS / Linux | Windows (PowerShell) | ログイン |
| --- | --- | --- | --- |
| Claude | `curl -fsSL https://claude.ai/install.sh \| bash` | `irm https://claude.ai/install.ps1 \| iex` | `claude auth login` |
| ChatGPT | `curl -fsSL https://chatgpt.com/codex/install.sh \| sh` | `irm https://chatgpt.com/codex/install.ps1 \| iex` | `codex login` |
| Gemini | `curl -fsSL https://antigravity.google/cli/install.sh \| bash` | [公式の手順](https://antigravity.google/docs/cli/install) | `agy login` |
| Copilot | [GitHub CLI の手順](https://cli.github.com/)（macOS は `brew install gh`） | `winget install GitHub.cli` | `gh auth login` |
| Grok | `curl -fsSL https://x.ai/cli/install.sh \| bash` | `irm https://x.ai/cli/install.ps1 \| iex` | `grok login` |
| Amp | `curl -fsSL https://ampcode.com/install.sh \| bash` | `irm https://ampcode.com/install.ps1 \| iex` | `amp login` |
| Muse | `curl -fsSL https://dev.meta.ai/install.sh \| bash` | `irm https://dev.meta.ai/install.ps1 \| iex` | `muse login` |

## OS ごとの補足

CLI は `PATH` に加えて、よく使われるインストール先からも探します。
Dock やアプリ一覧から起動した Orca には `PATH` の一部しか渡らないことがありますが、次の場所なら設定なしで見つかります。

- **共通**: `~/.local/bin`、`~/.bun/bin`、`~/.cargo/bin`、`~/.grok/bin`、`~/.amp/bin`、Orca が自動で入れた CLI
- **Windows**: npm・pnpm・Volta・Scoop・WinGet のインストール先、GitHub CLI、Antigravity、Muse
- **macOS**: Homebrew（Apple シリコンと Intel）、MacPorts、npm・pnpm・Volta・nvm・mise・asdf
- **Linux**: `/usr/bin`、`/usr/local/bin`、Snap、Homebrew、npm・pnpm・Volta・nvm・mise・asdf

**WSL**: Orca を動かしている側の CLI だけを使います。
Windows 版の Orca からは、WSL の中にだけ入れた CLI は見えません。Windows 側にも CLI を入れてログインしてください。

**作業フォルダー**: CLI は、プラグイン専用の空のフォルダー `orca-ai-usage-monitor` で動かします。
場所は、Windows が `%LOCALAPPDATA%`、macOS が `~/Library/Caches`、Linux が `~/.cache` の中です。プラグインを削除したあとは、消してかまいません。

## 設定 (Settings → Plugins → AI Usage Monitor)

- 表示言語（Orca に合わせる・日本語・英語）
- 更新間隔（分、既定 5）。Orca を起動したときにも取得します
- ステータスバーの表示（上限に達しそうなときだけ・常に表示・表示しない。0.3.0 までは常に表示でした）
- カードの取得元とプランの表示（「Codex · Plus」など。既定はオン）
- サービスごとの取得時刻の表示（既定はオフ）
- 各サービスの表示 ON/OFF（パネルのスイッチと同じもの）
- Z.ai と MiniMax のサイト（海外版・中国版）
- `claude` / `codex` / `agy` / `gh` / `grok` / `amp` / `muse` の実行ファイルパス（空欄なら自動検出。Codex は Orca 同梱の最新版を優先）

## うまく表示されないとき

- **「CLI なし」と出る**: ターミナルで場所を調べ、設定の「〜の場所」に入れてください。macOS / Linux は `which claude`、Windows は `where.exe claude` で分かります。
- **「未ログイン」と出る**: 表示されたコマンドでログインし、再取得を押してください。
- **Claude が「未ログイン」のまま**: API キーだけで使っている場合、上限がないため表示できません。サブスクリプションでのログインが必要です。
- **Grok や Muse が「上限の情報なし」になる**: 古い版には使用量のコマンドがありません。更新してください。
- **Kimi や Gemini CLI が「ログインの期限が切れています」になる**: ログイン情報の期限は、それぞれの CLI を使ったときに更新されます。CLI を一度起動してください。Gemini CLI の期限は 1 時間ほどです。
- **Cursor が「未ログイン」のまま**: Cursor アプリでログインしてください。Cursor の CLI だけを使っていると、ログイン情報が `auth.json` に保存されず、読めないことがあります。
- **「API キーが受け付けられませんでした」と出る**: パネルでキーを削除して、入れ直してください。Z.ai と MiniMax は、設定のサイトがアカウントと合っているかも確認してください。
- **ログを見る**: `orca plugin logs <プラグインの名前>`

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
