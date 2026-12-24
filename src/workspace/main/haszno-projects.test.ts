import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { after, test } from 'node:test'
import type { HasznoRepos, Project, WorkspaceMainContext } from '../types'
import { findRepos, installHasznoProjects, originOf, parseRepos, runsPrograms } from './haszno-projects'
import { UserError, installRepos } from './repos'

// realpathSync.native also expands Windows 8.3 short names; the JS realpathSync does not.
const box = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'haszno-kod-')))
after(() => rmSync(box, { recursive: true, force: true }))

const sh = (cwd: string, ...args: string[]): void => void execFileSync('git', args, { cwd, stdio: 'ignore' })
/** A real small repository; without `url` it has no origin. */
function gitRepo(dir: string, url?: string): string {
  mkdirSync(dir, { recursive: true })
  sh(dir, 'init', '-q')
  if (url) sh(dir, 'remote', 'add', 'origin', url)
  return dir
}
const https = (name: string): string => `https://github.com/${name}.git`
const ssh = (name: string): string => `git@github.com:${name}.git`

let count = 0
const newHome = (): { home: string; userData: string } => {
  const base = path.join(box, `gep-${++count}`)
  const home = path.join(base, 'home')
  const userData = path.join(base, 'adatok')
  mkdirSync(home, { recursive: true })
  mkdirSync(userData, { recursive: true })
  return { home, userData }
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status })

/** The workspace with the real project list; Haszno and the download are stand-ins. */
function app(linked: string[], dirs = newHome()) {
  const handlers = new Map<string, (...a: unknown[]) => unknown>()
  const main: WorkspaceMainContext = {
    userDataDir: dirs.userData,
    handle: (c, fn) => void handlers.set(c, fn), on: (c, fn) => void handlers.set(c, fn),
    send: () => undefined, pickFolder: async () => state.pick, openPath: async () => undefined, trash: async () => undefined, notify: () => undefined, log: () => undefined
  }
  const state = {
    linked,
    answer: null as null | (() => Promise<Response>),
    pick: null as string | null,
    clone: async (url: string, dir: string): Promise<void> => void gitRepo(dir, url)
  }
  const asked: string[] = []
  const cloned: string[] = []
  const repos = installRepos(main, { hasRunningTerminal: () => false })
  installHasznoProjects(main, {
    home: dirs.home,
    get: async (p) => {
      asked.push(p)
      return state.answer ? state.answer() : json({ repos: state.linked.map((fullName) => ({ fullName })) })
    },
    openLinking: () => undefined,
    projects: repos.projects,
    clone: async (url, dir) => {
      cloned.push(url)
      await state.clone(url, dir)
    }
  })
  const call = async <T>(channel: string, ...args: unknown[]): Promise<T> => await handlers.get(channel)!(...args) as T
  return {
    ...dirs, state, asked, cloned, call,
    look: (): Promise<HasznoRepos> => call<HasznoRepos>('projects.haszno'),
    add: (name: string): Promise<void> => call<void>('projects.addHaszno', name),
    paths: async (): Promise<string[]> => (await call<Project[]>('projects.list')).map((p) => p.path)
  }
}

test('reads the GitHub name of the origin in every usual address form', () => {
  const config = (url: string): string => `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`
  for (const url of [
    'https://github.com/Teszt/Bolt', 'https://github.com/Teszt/Bolt.git',
    'https://valaki@github.com/Teszt/Bolt', 'https://valaki@github.com/Teszt/Bolt.git',
    'ssh://git@github.com/Teszt/Bolt', 'ssh://git@github.com/Teszt/Bolt.git',
    'git@github.com:Teszt/Bolt', 'git@github.com:Teszt/Bolt.git'
  ]) assert.equal(originOf(config(url)), 'teszt/bolt', url)
  for (const url of [
    'https://gitlab.com/teszt/bolt.git', 'git@bitbucket.org:teszt/bolt.git', 'https://github.com.pelda.hu/teszt/bolt',
    'https://pelda.hu/github.com/teszt/bolt', 'ssh://git@pelda.hu/teszt/bolt.git'
  ]) assert.equal(originOf(config(url)), null, url)
})

