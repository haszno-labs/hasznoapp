import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { after, test } from 'node:test'
import type { Artifact, ChangeSet, DirEntry, FileContent, FileDiff, Project, Race, TerminalInfo, WorkspaceMainContext, Worktree } from '../types'
import { installArtifacts, titleOf } from './artifacts'
import { installChanges } from './changes'
import { installRaces } from './races'
import { branchName, installRepos, parseWorktrees } from './repos'
import { appendHistory, command, installTerminals, terminalEnv, typedDraft } from './terminals'
import { parseCodexUsage } from './usage'

// realpathSync.native also expands Windows 8.3 short names (C:\\Users\\RUNNER~1 → runneradmin); the JS realpathSync does not.
const box = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'haszno-ws-')))
const repo = path.join(box, 'bolt')
const sh = (...args: string[]): string => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
mkdirSync(path.join(repo, 'artifacts'), { recursive: true })
mkdirSync(path.join(repo, 'src'))
writeFileSync(path.join(box, 'titok.txt'), 'titok')
sh('init', '-q', '-b', 'main')
sh('config', 'user.email', 'teszt@haszno.test')
sh('config', 'user.name', 'Teszt')
writeFileSync(path.join(repo, '.gitignore'), 'kihagy/\n')
writeFileSync(path.join(repo, 'src', 'Főoldal.ts'), 'export {}\n')
writeFileSync(path.join(repo, 'artifacts', 'terv.html'), '<title>Új &amp; szép hero</title>')
sh('add', '.')
sh('commit', '-qm', 'első')
mkdirSync(path.join(repo, 'kihagy'))
writeFileSync(path.join(repo, 'kep.bin'), Buffer.from([1, 0, 2]))
symlinkSync(path.join(box, 'titok.txt'), path.join(repo, 'kifele'))

const handlers = new Map<string, (...a: unknown[]) => unknown>()
const events: unknown[][] = []
const trashed: string[] = []
const notes: unknown[][] = []
let picked: string | null = repo
const main: WorkspaceMainContext = {
  userDataDir: box,
  handle: (c, fn) => void handlers.set(c, fn), on: (c, fn) => void handlers.set(c, fn),
  send: (...a) => void events.push(a), pickFolder: async () => picked, openPath: async () => undefined, trash: async (p) => { trashed.push(p); rmSync(p) }, notify: (...a) => void notes.push(a), log: () => undefined
}
const call = async <T>(channel: string, ...args: unknown[]): Promise<T> => await handlers.get(channel)!(...args) as T
const terminals = installTerminals(main, () => repos)
const repos = installRepos(main, { hasRunningTerminal: (id) => terminals.hasRunning(id) })
installArtifacts(main, repos)
installChanges(main, repos)
installRaces(main, repos, terminals.start)
after(() => {
  terminals.dispose()
  rmSync(box, { recursive: true, force: true })
})
const until = async (ok: () => boolean | Promise<boolean>): Promise<void> => {
  for (let i = 0; i < 400; i++) {
    if (await ok()) return
    await new Promise((r) => setTimeout(r, 25))
  }
  assert.fail('időtúllépés')
}

let project: Project
let root: Worktree

test('adds a project once, and its root when a subfolder is picked', async () => {
  project = await call<Project>('projects.add')
  assert.equal(project.name, 'bolt')
  picked = path.join(repo, 'src')
  assert.equal((await call<Project>('projects.add')).id, project.id)
  assert.equal((await call<Project[]>('projects.list')).length, 1)
  picked = box
  await assert.rejects(call('projects.add'), /nem git projekt/)
  root = (await call<Worktree[]>('worktrees.list', project.id))[0]!
  assert.deepEqual([root.branch, root.isMain, Boolean(root.lastCommitAt)], ['main', true, true])
})

