// Two agents on one task. tmux and the agents are stand-ins, git is the real one, in the test's own folder.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BlueRaceSide, BlueRaceView, BlueWorkView } from '../../types'
import type { ChatItem } from './chat'
import { createCheck } from './check'
import { projectId } from './far'
import type { Machine, MachineAgent } from './machine'
import { MACHINE_TOOLS } from './logic'
import { createRaces, isTest, testOf, TWICE, type RaceDeps } from './race'
import { rig, skip } from './rig.test'
import { createTrees } from './tree'
import { createWork } from './work'

const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'init.defaultBranch=main', '-c', 'protocol.file.allow=always', ...args], { cwd, stdio: 'pipe' }).toString().trim()
const pause = (): Promise<void> => new Promise((done) => { setTimeout(done, 20) })
type Opened = Parameters<Machine['open']>[0]

function repo(box: string, name = 'bolt'): string {
  const folder = path.join(box, name)
  mkdirSync(folder)
  git(folder, 'init', '-q')
  writeFileSync(path.join(folder, 'a.txt'), 'egy\n')
  git(folder, 'add', 'a.txt')
  git(folder, 'commit', '-q', '-m', 'first')
  return folder
}

async function stage(t: TestContext, run: (s: ReturnType<typeof setUp>) => Promise<void>): Promise<void> {
  const s = setUp()
  t.after(() => rmSync(s.box, { recursive: true, force: true }))
  try { await run(s) } finally { s.races.dispose() }
}
function setUp() {
  const box = realpathSync(mkdtempSync(path.join(tmpdir(), 'race-')))
  const folder = repo(box)
  const env = { ...process.env, HOME: box, GIT_CONFIG_NOSYSTEM: '1' }
  const k = { at: Date.parse('2026-01-02T10:00:00Z'), codex: true, projects: [{ name: 'Bolt', path: folder }], agents: [] as MachineAgent[], opened: [] as Opened[], count: 0, fails: [] as number[], full: null as number | null, asked: [] as [string, number][], blind: false,
    chat: {} as Record<string, ChatItem[]>, logs: {} as Record<string, string>, over: [] as { name: string; offered: number }[], alive: true }
  const machine = {
    list: async (missed?: Set<string>) => { if (k.blind) { missed?.add('default'); return [] } return k.agents.map((a) => ({ ...a })) },
    folders: async () => k.agents.map((a) => a.folder!),
    read: async () => '',
    open: async (o: Opened) => {
      // The two start side by side: the number is that of the tree, not of who came first.
      const n = (await trees.list()).findIndex((x) => x.path === o.folder) + 1
      k.opened[n - 1] = o
      k.count++
      if (k.fails.includes(n)) throw new Error('no panel')
      const a: MachineAgent = { id: `tmux:default:%${n}`, kind: o.kind, title: o.name, where: '', state: 'working', folder: o.folder, pid: n }
      k.agents.push(a)
      return a
    }
  } as unknown as Machine
  const trees = createTrees({ git: 'git', env, file: path.join(box, 'app', 'trees.json') })
  const works = createWork({ git: 'git', env, trees, gh: async () => null, projects: async () => k.projects, room: async () => ({ ok: true, reason: '', told: '' }), terminals: () => [], changed: () => undefined, log: () => undefined, now: () => k.at })
  const deps: RaceDeps = {
    git: 'git', env, file: path.join(box, 'app', 'races.json'), dir: path.join(box, 'app', 'races'), trees, works, now: () => k.at,
    projects: async () => k.projects, hasCodex: async () => k.codex,
    room: async (program, pending) => { k.asked.push([program, pending]); return pending === k.full ? { ok: false, reason: 'Kevés a szabad memória.', told: '' } : { ok: true, reason: '', told: '' } },
    check: createCheck({ git: 'git', env, gh: null }),
    chat: async (a) => ({ items: k.chat[a.id] ?? [] }), files: async (a) => k.logs[a.id] ? [{ file: k.logs[a.id]! }] : [],
    terminals: () => [], machine: async () => machine, over: (r) => { k.over.push(r) }, log: () => undefined
  }
  const s = {
    box, folder, k, machine, deps, races: createRaces(deps),
    trees: () => trees.list(),
    async begin(task = 'Javítsd ki a kosarat'): Promise<void> {
      const card = await s.races.plan({ project: projectId(folder), task })
      await s.races.start(card.id, machine, () => k.alive)
      for (let i = 0; i < 100 && k.count < 2; i++) await pause()
      await pause()
    },
    /** Does its work in its tree, and comes to rest or not. */
    works(n: number, file: string, text: string, commit = true): void {
      const at = k.opened[n - 1]!.folder
      writeFileSync(path.join(at, file), text)
      if (commit) { git(at, 'add', '-A'); git(at, 'commit', '-q', '-m', 'work') }
    },
    state(n: number, state: string): void { k.agents.find((a) => a.pid === n)!.state = state },
    close(n: number): void { k.agents = k.agents.filter((a) => a.pid !== n) },
    /** Two looks with a rest between them. */
    async look(): Promise<[BlueRaceSide, BlueRaceSide]> {
      await s.races.view(machine)
      k.at += 5000
      return (await s.races.view(machine)).races[0]!.sides
    },
    id: async (): Promise<string> => (await s.races.view(machine)).races[0]!.id
  }
  return s
}
const tool = (input: string, state: 'done' | 'failed' | 'working', more: object = {}): ChatItem => ({ id: input, kind: 'tool', tool: 'Bash', title: input, state, input, ...more })

