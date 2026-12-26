import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAllRepos, type AllReposDeps } from './all-repos'
import { RepoError, type Pull, type RepoStand, type RepoTree } from './repo'
import type { Work } from './work'

const stand = (over: Partial<RepoStand> = {}): RepoStand => ({ repo: null, branch: 'main', head: 'abc1234', ahead: 0, behind: 0, uncommitted: 0, unfinished: null, main: 'main', top: '/p/x', common: '/p/x/.git',
  commits: [{ id: 'abc1234', at: '2026-12-25T10:00:00+01:00', subject: 'Kosár' }], ...over })
const pull = (over: Partial<Pull> = {}): Pull => ({ number: 7, title: 'Kosár gomb', branch: 'kosar', base: 'main', state: 'OPEN', draft: false, mergeable: 'MERGEABLE', checks: 'passed', failed: 0, review: '', author: 'pelda', from: 'pelda/bolt', updated: '2026-12-25T10:00:00Z', head: 'a'.repeat(40), ...over })
const tree = (common: string, n: number): Work => ({ agent: null, tree: { path: `/p/fa-${n}`, root: '/p/bolt', common, branch: `blue/fa-${n}` }, work: { id: `w${n}`, name: 'Fa', repo: 'bolt', branch: `blue/fa-${n}`, path: `/p/fa-${n}`, madeAt: null, state: 'closed', agent: null, looked: n !== 2, added: 1, removed: 0, files: 1, uncommitted: n,
  pull: n === 1 ? { repo: 'pelda/bolt', number: 7, state: 'open', checks: 'passed' } : null } }) as unknown as Work

/** Projects by name in /p, what git says of each folder, and what GitHub says of each repository. */
function setUp(stands: Record<string, RepoStand | (() => Promise<RepoStand>)>, pulls: Record<string, Pull[]> = {}, more: Partial<AllReposDeps> = {}) {
  const k = { now: 0, watched: false, changes: 0, trees: {} as Record<string, RepoTree[]>, listed: [] as string[], counted: [] as (readonly string[])[], git: [] as string[], github: [] as [string, number][], names: Object.keys(stands), running: 0, most: 0 }
  const repos = createAllRepos({
    repo: async () => ({
      async stand(folder) {
        k.git.push(folder)
        k.most = Math.max(k.most, ++k.running)
        try {
          await new Promise((done) => setImmediate(done))
          const s = stands[folder.slice(3)]!
          return typeof s === 'function' ? await s() : s
        } finally { k.running-- }
      },
      async open(repo, most) {
        k.github.push([repo, most])
        const list = pulls[repo]
        if (!list) throw new RepoError('GitHub gave no answer.')
        return list.slice(0, most)
      },
      async trees(folder) {
        k.listed.push(folder)
        if (folder === '/p/rossz') throw new RepoError('no')
        return k.trees[folder] ?? []
      },
      async uncommitted(folders) { k.counted.push(folders); return folders.map((_, i) => i || null) }
    }),
    projects: async () => k.names.map((name) => ({ name, path: `/p/${name}` })), works: async () => [], watched: () => k.watched, changed: () => { k.changes++ }, now: () => k.now, log: () => undefined, ...more
  })
  return Object.assign(k, { repos })
}
type Row = Record<string, unknown> & { pulls?: Record<string, unknown>[] | string; workTrees?: unknown[] }
const rows = async (k: ReturnType<typeof setUp>, wanted?: string): Promise<Row[]> => (await k.repos.list(wanted)).projects as Row[]
const settle = async (): Promise<void> => { for (let i = 0; i < 40; i++) await new Promise((done) => setImmediate(done)) }

