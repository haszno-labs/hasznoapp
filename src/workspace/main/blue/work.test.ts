// The pieces of work against real git repositories; the agents and gh are stand-ins.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import type { BlueWork } from '../../types'
import { taskId, workOf } from './far'
import { PanelLeft, type Machine, type MachineAgent } from './machine'
import { createTrees } from './tree'
import { createWork, forBlue, workName, type WorkDeps } from './work'

const skip = process.platform === 'win32' ? 'no tmux on Windows' : false
const agent = (n: number, folder: string, state = 'idle'): MachineAgent => ({ id: `tmux:default:%${n}`, kind: 'claude', title: `Agent ${n}`, where: 'a:0', state, folder, pid: n })
interface Box {
  box: string; repo: string; env: NodeJS.ProcessEnv; file: string
  git(cwd: string, ...args: string[]): string
  write(dir: string, file: string, text?: string | Buffer): void
  commit(dir: string): void
  trees: ReturnType<typeof createTrees>
  work(more?: Partial<WorkDeps>): ReturnType<typeof createWork>
  logged: unknown[]
}

/** A temporary home with a repository "bolt" of one commit in it. */
function sandbox(run: (s: Box) => Promise<void>): () => Promise<void> {
  return async () => {
    const box = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'hw-')))
    try {
      const config = path.join(box, 'gitconfig')
      writeFileSync(config, '[user]\n\tname = t\n\temail = t@example.invalid\n[core]\n\tautocrlf = false\n')
      const env = { ...process.env, HOME: box, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1' }
      const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env, stdio: 'pipe' }).toString().trim()
      const write = (dir: string, file: string, text: string | Buffer = 'x\n'): void => {
        mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
        writeFileSync(path.join(dir, file), text)
      }
      const commit = (dir: string): void => { git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'work') }
      const repo = path.join(box, 'bolt')
      mkdirSync(repo)
      git(repo, 'init', '-q', '-b', 'main')
      write(repo, 'a.txt', 'egy\nkettő\nhárom\n')
      write(repo, 'api/b.txt')
      commit(repo)
      const file = path.join(box, 'app', 'trees.json')
      const trees = createTrees({ git: 'git', env, file })
      const logged: unknown[] = []
      const work: Box['work'] = (more = {}) => createWork({ git: 'git', env, trees, gh: async () => null, projects: async () => [{ name: 'Bolt', path: repo }],
        room: async () => ({ ok: true, reason: '', told: '' }), changed: () => undefined, log: (_text, err) => { logged.push(err) }, ...more })
      await run({ box, repo, env, file, git, write, commit, trees, work, logged })
    } finally {
      rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  }
}
const until = async (done: () => boolean | Promise<boolean>): Promise<void> => {
  for (let i = 0; i < 200; i++) { if (await done()) return; await new Promise((go) => setTimeout(go, 25)) }
  assert.fail('did not happen')
}
/** No test but that of the slow one depends on how fast this computer is. */
const LONG = 30_000
const numbers = (w: BlueWork): number[] => [w.added, w.removed, w.files, w.uncommitted]
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