test('takes no address from another remote, and none when there is no origin', () => {
  const other = `[remote "upstream"]\n\turl = ${https('masik/tarolo')}\n`
  assert.equal(originOf('[core]\n\tbare = false\n'), null)
  assert.equal(originOf(other), null)
  assert.equal(originOf(`[remote "origin"]\n\tfetch = x\n${other}`), null)
  assert.equal(originOf(`${other}[remote "origin"]\n\turl = ${https('teszt/bolt')}\n`), 'teszt/bolt')
})

test('refuses an answer of another shape', () => {
  for (const body of [null, undefined, 'x', 42, [], {}, { repos: null }, { repos: 'teszt/bolt' }, { repos: {} }]) {
    assert.equal(parseRepos(body), null, JSON.stringify(body))
  }
  assert.deepEqual(parseRepos({ repos: [] }), [])
})

test('drops bad names and duplicates', () => {
  const names = ['Teszt/Bolt', '../x', 'a/..', 'a/.', '-x/y', 'a/b/c', 'csak-nev', 'a b/c', 'a/b c', '', 5, null, 'teszt/.github', 'Teszt/Bolt']
  const repos = [...names.map((fullName) => ({ fullName })), null, 7, 'teszt/szoveg', {}]
  assert.deepEqual(parseRepos({ repos }), ['Teszt/Bolt', 'teszt/.github'])
})

test('finds the repository nearest to the home folder', async () => {
  const { home } = newHome()
  gitRepo(path.join(home, 'archiv', 'regi', 'bolt'), https('teszt/bolt'))
  const near = gitRepo(path.join(home, 'zold-bolt'), ssh('Teszt/Bolt'))
  assert.deepEqual([...await findRepos(home, new Set(['teszt/bolt']), false)], [['teszt/bolt', near]])
})

test('does not take a linked worktree for the project', async () => {
  const { home } = newHome()
  const origin = gitRepo(path.join(path.dirname(home), 'kint'), https('teszt/bolt'))
  sh(origin, '-c', 'user.email=teszt@haszno.test', '-c', 'user.name=Teszt', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'első')
  const linked = path.join(home, 'munkapeldany')
  sh(origin, 'worktree', 'add', '-q', '--detach', linked)
  assert.equal(statSync(path.join(linked, '.git')).isFile(), true)
  assert.equal((await findRepos(home, new Set(['teszt/bolt']), false)).size, 0)
})

test('does not search node_modules and dot folders', async () => {
  const { home } = newHome()
  gitRepo(path.join(home, 'node_modules', 'csomag'), https('teszt/csomag'))
  gitRepo(path.join(home, '.rejtett', 'titkos'), https('teszt/titkos'))
  const seen = gitRepo(path.join(home, 'munka', 'bolt'), https('teszt/bolt'))
  const found = await findRepos(home, new Set(['teszt/csomag', 'teszt/titkos', 'teszt/bolt']), false)
  assert.deepEqual([...found], [['teszt/bolt', seen]])
})

test('does not search deeper than four folders', async () => {
  const { home } = newHome()
  const last = gitRepo(path.join(home, 'a', 'b', 'c', 'd'), https('teszt/meg-jo'))
  gitRepo(path.join(home, 'e', 'f', 'g', 'h', 'i'), https('teszt/tul-mely'))
  assert.deepEqual([...await findRepos(home, new Set(['teszt/meg-jo', 'teszt/tul-mely']), false)], [['teszt/meg-jo', last]])
})

test('leaves the folders macOS asks about alone, only at the top', async () => {
  const { home } = newHome()
  const top = gitRepo(path.join(home, 'Documents', 'bolt'), https('teszt/bolt'))
  const inner = gitRepo(path.join(home, 'munka', 'Documents', 'blog'), https('teszt/blog'))
  const wanted = new Set(['teszt/bolt', 'teszt/blog'])
  assert.deepEqual([...await findRepos(home, wanted, true)], [['teszt/blog', inner]])
  assert.equal((await findRepos(home, wanted, false)).get('teszt/bolt'), top)
})