test('one card, then two agents in two trees from the same commit, and neither is told of the other', { skip }, (t) => stage(t, async (s) => {
  const card = await s.races.plan({ project: projectId(s.folder), task: 'Javítsd ki a kosarat' })
  assert.ok(card.text.startsWith(TWICE))
  assert.deepEqual([card.kinds, s.k.opened.length, (await s.trees()).length], [['claude', 'codex'], 0, 0])
  await Promise.all([s.races.start(card.id, s.machine, () => true), assert.rejects(s.races.start(card.id, s.machine, () => true), /nem érvényes/)])
  while (s.k.count < 2) await pause()
  const [one, two] = s.k.opened as [Opened, Opened], made = await s.trees()
  assert.deepEqual([one.kind, two.kind, one.task === two.task, one.name === two.name], ['claude', 'codex', true, true])
  assert.notEqual(one.folder, two.folder)
  assert.deepEqual(made.map((x) => x.base), Array(2).fill(git(s.folder, 'rev-parse', 'HEAD')))
  assert.deepEqual(made.map((x) => x.owners), [true, true])
  assert.ok(one.task.startsWith('Javítsd ki a kosarat\n'))
  for (const o of [one, two]) assert.doesNotMatch(`${o.task} ${o.name}`, /verseny|másik|két ügynök|codex|claude/i)
}))

test('the result: files, lines, git check, test, time and tokens of each; a side without a test is not called worse', { skip }, (t) => stage(t, async (s) => {
  await s.begin()
  const logs = [path.join(s.box, 'one.jsonl'), path.join(s.box, 'two.jsonl')]
  const answer = JSON.stringify({ type: 'assistant', message: { id: 'm1', usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 30, cache_creation_input_tokens: 5 } } })
  writeFileSync(logs[0]!, `${answer}\n${answer}\n`)
  const sum = (input: number): string => `${JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: input, cached_input_tokens: 40, output_tokens: 7 } } } })}\n`
  writeFileSync(logs[1]!, sum(50))
  appendFileSync(logs[1]!, sum(100))
  s.k.logs = { 'tmux:default:%1': logs[0]!, 'tmux:default:%2': logs[1]! }
  s.k.chat = { 'tmux:default:%1': [tool('pnpm test', 'done')] }
  s.works(1, 'b.txt', 'x\ny\n')
  s.works(2, 'c.txt', 'x\n', false)
  s.k.at += 60_000
  s.state(1, 'idle')
  s.state(2, 'idle')
  const [a, b] = await s.look()
  assert.deepEqual([a.state, a.files, a.added, a.removed, a.ms, a.offered], ['done', 1, 2, 0, 60_000, true])
  assert.deepEqual([a.check!.ok, a.test, a.tokens], [true, { ok: true, command: 'pnpm test' }, { input: 10, output: 20, cache: 35 }])
  assert.deepEqual([b.state, b.files, b.added, b.test, b.tokens, b.offered], ['done', 1, 1, null, { input: 60, output: 7, cache: 40 }, true])
  assert.match(b.check!.text, /1 módosítás nincs commitolva/)
  assert.deepEqual(s.k.over, [{ name: 'Javítsd ki a kosarat', offered: 2 }])
}))