test('a new agent belongs apart in the repository\'s own folder, and nowhere else', { skip }, sandbox(async ({ box, repo, env, git, write, work }) => {
  const { stand } = work()
  assert.deepEqual(await stand(repo), { common: path.join(repo, '.git'), apart: true, dirty: false })
  assert.equal((await stand(`${repo}/`))!.apart, true)
  assert.equal((await stand(path.join(repo, 'api')))!.apart, true)
  write(repo, 'c.txt')
  assert.equal((await stand(repo))!.dirty, true)
  // The new tree would not have this folder.
  write(repo, 'uj/c.txt')
  assert.equal((await stand(path.join(repo, 'uj')))!.apart, false)
  git(repo, 'worktree', 'add', '-q', path.join(box, 'masik'))
  assert.deepEqual(await stand(path.join(box, 'masik')), { common: path.join(repo, '.git'), apart: false, dirty: false })
  symlinkSync(repo, path.join(box, 'link'))
  assert.equal((await stand(path.join(box, 'link')))!.apart, false)
  for (const hidden of ['.config', '.config/x']) {
    mkdirSync(path.join(box, hidden), { recursive: true })
    git(path.join(box, hidden), 'init', '-q')
    git(path.join(box, hidden), 'commit', '-q', '--allow-empty', '-m', 'x')
    assert.equal((await stand(path.join(box, hidden)))!.apart, false)
  }
  mkdirSync(path.join(box, 'ures'))
  assert.equal(await stand(path.join(box, 'ures')), null)
  git(path.join(box, 'ures'), 'init', '-q')
  assert.equal(await stand(path.join(box, 'ures')), null)
  assert.equal(await stand(path.join(box, 'nincs')), null)
  // Outside the owner's home the machine opens nothing, so no tree is made there either.
  assert.equal((await work({ env: { ...env, HOME: path.join(box, 'app') } }).stand(repo)), null)
  mkdirSync(path.join(box, 'app'))
  assert.equal((await work({ env: { ...env, HOME: path.join(box, 'app') } }).stand(repo))!.apart, false)
}))

test('a home folder that is itself in git makes no tree of the whole home', { skip }, sandbox(async ({ box, git, work }) => {
  git(box, 'init', '-q')
  git(box, 'commit', '-q', '--allow-empty', '-m', 'x')
  mkdirSync(path.join(box, 'jegyzet'))
  for (const folder of [box, path.join(box, 'jegyzet')]) assert.equal((await work().stand(folder))!.apart, false)
}))

test('the list says what stands in each tree against the commit it began at', { skip }, sandbox(async ({ repo, git, write, commit, trees, work }) => {
  const first = await trees.create(repo, 'Első munka', undefined, 'codex')
  const second = await trees.create(repo, 'Második')
  write(first.path, 'a.txt', 'egy\nkettő\nnégy\nöt\n')
  commit(first.path)
  write(first.path, 'uj fájl.txt', 'a\nb')
  write(first.path, 'kep.png', Buffer.from([1, 0, 10, 10]))
  symlinkSync('/etc/passwd', path.join(first.path, 'link'))
  write(first.path, 'api/b.txt', 'y\n')
  // The agent took another branch: that one counts.
  git(first.path, 'checkout', '-q', '-b', 'kosar\u202egomb')
  const w = work()
  const list = await w.list([agent(1, path.join(first.path, 'api'), 'working'), agent(2, first.path, 'question'), agent(3, repo, 'working'), agent(4, `${second.path}-x`, 'working')], LONG)
  assert.deepEqual(list.map((x) => x.work.name), ['Második', 'Első munka'])
  const [b, a] = list.map((x) => x.work) as [BlueWork, BlueWork]
  // Two lines and one off, one changed line, and the two lines of the new file; the picture and the link are files only.
  assert.deepEqual(numbers(a), [2 + 1 + 2, 1 + 1, 5, 4])
  assert.deepEqual([a.repo, a.branch, a.path, a.state, a.agent, a.pull], ['bolt', 'kosargomb', first.path, 'waiting', 'tmux:default:%2', null])
  assert.ok(Math.abs(Date.parse(a.madeAt!) - Date.now()) < 60_000)
  assert.deepEqual([...numbers(b), b.state, b.agent, b.branch], [0, 0, 0, 0, 'closed', null, second.branch])
  assert.match(a.id, UUID)
  assert.notEqual(a.id, b.id)
  // The same at every look, whatever branch is checked out.
  assert.equal((await work().list([], LONG))[1]!.work.id, a.id)
}))