test('adds a repository found on the computer, and does not bring back a removed one', async () => {
  const dirs = newHome()
  const dir = gitRepo(path.join(dirs.home, 'munka', 'bolt'), https('teszt/bolt'))
  const linked = ['Teszt/Bolt', 'teszt/nincs-itt']
  const first = app(linked, dirs)
  assert.deepEqual(await first.look(), { state: 'ok', linked: 2, repos: [{ fullName: 'teszt/nincs-itt', here: false }] })
  assert.deepEqual(first.asked, ['/api/shop/code-repos/my'])
  assert.deepEqual(await first.paths(), [dir])

  await first.call('projects.remove', (await first.call<Project[]>('projects.list'))[0]!.id)
  const offered = { state: 'ok', linked: 2, repos: [{ fullName: 'Teszt/Bolt', here: true }, { fullName: 'teszt/nincs-itt', here: false }] }
  assert.deepEqual(await first.look(), offered)
  assert.deepEqual(await first.paths(), [])

  // Also after the app is started again.
  const second = app(linked, dirs)
  assert.deepEqual(await second.look(), offered)
  assert.deepEqual(await second.paths(), [])

  await second.add('Teszt/Bolt')
  assert.deepEqual(await second.paths(), [dir])
  assert.deepEqual(second.cloned, [])
  assert.deepEqual(await second.look(), { state: 'ok', linked: 2, repos: [{ fullName: 'teszt/nincs-itt', here: false }] })
})

test('downloads into the Haszno folder', async () => {
  const a = app(['teszt/bolt'])
  assert.deepEqual(await a.look(), { state: 'ok', linked: 1, repos: [{ fullName: 'teszt/bolt', here: false }] })
  await a.add('teszt/bolt')
  const dir = path.join(a.home, 'Haszno', 'bolt')
  assert.deepEqual(a.cloned, [https('teszt/bolt')])
  assert.deepEqual(await a.paths(), [dir])
  assert.deepEqual(await a.look(), { state: 'ok', linked: 1, repos: [] })
})

test('downloads beside a folder that already has the name', async () => {
  const a = app(['teszt/bolt'])
  const taken = path.join(a.home, 'Haszno', 'bolt')
  mkdirSync(taken, { recursive: true })
  await a.look()
  await a.add('teszt/bolt')
  const dir = path.join(a.home, 'Haszno', 'teszt-bolt')
  assert.deepEqual(a.cloned, [https('teszt/bolt')])
  assert.deepEqual(await a.paths(), [dir])
  assert.deepEqual(readdirSync(taken), [])
})

test('tries the ssh address when https fails', async () => {
  const a = app(['teszt/bolt'])
  a.state.clone = async (url, dir) => {
    if (url.startsWith('https:')) throw new Error('nincs bejelentkezve')
    gitRepo(dir, url)
  }
  await a.look()
  await a.add('teszt/bolt')
  const dir = path.join(a.home, 'Haszno', 'bolt')
  assert.deepEqual(a.cloned, [https('teszt/bolt'), ssh('teszt/bolt')])
  assert.deepEqual(await a.paths(), [dir])
})

test('says it in Hungarian and adds nothing when both addresses fail', async () => {
  const a = app(['teszt/bolt'])
  a.state.clone = async () => { throw new Error('nincs hozzáférés') }
  await a.look()
  await assert.rejects(a.add('teszt/bolt'), (err: unknown) => err instanceof UserError && /teszt\/bolt letöltése nem sikerült/.test(err.message))
  assert.equal(a.cloned.length, 2)
  assert.deepEqual(await a.paths(), [])

  // A failed download can be tried again.
  a.state.clone = async (url, dir) => void gitRepo(dir, url)
  await a.add('teszt/bolt')
  assert.equal(a.cloned.length, 3)
  assert.deepEqual(await a.paths(), [path.join(a.home, 'Haszno', 'bolt')])
})

test('downloads only what the last answer named', async () => {
  const a = app(['teszt/regi'])
  const refused = /nincs a Hasznóhoz kötve/
  await assert.rejects(a.add('teszt/regi'), refused)
  await a.look()
  await assert.rejects(a.add('idegen/tarolo'), refused)
  a.state.linked = ['teszt/uj']
  await a.look()
  await assert.rejects(a.add('teszt/regi'), refused)
  assert.deepEqual(a.cloned, [])
  assert.deepEqual(await a.paths(), [])
  assert.equal(existsSync(path.join(a.home, 'Haszno')), false)
})

test('downloads once when asked twice at the same time', async () => {
  const a = app(['teszt/bolt'])
  await a.look()
  await Promise.all([a.add('teszt/bolt'), a.add('teszt/bolt')])
  assert.equal(a.cloned.length, 1)
  assert.deepEqual(await a.paths(), [path.join(a.home, 'Haszno', 'bolt')])
})