test('creates a worktree and removes it only when nothing is lost', async () => {
  const w = await call<Worktree>('worktrees.create', project.id, 'Új hero szöveg')
  assert.equal(w.branch, 'Uj-hero-szoveg')
  assert.equal(realpathSync.native(w.path), realpathSync.native(path.join(box, 'bolt-worktrees', 'Uj-hero-szoveg')))
  await assert.rejects(call('worktrees.create', project.id, 'Új hero szöveg'), /Már van/)
  for (const bad of ['  ', '--', 'a..b', 'x.lock']) await assert.rejects(call('worktrees.create', project.id, bad))
  await assert.rejects(call('worktrees.remove', root.id, true), /fő worktree/)
  writeFileSync(path.join(w.path, 'uj.txt'), 'x')
  assert.equal(await call('worktrees.changes', w.id), 1)
  await assert.rejects(call('worktrees.remove', w.id, false), /módosítások/)
  sh('worktree', 'lock', w.path)
  await assert.rejects(call('worktrees.remove', w.id, true), /zárolva/)
  sh('worktree', 'unlock', w.path)
  await call('worktrees.remove', w.id, true)
  assert.equal(existsSync(w.path), false)
  assert.match(sh('branch', '--list', 'Uj-hero-szoveg'), /Uj-hero-szoveg/)
  await assert.rejects(call('files.list', w.id, ''), /már nem létezik/)
})

test('reads files only inside the worktree', async () => {
  const list = await call<DirEntry[]>('files.list', root.id, '')
  assert.equal(list.some((e) => e.name === '.git'), false)
  assert.equal(list.find((e) => e.name === 'kihagy')?.ignored, true)
  assert.equal(list.find((e) => e.name === 'src')?.ignored, false)
  assert.equal(list[0]!.dir, true)
  assert.equal((await call<FileContent>('files.read', root.id, 'src/Főoldal.ts')).text, 'export {}\n')
  assert.equal((await call<FileContent>('files.read', root.id, 'kep.bin')).text, null)
  for (const bad of ['../titok.txt', path.join(box, 'titok.txt'), 'kifele', '.git/config', 'src/../.git/config', '.GIT/config', 'nincs', 'a\0b']) {
    await assert.rejects(call('files.read', root.id, bad), /./, bad)
  }
  await assert.rejects(call('files.read', 'idegen', 'kep.bin'))
  assert.deepEqual(await call('files.find', root.id, 'fooldal'), ['src/Főoldal.ts'])
})

test('lists a committed artifact once, with its own title', async () => {
  const w = await call<Worktree>('worktrees.create', project.id, 'masik')
  const list = await call<Artifact[]>('artifacts.list', project.id)
  assert.deepEqual(list.map((a) => [a.title, a.branch, a.kind]), [['Új & szép hero', 'main', 'html']])
  assert.match((await call<{ text: string }>('artifacts.read', list[0]!.id)).text, /hero/)
  await assert.rejects(call('artifacts.read', '../titok.txt'), /nincs a listában/)
  await call('worktrees.remove', w.id, false)
})

test('runs a terminal in the worktree and protects it from removal', { skip: process.platform === 'win32' }, async () => {
  const w = await call<Worktree>('worktrees.create', project.id, 'term')
  process.env.SHELL = '/bin/bash'
  await assert.rejects(call('terminals.create', { worktreeId: w.id, kind: 'rm', cols: 80, rows: 24 }))
  const t = await call<TerminalInfo>('terminals.create', { worktreeId: w.id, kind: 'shell', cols: 80, rows: 24 })
  await call('terminals.write', t.id, 'echo "itt:$PWD:vege"\r')
  await until(async () => (await call<string>('terminals.history', t.id)).replace(/\s/g, '').includes(`itt:${w.path}:vege`))
  await assert.rejects(call('worktrees.remove', w.id, true), /fut egy terminál/)
  await call('terminals.write', t.id, 'exit 3\r')
  await until(() => events.some((e) => e[0] === 'terminals.exit' && e[1] === t.id && e[2] === 3))
  assert.equal(terminals.hasRunning(w.id), false)
  await call('terminals.close', t.id)
  assert.deepEqual(await call('terminals.list'), [])
  await call('worktrees.remove', w.id, true)
})