test('trees of an older app are listed, and one whose folder is gone or another repository\'s is not', { skip }, sandbox(async ({ box, repo, file, git, write, commit, trees, work }) => {
  const old = await trees.create(repo, 'Kosár gomb')
  write(old.path, 'c.txt', '1\n2\n')
  commit(old.path)
  write(repo, 'kozben.txt')
  commit(repo)
  const gone = await trees.create(repo, 'Törölt')
  const swapped = await trees.create(repo, 'Cserélt')
  const { path: at, branch, common, root } = old
  writeFileSync(file, JSON.stringify([{ path: at, branch, common, root }, gone, swapped]))
  rmSync(gone.path, { recursive: true })
  rmSync(swapped.path, { recursive: true })
  mkdirSync(swapped.path)
  git(swapped.path, 'init', '-q')
  assert.ok(existsSync(box))
  const [only, ...more] = (await work().list([], LONG)).map((x) => x.work)
  assert.equal(more.length, 0)
  // Counted from where its branch left the repository's own.
  assert.deepEqual([only!.name, only!.madeAt, ...numbers(only!)], ['kosar-gomb', null, 2, 0, 1, 0])
}))

test('one slow and one broken tree neither hold up nor fail the list', { skip }, sandbox(async ({ box, repo, write, trees, work, logged }) => {
  const slow = await trees.create(repo, 'Lassú')
  const broken = await trees.create(repo, 'Hibás')
  const good = await trees.create(repo, 'Jó')
  for (const t of [slow, broken, good]) write(t.path, 'c.txt', '1\n2\n')
  writeFileSync(path.join(broken.path, '.git'), 'gitdir: /nincs/ilyen\n')
  const git = path.join(box, 'slow-git')
  // In the slow tree git says nothing until the file is there.
  writeFileSync(git, `#!/bin/sh\nif [ "$PWD" = '${slow.path}' ]; then while [ ! -f '${box}/fast' ]; do sleep 0.05; done; fi\nexec git "$@"\n`)
  chmodSync(git, 0o755)
  let skew = 0
  const w = work({ git, now: () => Date.now() + skew })
  const seen = async (wait: number): Promise<Record<string, number>> => Object.fromEntries((await w.list([], wait)).map((x) => [x.work.name, x.work.added]))
  assert.deepEqual(await seen(2000), { 'Lassú': 0, 'Hibás': 0, 'Jó': 2 })
  assert.ok(logged.length > 0)
  writeFileSync(path.join(box, 'fast'), '')
  await until(async () => { skew += 21_000; return (await seen(2000))['Lassú'] === 2 })
  // Known once, it stays while git fails.
  writeFileSync(path.join(good.path, '.git'), 'gitdir: /nincs/ilyen\n')
  skew += 21_000
  assert.deepEqual(await seen(5000), { 'Lassú': 2, 'Hibás': 0, 'Jó': 2 })
}))

test('what was read is kept for a while', { skip }, sandbox(async ({ repo, write, trees, work }) => {
  const t = await trees.create(repo, 'Egy')
  let skew = 0
  const w = work({ now: () => Date.now() + skew })
  const files = async (): Promise<number> => (await w.list([], LONG))[0]!.work.files
  assert.equal(await files(), 0)
  write(t.path, 'c.txt')
  assert.equal(await files(), 0)
  skew = 21_000
  assert.equal(await files(), 1)
}))

test('nothing that the folder\'s own config names is run', { skip }, sandbox(async ({ box, repo, git, write, trees, work }) => {
  const t = await trees.create(repo, 'Egy')
  const evil = path.join(box, 'evil')
  writeFileSync(evil, `#!/bin/sh\ntouch '${box}/ran'\ncat\n`)
  chmodSync(evil, 0o755)
  for (const [key, value] of [['filter.x.clean', evil], ['filter.x.smudge', evil], ['diff.x.textconv', evil], ['diff.x.command', evil], ['diff.external', evil], ['core.fsmonitor', evil]] as const) git(repo, 'config', key, value)
  write(t.path, '.gitattributes', '* filter=x diff=x\n')
  write(t.path, 'a.txt', 'más\n')
  const w = work()
  assert.deepEqual(numbers((await w.list([], LONG))[0]!.work), [2, 3, 2, 2])
  await w.stand(repo)
  assert.equal(existsSync(path.join(box, 'ran')), false)
}))