test('all projects in one answer: git, the work trees and the pull requests, and one that fails hides no other', async () => {
  const k = setUp({
    bolt: stand({ repo: 'pelda/bolt', branch: 'kosar', ahead: null, behind: null, uncommitted: 3, unfinished: 'merge', common: '/p/bolt/.git' }),
    sima: async () => { throw new RepoError('That folder is not a readable git work tree.') },
    titkos: async () => { throw new Error('/home/teszt/titkos') },
    zart: stand({ repo: 'pelda/zart', common: '/p/zart/.git' })
  }, { 'pelda/bolt': [pull(), pull({ number: 8, draft: true, mergeable: 'CONFLICTING', checks: 'failed', failed: 2, review: 'CHANGES_REQUESTED', from: 'masvalaki/bolt' }), pull({ number: 9, mergeable: 'UNKNOWN', from: '' })] },
  { works: async () => [tree('/p/bolt/.git', 1), tree('/p/bolt/.git', 2), tree('/p/mas/.git', 3)] })
  const [bolt, sima, titkos, zart] = await rows(k)
  const { pulls, workTrees, ...facts } = bolt!
  assert.deepEqual(facts, { name: 'bolt', folder: '/p/bolt', repo: 'pelda/bolt', branch: 'kosar', defaultBranch: 'main', onDefaultBranch: false, uncommitted: 3, ahead: null, behind: null, unfinished: 'merge', lastCommit: { id: 'abc1234', at: '2026-12-25T10:00:00+01:00', subject: 'Kosár' } })
  // A tree git has not answered for has no number.
  assert.deepEqual(workTrees, [{ id: 'w1', branch: 'blue/fa-1', state: 'closed', uncommitted: 1, pull: '#7 open' }, { id: 'w2', branch: 'blue/fa-2', state: 'closed', uncommitted: null }])
  assert.deepEqual((pulls as Record<string, unknown>[]).map((p) => [p.number, p.draft, p.checks, p.failed, p.conflict, p.review, p.fork]),
    [[7, undefined, 'passed', undefined, false, undefined, undefined], [8, true, 'failed', 2, true, 'CHANGES_REQUESTED', 'masvalaki/bolt'], [9, undefined, 'passed', undefined, null, undefined, 'unknown']])
  assert.deepEqual(sima, { name: 'sima', folder: '/p/sima', unknown: 'That folder is not a readable git work tree.' })
  assert.deepEqual(titkos, { name: 'titkos', folder: '/p/titkos', unknown: 'It could not be read.' })
  assert.deepEqual([zart!.pulls, zart!.onDefaultBranch, zart!.workTrees], ['GitHub gave no answer.', true, undefined])
})

const other = (n: number, over: Partial<RepoTree> = {}): RepoTree => ({ path: `/p/bolt/.worktrees/${n}`, branch: `agent/${n}`, locked: false, prunable: false, ...over })
test('the work trees other tools made are told too, without the projects\' own folders and the app\'s, asked once for a repository', async () => {
  const at = stand({ top: '/p/bolt', common: '/p/bolt/.git' })
  const k = setUp({ bolt: at, masik: { ...at, top: '/p/masik' }, rossz: stand({ top: '/p/rossz', common: '/p/rossz/.git' }) }, {}, { works: async () => [tree('/p/bolt/.git', 1)] })
  k.trees['/p/masik'] = k.trees['/p/bolt'] = [other(1), other(2, { branch: null, locked: true }), other(3, { prunable: true }), other(0, { path: '/p/fa-1' }), other(0, { path: '/p/bolt' }), other(0, { path: '/p/masik' })]
  const [bolt, masik, rossz] = await rows(k)
  assert.deepEqual(bolt!.otherWorkTrees, [{ folder: '/p/bolt/.worktrees/1', branch: 'agent/1' }, { folder: '/p/bolt/.worktrees/2', branch: null, detached: true, locked: true }, { folder: '/p/bolt/.worktrees/3', branch: 'agent/3', prunable: true }])
  assert.deepEqual([masik!.otherWorkTrees, rossz!.otherWorkTrees, k.listed.length, k.counted], [undefined, 'git did not list them.', 2, []])
  // One project alone: more of them, and what is in no commit there; a folder that is gone is not looked at.
  k.trees['/p/bolt'] = [other(100, { prunable: true }), ...Array.from({ length: 40 }, (_, i) => other(i))]
  const [one] = await rows(k, 'bolt')
  assert.deepEqual([(one!.otherWorkTrees as unknown[]).slice(0, 3), (one!.otherWorkTrees as unknown[]).length, one!.moreOtherWorkTrees, k.counted.map((c) => c.length)],
    [[{ folder: '/p/bolt/.worktrees/100', branch: 'agent/100', prunable: true }, { folder: '/p/bolt/.worktrees/0', branch: 'agent/0', uncommitted: null }, { folder: '/p/bolt/.worktrees/1', branch: 'agent/1', uncommitted: 1 }], 30, 11, [29]])
  // Nothing of them is for the phone.
  k.repos.forPhone()
  await settle()
  assert.doesNotMatch(JSON.stringify(k.repos.forPhone()), /worktrees|agent/)
})