test('shows, commits and discards what a branch changed', async () => {
  const w = await call<Worktree>('worktrees.create', project.id, 'valtozas')
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: w.path, encoding: 'utf8' })
  assert.deepEqual((await call<ChangeSet>('changes.get', w.id)).files, [])
  writeFileSync(path.join(w.path, 'src', 'Főoldal.ts'), 'export {}\nconst ár = 1\n')
  writeFileSync(path.join(w.path, 'új fájl.txt'), 'egy\nkettő\n')
  symlinkSync(path.join(box, 'titok.txt'), path.join(w.path, 'link'))
  let set = await call<ChangeSet>('changes.get', w.id)
  assert.deepEqual(set.files.map((f) => [f.rel, f.status, f.added, f.uncommitted]).sort(), [['link', 'added', null, true], ['src/Főoldal.ts', 'modified', 1, true], ['új fájl.txt', 'added', 2, true]].sort())
  assert.deepEqual([set.commits, set.uncommitted, set.prUrl], [0, 3, null])
  const diff = await call<FileDiff>('changes.diff', w.id, 'src/Főoldal.ts')
  assert.deepEqual(diff.hunks[0]!.lines.filter((l) => l.kind === 'add').map((l) => [l.newNo, l.text]), [[2, 'const ár = 1']])
  assert.equal((await call<FileDiff>('changes.diff', w.id, 'új fájl.txt')).hunks[0]!.lines.length, 2)
  // A link shows where it points, never what is behind it.
  assert.doesNotMatch(JSON.stringify((await call<FileDiff>('changes.diff', w.id, 'link')).hunks), /"titok"/)
  for (const bad of ['../titok.txt', '.git/config', '.', '--output=x']) {
    await assert.rejects(call('changes.diff', w.id, bad), /már nem változott/)
    await assert.rejects(call('changes.discard', w.id, bad), /nincs elvethető/)
  }
  await call('changes.discard', w.id, 'link')
  assert.deepEqual(trashed, [path.join(w.path, 'link')])
  assert.equal(readFileSync(path.join(box, 'titok.txt'), 'utf8'), 'titok')
  await assert.rejects(call('changes.commit', w.id, '  '), /mi változott/)
  await assert.rejects(call('changes.openPr', w.id, 'x'), /Előbb mentsd commitba/)
  await call('changes.commit', w.id, '--amend')
  assert.equal(git('log', '-1', '--format=%s').trim(), '--amend')
  writeFileSync(path.join(w.path, 'src', 'Főoldal.ts'), 'rossz')
  await call('changes.discard', w.id, 'src/Főoldal.ts')
  set = await call<ChangeSet>('changes.get', w.id)
  assert.deepEqual([set.commits, set.uncommitted, set.files.length, set.pushed], [1, 0, 2, false])
  await assert.rejects(call('changes.openPr', root.id, 'x'), /alapágról|Előbb/)
  await call('worktrees.remove', w.id, false)
})

// A stand-in for Claude Code that behaves like it towards the app: it runs the hooks and the status line it was given.
const fakeClaude = `#!/usr/bin/env node
const { execFileSync } = require('node:child_process'); const fs = require('node:fs'); const a = process.argv.slice(2)
const s = JSON.parse(fs.readFileSync(a[a.indexOf('--settings') + 1], 'utf8'))
const hook = (n) => execFileSync('/bin/sh', ['-c', s.hooks[n][0].hooks[0].command])
console.log('ARGS ' + JSON.stringify(a.filter((x) => !x.includes('settings'))))
execFileSync('/bin/sh', ['-c', s.statusLine.command], { input: JSON.stringify({ rate_limits: { five_hour: { used_percentage: 42, resets_at: 1800000000 } } }) })
hook('UserPromptSubmit')
setTimeout(() => hook('Stop'), 400)
process.stdin.once('data', () => process.exit(0))
`
const unix = { skip: process.platform === 'win32' }

