/// <reference types="node" />
// Finds the services' command-line tools on Windows, macOS and Linux, and runs them.
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { msg, type Msg } from './i18n'
import type { ServiceState } from './protocol'

export type Cli = 'claude' | 'codex' | 'agy' | 'gh' | 'copilot' | 'grok' | 'amp' | 'muse'

/** Why a service has no numbers; `state` decides whether it gets a card. */
export class UsageError extends Error {
  readonly state: Exclude<ServiceState, 'ok' | 'pending'>
  readonly text: Msg
  constructor(state: UsageError['state'], text: Msg) {
    super(typeof text === 'string' ? text : `${text.k} ${JSON.stringify(text.v ?? {})}`)
    this.state = state
    this.text = text
  }
}

// ---------------------------------------------------------------- finding a CLI

/** What the lookup needs to know about a computer; tests pass one of their own. */
export type Machine = {
  platform: string
  env: Record<string, string | undefined>
  home: string
  isExecutable(file: string): boolean
  list(dir: string): string[]
}

export const thisMachine: Machine = {
  platform: process.platform,
  env: process.env,
  home: os.homedir(),
  isExecutable(file) {
    try {
      if (!fs.statSync(file).isFile()) return false
      if (process.platform !== 'win32') fs.accessSync(file, fs.constants.X_OK)
      return true
    } catch {
      return false
    }
  },
  list(dir) {
    try {
      return fs.readdirSync(dir)
    } catch {
      return []
    }
  }
}

const pathOf = (m: Machine) => (m.platform === 'win32' ? path.win32 : path.posix)

function envValue(m: Machine, name: string): string | undefined {
  if (m.platform !== 'win32') return m.env[name]
  // Windows spells it `Path`, and names are case-insensitive there.
  const key = Object.keys(m.env).find((k) => k.toLowerCase() === name.toLowerCase())
  return key === undefined ? undefined : m.env[key]
}

/** Version folders such as `1.10.2` or `v22.4.0`, newest first. */
function newestFirst(names: string[]): string[] {
  const key = (v: string) => v.replace(/^v/, '').split(/[.+-]/).map((n) => Number(n) || 0)
  return [...names].sort((a, b) => {
    const ka = key(a)
    const kb = key(b)
    for (let i = 0; i < Math.max(ka.length, kb.length); i++) {
      if ((ka[i] ?? 0) !== (kb[i] ?? 0)) return (kb[i] ?? 0) - (ka[i] ?? 0)
    }
    return 0
  })
}

/** Where installers put CLIs. An app started from the Dock or a desktop menu often has a short
 *  PATH without these. */
function commonDirs(m: Machine): string[] {
  const p = pathOf(m)
  const home = (...s: string[]) => p.join(m.home, ...s)
  const shared = [home('.local', 'bin'), home('.bun', 'bin'), home('.cargo', 'bin'), home('.grok', 'bin'), home('.amp', 'bin')]
  if (m.platform === 'win32') {
    const roaming = envValue(m, 'APPDATA') ?? home('AppData', 'Roaming')
    const local = envValue(m, 'LOCALAPPDATA') ?? home('AppData', 'Local')
    const programs = envValue(m, 'ProgramFiles') ?? 'C:\\Program Files'
    return [
      ...shared,
      p.join(local, 'agy', 'bin'),
      p.join(local, 'Programs', 'OpenAI', 'Codex', 'bin'),
      p.join(local, 'Programs', 'muse'),
      p.join(roaming, 'npm'),
      p.join(local, 'pnpm'),
      p.join(local, 'Volta', 'bin'),
      p.join(local, 'Microsoft', 'WinGet', 'Links'),
      home('scoop', 'shims'),
      p.join(programs, 'GitHub CLI'),
      p.join(programs, 'nodejs')
    ]
  }
  const nvm = home('.nvm', 'versions', 'node')
  return [
    ...shared,
    home('bin'),
    home('.npm-global', 'bin'),
    home('.volta', 'bin'),
    home('.local', 'share', 'mise', 'shims'),
    home('.asdf', 'shims'),
    ...(m.platform === 'darwin'
      ? [home('Library', 'pnpm'), '/opt/homebrew/bin', '/opt/local/bin']
      : [home('.local', 'share', 'pnpm'), '/home/linuxbrew/.linuxbrew/bin', '/snap/bin']),
    '/usr/local/bin',
    '/usr/bin',
    ...newestFirst(m.list(nvm)).map((v) => p.join(nvm, v, 'bin'))
  ]
}