test('BLUE recommends with a reason, and only the owner chooses; the other stays until the owner deletes it', { skip }, (t) => stage(t, async (s) => {
  await s.begin()
  s.works(1, 'b.txt', 'x\n')
  s.works(2, 'c.txt', 'x\n')
  const id = await s.id()
  await assert.rejects(s.races.recommend(id, 'a', 'Jobb', s.machine), /still at work/)
  await assert.rejects(s.races.choose(id, 'a', s.machine), /nem választható/)
  s.state(1, 'idle')
  s.state(2, 'idle')
  await s.look()
  await assert.rejects(s.races.recommend(id, 'a', '', s.machine))
  await s.races.recommend(id, 'b', 'Kevesebb fájlhoz nyúlt.', s.machine)
  const seen = (await s.races.view(s.machine)).races[0]!
  assert.deepEqual([seen.advice, seen.winner], [{ side: 'b', reason: 'Kevesebb fájlhoz nyúlt.' }, null])
  await assert.rejects(s.races.remove(id, 'b', s.machine, () => true), /Előbb válaszd ki/)

  await s.races.choose(id, 'a', s.machine)
  const [one, two] = await s.trees(), head = git(s.folder, 'rev-parse', 'HEAD')
  assert.deepEqual([existsSync(one!.path), existsSync(two!.path)], [true, true])
  await assert.rejects(s.races.remove(id, 'a', s.machine, () => true), /Ezt választottad/)
  assert.match((await s.races.remove(id, 'b', s.machine, () => true)).text, /nyitva van benne egy ügynök/)
  s.close(2)
  writeFileSync(path.join(two!.path, 'jegyzet.txt'), 'x\n')
  const first = await s.races.remove(id, 'b', s.machine, () => true)
  assert.equal(first.removed, false)
  assert.match(first.names!.join('\n'), /1 saját committal\njegyzet\.txt/)
  // What came since the owner looked is no part of that yes.
  writeFileSync(path.join(two!.path, 'uj.txt'), 'x\n')
  const second = await s.races.remove(id, 'b', s.machine, () => true, first.seen)
  assert.deepEqual([second.removed, existsSync(two!.path)], [false, true])
  assert.equal((await s.races.remove(id, 'b', s.machine, () => false, second.seen)).removed, false)
  // Nor is what is written during the last look at who is still there.
  let looks = 0
  const slow = { ...s.machine, folders: async () => { if (++looks === 2) writeFileSync(path.join(two!.path, 'uj.txt'), 'más\n'); return s.machine.folders() } }
  const third = await s.races.remove(id, 'b', slow, () => true, second.seen)
  assert.deepEqual([third.removed, looks, readFileSync(path.join(two!.path, 'uj.txt'), 'utf8')], [false, 2, 'más\n'])
  assert.match(third.text, /közben megváltozott/)
  // More than can be shown is not deleted at all.
  for (let i = 0; i < 200; i++) writeFileSync(path.join(two!.path, `sok${i}.txt`), '')
  const many = await s.races.remove(id, 'b', s.machine, () => true)
  assert.deepEqual([many.removed, many.seen], [false, undefined])
  assert.match(many.text, /202 fájl és mappa/)
  for (let i = 0; i < 200; i++) rmSync(path.join(two!.path, `sok${i}.txt`))
  writeFileSync(path.join(two!.path, 'uj.txt'), 'x\n')
  const again = await s.races.remove(id, 'b', s.machine, () => true)
  assert.equal((await s.races.remove(id, 'b', s.machine, () => true, again.seen)).removed, true)
  assert.deepEqual([existsSync(two!.path), git(s.folder, 'branch', '--list', two!.branch), git(s.folder, 'branch', '--list', one!.branch).includes(one!.branch)], [false, '', true])
  // Nothing was merged.
  assert.equal(git(s.folder, 'rev-parse', 'HEAD'), head)
}))

