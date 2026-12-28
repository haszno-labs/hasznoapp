import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import test from 'node:test'
import { claudeWords, createPrograms, keepPrograms, queueFacts, setupOf } from './programs'

test('the profile and the account are read from the settings folder', () => {
  assert.deepEqual(setupOf('/home/a/.config/cue/runtime/haszno-dev@claude4/claude'), { profile: 'haszno-dev', account: 'claude4' })
  assert.deepEqual(setupOf('/home/a/.config/cue/runtime/backend+postgres/claude'), { profile: 'backend+postgres' })
  assert.deepEqual(setupOf('/home/a/.claude-accounts/claude5'), { account: 'claude5' })
  assert.deepEqual(setupOf('/home/a/.claude-accounts-sessions/claude4/20261225T101500123Z-4242'), { account: 'claude4' })
  assert.deepEqual(setupOf('/home/a/.claude-accounts-sessions/claude4'), {})
  assert.deepEqual(setupOf('/home/a/.claude'), {})
})

test('nothing but a name gets into the command line', { skip: process.platform === 'win32' }, () => {
  const env = { HOME: '/home/a' }
  assert.deepEqual(claudeWords({}, true, env), ['claude'])
  assert.deepEqual(claudeWords({ profile: 'core' }, false, env), ['claude'])
  assert.equal(claudeWords({ profile: 'core', account: 'claude4' }, true, env).join(' '), "CLAUDE_CONFIG_DIR='/home/a/.claude-accounts/claude4' cue launch claude --cue-profile core --disable-mcp none")
  assert.match(claudeWords({ profile: 'core', off: ['context7', 'x; id'] }, true, env).join(' '), /core --disable-mcp context7$/)
  assert.deepEqual(claudeWords({}, false, env, "/home/a/.config/H's app/s.json"), ['claude', "--settings='/home/a/.config/H'\\''s app/s.json'"])
  assert.match(claudeWords({ profile: 'core' }, true, env, '/s.json').join(' '), /^cue launch claude --cue-profile core --disable-mcp none --settings='\/s\.json'$/)
  for (const bad of [{ profile: 'core; id' }, { profile: '--dry-run' }, { profile: '$(id)' }, { account: '../x' }, { account: "a'b" }]) assert.throws(() => claudeWords(bad, true, env), /no such/)
})

test('the queue is short, and holds no key', () => {
  const long = { command: `${'x'.repeat(130)} postgres://admin:titkos${'y'.repeat(40)}@db` }
  assert.doesNotMatch(JSON.stringify(queueFacts({ running: [long], held: [{}] })), /titkos/)
  assert.equal(queueFacts({ held: [{}] })!.heldForMemory, 1)
  const facts = queueFacts({
    hostAvailableBytes: 4 * 1024 ** 3, hostTotalBytes: 31 * 1024 ** 3, running: [], waiting: Array.from({ length: 12 }, () => ({ command: 'pnpm gate', seconds: 5 })),
    checkServer: { name: 'szerver', places: 2, running: [{ command: 'API_TOKEN=titok pnpm test', head: 'abc', seconds: 53 }], waiting: [] }
  })!
  assert.equal(facts.memoryFreeGb, 4)
  assert.equal((facts.waiting as unknown[]).length, 10)
  assert.equal(facts.waitingInAll, 12)
  assert.deepEqual(facts.checkServer, { name: 'szerver', places: 2, running: [{ what: 'API_TOKEN=[elrejtve] pnpm test', seconds: 53 }], waiting: [], waitingInAll: 0 })
  assert.equal(queueFacts('x'), null)
})

test('a tool that is missing or fails leaves the rest standing', { skip: process.platform === 'win32' }, async () => {
  const box = mkdtempSync(path.join(tmpdir(), 'hp-'))
  try {
    const program = (name: string, body: string): string => { const f = path.join(box, name); writeFileSync(f, `#!/bin/sh\n${body}\n`); chmodSync(f, 0o755); return f }
    const env = { HOME: box, PATH: '/usr/bin:/bin' }
    const cue = program('cue', `[ "$1" = current ] && echo '{"profile":"core"}' || echo '[{"name":"core"}]'`)
    assert.deepEqual(await createPrograms({ gx: program('gx', 'exit 1'), cue, env }).state(box), { gx: 'gx did not answer.', merges: 'gx did not answer.', profile: 'core', accounts: [] })
    assert.deepEqual(await createPrograms({ gx: null, cue: null, env }).state(), { gx: 'gx is not installed.', accounts: [] })
    // Only signed-in accounts, and two names for one login are told apart; without authmux the names are still there.
    for (const [name, file] of [['claude4', '.credentials.json'], ['claude5', '.credentials.json'], ['claude6', 'settings.json']]) {
      mkdirSync(path.join(box, '.claude-accounts', name!), { recursive: true })
      writeFileSync(path.join(box, '.claude-accounts', name!, file!), '{}')
    }
    const authmux = program('authmux', `[ "$*" = 'parallel --list --json' ] && echo '{"ok":true,"data":{"action":"list","profiles":[{"name":"claude4"},{"name":"claude5","claudeAccountDuplicateOf":"claude4"},{"name":"claude6"}]}}'`)
    assert.deepEqual((await createPrograms({ gx: null, cue: null, authmux, env }).state()).accounts, [{ name: 'claude4' }, { name: 'claude5', sameLoginAs: 'claude4' }])
    assert.deepEqual((await createPrograms({ gx: null, cue: null, authmux: program('bad-authmux', 'exit 1'), env }).state()).accounts, [{ name: 'claude4' }, { name: 'claude5' }])
    // What the owner has switched off for a repository stays off in the folders below it.
    mkdirSync(path.join(box, '.config', 'cue'), { recursive: true })
    mkdirSync(path.join(box, 'repo', 'api'), { recursive: true })
    writeFileSync(path.join(box, '.config', 'cue', 'mcp-overrides.json'), JSON.stringify({ [path.join(box, 'repo')]: { disabled: ['context7'], fingerprint: 'x' } }))
    assert.deepEqual(await createPrograms({ gx: null, cue, env }).launchOf(path.join(box, 'repo', 'api'), {}), { profile: 'core', account: undefined, off: ['context7'] })
    await assert.rejects(createPrograms({ gx: null, cue: program('bad', 'exit 1'), env }).launchOf(box, {}), /did not say/)
  } finally { rmSync(box, { recursive: true, force: true }) }
})

test('authmux is not asked again for each look at the programs', { skip: process.platform === 'win32' }, async () => {
  const box = mkdtempSync(path.join(tmpdir(), 'hp-'))
  try {
    mkdirSync(path.join(box, '.claude-accounts/claude4'), { recursive: true })
    writeFileSync(path.join(box, '.claude-accounts/claude4/.credentials.json'), '{}')
    const authmux = path.join(box, 'authmux')
    writeFileSync(authmux, `#!/bin/sh\necho x >> '${box}/asked'\necho '{"data":{"profiles":[]}}'\n`)
    chmodSync(authmux, 0o755)
    const programs = keepPrograms({ HOME: box, PATH: '/usr/bin:/bin' })
    for (let i = 0; i < 3; i++) assert.deepEqual(await programs({ gx: null, cue: null, authmux }).accountFacts(), [{ name: 'claude4' }])
    assert.equal(readFileSync(path.join(box, 'asked'), 'utf8'), 'x\n')
    // Another program found meanwhile: looked at afresh.
    assert.notEqual(programs({ gx: null, cue: null, authmux: null }), programs({ gx: null, cue: null, authmux }))
  } finally { rmSync(box, { recursive: true, force: true }) }
})