function pathDirs(m: Machine): string[] {
  const p = pathOf(m)
  return (envValue(m, 'PATH') ?? '')
    .split(p.delimiter)
    .map((d) => d.trim().replace(/^"(.*)"$/, '$1'))
    .filter((d) => p.isAbsolute(d))
    // WSL adds the Windows folders to PATH; a Windows CLI has the Windows side's sign-in.
    .filter((d) => !(m.env.WSL_DISTRO_NAME && /^\/mnt\/[a-z]\//.test(d)))
}

/** `name` in `dir`, with the endings Windows runs. */
function inDir(m: Machine, dir: string, name: string): string | undefined {
  const p = pathOf(m)
  const endings = m.platform !== 'win32' || /\.(exe|cmd|bat)$/i.test(name) ? [''] : ['.exe', '.cmd', '.bat']
  return endings.map((e) => p.join(dir, name + e)).find((f) => m.isExecutable(f))
}

/** The copy Orca itself installed for its agents, newest version first. */
function orcaRuntime(m: Machine, name: string): string | undefined {
  const p = pathOf(m)
  const data =
    m.platform === 'win32'
      ? (envValue(m, 'APPDATA') ?? p.join(m.home, 'AppData', 'Roaming'))
      : m.platform === 'darwin'
        ? p.join(m.home, 'Library', 'Application Support')
        : m.env.XDG_CONFIG_HOME || p.join(m.home, '.config')
  const root = p.join(data, 'orca', 'agent-runtimes', name)
  for (const v of newestFirst(m.list(root))) {
    const found = inDir(m, p.join(root, v, 'bin'), name) ?? inDir(m, p.join(root, v), name)
    if (found) return found
  }
  return undefined
}

/**
 * The file to run for `cli`, or null when it is not installed. `override` is the person's setting:
 * a path (`~` allowed) or another command name.
 */
export function findCli(cli: Cli, override = '', m: Machine = thisMachine): string | null {
  const p = pathOf(m)
  const wanted = override.trim().replace(/^"(.*)"$/, '$1')
  if (/[\\/]/.test(wanted)) {
    const file = wanted.replace(/^~(?=[\\/])/, () => m.home)
    const found = p.isAbsolute(file) ? inDir(m, p.dirname(file), p.basename(file)) : undefined
    // A wrong path is worth telling: falling back to another copy would hide the mistake.
    if (!found) throw new UsageError('error', msg('error.badPath', { path: wanted }))
    return found
  }
  const name = wanted || cli
  const local = () => inDir(m, p.join(m.home, '.local', 'bin'), name)
  const runtime = () => orcaRuntime(m, name)
  const search = () => {
    for (const dir of [...pathDirs(m), ...commonDirs(m)]) {
      const found = inDir(m, dir, name)
      if (found) return found
    }
    return undefined
  }
  // Orca keeps its own Codex current, and an old Codex may not know `account/rateLimits/read`.
  const order = cli === 'codex' ? [runtime, local, search] : cli === 'claude' ? [local, runtime, search] : [search, runtime]
  for (const step of order) {
    const found = step()
    if (found) return found
  }
  return null
}

/** The environment for a CLI: npm-installed ones are scripts that need `node` on PATH. */
export function childEnv(bin: string, m: Machine = thisMachine): Record<string, string | undefined> {
  const p = pathOf(m)
  const dirs = [...new Set([p.dirname(bin), ...pathDirs(m), ...commonDirs(m)])]
  const env = { ...m.env }
  if (m.platform === 'win32') for (const k of Object.keys(env)) if (k.toLowerCase() === 'path') delete env[k]
  env.PATH = dirs.join(p.delimiter)
  env.NO_COLOR = '1'
  // Muse's launcher would otherwise update itself, or open a sign-in, from this background question.
  Object.assign(env, { MUSE_NO_AUTO_UPDATE: '1', MUSE_LOGIN: '0', MUSE_LAUNCHER_INSTALL: '0' })
  return env
}

// ---------------------------------------------------------------- running a CLI

/**
 * The folder CLIs run in: empty and the person's own. Some read settings from the folder they start in,
 * and cmd.exe looks for programs there first, so a shared one like /tmp would let others interfere.
 */
function workDir(): string {
  const home = os.homedir()
  const [set, usual] =
    process.platform === 'win32'
      ? [process.env.LOCALAPPDATA, path.join(home, 'AppData', 'Local')]
      : process.platform === 'darwin'
        ? [undefined, path.join(home, 'Library', 'Caches')]
        : [process.env.XDG_CACHE_HOME, path.join(home, '.cache')]
  const dir = path.join(set && path.isAbsolute(set) ? set : usual, 'orca-ai-usage-monitor')
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    return dir
  } catch {
    return home
  }
}

const isShim = (bin: string) => process.platform === 'win32' && /\.(cmd|bat)$/i.test(bin)

/** Starts `bin`. `args` must be constants of this plugin: a `.cmd` is run through cmd.exe. */
export function start(bin: string, args: string[], stdin: 'ignore' | 'pipe'): ChildProcess {
  const options = { cwd: workDir(), env: childEnv(bin), windowsHide: true }
  if (!isShim(bin)) return spawn(bin, args, { ...options, stdio: [stdin, 'pipe', 'pipe'] })
  // Node refuses to start .cmd files itself, and npm installs CLIs as .cmd files on Windows.
  return spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `""${bin}" ${args.join(' ')}"`], {
    ...options,
    stdio: [stdin, 'pipe', 'pipe'],
    windowsVerbatimArguments: true
  })
}