test('follows an agent through its hooks, and knows when only the shell is left', unix, async () => {
  mkdirSync(path.join(box, 'bin'))
  writeFileSync(path.join(box, 'bin', 'claude'), fakeClaude, { mode: 0o755 })
  writeFileSync(path.join(box, '.bash_profile'), `export PATH='${path.join(box, 'bin')}':"$PATH"\n`)
  Object.assign(process.env, { HOME: box, SHELL: '/bin/bash' })
  const goal = `- Legyen "nagyobb" a gomb $(touch ${path.join(box, 'feltort')}) \`id\``
  const t = await call<TerminalInfo>('terminals.create', { worktreeId: root.id, kind: 'claude', cols: 400, rows: 24, prompt: goal })
  const activity = (): unknown[] => events.filter((e) => e[0] === 'terminals.activity' && e[1] === t.id).map((e) => e[2])
  await until(() => activity().includes('done'))
  assert.deepEqual(activity(), ['working', 'done'])
  // It asks before a command that cannot be undone, and the owner's own settings have nothing of it.
  const given = JSON.parse(readFileSync(path.join(box, 'workspace-agents', t.id, 'settings.json'), 'utf8')) as { hooks: { PreToolUse: { hooks: { command: string }[] }[] } }
  assert.match(given.hooks.PreToolUse[0]!.hooks[0]!.command, /agent-guard\/guard\.sh/)
  assert.deepEqual([existsSync(path.join(box, 'agent-guard', 'guard.sh')), existsSync(path.join(box, '.claude'))], [true, false])
  // Where it stands counts too, an agent's terminal like any other; shells() leaves these out.
  assert.deepEqual([[...new Set(terminals.folders())], terminals.shells().length], [[repo], 0])
  assert.deepEqual(notes.at(-1), ['Claude Code elkészült', 'bolt'])
  assert.equal(existsSync(path.join(box, 'feltort')), false)
  assert.ok((await call<string>('terminals.history', t.id)).includes(JSON.stringify(` ${goal}`)))
  assert.equal(terminals.claudeUsage()?.windows[0]?.usedPct, 42)
  await call('terminals.seen', t.id)
  assert.equal(activity().at(-1), 'idle')
  const saved = JSON.parse(readFileSync(path.join(box, 'workspace-terminals.json'), 'utf8')) as { terminals: { kind: string; sessionId: string }[] }
  assert.match(saved.terminals[0]!.sessionId, /^[0-9a-f-]{36}$/)
  await call('terminals.write', t.id, 'x\r')
  await until(() => events.some((e) => e[0] === 'terminals.activity' && e[1] === t.id && e[3] === false))
  const [now] = await call<TerminalInfo[]>('terminals.list')
  assert.deepEqual([now!.running, now!.agent], [true, false])
  if (process.platform === 'linux') {
    await call('terminals.write', t.id, 'cd src\r')
    await until(() => terminals.folders().includes(path.join(repo, 'src')))
  }
  await call('terminals.close', t.id)
})

test('a race gives every agent its own worktree and remembers the winner', unix, async () => {
  await assert.rejects(call('races.start', project.id, 'cél', ['claude']), /Kettő és négy/)
  await assert.rejects(call('races.start', project.id, ' ', ['claude', 'claude']), /mit szeretnél/)
  const race = await call<Race>('races.start', project.id, 'Nagyobb kosár gomb!', ['claude', 'claude'])
  assert.equal(new Set(race.entries.map((e) => e.worktreeId)).size, 2)
  assert.match(race.entries[0]!.branch, /^verseny\/1-nagyobb-kosar-gomb-[0-9a-f]{4}$/)
  assert.deepEqual((await call<TerminalInfo[]>('terminals.list')).map((t) => t.worktreeId), race.entries.map((e) => e.worktreeId))
  await assert.rejects(call('races.choose', race.id, root.id), /Hibás/)
  await call('races.choose', race.id, race.entries[1]!.worktreeId)
  assert.equal((await call<Race[]>('races.list', project.id))[0]!.winnerId, race.entries[1]!.worktreeId)
  await call('races.forget', race.id)
  assert.deepEqual(await call('races.list', project.id), [])
})