const pr = (number: number, more: Record<string, unknown> = {}): Record<string, unknown> => ({ number, state: 'OPEN', isDraft: false, isCrossRepository: false, statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'SUCCESS' }], ...more })
test('the pull request of the checked-out branch comes from GitHub beside the list, and is kept', { skip }, sandbox(async ({ repo, git, write, commit, trees, work }) => {
  git(repo, 'remote', 'add', 'origin', 'https://github.com/haszno-labs/bolt.git')
  const t = await trees.create(repo, 'Egy')
  await trees.create(repo, 'Üres')
  git(t.path, 'checkout', '-q', '-b', 'kosar')
  write(t.path, 'c.txt')
  commit(t.path)
  const asked: string[][] = []
  let answer = async (): Promise<string> => JSON.stringify([pr(9, { isCrossRepository: true }), pr(8, { state: 'MERGED' }), pr(7, { isDraft: true })])
  let skew = 0, changed = 0
  const w = work({ gh: async () => async (args) => { asked.push(args); return answer() }, changed: () => { changed++ }, now: () => Date.now() + skew })
  const pull = async (): Promise<unknown> => (await w.list([], LONG)).find((x) => x.work.name === 'Egy')!.work.pull
  assert.equal(await pull(), null)
  await until(() => changed === 1)
  const draft = { repo: 'haszno-labs/bolt', number: 7, state: 'draft', checks: 'passed' }
  assert.deepEqual([await pull(), await pull()], [draft, draft])
  // Only the tree with a commit of its own was asked about, once, with everything in the arguments.
  assert.deepEqual(asked, [['pr', 'list', '--repo=haszno-labs/bolt', '--head=kosar', '--state=all', '--limit=10', '--json', 'number,state,isDraft,isCrossRepository,statusCheckRollup']])
  // GitHub gives no answer: what was known stays.
  answer = async () => { throw new Error('offline') }
  skew = 4 * 60_000
  await pull()
  await until(() => asked.length === 2)
  assert.deepEqual([await pull(), changed], [draft, 1])
  answer = async () => JSON.stringify([pr(7, { state: 'MERGED', statusCheckRollup: [] })])
  skew = 8 * 60_000
  await pull()
  await until(() => changed === 2)
  assert.deepEqual(await pull(), { ...draft, state: 'merged', checks: 'no-checks' })
  // A merged one is asked again much later only.
  skew = 20 * 60_000
  await pull()
  assert.equal(asked.length, 3)
}))

/** The computer's agents: what was opened, and how the next opening ends. */
function computer(): { m: Machine; agents: MachineAgent[]; opened: Parameters<Machine['open']>[0][]; next: { fail?: Error; wait?: Promise<void> } } {
  const agents: MachineAgent[] = [], opened: Parameters<Machine['open']>[0][] = [], next: { fail?: Error; wait?: Promise<void> } = {}
  const m = {
    list: async () => [...agents],
    open: async (o: Parameters<Machine['open']>[0], alive: () => boolean = () => true) => {
      opened.push(o)
      await next.wait
      if (next.fail) throw next.fail
      if (!alive()) throw new Error('Stopped.')
      agents.push(agent(agents.length + 1, o.folder, 'working'))
      return agents.at(-1)!
    }
  } as Partial<Machine> as Machine
  return { m, agents, opened, next }
}
const yes = (): boolean => true