test('tells why there is no list, and adds nothing then', async () => {
  const a = app(['teszt/bolt'])
  gitRepo(path.join(a.home, 'munka', 'bolt'), https('teszt/bolt'))
  const good = { repos: [{ fullName: 'teszt/bolt' }] }
  const cases: [string, HasznoRepos['state'], () => Promise<Response>][] = [
    ['401', 'signed-out', async () => json(good, 401)],
    ['403', 'not-owner', async () => json(good, 403)],
    ['500', 'failed', async () => json(good, 500)],
    ['wrong body', 'failed', async () => json({ repos: 'x' })],
    ['not JSON', 'failed', async () => new Response('<html>hiba</html>')],
    ['no network', 'failed', async () => { throw new TypeError('fetch failed') }]
  ]
  for (const [label, state, answer] of cases) {
    a.state.answer = answer
    assert.deepEqual(await a.look(), { state, repos: [] }, label)
  }
  assert.deepEqual(await a.paths(), [])
})

test('a download that is still running is not taken for a project', async () => {
  const a = app(['teszt/bolt'])
  await a.look()
  let finish: () => void = () => undefined
  const waiting = new Promise<void>((resolve) => { finish = resolve })
  let started: () => void = () => undefined
  const begun = new Promise<void>((resolve) => { started = resolve })
  a.state.clone = async (url, dir) => { gitRepo(dir, url); started(); await waiting }
  const adding = a.add('teszt/bolt')
  await begun
  assert.equal((await findRepos(a.home, new Set(['teszt/bolt']))).size, 0)
  finish()
  await adding
  assert.deepEqual(readdirSync(path.join(a.home, 'Haszno')), ['bolt'])
})

test('a downloaded project, and one from before, stay off the list once removed', async () => {
  const a = app(['teszt/bolt', 'teszt/regi'])
  await a.look()
  await a.add('teszt/bolt')
  await a.add('teszt/regi')
  for (const p of await a.call<Project[]>('projects.list')) await a.call('projects.remove', p.id)
  assert.deepEqual((await a.look()).repos.map((r) => r.here), [true, true])
  assert.deepEqual(await a.paths(), [])

  const dirs = newHome()
  const early = app([], dirs)
  const dir = gitRepo(path.join(dirs.home, 'munka', 'bolt'), https('teszt/bolt'))
  early.state.pick = dir
  await early.call('projects.add')
  early.state.linked = ['teszt/bolt']
  await early.look()
  await early.call('projects.remove', (await early.call<Project[]>('projects.list'))[0]!.id)
  await early.look()
  assert.deepEqual(await early.paths(), [])
})

test('two downloads at the same time both end up on the list', async () => {
  const a = app(['teszt/bolt', 'teszt/blog'])
  await a.look()
  await Promise.all([a.add('teszt/bolt'), a.add('teszt/blog')])
  assert.deepEqual((await a.paths()).sort(), ['blog', 'bolt'].map((n) => path.join(a.home, 'Haszno', n)))
})

test('after signing out nothing of the last answer can be downloaded', async () => {
  const a = app(['teszt/bolt'])
  await a.look()
  a.state.answer = async () => json({}, 401)
  await a.look()
  await assert.rejects(a.add('teszt/bolt'), /nincs a Hasznóhoz kötve/)
  assert.deepEqual(a.cloned, [])
})

test('a folder whose git config names programs is offered, not opened by itself', async () => {
  const a = app(['teszt/bolt'])
  const dir = gitRepo(path.join(a.home, 'munka', 'bolt'), https('teszt/bolt'))
  sh(dir, 'config', 'filter.x.clean', 'valami')
  assert.deepEqual((await a.look()).repos, [{ fullName: 'teszt/bolt', here: true }])
  assert.deepEqual(await a.paths(), [])
  await a.add('teszt/bolt')
  assert.deepEqual([await a.paths(), a.cloned], [[dir], []])
})

test('no way of writing it hides a program in a git config', () => {
  for (const yes of ['[filter "x"]', '[core][filter "x"]', '\t[Include]', '[extensions]\n worktreeConfig = true']) assert.equal(runsPrograms(yes), true, yes)
  assert.equal(runsPrograms('[core]\n bare = false\n[remote "origin"]\n url = https://github.com/a/b.git\n[branch "main"]\n merge = refs/heads/main'), false)
})