/** Stops `child`; behind a `.cmd` the real program is a grandchild, so the whole tree goes. */
export function stop(bin: string, child: ChildProcess): void {
  if (isShim(bin) && child.pid !== undefined && child.exitCode === null) {
    const taskkill = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe')
    spawn(taskkill, ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' }).on('error', () =>
      child.kill()
    )
  } else child.kill()
}

/** The command's name for messages. */
export const nameOf = (bin: string) => path.basename(bin).replace(/\.(exe|cmd|bat)$/i, '')

export function startError(bin: string, e: NodeJS.ErrnoException): UsageError {
  return e.code === 'ENOENT'
    ? new UsageError('missing', msg('error.missing', { cmd: nameOf(bin) }))
    : new UsageError('error', msg('error.said', { cmd: nameOf(bin), text: e.message }))
}

export type RunResult = { code: number | null; out: string; err: string }

/** Runs `bin args` to its end, with no input. */
export function run(bin: string, args: string[], timeoutMs: number): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = start(bin, args, 'ignore')
    const out: Buffer[] = []
    const err: Buffer[] = []
    const timer = setTimeout(() => {
      stop(bin, child)
      reject(new UsageError('error', msg('error.timeout', { cmd: nameOf(bin), n: timeoutMs / 1000 })))
    }, timeoutMs)
    child.stdout?.on('data', (d: Buffer) => out.push(d))
    child.stderr?.on('data', (d: Buffer) => err.push(d))
    child.on('error', (e) => {
      clearTimeout(timer)
      reject(startError(bin, e))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, out: Buffer.concat(out).toString('utf8'), err: Buffer.concat(err).toString('utf8') })
    })
  })
}