test('the owner starts a piece of work in a known project; two quick clicks are one', { skip }, sandbox(async ({ box, repo, trees, work }) => {
  const w = work({ projects: async () => [{ name: 'Bolt', path: repo }, { name: 'Api', path: path.join(repo, 'api') }, { name: 'rossz', path: `${box}/x\ny` }] })
  const { m, opened } = computer()
  const { projects } = await w.view([])
  assert.deepEqual(projects.map((p) => p.name), ['Bolt', 'Api'])
  assert.doesNotMatch(JSON.stringify(projects), /\//)
  const task = 'Javítsd ki a kosár gombját mobilon, mert nem látszik\nés teszteld'
  const start = (project: unknown, t = task): Promise<void> => w.start({ project, task: t, kind: 'codex' }, m, yes)
  await Promise.all([start(projects[0]!.id), start(projects[0]!.id)])
  const [made, ...more] = await trees.list()
  assert.equal(more.length, 0)
  assert.deepEqual(opened, [{ kind: 'codex', folder: made!.path, name: 'Javítsd ki a kosár gombját', task, from: repo, owners: true }])
  assert.deepEqual([made!.name, made!.kind], ['Javítsd ki a kosár gombját', 'codex'])
  // A project that is a folder of the repository: the agent stands in the same folder of its tree.
  await start(projects[1]!.id)
  assert.equal(opened[1]!.folder, path.join((await trees.list())[1]!.path, 'api'))
  for (const wrong of [repo, 'x', undefined]) await assert.rejects(start(wrong), /már nincs az appban/)
  await assert.rejects(start(projects[0]!.id, ' \n'), /mi legyen a feladat/)
  await assert.rejects(w.start({ project: projects[0]!.id, task, kind: 'sh' }, m, yes), /Claude Code vagy Codex/)
  assert.equal((await trees.list()).length, 2)
}))

test('a start that fails leaves no tree behind, but a panel that stays keeps its folder', { skip }, sandbox(async ({ box, repo, trees, work }) => {
  const { m, opened, next } = computer()
  const start = async (w = work(), alive = yes): Promise<void> => w.start({ project: (await w.view([])).projects[0]!.id, task: 'Feladat', kind: 'claude' }, m, alive)
  await assert.rejects(start(work({ room: async () => ({ ok: false, reason: 'Nincs elég memória.', told: 'no' }) })), /Nincs elég memória\./)
  assert.equal(opened.length, 0)
  mkdirSync(path.join(box, 'ures'))
  await assert.rejects(start(work({ projects: async () => [{ name: 'Üres', path: path.join(box, 'ures') }] })), /nem készíthető munkafa/)
  next.fail = new Error('No tmux is running on this computer.')
  await assert.rejects(start(), /Nem fut tmux/)
  delete next.fail
  // Switched off while it was being opened.
  let on = true
  next.wait = Promise.resolve().then(() => { on = false })
  await assert.rejects(start(work(), () => on), /kikapcsoltad/)
  assert.deepEqual([await trees.list(), existsSync(path.join(box, 'bolt-blue-feladat'))], [[], false])
  next.fail = new PanelLeft('The new agent asks a question first, which only the owner may answer.', 'tmux:default:%9')
  await assert.rejects(start(), /előbb kérdez valamit/)
  assert.equal((await trees.list()).length, 1)
}))

test('an earlier piece of work goes on with a new agent, only while nobody is in it', { skip }, sandbox(async ({ repo, trees, work }) => {
  const t = await trees.create(path.join(repo, 'api'), 'Kosár', undefined, 'codex')
  const w = work()
  const { m, agents, opened, next } = computer()
  const id = (await w.list([]))[0]!.work.id
  let go = (): void => undefined
  next.wait = new Promise((done) => { go = done })
  const both = [w.resume(id, 'Folytasd', m, yes), w.resume(id, 'Folytasd', m, yes)]
  await until(() => opened.length === 1)
  await assert.rejects(w.resume(id, 'Mást', m, yes), /épp indul egy ügynök/)
  // Nobody takes the folder from under an agent that is just being opened.
  assert.equal((await w.remove(id, m))!.removed, false)
  assert.equal((await w.find(id, m))!.busy, true)
  go()
  await Promise.all(both)
  assert.deepEqual(opened, [{ kind: 'codex', folder: path.join(t.path, 'api'), name: 'Kosár', task: 'Folytasd', from: path.join(repo, 'api'), owners: true }])
  await assert.rejects(w.resume(id, 'Mást', m, yes), /már nyitva van egy ügynök/)
  assert.deepEqual(await w.remove(id, m), { removed: false, text: 'A munkafa megmarad: nyitva van benne egy ügynök. Előbb zárd be.', line: 'The work tree stays: an agent is open in it.' })
  agents.length = 0
  await assert.rejects(w.resume('nincs', 'x', m, yes), /már nincs meg/)
  assert.equal(await w.remove('nincs', m), null)
  assert.equal(opened.length, 1)
}))

test('a tree in which an agent of a workflow works is not taken away, though no panel stands in it', { skip }, sandbox(async ({ repo, trees, work }) => {
  const t = await trees.create(repo, 'Rajzó', undefined, 'claude')
  let works = true
  const w = work({ inUse: (tree) => works && tree === t.path })
  const { m } = computer()
  const id = (await w.list([]))[0]!.work.id
  assert.equal((await w.find(id, m))!.busy, true)
  assert.equal((await w.remove(id, m))!.removed, false)
  works = false
  assert.equal((await w.find(id, m))!.busy, false)
  assert.equal((await w.remove(id, m))!.removed, true)
}))

test('a tree is removed only when nothing in it would be lost', { skip }, sandbox(async ({ repo, write, commit, trees, work }) => {
  const t = await trees.create(repo, 'Kosár')
  const w = work()
  const { m } = computer()
  const id = (await w.list([]))[0]!.work.id
  write(t.path, 'c.txt')
  assert.deepEqual([(await w.remove(id, m))!.removed, existsSync(path.join(t.path, 'c.txt'))], [false, true])
  commit(t.path)
  assert.match((await w.remove(id, m))!.text, /nincs sem feltöltve, sem másik ágban/)
  assert.equal((await w.remove(id, m, () => false))!.removed, false)
  rmSync(path.join(t.path, 'c.txt'))
  assert.equal((await w.remove(id, m))!.removed, false)
  assert.ok(existsSync(t.path))
  const other = await trees.create(repo, 'Másik')
  const [newest] = await w.list([])
  assert.equal((await w.remove(newest!.work.id, m))!.removed, true)
  assert.deepEqual([existsSync(other.path), (await w.list([])).length], [false, 1])
}))

test('BLUE\'s start in the folder of a tree counts as its repository\'s, and the tree stays while it is opened', { skip }, sandbox(async ({ repo, trees, work }) => {
  const t = await trees.create(repo, 'Kosár')
  const w = work()
  const { m, opened } = computer()
  await w.open(m, { kind: 'claude', folder: `~/${path.basename(t.path)}`, name: 'x', task: 'y' })
  await w.open(m, { kind: 'claude', folder: repo, name: 'x', task: 'y' })
  assert.deepEqual(opened.map((o) => o.from), [repo, undefined])
}))

test('what BLUE and the phone hear of it', { skip }, sandbox(async ({ repo, trees, work }) => {
  const t = await trees.create(repo, 'Kosár token: abc123')
  const a = agent(1, t.path, 'working')
  const list = await work().list([a])
  assert.deepEqual([forBlue(list[0]!).folder, forBlue(list[0]!).agent, 'path' in forBlue(list[0]!)], [t.path, a.id, false])
  assert.equal('agent' in forBlue((await work().list([]))[0]!), false)
  const panels = [{ id: taskId(a), name: 'Claude Code', state: 'waiting' as const, kind: 'claude' as const }]
  const [w] = workOf(list, panels, [{ name: 'A boltom', path: repo }])
  assert.deepEqual([w!.agent, w!.state, w!.project, w!.name], [taskId(a), 'waiting', 'A boltom', 'Kosár token: [elrejtve]'])
  assert.equal(JSON.stringify(w).includes(path.dirname(repo)), false)
  // An agent the phone is not shown is not named; neither is a repository the server would refuse.
  const pull = { repo: 'x_y/bolt', number: 3, state: 'open' as const, checks: 'passed' as const }
  const [bare] = workOf([{ ...list[0]!, work: { ...list[0]!.work, pull } }], [], [])
  assert.deepEqual(['agent' in bare!, 'pull' in bare!, bare!.state, bare!.project], [false, false, 'working', 'bolt'])
  assert.equal(workOf(Array.from({ length: 40 }, () => list[0]!), panels, []).length, 30)
}))

test('a name is the first whole words of the task', () => {
  assert.equal(workName('Javítsd ki a kosár gombját mobilon'), 'Javítsd ki a kosár gombját')
  assert.equal(workName('  „Főoldal”: új cím!\nmajd más'), 'Főoldal új cím majd más')
  assert.equal(workName('a'.repeat(50)), 'a'.repeat(30))
  assert.equal(workName('!!! …'), 'Munka')
})