/** The owner chose the first; the other one's agent is gone, and its tree is what is left. */
async function lost(s: ReturnType<typeof setUp>): Promise<{ id: string; tree: string; branch: string }> {
  await s.begin()
  s.works(1, 'b.txt', 'x\n')
  mkdirSync(path.join(s.k.opened[1]!.folder, 'web'))
  s.works(2, 'web/c.txt', 'x\n')
  s.state(1, 'idle')
  s.state(2, 'idle')
  await s.look()
  const id = await s.id(), two = (await s.trees())[1]!
  await s.races.choose(id, 'a', s.machine)
  s.close(2)
  return { id, tree: two.path, branch: two.branch }
}
const inner = (at: string): void => {
  git(at, 'init', '-q')
  writeFileSync(path.join(at, 'sajat.txt'), 'x\n')
  git(at, 'add', 'sajat.txt')
  git(at, 'commit', '-q', '-m', 'own')
}
for (const [what, hide, says] of [
  ['an edit hidden from git', (s, tree) => { git(tree, 'update-index', '--assume-unchanged', 'a.txt'); writeFileSync(path.join(tree, 'a.txt'), 'rejtett\n') }, /elrejtett fájl/],
  ['a repository begun in a tracked folder', (_s, tree) => inner(path.join(tree, 'web')), /másik git-munkafa vagy repó van benne: web/],
  ['a submodule with work of its own', (s, tree) => {
    git(tree, 'submodule', 'add', '-q', s.folder, 'al')
    git(tree, 'commit', '-q', '-m', 'sub')
    git(path.join(tree, 'al'), 'commit', '-q', '--allow-empty', '-m', 'own')
    writeFileSync(path.join(tree, 'al', 'uj.txt'), 'x\n')
  }, /másik git-munkafa vagy repó van benne: al/],
  ['a submodule whose folder is gone', (s, tree) => {
    git(tree, 'submodule', 'add', '-q', s.folder, 'al')
    git(tree, 'commit', '-q', '-m', 'sub')
    git(path.join(tree, 'al'), 'commit', '-q', '--allow-empty', '-m', 'own')
    git(tree, 'submodule', 'deinit', '-q', '-f', 'al')
  }, /másik git-munkafa vagy repó van benne: al/],
  ['an unfinished merge', (_s, tree) => writeFileSync(path.join(git(tree, 'rev-parse', '--absolute-git-dir'), 'MERGE_HEAD'), `${git(tree, 'rev-parse', 'HEAD')}\n`), /befejezetlen/]
] as [string, (s: ReturnType<typeof setUp>, tree: string) => void, RegExp][]) test(`the losing side stays with ${what} in it, and no yes covers that`, { skip }, (t) => stage(t, async (s) => {
  const { id, tree, branch } = await lost(s)
  hide(s, tree)
  const first = await s.races.remove(id, 'b', s.machine, () => true)
  assert.deepEqual([first.removed, first.seen], [false, undefined])
  assert.match(first.text, says)
  assert.deepEqual([existsSync(tree), git(s.folder, 'branch', '--list', branch) !== ''], [true, true])
}))

test('what is hidden while the tree is looked through is seen before it goes', { skip }, (t) => stage(t, async (s) => {
  const { id, tree } = await lost(s)
  const { seen } = await s.races.remove(id, 'b', s.machine, () => true)
  // Of the two looks at who works there the second one comes after the print.
  const { folders } = s.machine
  let n = 0
  s.machine.folders = async () => { if (++n === 2) inner(path.join(tree, 'web')); return folders() }
  const second = await s.races.remove(id, 'b', s.machine, () => true, seen)
  assert.equal(second.removed, false)
  assert.match(second.text, /másik git-munkafa vagy repó van benne: web/)
  assert.equal(existsSync(path.join(tree, 'web', '.git')), true)
}))

test('a damaged list is put aside, never written over, and what of it can be read stays', { skip }, (t) => stage(t, async (s) => {
  await s.begin()
  const { file } = s.deps, aside = (): string[] => readdirSync(path.dirname(file)).filter((f) => f.includes('.damaged-')).sort()
  s.races.dispose()
  const good = JSON.parse(readFileSync(file, 'utf8')) as unknown[]
  s.races = createRaces(s.deps)
  assert.deepEqual([aside(), (await s.races.view(s.machine)).races.length], [[], 1])
  s.races.dispose()
  const half = JSON.stringify([...good, { id: 'x' }])
  writeFileSync(file, half)
  s.races = createRaces(s.deps)
  assert.equal((await s.races.view(s.machine)).races.length, 1)
  assert.deepEqual(aside().map((f) => readFileSync(path.join(path.dirname(file), f), 'utf8')), [half])
  s.races.dispose()
  s.k.at += 1
  writeFileSync(file, '[{"id":')
  s.races = createRaces(s.deps)
  s.k.count = 0
  await s.begin('Másik feladat')
  assert.equal((await s.races.view(s.machine)).races.length, 1)
  assert.deepEqual(aside().map((f) => readFileSync(path.join(path.dirname(file), f), 'utf8')), [half, '[{"id":'])
  // It cannot be put aside: it stays as it is, and nothing starts that could not be written down.
  s.races.dispose()
  s.k.at += 1
  writeFileSync(file, '[{"x":')
  mkdirSync(path.join(`${file}.damaged-${s.k.at}`, 'van'), { recursive: true })
  s.races = createRaces(s.deps)
  s.k.count = 0
  await assert.rejects(s.begin('Harmadik feladat'), /nem sikerült félretenni/)
  assert.equal(readFileSync(file, 'utf8'), '[{"x":')
}))

