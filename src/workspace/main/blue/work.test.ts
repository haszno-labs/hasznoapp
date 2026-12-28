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
        room: async () => ({ ok: true, reason: '', told: '' }), terminals: () => [], changed: () => undefined, log: (_text, err) => { logged.push(err) }, ...more })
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

test('where a new tree would not be like the folder, no agent is put apart, and the reason is known', { skip }, sandbox(async ({ box, repo, file, git, write, commit, work }) => {
  const w = work({ projects: async () => [{ name: 'Bolt', path: repo }, { name: 'Új', path: path.join(repo, 'uj') }, { name: 'Lib', path: path.join(repo, 'vendor', 'lib') }] })
  const never = async (folder = repo): Promise<unknown> => { const s = await w.stand(folder); return [s!.apart, s!.never] }
  const { m, opened } = computer()
  /** The owner's own start says why not, and makes nothing. */
  const refused = async (n: number, why: RegExp): Promise<void> => {
    await assert.rejects(w.start({ project: (await w.view([])).projects[n]!.id, task: 'Feladat', kind: 'claude' }, m, yes), why)
    assert.deepEqual([opened.length, existsSync(file)], [0, false])
  }
  write(repo, 'uj/c.txt')
  assert.deepEqual(await never(path.join(repo, 'uj')), [false, 'untracked'])
  await refused(1, /nincs benne az utolsó commitjában/)
  // A filter in the owner's own settings alone says nothing of this repository, and neither do attributes that name none.
  git(box, 'config', '--global', 'filter.lfs.clean', 'git-lfs clean -- %f')
  write(repo, '.gitattributes', '* text=auto\n*.txt -filter\n*.psd filter=lfs\n')
  commit(repo)
  assert.deepEqual(await never(), [true, undefined])
  write(repo, 'api/.gitattributes', '*.key filter=crypt\n')
  write(repo, 'api/s.key')
  commit(repo)
  assert.deepEqual(await never(), [false, 'filter'])
  await refused(0, /szűrő kezel/)
  git(repo, 'rm', '-q', 'api/s.key')
  git(repo, 'commit', '-q', '-m', 'x')
  assert.deepEqual(await never(), [true, undefined])
  const lib = path.join(box, 'lib')
  mkdirSync(lib)
  git(lib, 'init', '-q')
  git(lib, 'commit', '-q', '--allow-empty', '-m', 'x')
  git(repo, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', lib, 'vendor/lib')
  commit(repo)
  assert.deepEqual(await never(), [false, 'submodules'])
  await refused(0, /almodulok/)
  assert.deepEqual(await never(path.join(repo, 'vendor', 'lib')), [false, 'submodule'])
  await refused(2, /másik repó almodulja/)
  // Also from a linked work tree of it.
  git(repo, 'worktree', 'add', '-q', path.join(box, 'masik'))
  assert.deepEqual(await never(path.join(box, 'masik')), [false, 'submodules'])
}))

test('why git did not say how a folder stands is written down, and nothing is made of it; a folder outside git is no news', { skip }, sandbox(async ({ box, repo, file, git, work, logged }) => {
  mkdirSync(path.join(box, 'sima'))
  for (const folder of ['sima', 'nincs']) assert.equal(await work().stand(path.join(box, folder)), null)
  assert.equal(logged.length, 0)
  git(repo, 'config', 'hook.x.command', 'true')
  const w = work()
  assert.deepEqual(await w.stand(repo), { common: '', apart: false, never: 'unknown', dirty: false })
  assert.match(String(logged[0]), /unsafe git config/)
  await assert.rejects(w.start({ project: (await w.view([])).projects[0]!.id, task: 'Feladat', kind: 'claude' }, computer().m, yes), /Most nem látszik/)
  assert.equal(existsSync(file), false)
  // Without git nothing is known to be a repository.
  assert.equal(await work({ git: path.join(box, 'nincs-git') }).stand(repo), null)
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

test('what came from main later is not the work of the agent, and work merged into main still is', { skip }, sandbox(async ({ box, repo, git, write, commit, trees, work }) => {
  const origin = path.join(box, 'origin'), other = path.join(box, 'other')
  git(box, 'clone', '-q', '--bare', repo, origin)
  git(repo, 'remote', 'add', 'origin', origin)
  git(repo, 'fetch', '-q', 'origin')
  git(box, 'clone', '-q', origin, other)
  const main = (file: string): void => { write(other, file, 'x\n'.repeat(500)); commit(other); git(other, 'push', '-q', 'origin', 'main'); git(repo, 'fetch', '-q', 'origin') }
  const look = async (): Promise<number[][]> => (await work().list([], LONG)).map((w) => numbers(w.work))
  const t = await trees.create(repo, 'Munka')
  write(t.path, 'mine.txt', 'a\nb\n')
  commit(t.path)
  main('one.txt')
  assert.deepEqual(await look(), [[2, 0, 1, 0]])
  git(t.path, 'merge', '-q', '--no-edit', 'origin/main')
  assert.deepEqual(await look(), [[2, 0, 1, 0]])
  main('two.txt')
  assert.deepEqual(await look(), [[2, 0, 1, 0]])
  // Brought in without a commit of its own: nothing was done in this one.
  const idle = await trees.create(repo, 'Semmi')
  main('three.txt')
  git(idle.path, 'merge', '-q', '--ff-only', 'origin/main')
  assert.deepEqual(await look(), [[0, 0, 0, 0], [2, 0, 1, 0]])
  // The work is merged into main.
  git(other, 'fetch', '-q', repo, t.branch)
  git(other, 'merge', '-q', '--no-ff', '--no-edit', 'FETCH_HEAD')
  main('four.txt')
  assert.deepEqual((await look())[1], [2, 0, 1, 0])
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
  const seen = async (wait: number): Promise<Record<string, number>> => Object.fromEntries((await w.list([agent(1, good.path)], wait)).map((x) => [x.work.name, x.work.added]))
  assert.deepEqual(await seen(2000), { 'Lassú': 0, 'Hibás': 0, 'Jó': 2 })
  // Where git has not answered the zeros are no facts.
  assert.deepEqual((await w.list([], 1)).map((x) => [x.work.name, x.work.looked]), [['Jó', true], ['Hibás', false], ['Lassú', false]])
  assert.ok(logged.length > 0)
  writeFileSync(path.join(box, 'fast'), '')
  await until(async () => { skew += 21_000; return (await seen(2000))['Lassú'] === 2 })
  // Known once, it stays while git fails.
  writeFileSync(path.join(good.path, '.git'), 'gitdir: /nincs/ilyen\n')
  skew += 21_000
  const failures = logged.length
  assert.deepEqual(await seen(5000), { 'Lassú': 2, 'Hibás': 0, 'Jó': 2 })
  assert.ok(logged.length >= failures + 2)
}))

test('what was read is kept for a while; a closed tree is looked at once more after its agent has gone, then hardly ever', { skip }, sandbox(async ({ repo, write, trees, work }) => {
  const t = await trees.create(repo, 'Egy')
  let skew = 0, n = 0
  const w = work({ now: () => Date.now() + skew })
  const files = async (...agents: MachineAgent[]): Promise<number> => (await w.list(agents, LONG))[0]!.work.files
  /** One more file in the tree. */
  const more = (): void => write(t.path, `${++n}.txt`)
  const there = agent(1, t.path, 'working')
  assert.equal(await files(there), 0)
  more()
  assert.equal(await files(there), 0)
  skew += 21_000
  assert.equal(await files(there), 1)
  // It left something behind in its last second.
  more()
  assert.equal(await files(), 2)
  more()
  skew += 5 * 60_000
  assert.equal(await files(), 2)
  skew += 6 * 60_000
  assert.equal(await files(), 3)
  // A new agent in it counts at once.
  more()
  skew += 21_000
  assert.equal(await files(there), 4)
}))

test('what an agent did in a closed tree between two looks is seen, and so is an old look when the owner opens the screen', { skip }, sandbox(async ({ repo, write, trees, work }) => {
  const t = await trees.create(repo, 'Egy')
  let skew = 0
  const w = work({ now: () => Date.now() + skew })
  const { m, agents } = computer()
  const view = async (): Promise<number> => (await w.view(agents)).works[0]!.files
  assert.equal(await view(), 0)
  // It came and went while nobody looked.
  await w.open(m, { kind: 'claude', folder: t.path, name: 'Egy', task: 'x' })
  write(t.path, '1.txt')
  agents.length = 0
  skew += 5000
  assert.equal(await view(), 1)
  // One of the owner's own, which the app knows nothing of. While the screen stays open a closed tree is left alone…
  write(t.path, '2.txt')
  for (let n = 0; n < 24; n++) {
    skew += 5000
    assert.equal(await view(), 1)
  }
  // …and looked at when it is opened again.
  skew += 20_000
  assert.equal(await view(), 2)
  write(t.path, '3.txt')
  skew += 20_000
  assert.equal(await view(), 2)
}))

test('the number at work asks git nothing', { skip }, sandbox(async ({ box, repo, trees, work }) => {
  const [a, b] = [await trees.create(repo, 'Egy'), await trees.create(repo, 'Kettő')]
  const git = path.join(box, 'counted-git')
  writeFileSync(git, `#!/bin/sh\necho x >> '${box}/asked'\nexec git "$@"\n`)
  chmodSync(git, 0o755)
  const w = work({ git })
  assert.equal(await w.working([agent(1, path.join(a.path, 'api'), 'working'), agent(2, a.path, 'working'), agent(3, b.path, 'idle'), agent(4, repo, 'working')]), 1)
  assert.equal(await w.working([agent(1, a.path, 'working'), agent(2, a.path, 'question')]), 0)
  assert.equal(existsSync(path.join(box, 'asked')), false)
}))

test('who does not wait gets what is known at once and hears when there is more; without a look git is not asked', { skip }, sandbox(async ({ box, repo, write, trees, work }) => {
  const t = await trees.create(repo, 'Egy')
  write(t.path, 'c.txt')
  const git = path.join(box, 'slow-git')
  writeFileSync(git, `#!/bin/sh\necho x >> '${box}/asked'\nwhile [ ! -f '${box}/fast' ]; do sleep 0.05; done\nexec git "$@"\n`)
  chmodSync(git, 0o755)
  let changed = 0
  const w = work({ git, changed: () => { changed++ } })
  const files = async (look: boolean): Promise<unknown[]> => (await w.list([], 0, look)).map((x) => [x.work.looked, x.work.files])
  assert.deepEqual(await files(false), [[false, 0]])
  assert.equal(existsSync(path.join(box, 'asked')), false)
  assert.deepEqual([await files(true), changed], [[[false, 0]], 0])
  writeFileSync(path.join(box, 'fast'), '')
  await until(() => changed > 0)
  assert.deepEqual(await files(false), [[true, 1]])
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

test('a check GitHub never started does not make a piece of work red', { skip }, sandbox(async ({ repo, git, write, commit, trees, work }) => {
  git(repo, 'remote', 'add', 'origin', 'https://github.com/pelda/munka.git')
  const t = await trees.create(repo, 'Egy')
  write(t.path, 'c.txt')
  commit(t.path)
  const never = { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl: 'https://github.com/pelda/munka/actions/runs/1/job/2' }
  let changed = 0
  const w = work({ gh: async () => async (args) => JSON.stringify(args[0] === 'api' ? { jobs: [{ id: 2, status: 'completed', conclusion: 'failure', steps: [], runner_id: 0, runner_name: '' }] } : [pr(7, { statusCheckRollup: [never] })]), changed: () => { changed++ } })
  await w.list([], LONG)
  await until(() => changed === 1)
  assert.equal((await w.list([], LONG))[0]!.work.pull!.checks, 'no-checks')
}))

/** The computer's agents: what was opened, and how the next opening ends. */
function computer(): { m: Machine; agents: MachineAgent[]; opened: Parameters<Machine['open']>[0][]; next: { fail?: Error; wait?: Promise<void>; folders?: () => string[] } } {
  const agents: MachineAgent[] = [], opened: Parameters<Machine['open']>[0][] = [], next: { fail?: Error; wait?: Promise<void>; folders?: () => string[] } = {}
  const m = {
    list: async () => [...agents],
    folders: async () => next.folders ? next.folders() : [],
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
  assert.deepEqual([made!.name, made!.kind, made!.owners], ['Javítsd ki a kosár gombját', 'codex', true])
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

test('a removal needs to know that nobody works there: neither an agent, nor a panel of tmux, nor a terminal of the app', { skip }, sandbox(async ({ repo, trees, work, logged }) => {
  const t = await trees.create(repo, 'Kosár')
  let own: string[] = []
  const w = work({ terminals: () => own })
  const { m, agents, next } = computer()
  const id = (await w.list([]))[0]!.work.id
  /** The owner's removal, and the one after its agent has gone. */
  const both = async (): Promise<string[]> => [(await w.remove(id, m))!.text, (await w.clear(t.path, m)).text]
  const stays = async (why: RegExp): Promise<void> => { for (const text of await both()) assert.match(text, why) }
  agents.push(agent(1, t.path))
  await stays(/nyitva van benne egy ügynök/)
  agents.length = 0
  next.folders = () => { throw new Error('tmux timed out') }
  await stays(/nem látszik biztosan/)
  assert.match(String(logged.at(-1)), /timed out/)
  next.folders = () => [repo, path.join(t.path, 'api')]
  await stays(/nyitva van benne egy terminál/)
  next.folders = () => [`${t.path}-x`]
  own = [t.path]
  await stays(/nyitva van benne egy terminál/)
  assert.ok(existsSync(t.path))
  own = []
  assert.equal((await w.clear(t.path, m)).removed, true)
  assert.equal(existsSync(t.path), false)
}))

test('what the owner started BLUE does not remove, and what git ignores goes only with the owner\'s yes to just that', { skip }, sandbox(async ({ repo, write, commit, trees, work }) => {
  write(repo, '.gitignore', 'out/\n')
  commit(repo)
  const w = work()
  const { m, agents } = computer()
  await w.start({ project: (await w.view([])).projects[0]!.id, task: 'Film', kind: 'claude' }, m, yes)
  agents.length = 0
  const [x] = await w.list([], LONG)
  const { id } = x!.work
  assert.deepEqual([(await w.find(id, m))!.owners, forBlue(x!).startedBy], [true, 'owner'])
  const refused = await w.remove(id, m, yes, { blue: true })
  assert.deepEqual([refused!.removed, refused!.line], [false, 'The work tree stays: BLUE did not start it, so only the owner removes it.'])
  write(x!.work.path, 'out/film.mp4')
  const kept = (await w.remove(id, m))!
  assert.deepEqual([kept.removed, typeof kept.lost], [false, 'string'])
  assert.match(kept.text, /csak itt vannak meg.*: out\/\.$/)
  assert.deepEqual(kept.names, ['out/ (1 fájl)'])
  assert.equal((await w.remove(id, m, yes, { lost: kept.lost! }))!.removed, true)
  assert.equal((await trees.list()).length, 0)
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

test('no path and no address of a piece of work goes to the phone', () => {
  const work = { id: 'x', name: 'Kosár', repo: 'bolt', branch: 'blue/kosar-a1b2c3', path: '/home/teszt/bolt-blue-kosar', madeAt: null, state: 'closed' as const, agent: null, looked: true, added: 0, removed: 0, files: 0, uncommitted: 0, pull: null }
  const sent = (more: Partial<typeof work>, project = 'A boltom'): string[] => {
    const [w] = workOf([{ work: { ...work, ...more }, agent: null, tree: { root: '/home/teszt/bolt' } }], [], [{ name: project, path: '/home/teszt/bolt' }])
    return [w!.name, w!.project, w!.branch]
  }
  assert.deepEqual(sent({}), ['Kosár', 'A boltom', 'blue/kosar-a1b2c3'])
  // The app's own branch is made of the name; the owner's own branches keep their slashes.
  assert.deepEqual(sent({ name: 'Levél: anna@pelda.hu', branch: 'blue/level-anna-pelda-hu-a1b2c3' }), ['Munka', 'A boltom', 'blue/…'])
  assert.deepEqual(sent({ name: '/home/teszt/titok', branch: 'feature/kosar/gomb' }), ['Munka', 'A boltom', 'feature/kosar/gomb'])
  assert.deepEqual(sent({ branch: 'anna@pelda.hu/javitas' }, 'anna@pelda.hu'), ['Kosár', 'bolt', '…/javitas'])
  assert.deepEqual(sent({ repo: 'teszt@gep' }, '~/ugyfelek/bolt'), ['Kosár', 'Projekt', 'blue/kosar-a1b2c3'])
})

test('a name is the first whole words of the task', () => {
  assert.equal(workName('Írj neki: anna@pelda.hu, a /home/teszt/titok/a.txt alapján'), 'Írj neki a alapján')
  assert.equal(workName('Javítsd ki a kosár gombját mobilon'), 'Javítsd ki a kosár gombját')
  assert.equal(workName('  „Főoldal”: új cím!\nmajd más'), 'Főoldal új cím majd más')
  assert.equal(workName('a'.repeat(50)), 'a'.repeat(30))
  assert.equal(workName('!!! …'), 'Munka')
})
