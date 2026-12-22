# AI Usage Monitor (Orca プラグイン)

Orca のサイドバーとステータスバーに、次の 3 サービスの使用量上限を表示します。

| 表示名 | 取得元 | 取得方法 |
| --- | --- | --- |
| Claude | Claude Code | `claude -p /usage --output-format json`（ローカルコマンドなのでモデルは呼ばれず、費用は 0） |
| ChatGPT | Codex | `codex app-server` の `account/rateLimits/read` |
| Gemini (Gemini 4) | Antigravity | `agy usage --json` |

どれも各 CLI が自分のログインで問い合わせます。
このプラグインはトークンやパスワードを読み取りも送信もしません。

## 表示内容

- **パネル「AI 使用量」**: サービスごとのカードに、枠（5 時間・週間など）ごとの使用率バー、リセットまでの時間、プランを表示。70% 以上で黄色、90% 以上で赤。
- **ステータスバー**: `Claude 36% · GPT 11% · Gemini 11%`（各サービスで一番使っている枠の値）。クリックで再取得。
- **コマンドパレット**: 「AI 使用量: 今すぐ再取得」
- 取得に失敗したサービスは赤いメッセージを出し、前回取得できた値を残します。

## インストール

```powershell
orca plugin install <このフォルダのパス>
```

コードを実行するプラグインなので、Orca が付与する権限（自分のプロセスでの Node 実行、自分専用のストレージと設定）を表示して承認を求めます。内容を確認してから、表示された `--approve <fingerprint>` 付きのコマンドを実行してください。

## 設定 (Settings → Plugins → AI Usage Monitor)

- 更新間隔（分、既定 5）
- 各サービスの表示 ON/OFF
- `claude` / `codex` / `agy` の実行ファイルパス（空欄なら自動検出。Codex は Orca 同梱の最新版を優先）

## 開発

```powershell
npm install
npm run typecheck
orca plugin test .
orca plugin check .
```