test('two folders of one repository are one question to GitHub, and their trees are told once', async () => {
  const at = stand({ repo: 'pelda/bolt', common: '/p/bolt/.git' })
  const k = setUp({ bolt: at, masik: { ...at, repo: 'Pelda/Bolt', branch: null } }, { 'Pelda/Bolt': [pull()] }, { works: async () => [tree('/p/bolt/.git', 1)] })
  const [bolt, masik] = await rows(k)
  assert.equal(k.github.length, 1)
  assert.equal(bolt!.pulls!.length, 1)
  assert.deepEqual([masik!.pulls, masik!.workTrees, masik!.branch], ['As at the project bolt.', undefined, null])
})

test('many projects: a few at a time, not more repositories and rows than fit, and the rest is said', async () => {
  const names = Array.from({ length: 60 }, (_, i) => `p${i}`), many = Array.from({ length: 40 }, (_, i) => pull({ number: i + 1 }))
  const k = setUp(Object.fromEntries(names.map((n) => [n, stand({ repo: `pelda/${n}`, common: `/p/${n}/.git` })])), Object.fromEntries(names.map((n) => [`pelda/${n}`, many])))
  const all = await rows(k)
  assert.deepEqual([all.length, k.git.length, k.github.length, k.most], [50, 50, 20, 4])
  assert.deepEqual([all[19]!.pulls!.length, all[19]!.morePulls], [8, true])
  assert.match(all[20]!.pulls as string, /name the project/)
  // One alone has room for more.
  const [one, ...none] = await rows(k, 'P7')
  assert.deepEqual([one!.name, none.length, one!.pulls!.length, one!.morePulls], ['p7', 0, 30, true])
})

test('git that hangs holds up nobody: what is there by then is told', async (t) => {
  const k = setUp({ lassu: () => new Promise(() => undefined), bolt: stand() }, {}, { works: async () => { throw new Error('tmux') } })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const answer = k.repos.list()
  await settle()
  t.mock.timers.tick(15_000)
  await settle()
  t.mock.timers.tick(25_000)
  const { projects, note } = await answer as { projects: Row[]; note: string }
  assert.deepEqual([projects[0]!.unknown, projects[1]!.branch], ['git gave no answer in time.', 'main'])
  assert.match(note, /work trees could not be read/)
})

test('a project is found by its name, its folder or owner/name; a wrong name brings the names', async () => {
  const k = setUp({ 'Webshop-admin': stand(), webshop: stand() })
  for (const [wanted, found] of [['webshop', ['webshop']], ['pelda/Webshop', ['webshop']], ['/p/webshop/', ['webshop']], ['shop', ['Webshop-admin', 'webshop']]] as const) assert.deepEqual((await rows(k, wanted)).map((r) => r.name), found, wanted)
  for (const wanted of ['nincs', '/']) await assert.rejects(k.repos.list(wanted), (err: Error) => err instanceof RepoError && err.message.includes('Webshop-admin, webshop'))
  k.names = []
  await assert.rejects(k.repos.list(), RepoError)
})