test('one fails or gets stuck: the other is still offered; both fail: nothing to choose, and both can go', { skip }, (t) => stage(t, async (s) => {
  s.k.fails = [1]
  await s.begin()
  s.works(2, 'c.txt', 'x\n')
  s.state(2, 'idle')
  const [a, b] = await s.look()
  assert.deepEqual([a.state, a.text, a.offered, b.offered], ['failed', 'Az ügynök nem indult el.', false, true])

  s.k.fails = [3, 4]
  s.k.at += 1
  const card = await s.races.plan({ project: projectId(s.folder), task: 'Másik feladat' })
  await s.races.start(card.id, s.machine, () => true)
  while (s.k.count < 4) await pause()
  await pause()
  const both = (await s.races.view(s.machine)).races[0]!
  assert.deepEqual(both.sides.map((x) => [x.state, x.offered, x.ms]), [['failed', false, null], ['failed', false, null]])
  const { seen } = await s.races.remove(both.id, 'a', s.machine, () => true)
  assert.equal((await s.races.remove(both.id, 'a', s.machine, () => true, seen)).removed, true)
}))

test('one that stands still for long is shown as stuck, and the other can be chosen', { skip }, (t) => stage(t, async (s) => {
  await s.begin()
  s.works(2, 'c.txt', 'x\n')
  s.state(2, 'idle')
  await s.look()
  for (let i = 0; i < 24; i++) { s.k.at += 30_000; await s.races.view(s.machine) }
  const [a, b] = await s.look()
  assert.deepEqual([a.state, a.offered, b.offered], ['stuck', false, true])
  await s.races.choose(await s.id(), 'b', s.machine)
}))

test('no room for the second: nothing is made and nothing starts', { skip }, (t) => stage(t, async (s) => {
  s.k.full = 1
  await assert.rejects(s.races.plan({ project: projectId(s.folder), task: 'x' }), /nincs hely két ügynöknek.*Kevés a szabad memória/)
  s.k.full = null
  const card = await s.races.plan({ project: projectId(s.folder), task: 'x' })
  assert.deepEqual(s.k.asked.slice(-2), [['claude', 0], ['codex', 1]])
  // It filled up while the card was open.
  s.k.full = 1
  await assert.rejects(s.races.start(card.id, s.machine, () => true), /nincs hely/)
  assert.deepEqual([(await s.trees()).length, s.k.opened.length], [0, 0])
}))

test('a list that cannot be written: nothing starts, and no tree or race is left behind', { skip }, (t) => stage(t, async (s) => {
  const card = await s.races.plan({ project: projectId(s.folder), task: 'Javítsd ki a kosarat' })
  mkdirSync(path.join(s.deps.file, 'x'), { recursive: true })
  await assert.rejects(s.races.start(card.id, s.machine, () => true), /egyik ügynök sem indult el/)
  await pause()
  assert.deepEqual([s.k.count, (await s.trees()).length, (await s.races.view(s.machine)).races.length], [0, 0, 0])
}))

test('without Codex two Claudes start; outside git and with submodules it is refused with the reason', { skip }, (t) => stage(t, async (s) => {
  s.k.codex = false
  const card = await s.races.plan({ project: projectId(s.folder), task: 'x' })
  assert.deepEqual(card.kinds, ['claude', 'claude'])
  assert.match(card.text, /nincs Codex, ezért két Claude/)
  const plain = path.join(s.box, 'sima'), deep = repo(s.box, 'mely')
  mkdirSync(plain)
  git(deep, 'submodule', 'add', '-q', s.folder, 'al')
  git(deep, 'commit', '-q', '-m', 'sub')
  s.k.projects.push({ name: 'Sima', path: plain }, { name: 'Mély', path: deep })
  await assert.rejects(s.races.plan({ project: projectId(plain), task: 'x' }), /nincs gitben/)
  await assert.rejects(s.races.plan({ project: projectId(deep), task: 'x' }), /submodule/)
  await assert.rejects(s.races.plan({ project: 'nincs', task: 'x' }), /nincs az appban/)
  await assert.rejects(s.races.plan({ project: projectId(s.folder), task: ' ' }), /Írd le/)
}))

