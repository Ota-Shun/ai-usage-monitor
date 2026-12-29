import { assert, test } from 'orca/testing'
import { childEnv, findCli, UsageError, type Machine } from './cli'

/** A computer that has just these files. */
function machine(platform: string, home: string, files: string[], env: Machine['env'] = {}): Machine {
  const separator = platform === 'win32' ? '\\' : '/'
  return {
    platform,
    home,
    env,
    isExecutable: (file) => files.includes(file),
    list: (dir) => [
      ...new Set(files.filter((f) => f.startsWith(dir + separator)).map((f) => f.slice(dir.length + 1).split(separator)[0]))
    ]
  }
}

test('macOS: finds CLIs that the short PATH of a Dock app leaves out', () => {
  const home = '/Users/me'
  const m = machine(
    'darwin',
    home,
    [
      '/opt/homebrew/bin/gh',
      `${home}/.local/bin/agy`,
      `${home}/.grok/bin/grok`,
      `${home}/.nvm/versions/node/v9.0.0/bin/amp`,
      `${home}/.nvm/versions/node/v22.4.0/bin/amp`,
      `${home}/Library/Application Support/orca/agent-runtimes/codex/0.99.0/bin/codex`,
      `${home}/Library/Application Support/orca/agent-runtimes/codex/0.177.4/bin/codex`
    ],
    { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' }
  )
  assert.equal(findCli('gh', '', m), '/opt/homebrew/bin/gh')
  assert.equal(findCli('agy', '', m), `${home}/.local/bin/agy`)
  assert.equal(findCli('grok', '', m), `${home}/.grok/bin/grok`)
  assert.equal(findCli('amp', '', m), `${home}/.nvm/versions/node/v22.4.0/bin/amp`)
  assert.equal(findCli('codex', '', m), `${home}/Library/Application Support/orca/agent-runtimes/codex/0.177.4/bin/codex`)
  assert.equal(findCli('claude', '', m), null)
})

test('Linux: PATH comes first, and Orca keeps its CLIs in the config folder', () => {
  const files = ['/opt/tools/gh', '/usr/bin/gh', '/cfg/orca/agent-runtimes/copilot/1.0.2/copilot', '/mnt/c/npm/codex']
  const m = machine('linux', '/home/me', files, { PATH: 'bin:/opt/tools:/usr/bin:/mnt/c/npm', XDG_CONFIG_HOME: '/cfg' })
  assert.equal(findCli('gh', '', m), '/opt/tools/gh')
  assert.equal(findCli('copilot', '', m), '/cfg/orca/agent-runtimes/copilot/1.0.2/copilot')
  assert.equal(findCli('codex', '', m), '/mnt/c/npm/codex')
  // In WSL, /mnt/c is the Windows side, with its own sign-ins.
  assert.equal(findCli('codex', '', { ...m, env: { ...m.env, WSL_DISTRO_NAME: 'Ubuntu' } }), null)
})

test('Windows: finds .exe files and the .cmd files npm writes', () => {
  const home = 'C:\\Users\\me'
  const env = { Path: '"C:\\Program Files\\GitHub CLI";C:\\Windows', APPDATA: `${home}\\AppData\\Roaming`, LOCALAPPDATA: `${home}\\AppData\\Local` }
  const m = machine(
    'win32',
    home,
    ['C:\\Program Files\\GitHub CLI\\gh.exe', `${home}\\AppData\\Roaming\\npm\\grok.cmd`, `${home}\\AppData\\Local\\agy\\bin\\agy.exe`, `${home}\\AppData\\Local\\Programs\\muse\\muse.cmd`],
    env
  )
  assert.equal(findCli('gh', '', m), 'C:\\Program Files\\GitHub CLI\\gh.exe')
  assert.equal(findCli('grok', '', m), `${home}\\AppData\\Roaming\\npm\\grok.cmd`)
  assert.equal(findCli('agy', '', m), `${home}\\AppData\\Local\\agy\\bin\\agy.exe`)
  assert.equal(findCli('muse', '', m), `${home}\\AppData\\Local\\Programs\\muse\\muse.cmd`)
  const child = childEnv(`${home}\\AppData\\Roaming\\npm\\grok.cmd`, m)
  assert.equal(child.Path, undefined)
  assert.ok(child.PATH?.startsWith(`${home}\\AppData\\Roaming\\npm;C:\\Program Files\\GitHub CLI;C:\\Windows;`))
})

test("the person's own path wins, and a wrong one is reported", () => {
  const m = machine('linux', '/home/me', ['/home/me/tools/claude', '/usr/bin/claude', '/usr/bin/claude-beta'], { PATH: '/usr/bin' })
  assert.equal(findCli('claude', '~/tools/claude', m), '/home/me/tools/claude')
  assert.equal(findCli('claude', ' "/home/me/tools/claude" ', m), '/home/me/tools/claude')
  assert.equal(findCli('claude', 'claude-beta', m), '/usr/bin/claude-beta')
  assert.throws(() => findCli('claude', '/nowhere/claude', m), (e) => e instanceof UsageError && e.state === 'error')
})