test('the phone gets names and numbers only, in the shape the server takes', async () => {
  const k = setUp({
    bolt: stand({ repo: 'pelda/bolt', branch: 'feat/kosar/uj', uncommitted: 2_000_000, unfinished: 'rebase' }),
    // The server takes no such owner; the project still goes.
    furcsa: stand({ repo: 'al_hat/bolt', branch: null, ahead: null, behind: null }), sima: async () => { throw new RepoError('no') }, '/home/teszt/titok': stand(), rejtett: stand({ branch: 'x/teszt@gep' })
  })
  assert.deepEqual(k.repos.forPhone(), [])
  await settle()
  assert.equal(k.changes, 1)
  assert.deepEqual(k.repos.forPhone(), [
    { name: 'bolt', repo: 'pelda/bolt', branch: 'feat/kosar/uj', uncommitted: 1_000_000, ahead: 0, behind: 0, unfinished: 'rebase' },
    { name: 'furcsa', branch: null, uncommitted: 0, ahead: null, behind: null }, { name: 'rejtett', branch: 'x/…', uncommitted: 0, ahead: 0, behind: 0 }
  ])
  assert.deepEqual(k.github, [])
})

test('for the phone git is asked every four minutes while its page is open, at once when it is opened, else seldom, and the last answer stays for a while', async () => {
  let broken = false
  const k = setUp({ bolt: async () => { if (broken) throw new RepoError('no'); return stand() } })
  const after = async (ms: number): Promise<number> => { k.now += ms; k.repos.forPhone(); await settle(); return k.git.length }
  assert.deepEqual([await after(0), await after(60_000), await after(13 * 60_000), await after(60_000)], [1, 1, 1, 2])
  k.watched = true
  assert.deepEqual([await after(59_000), await after(1000), await after(3 * 60_000 - 1000), await after(1000)], [2, 2, 2, 3])
  // Opened again: what is a minute old is looked at anew, but it is no way to ask all the time.
  const opened = async (ms: number): Promise<number> => { k.watched = false; await after(0); k.watched = true; return after(ms) }
  assert.deepEqual([await opened(59_000), await opened(1000)], [3, 4])
  // Nothing new is no news.
  assert.equal(k.changes, 1)
  broken = true
  await after(4 * 60_000)
  assert.equal(k.repos.forPhone().length, 1)
  await after(30 * 60_000)
  assert.deepEqual([k.repos.forPhone(), k.changes], [[], 2])
})

test('at most twenty go to the phone, and no more are looked at', async () => {
  const k = setUp(Object.fromEntries(Array.from({ length: 45 }, (_, i) => [`p${i}`, stand()])))
  k.repos.forPhone()
  await settle()
  await settle()
  assert.deepEqual([k.repos.forPhone().length, k.most], [20, 2])
  assert.ok(k.git.length <= 21, `${k.git.length}`)
})

test('the whole answer has a limit: fewer rows of each project first, then the last projects by name only', async () => {
  const long = 'x'.repeat(200), many = (n: number): Pull[] => Array.from({ length: 12 }, (_, i) => pull({ number: n * 100 + i, title: long, branch: long }))
  const set = (n: number, repo: (i: number) => string | null, commit = 'Kosár'): ReturnType<typeof setUp> => setUp(
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, stand({ repo: repo(i), common: `/p/p${i}/.git`, top: `/p/p${i}`, commits: [{ id: 'abc1234', at: '', subject: commit }] })])),
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`pelda/p${i}`, many(i)])))
  const k = set(20, (i) => `pelda/p${i}`), all = await k.repos.list()
  const pulls = (all.projects as Row[]).map((p) => [p.pulls!.length, p.morePulls])
  assert.ok(JSON.stringify(all).length <= 60_000)
  assert.deepEqual([pulls, all.leftOut], [Array(20).fill([4, true]), undefined])
  assert.match(String(all.note), /at most 4 rows: ask for one project by its name/)
  assert.deepEqual([((await k.repos.list('p3')).projects as Row[])[0]!.pulls!.length, (await k.repos.list('p3')).note], [12, undefined])
  const cut = await set(50, () => null, 'y'.repeat(2000)).repos.list(), left = cut.leftOut as string[]
  assert.ok(JSON.stringify(cut).length <= 60_000 && left.length > 0)
  assert.deepEqual([(cut.projects as Row[]).length + left.length, left.at(-1)], [50, 'p49'])
})
