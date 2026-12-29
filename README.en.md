# AI Usage Monitor (Orca plugin)

[日本語](README.md) | English

Shows the usage limits of 15 AI services in Orca's sidebar.
It also warns you in the status bar when, at the current pace, a limit will run out before it resets.
Works on Windows, macOS and Linux.

## Supported services

### Shown automatically once you sign in

| Shown as | Source | How it is read |
| --- | --- | --- |
| Claude | Claude Code | `claude -p /usage --output-format json` (a local command: no model is called and it costs nothing) |
| ChatGPT | Codex | `account/rateLimits/read` of `codex app-server` |
| Gemini | Antigravity | `agy usage --json` |
| Copilot | GitHub | `gh api copilot_internal/user`, or `account.getQuota` of the Copilot CLI when `gh` cannot be used |
| Grok | Grok CLI | `grok usage --json` |
| Amp | Amp CLI | `amp usage` |
| Muse | Muse CLI | `muse usage --json` (1.4.13 or later) |

Each CLI uses the login it has saved.
For these services the plugin never reads or sends a token or password.

### Shown when you turn them on

Services without a command that reports usage are queried directly on their own servers.
This requires your saved login or an API key, so they are off by default.

| Shown as | What it uses | Sent to |
| --- | --- | --- |
| Cursor | The Cursor app's saved login (`state.vscdb`), or the Cursor CLI's `auth.json` if that cannot be used | `cursor.com` |
| Kimi | The Kimi CLI's saved login (`~/.kimi-code/credentials/kimi-code.json`) | `api.kimi.com` |
| Gemini CLI | The Gemini CLI's saved login (`~/.gemini/oauth_creds.json`) | `cloudcode-pa.googleapis.com` |
| OpenCode Go | API key | `opencode.ai` |
| Mistral Vibe | API key | `api.mistral.ai` |
| Z.ai (GLM) | API key | `api.z.ai` (`open.bigmodel.cn` for China) |
| MiniMax | API key | `platform.minimax.io` (`www.minimaxi.com` for China) |
| DeepSeek | API key | `api.deepseek.com` (it has no limits, so your balance is shown) |

- Saved logins are only read. The plugin never changes or renews them.
- API keys are kept in Orca's encrypted storage. You can remove them in the panel, even while the service is off.
- For Z.ai and MiniMax, the global and China sites have separate keys. To use the China site, switch the site in the settings before you enter the key.
- Saved logins and keys go only to the addresses in the table, and never into logs or the stored usage data.
- Browser cookies are never read.

> **What has been tested**: reading Claude, ChatGPT, Gemini and Copilot on a real Windows PC, and Copilot on a real Linux system. macOS has not been tested on a real Mac. Grok and Amp have only been tested signed out; what they show once you are signed in is built from their published output format. Muse and the eight services you turn on yourself are built from the addresses and formats in Orca's public source code and have not been tested with real accounts.

## What you see

- **"AI Usage" panel**: one card per service, with a bar for each limit (5-hour, weekly and so on), the time until it resets, and your plan. Yellow from 70%, red from 90%. If a limit will run out at the current pace, the panel also shows when.
- **Status bar**: appears only when a limit has been reached or is about to run out before it resets, as in `Claude limit in ~45 min`. Click it to refresh.
  - Set it to "Always" to see `Claude 36% · GPT 11% · Gemini 11%`, the limit closest to running out for each service. You can also turn it off with "Never".
  - When there is no room for all, the most urgent or highest ones stay and the rest are counted, as in `+3`.
- **Command palette**: "AI Usage: refresh now"
- When a service cannot be read, its card shows why in red and keeps the last values with the time they were read.

All services are read together, so the time of the last update is shown once, at the bottom of the panel.
A setting adds the time to each card.

### Forecast

The forecast assumes that your average pace since the window began will continue. It appears only where it matters:

- If the limit runs out before it resets: "At this pace, you will reach the limit around 10:40 PM"
- If usage is at 90% or more (red) but the limit will last: "Resets in 17m · about 95% used", the usage expected at the reset

Other limits show no forecast.

This is an estimate. It will be off when you suddenly start or stop using a service.
To avoid false alarms in a window that has just begun, the plugin counts at least 10% of the window as elapsed, and at least one day for windows longer than a day.
There is no forecast when the length of the window or its reset time is unknown (such as Gemini CLI and Amp Free), or when a card shows old values because the service could not be read.

### Display language

The plugin supports Japanese and English. It follows Orca's display language, or you can choose one in the settings.

- After you change Orca's language, the status bar follows once you open the panel.
- Relative times such as "3 min ago" are formatted by Orca, so they stay in Orca's language even if you choose another one for the plugin.
- The names of the panel, the command and the settings cannot change with the language, so they are shown in both.

## Choosing which services to show

Services that are read through a CLI appear automatically once you sign in.
If you sign in to another one later, it is added on the next refresh.

Open "Services" at the bottom of the panel to see the status of each service and to show or hide it with a switch.
Hidden services are never queried.
For a service that uses an API key, turning it on shows a field for the key.

| State | Meaning |
| --- | --- |
| Signed in | Its card is shown |
| Key set | Its card is shown, read with the API key you saved |
| Signed out | You are not signed in, or your login has expired. How to sign in is shown |
| No key | No API key has been entered yet |
| No CLI | The CLI was not found |
| No limits reported | You are signed in, but the account has no limits to show |
| Error | The usage could not be read. The card says why |
| Hidden | The switch is off |

If you are signed out of a service you were using, its card stays for 24 hours with the reason and the last values, then disappears.

