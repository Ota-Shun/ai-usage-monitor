# AI Usage Monitor (Orca plugin)

[日本語](README.md) | English

Shows the usage limits of the AI services you are signed in to, in Orca's sidebar and status bar.
Works on Windows, macOS and Linux.

| Shown as | Source | How it is read |
| --- | --- | --- |
| Claude | Claude Code | `claude -p /usage --output-format json` (a local command: no model is called and it costs nothing) |
| ChatGPT | Codex | `account/rateLimits/read` of `codex app-server` |
| Gemini (Gemini 4) | Antigravity | `agy usage --json` |
| Copilot | GitHub | `gh api copilot_internal/user`, or `account.getQuota` of the Copilot CLI when `gh` cannot be used |
| Grok | Grok CLI | `grok usage --json` |
| Amp | Amp CLI | `amp usage` |

Each CLI asks with its own sign-in.
The plugin never reads or sends a token or password.

> **What has been tested**: reading Claude, ChatGPT, Gemini and Copilot on a real Windows PC, and Copilot on a real Linux system. macOS has not been tested on a real Mac. Grok and Amp have only been tested signed out; what they show once you are signed in is built from their published output format.

## What you see

- **"AI Usage" panel**: one card per service, with a bar for each limit (5-hour, weekly and so on), the time until it resets, and your plan. Yellow from 70%, red from 90%.
- **Status bar**: `Claude 36% · GPT 11% · Gemini 11%`, the limit closest to running out for each service. Click it to refresh.
- **Command palette**: "AI Usage: refresh now"
- When a service cannot be read, its card shows why in red and keeps the last values.

The plugin speaks Japanese and English. It follows Orca's display language, or you can fix one in the settings.

## Choosing which services to show

Services you are signed in to appear by themselves.
If you sign in to another one later, it joins on the next refresh.

Open "Services" at the bottom of the panel to see how each service stands and to show or hide it with a switch.
A hidden service is not asked at all.

| State | Meaning |
| --- | --- |
| Signed in | Its card is shown |
| Signed out | The CLI is installed but not signed in. The command to sign in is shown |
| No CLI | The CLI was not found |
| No limits reported | You are signed in, but the account has no limits to show |
| Error | The usage could not be read. The card says why |
| Hidden | The switch is off |

If a service you were using loses its sign-in, its card stays for 24 hours with the reason and the last values, then goes away.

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

The plugin runs code, so Orca lists the access it would get (running Node in a process of its own, plus its own storage and settings) and asks you to approve it. Check the list, then run the command it prints with `--approve <fingerprint>`.

To install from a folder on your computer, use `orca plugin install <path to the folder>`.

To update, find the plugin's name with `orca plugin list`, then run:

```shell
orca plugin update <plugin name>
```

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

## Notes for each OS

The plugin looks for the CLIs in your `PATH` and in the usual install folders.
Orca started from the Dock or an app menu may get only part of your `PATH`, but CLIs in these places are found without any setting:

- **Everywhere**: `~/.local/bin`, `~/.bun/bin`, `~/.cargo/bin`, `~/.grok/bin`, `~/.amp/bin`, and the CLIs Orca installed itself
- **Windows**: the folders of npm, pnpm, Volta, Scoop and WinGet, plus GitHub CLI and Antigravity
- **macOS**: Homebrew (Apple silicon and Intel), MacPorts, npm, pnpm, Volta, nvm, mise and asdf
- **Linux**: `/usr/bin`, `/usr/local/bin`, Snap, Homebrew, npm, pnpm, Volta, nvm, mise and asdf

**WSL**: only the CLIs on the side where Orca runs are used.
Orca for Windows does not see a CLI that is installed only inside WSL. Install it on Windows too and sign in there.

## Settings (Settings → Plugins → AI Usage Monitor)

- Display language (same as Orca, Japanese or English)
- Refresh interval in minutes (default 5)
- Show or hide each service (the same switches as in the panel)
- Paths to `claude`, `codex`, `agy`, `gh`, `grok` and `amp` (found automatically when empty; for Codex, the copy that comes with Orca is preferred)

## Troubleshooting

- **"No CLI"**: find the CLI in a terminal and enter its path under "Path to …" in the settings. Use `which claude` on macOS and Linux, `where.exe claude` on Windows.
- **"Signed out"**: sign in with the command shown, then press refresh.
- **Claude stays "Signed out"**: with only an API key there are no limits to show. Sign in with a subscription.
- **Grok says "No limits reported"**: older versions of `grok` have no usage command. Update it.
- **Logs**: `orca plugin logs <plugin name>`

## Services that are not supported

For Cursor, Kiro and Augment, no command was found that reports usage without calling a model.
Reading browser cookies or tokens instead would go against how this plugin works, so it does not.

## Development

```shell
npm install
orca plugin types .
npm run typecheck
orca plugin test .
orca plugin check .
```
