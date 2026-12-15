import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { after, test } from 'node:test'
import type { Artifact, DirEntry, FileContent, Project, TerminalInfo, WorkspaceMainContext, Worktree } from '../types'
import { installArtifacts, titleOf } from './artifacts'
import { branchName, installRepos, parseWorktrees } from './repos'
import { appendHistory, command, installTerminals, terminalEnv } from './terminals'
import { parseCodexUsage } from './usage'

const box = realpathSync(mkdtempSync(path.join(tmpdir(), 'haszno-ws-')))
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
let picked: string | null = repo
const main: WorkspaceMainContext = {
  userDataDir: box,
  handle: (c, fn) => void handlers.set(c, fn), on: (c, fn) => void handlers.set(c, fn),
  send: (...a) => void events.push(a), pickFolder: async () => picked, openPath: async () => undefined, log: () => undefined
}
const call = async <T>(channel: string, ...args: unknown[]): Promise<T> => await handlers.get(channel)!(...args) as T
const terminals = installTerminals(main, () => repos)
const repos = installRepos(main, { hasRunningTerminal: (id) => terminals.hasRunning(id) })
installArtifacts(main, repos)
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
  assert.equal(w.path, path.join(box, 'bolt-worktrees', 'Uj-hero-szoveg'))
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

test('small pure rules', () => {
  assert.equal(branchName(' feat/Árak és  akciók! '), 'feat/Arak-es-akciok')
  assert.deepEqual(parseWorktrees('worktree /a\0HEAD 12\0branch refs/heads/x/y\0\0worktree /b\0HEAD 34\0detached\0locked ok\0\0worktree /c\0prunable gone\0\0'),
    [{ path: '/a', branch: 'x/y', head: '12', locked: false }, { path: '/b', branch: null, head: '34', locked: true }])
  assert.deepEqual(Object.keys(terminalEnv({ PATH: '/bin', CLAUDECODE: '1', CLAUDE_CODE_X: '1', ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: 'x', CLAUDE_CONFIG_DIR: '/c' })).sort(),
    ['CLAUDE_CONFIG_DIR', 'COLORTERM', 'PATH', 'TERM', 'TERM_PROGRAM'])
  assert.deepEqual(command('claude', { SHELL: '/bin/zsh' }, 'linux'), { file: '/bin/zsh', args: ['-l', '-i', '-c', 'claude; exec "$SHELL" -l'] })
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