## Installation

### 1. Set up the Orca CLI

| OS | Command | Setup |
| --- | --- | --- |
| Windows | `orca` | Register it in Settings → General → Orca CLI |
| macOS | `orca` | Register it in Settings → General → Orca CLI |
| Linux | `orca-ide` | Nothing to do for `.deb` and `.rpm`. For the AppImage, register it in Settings → General → Orca CLI |

On Linux the name differs because the Orca screen reader already owns `orca`.
Read `orca` below as `orca-ide` there. Inside Orca's own terminals, plain `orca` works.

### 2. Install the plugin

```shell
orca plugin install Ota-Shun/ai-usage-monitor
```

The plugin runs code, so Orca lists the permissions it needs (running Node in its own process, plus its own storage, settings and encrypted key storage) and asks you to approve them. Check the list, then run the command it prints with `--approve <fingerprint>`.

To install from a folder on your computer, use `orca plugin install <path to the folder>`.

To update, find the plugin's name with `orca plugin list`, then run:

```shell
orca plugin update <plugin name>
```

Version 0.3.0 adds a permission for encrypted key storage, so updating from 0.2.0 or earlier asks for your approval again.

### 3. Install the CLIs you use and sign in

You only need the ones for the services you use.

| Service | macOS / Linux | Windows (PowerShell) | Sign in |
| --- | --- | --- | --- |
| Claude | `curl -fsSL https://claude.ai/install.sh \| bash` | `irm https://claude.ai/install.ps1 \| iex` | `claude auth login` |
| ChatGPT | `curl -fsSL https://chatgpt.com/codex/install.sh \| sh` | `irm https://chatgpt.com/codex/install.ps1 \| iex` | `codex login` |
| Gemini | `curl -fsSL https://antigravity.google/cli/install.sh \| bash` | [Official steps](https://antigravity.google/docs/cli/install) | `agy login` |
| Copilot | [GitHub CLI steps](https://cli.github.com/) (macOS: `brew install gh`) | `winget install GitHub.cli` | `gh auth login` |
| Grok | `curl -fsSL https://x.ai/cli/install.sh \| bash` | `irm https://x.ai/cli/install.ps1 \| iex` | `grok login` |
| Amp | `curl -fsSL https://ampcode.com/install.sh \| bash` | `irm https://ampcode.com/install.ps1 \| iex` | `amp login` |
| Muse | `curl -fsSL https://dev.meta.ai/install.sh \| bash` | `irm https://dev.meta.ai/install.ps1 \| iex` | `muse login` |

## Notes for each OS

The plugin looks for the CLIs in your `PATH` and in the usual install folders.
Orca started from the Dock or an app menu may get only part of your `PATH`, but CLIs in these places are found without any setting:

- **Everywhere**: `~/.local/bin`, `~/.bun/bin`, `~/.cargo/bin`, `~/.grok/bin`, `~/.amp/bin`, and the CLIs Orca installed itself
- **Windows**: the folders of npm, pnpm, Volta, Scoop and WinGet, plus GitHub CLI, Antigravity and Muse
- **macOS**: Homebrew (Apple silicon and Intel), MacPorts, npm, pnpm, Volta, nvm, mise and asdf
- **Linux**: `/usr/bin`, `/usr/local/bin`, Snap, Homebrew, npm, pnpm, Volta, nvm, mise and asdf

**WSL**: only the CLIs on the side where Orca runs are used.
Orca for Windows does not see a CLI that is installed only inside WSL. Install it on Windows too and sign in there.

**Working folder**: the CLIs run in an empty folder of the plugin's own, `orca-ai-usage-monitor`.
It is in `%LOCALAPPDATA%` on Windows, `~/Library/Caches` on macOS and `~/.cache` on Linux. You can delete it after you remove the plugin.

## Settings (Settings → Plugins → AI Usage Monitor)

- Display language (same as Orca, Japanese or English)
- Refresh interval in minutes (default 5). Usage is also refreshed when Orca starts
- Status bar item: only as a warning, always, or never (up to 0.3.0 it was always shown)
- Show the source and plan on each card, as in "Codex · Plus" (on by default)
- Show when each service was read (off by default)
- Show or hide each service (the same switches as in the panel)
- The site for Z.ai and MiniMax (global or China)
- Paths to `claude`, `codex`, `agy`, `gh`, `grok`, `amp` and `muse` (found automatically when empty; for Codex, the copy that comes with Orca is preferred)

## Troubleshooting

- **"No CLI"**: find the CLI in a terminal and enter its path under "Path to …" in the settings. Use `which claude` on macOS and Linux, `where.exe claude` on Windows.
- **"Signed out"**: sign in with the command shown, then press refresh.
- **Claude stays "Signed out"**: with only an API key there are no limits to show. Sign in with a subscription.
- **Grok or Muse says "No limits reported"**: older versions have no usage command. Update the CLI.
- **Kimi or Gemini CLI says "Your login has expired"**: the CLI renews its login when you use it. Start it once. A Gemini CLI login lasts about an hour.
- **Cursor stays "Signed out"**: sign in with the Cursor app. If you only use the Cursor CLI, it may not save its login in `auth.json`, and then the plugin cannot read it.
- **"The API key was not accepted"**: remove the key in the panel and enter it again. For Z.ai and MiniMax, also check that the site in the settings matches your account.
- **Logs**: `orca plugin logs <plugin name>`

## Services that are not supported

For Kiro and Augment, no way was found to read usage without calling a model.

## Development

```shell
npm install
orca plugin types .
npm run typecheck
orca plugin test .
orca plugin check .
```
