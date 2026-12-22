# AI Usage Monitor (Orca プラグイン)

日本語 | [English](README.en.md)

Orca のサイドバーとステータスバーに、ログイン中の AI サービスの使用量上限を表示します。
Windows・macOS・Linux に対応しています。

| 表示名 | 取得元 | 取得方法 |
| --- | --- | --- |
| Claude | Claude Code | `claude -p /usage --output-format json`（ローカルコマンドなのでモデルは呼ばれず、費用は 0） |
| ChatGPT | Codex | `codex app-server` の `account/rateLimits/read` |
| Gemini (Gemini 4) | Antigravity | `agy usage --json` |
| Copilot | GitHub | `gh api copilot_internal/user`。`gh` が使えないときは Copilot CLI の `account.getQuota` |
| Grok | Grok CLI | `grok usage --json` |
| Amp | Amp CLI | `amp usage` |

どれも各 CLI が自分のログインで問い合わせます。
このプラグインはトークンやパスワードを読み取りも送信もしません。

> **確認状況**: Windows では Claude・ChatGPT・Gemini・Copilot、Linux では Copilot の取得を実機で確認しています。macOS は実機で未確認です。Grok と Amp は未ログイン時の動作だけを確認していて、ログイン後の表示は公開されている出力形式をもとに作っています。

## 表示内容

- **パネル「AI 使用量」**: サービスごとのカードに、枠（5 時間・週間など）ごとの使用率バー、リセットまでの時間、プランを表示。70% 以上で黄色、90% 以上で赤。
- **ステータスバー**: `Claude 36% · GPT 11% · Gemini 11%`（各サービスで一番使っている枠の値）。クリックで再取得。
- **コマンドパレット**: 「AI 使用量: 今すぐ再取得」
- 取得に失敗したサービスは赤いメッセージを出し、前回取得できた値を残します。

表示は日本語と英語に対応し、Orca の表示言語に合わせて切り替わります。設定で固定もできます。

## 表示するサービスを選ぶ

ログイン中のサービスは自動で表示されます。
あとからログインしたサービスも、次の更新で自動的に加わります。

パネルの一番下にある「表示するサービス」を開くと、サービスごとの状態を確認でき、スイッチで表示と非表示を切り替えられます。
非表示にしたサービスには問い合わせません。

| 状態 | 意味 |
| --- | --- |
| ログイン済み | カードを表示しています |
| 未ログイン | CLI はありますが、ログインしていません。ログイン用のコマンドを表示します |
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

コードを実行するプラグインなので、Orca が付与する権限（自分のプロセスでの Node 実行、自分専用のストレージと設定）を表示して承認を求めます。内容を確認してから、表示された `--approve <fingerprint>` 付きのコマンドを実行してください。

手元のフォルダから入れる場合は `orca plugin install <フォルダのパス>` です。

更新するときは、`orca plugin list` で名前を確認してから実行します。

```shell
orca plugin update <プラグインの名前>
```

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

## OS ごとの補足

CLI は `PATH` に加えて、よく使われるインストール先からも探します。
Dock やアプリ一覧から起動した Orca には `PATH` の一部しか渡らないことがありますが、次の場所なら設定なしで見つかります。

- **共通**: `~/.local/bin`、`~/.bun/bin`、`~/.cargo/bin`、`~/.grok/bin`、`~/.amp/bin`、Orca が自分で入れた CLI
- **Windows**: npm・pnpm・Volta・Scoop・WinGet のインストール先、GitHub CLI、Antigravity
- **macOS**: Homebrew（Apple シリコンと Intel）、MacPorts、npm・pnpm・Volta・nvm・mise・asdf
- **Linux**: `/usr/bin`、`/usr/local/bin`、Snap、Homebrew、npm・pnpm・Volta・nvm・mise・asdf

**WSL**: Orca を動かしている側の CLI だけを使います。
Windows 版の Orca からは、WSL の中にだけ入れた CLI は見えません。Windows 側にも CLI を入れてログインしてください。

## 設定 (Settings → Plugins → AI Usage Monitor)

- 表示言語（Orca に合わせる・日本語・英語）
- 更新間隔（分、既定 5）
- 各サービスの表示 ON/OFF（パネルのスイッチと同じもの）
- `claude` / `codex` / `agy` / `gh` / `grok` / `amp` の実行ファイルパス（空欄なら自動検出。Codex は Orca 同梱の最新版を優先）

## うまく表示されないとき

- **「CLI なし」と出る**: ターミナルで場所を調べ、設定の「〜の場所」に入れてください。macOS / Linux は `which claude`、Windows は `where.exe claude` で分かります。
- **「未ログイン」と出る**: 表示されたコマンドでログインし、再取得を押してください。
- **Claude が「未ログイン」のまま**: API キーだけで使っている場合、上限がないため表示できません。サブスクリプションでのログインが必要です。
- **Grok が「上限の情報なし」になる**: 古い `grok` には使用量のコマンドがありません。更新してください。
- **ログを見る**: `orca plugin logs <プラグインの名前>`

## 対応していないサービス

Cursor・Kiro・Augment には、モデルを呼ばずに使用量だけを取得できるコマンドが見つかりませんでした。
ブラウザの Cookie やトークンを読み取る方法は、このプラグインの方針に合わないため使っていません。

## 開発

```shell
npm install
orca plugin types .
npm run typecheck
orca plugin test .
orca plugin check .
```
