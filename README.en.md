# AI Usage Monitor (Orca plugin)

[日本語](README.md) | English

Shows the usage limits of 15 AI services in Orca's sidebar.

It also warns you in the status bar when, at the current pace, a limit will run out before it resets.

Works on Windows, macOS and Linux.

## Supported services

### Shown automatically once you sign in

| Service | Source | How it is read |
| --- | --- | --- |
| Claude | Claude Code | `claude -p /usage --output-format json`<br>(a local command: no model is called and it costs nothing) |
| ChatGPT | Codex | `account/rateLimits/read` of `codex app-server` |
| Gemini | Antigravity | `agy usage --json` |
| Copilot | GitHub | `gh api copilot_internal/user`,<br>or `account.getQuota` of the Copilot CLI when `gh` cannot be used |
| Grok | Grok CLI | `grok usage --json` |
| Amp | Amp CLI | `amp usage` |
| Muse | Muse CLI | `muse usage --json` (1.4.13 or later) |

Each CLI uses the login it has saved. For these services the plugin never reads or sends a token or password.

### Shown when you turn them on

Services without a command that reports usage are queried directly on their own servers. This requires your saved login or an API key, so they are off by default.

| Service | What it uses | Sent to |
| --- | --- | --- |
| Cursor | The Cursor app's saved login, `state.vscdb`,<br>or the Cursor CLI's `auth.json` if that cannot be used | `cursor.com` |
| Kimi | The Kimi CLI's saved login<br>`~/.kimi-code/credentials/kimi-code.json` | `api.kimi.com` |
| Gemini CLI | The Gemini CLI's saved login<br>`~/.gemini/oauth_creds.json` | `cloudcode-pa.googleapis.com` |
| OpenCode&nbsp;Go | API key | `opencode.ai` |
| Mistral Vibe | API key | `api.mistral.ai` |
| Z.ai (GLM) | API key | `api.z.ai`<br>(`open.bigmodel.cn` for China) |
| MiniMax | API key | `platform.minimax.io`<br>(`www.minimaxi.com` for China) |
| DeepSeek | API key | `api.deepseek.com`<br>(it has no limits, so your balance is shown) |

- Saved logins are only read. The plugin never changes or renews them.
- API keys are kept in Orca's encrypted storage. You can remove them in the panel, even while the service is off.
- For Z.ai and MiniMax, the global and China sites have separate keys. To use the China site, switch the site in the settings before you enter the key.
- Saved logins and keys go only to the addresses in the table, and never into logs or the stored usage data.
- Browser cookies are never read.

### What has been tested

| Service | Tested with a real account |
| --- | --- |
| Claude, ChatGPT, Gemini | Yes, on Windows |
| Copilot | Yes, on Windows and Linux |
| Grok, Amp | Only while signed out |
| Muse and the eight services you turn on yourself | Not yet |

The untested parts are built from published output formats and Orca's source code. The plugin has not been tested on a real Mac.

## What you see

### "AI Usage" panel

Each service has a card that shows:

- a bar for each limit (5-hour, weekly and so on), yellow from 70% and red from 90%
- the time until it resets
- when the limit will run out, if it will at the current pace
- your plan

When a service cannot be read, its card shows why in red and keeps the last values with the time they were read.

All services are read together, so the time of the last update is shown once, at the bottom of the panel. A setting adds the time to each card.

### Status bar

You can choose when it appears. Click it to refresh.

| Setting | What it shows |
| --- | --- |
| Only as a warning (default) | `Claude limit in ~45 min` |
| Always | `Claude 36% · GPT 11% · Gemini 11%`<br>(the limit closest to running out for each service) |
| Never | Nothing |

When there is no room for all, the most urgent or highest ones stay and the rest are counted, as in `+3`.

### Command palette

"AI Usage: refresh now" reads everything again at once.

### Forecast

The forecast assumes that your average pace since the window began will continue. It appears only in these two cases:

| Case | What it shows |
| --- | --- |
| The limit runs out before it resets | At this pace, you will reach the limit around 10:40 PM |
| Usage is at 90% or more (red), but the limit will last | Resets in 17m · about 95% used<br>(the usage expected at the reset) |

This is an estimate. It will be off when you suddenly start or stop using a service.

- To avoid false alarms in a window that has just begun, the plugin counts at least 10% of the window as elapsed, and at least one day for windows longer than a day.
- There is no forecast when the length of the window or its reset time is unknown, as with Gemini CLI and Amp Free.
- There is also none when a card shows old values because the service could not be read.

### Display language

The plugin supports Japanese and English. It follows Orca's display language, or you can choose one in the settings.

- After you change Orca's language, the status bar follows once you open the panel.
- Relative times such as "3 min ago" are formatted by Orca, so they stay in Orca's language even if you choose another one for the plugin.
- The names of the panel, the command and the settings cannot change with the language, so they are shown in both.