test('the app starts again in the middle: both are found by their trees, and an end nobody saw has no made-up time', { skip }, (t) => stage(t, async (s) => {
  await s.begin()
  s.works(1, 'b.txt', 'x\n')
  s.works(2, 'c.txt', 'x\n')
  await s.races.view(s.machine)
  s.races.dispose()
  s.k.at += 3_600_000
  s.close(1)
  s.races = createRaces(s.deps)
  // A tmux that does not answer says nothing about who has gone.
  s.k.blind = true
  assert.deepEqual((await s.look()).map((x) => x.state), ['working', 'working'])
  s.k.blind = false
  const [a, b] = await s.look()
  assert.deepEqual([a.state, a.ms, a.offered, b.state], ['failed', null, true, 'working'])
  assert.match(a.text, /bezárult, mielőtt végzett/)
  s.state(2, 'idle')
  assert.equal((await s.look())[1].state, 'done')
  await s.races.choose(await s.id(), 'b', s.machine)
}))

test('a test counts only by an exit code that is its own', () => {
  for (const yes of ['pnpm test', 'cd web && npm run test', 'CI=1 npx vitest run', 'node --test dist/a.test.js 2>&1', 'python -m pytest -q', 'cargo test']) assert.equal(isTest(yes), true, yes)
  for (const no of ['pnpm test | tail -5', 'pnpm test || true', 'pnpm test; echo ok', 'echo pnpm test', 'pnpm lint && pnpm test', 'pnpm test &', 'jest --version', 'git commit -m "test"']) assert.equal(isTest(no), false, no)
  assert.equal(testOf([tool('ls', 'done'), tool('pnpm test', 'working')]), null)
  assert.deepEqual(testOf([tool('pnpm test', 'done'), tool('pnpm test', 'failed')]), { ok: false, command: 'pnpm test' })
  assert.deepEqual(testOf([tool('pnpm test', 'done'), { id: 'e', kind: 'tool', tool: 'Edit', title: 'a.ts', state: 'done', added: 1, removed: 0 }]), { ok: true, command: 'pnpm test', stale: true })
})

test('through the app: the owner starts it, BLUE has no tool to start, choose or delete, and the switch closes it', { skip }, (t) => rig(t, true, async (r) => {
  const folder = repo(realpathSync(r.box))
  r.knobs.projects.push({ name: 'Bolt', path: folder })
  const project = (await r.call<BlueWorkView>('blue.workView')).projects.find((p) => p.name === 'Bolt')!.id
  const card = await r.call<{ id: string; kinds: string[] }>('blue.racePlan', { project, task: 'Kosár' })
  assert.deepEqual(card.kinds, ['claude', 'claude'])
  assert.equal(r.did('open').length, 0)
  await r.call('blue.raceStart', card.id)
  while (r.did('open').length < 2) await pause()
  const { races } = await r.call<BlueRaceView>('blue.raceView')
  assert.equal(races.length, 1)
  const told = (await r.tool('list_races')).content[0] as { text: string }
  assert.equal((JSON.parse(told.text) as { id: string }[])[0]!.id, races[0]!.id)
  assert.equal((await r.tool('recommend_race', { race: races[0]!.id, side: 'c', reason: 'x' })).isError, true)
  assert.deepEqual(MACHINE_TOOLS.map((x) => x.name).filter((n) => n.includes('race')), ['list_races', 'recommend_race'])
  await r.call('blue.machine', false)
  for (const [channel, ...args] of [['blue.raceView'], ['blue.racePlan', { project, task: 'x' }], ['blue.raceStart', card.id], ['blue.raceChoose', races[0]!.id, 'a'], ['blue.raceRemove', races[0]!.id, 'a'], ['blue.raceForget', races[0]!.id]] as [string, ...unknown[]][]) await assert.rejects(r.call(channel, ...args), /kapcsol/, channel)
}))