test('continues the conversations after a restart', unix, async () => {
  const before = await call<TerminalInfo[]>('terminals.list')
  await until(() => before.every((t) => events.some((e) => e[1] === t.id && e[2] === 'done')))
  terminals.dispose()
  const again = installTerminals(main, () => repos)
  try {
    // BLUE's page may open its own terminal before the window asks for the list: the saved ones are still there.
    await again.attach({ title: 'BLUE', file: '/bin/cat', args: [], cwd: box })
    const list = (await call<TerminalInfo[]>('terminals.list')).filter((t) => t.worktreeId !== 'blue')
    assert.deepEqual(list.map((t) => [t.worktreeId, t.kind]), before.map((t) => [t.worktreeId, 'claude']))
    await until(async () => (await call<string>('terminals.history', list[0]!.id)).includes('ARGS ["--resume"'))
  } finally { again.dispose() }
})

test('small pure rules', () => {
  assert.equal(branchName(' feat/Árak és  akciók! '), 'feat/Arak-es-akciok')
  assert.deepEqual(parseWorktrees('worktree /a\0HEAD 12\0branch refs/heads/x/y\0\0worktree /b\0HEAD 34\0detached\0locked ok\0\0worktree /c\0prunable gone\0\0'),
    [{ path: '/a', branch: 'x/y', head: '12', locked: false }, { path: '/b', branch: null, head: '34', locked: true }])
  assert.deepEqual(Object.keys(terminalEnv({ PATH: '/bin', CLAUDECODE: '1', CLAUDE_CODE_X: '1', ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: 'x', CLAUDE_CONFIG_DIR: '/c' })).sort(),
    ['CLAUDE_CONFIG_DIR', 'COLORTERM', 'PATH', 'TERM', 'TERM_PROGRAM'])
  assert.deepEqual(command('claude', ['claude', '--resume', 'x'], { SHELL: '/bin/zsh' }, 'linux'), { file: '/bin/zsh', args: ['-l', '-i', '-c', `claude --resume x; printf '\\033]7770;exit\\007'; exec "$SHELL" -l`] })
  assert.equal(appendHistory('a\nbbbb', 'cccc', 9), 'bbbbcccc')
  assert.equal(titleOf('markdown', 'x\n## Heti terv\n'), 'Heti terv')
})

test('reads the newest Codex limits and treats a past reset as unused', () => {
  const at = Date.parse('2026-12-11T11:36:58Z')
  const line = (pct: number): string => JSON.stringify({ timestamp: '2026-12-11T11:36:58Z', type: 'event_msg', payload: { type: 'token_count', rate_limits: {
    primary: { used_percent: pct, window_minutes: 10080, resets_at: at / 1000 + 100 }, secondary: null, plan_type: 'prolite' } } })
  const fresh = parseCodexUsage(`${line(1)}\n${line(100)}\nnem json "rate_limits":{`, at)!
  assert.deepEqual([fresh.state, fresh.plan, fresh.windows[0]!.label, fresh.windows[0]!.usedPct], ['limited', 'prolite', '7 nap', 100])
  assert.deepEqual(parseCodexUsage(line(100), at + 200_000)!.windows[0], { label: '7 nap', usedPct: 0, resetsAt: null })
  assert.equal(parseCodexUsage('{}'), null)
})

test('a line that is not sent yet counts as a draft; what the terminal answers by itself does not', () => {
  for (const data of ['a', 'git status', '\x1b[200~beillesztett\x1b[201~', '\x7f', 'x\ry']) assert.equal(typedDraft(data), true, JSON.stringify(data))
  for (const data of ['\r', 'ls\r', '\x03', '\x04']) assert.equal(typedDraft(data), false, JSON.stringify(data))
  for (const data of ['', '\x1b', '\x1b[I', '\x1b[O', '\x1b[A', '\x1bOB', '\x1b[12;40R', '\x1b[?1;2c', '\x1b]11;rgb:0a0a/0a0a/0a0a\x07']) assert.equal(typedDraft(data), null, JSON.stringify(data))
})