## Choosing which services to show

Services that are read through a CLI appear automatically once you sign in. If you sign in to another one later, it is added on the next refresh.

Open "Services" at the bottom of the panel to see the status of each service and to show or hide it with a switch.

- Hidden services are never queried.
- For a service that uses an API key, turning it on shows a field for the key.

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

The plugin runs code, so it needs your approval first.

1. The command above lists the permissions the plugin needs.
2. Check the list, then run the command it prints with `--approve <fingerprint>`.

The permissions are:

- running Node in its own process
- its own storage and settings
- encrypted storage for keys

To install from a folder on your computer, use `orca plugin install <path to the folder>`.

#### Updating

Find the plugin's name with `orca plugin list`, then run:

```shell
orca plugin update <plugin name>
```

Version 0.3.0 adds a permission for encrypted key storage, so updating from 0.2.0 or earlier asks for your approval again.

### 3. Install the CLIs you use and sign in

Run only the ones for the services you use.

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

For Copilot on Linux, follow the [GitHub CLI steps](https://cli.github.com/).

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

For Gemini on Windows, follow the [official steps](https://antigravity.google/docs/cli/install).

**Signing in**

| Service | Command |
| --- | --- |
| Claude | `claude auth login` |
| ChatGPT | `codex login` |
| Gemini | `agy login` |
| Copilot | `gh auth login` |
| Grok | `grok login` |
| Amp | `amp login` |
| Muse | `muse login` |

## Notes for each OS

### Where the plugin looks for CLIs

The plugin looks for the CLIs in your `PATH` and in the usual install folders.

Orca started from the Dock or an app menu may get only part of your `PATH`. CLIs in these places are still found without any setting:

- **Everywhere**: `~/.local/bin`, `~/.bun/bin`, `~/.cargo/bin`, `~/.grok/bin`, `~/.amp/bin`, and the CLIs Orca installed itself
- **Windows**: the folders of npm, pnpm, Volta, Scoop and WinGet, plus GitHub CLI, Antigravity and Muse
- **macOS**: Homebrew (Apple silicon and Intel), MacPorts, npm, pnpm, Volta, nvm, mise and asdf
- **Linux**: `/usr/bin`, `/usr/local/bin`, Snap, Homebrew, npm, pnpm, Volta, nvm, mise and asdf

### WSL

Only the CLIs on the side where Orca runs are used.

Orca for Windows does not see a CLI that is installed only inside WSL. Install it on Windows too and sign in there.

### Working folder

The CLIs run in an empty folder of the plugin's own, `orca-ai-usage-monitor`. You can delete it after you remove the plugin.

| OS | Where the folder is |
| --- | --- |
| Windows | `%LOCALAPPDATA%` |
| macOS | `~/Library/Caches` |
| Linux | `~/.cache` |

## Settings

Find them in Settings → Plugins → AI Usage Monitor.

| Setting | What it does | Default |
| --- | --- | --- |
| Language | Same as Orca, Japanese or English | Same as Orca |
| Refresh interval | In minutes. Usage is also refreshed when Orca starts | 5 minutes |
| Status bar item | Only as a warning, always or never<br>(always shown up to 0.3.0) | Only as a warning |
| Show the source and plan | Adds a line such as "Codex · Plus" to each card | On |
| Show when each service was read | Adds the time to each card | Off |
| Show each service | The same switches as in the panel | Depends on the service |
| Site for Z.ai and MiniMax | Global or China | Global |
| Paths to the CLIs | `claude` `codex` `agy` `gh` `grok` `amp` `muse`<br>(for Codex, the copy that comes with Orca is preferred) | Found automatically |

## Troubleshooting

- **"No CLI"**<br>Find the CLI in a terminal and enter its path under "Path to …" in the settings. Use `which claude` on macOS and Linux, `where.exe claude` on Windows.
- **"Signed out"**<br>Sign in with the command shown, then press refresh.
- **Claude stays "Signed out"**<br>With only an API key there are no limits to show. Sign in with a subscription.
- **Grok or Muse says "No limits reported"**<br>Older versions have no usage command. Update the CLI.
- **Kimi or Gemini CLI says "Your login has expired"**<br>The CLI renews its login when you use it. Start it once. A Gemini CLI login lasts about an hour.
- **Cursor stays "Signed out"**<br>Sign in with the Cursor app. If you only use the Cursor CLI, it may not save its login in `auth.json`, and then the plugin cannot read it.
- **"The API key was not accepted"**<br>Remove the key in the panel and enter it again. For Z.ai and MiniMax, also check that the site in the settings matches your account.
- **Logs**<br>`orca plugin logs <plugin name>`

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
