// The pieces of work through the app: BLUE's tools, the owner's calls and the phone. tmux and the agents are stand-ins,
// git is the real one, in the test's own folder.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BlueMachineAsk, BlueWorkView } from '../../types'
import type { ToolResult } from './gate'
import { mockClock, rig, settle, skip, until, type Rig } from './rig.test'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/
const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'init.defaultBranch=main', ...args], { cwd, stdio: 'pipe' }).toString().trim()
const home = (r: Rig): string => realpathSync(r.box)
function repo(r: Rig, name = 'bolt'): string {
  const folder = path.join(home(r), name)
  mkdirSync(folder)
  git(folder, 'init', '-q')
  writeFileSync(path.join(folder, 'a.txt'), 'egy\n')
  git(folder, 'add', 'a.txt')
  git(folder, 'commit', '-q', '-m', 'first')
  return folder
}
const START = { kind: 'claude', name: 'Kosár', task: 'Javítsd ki a hibát' }
interface Opened { kind: string; folder: string; name: string; task: string; from?: string; owners?: true }
const opened = (r: Rig): Opened[] => r.did('open').map((c) => c[1] as Opened)
const said = (x: ToolResult): string => x.content.map((c) => c.type === 'text' ? c.text : '').join('\n')
const step = (name: string, folder: string, more: Record<string, unknown> = {}): Record<string, unknown> => ({ name, program: 'claude', folder, task: `Feladat: ${name}`, ...more })
const plan = (r: Rig, ...steps: unknown[]): Promise<ToolResult> => r.tool('propose_plan', { title: 'Cél', steps })
const works = async (r: Rig): Promise<Record<string, unknown>[]> => JSON.parse(said(await r.tool('list_work'))) as Record<string, unknown>[]
async function yes(t: TestContext, r: Rig, ask: BlueMachineAsk, agents: number): Promise<void> {
  await r.call('blue.answer', ask.id, true)
  await until(t, () => opened(r).length === agents)
}

test('a new agent in a repository stands apart in a work tree of its own, and the card says so', { skip }, (t) => rig(t, false, async (r) => {
  const folder = repo(r)
  const tree = path.join(home(r), 'bolt-blue-kosar')
  assert.equal(said(await r.tool('start_machine', { ...START, folder })).includes('uncommitted'), false)
  const [clean] = await r.asks()
  assert.equal(clean!.details.find((d) => d.label === 'Mappa')!.value, `${folder} (saját munkafát kap)`)
  assert.doesNotMatch(clean!.why, /commit/)
  await r.call('blue.answer', clean!.id, false)
  // What is in no commit stays where it is, and both hear of it.
  writeFileSync(path.join(folder, 'uj.txt'), 'x\n')
  assert.match(said(await r.tool('start_machine', { ...START, folder })), /uncommitted changes\. They stay there/)
  const [ask] = await r.asks()
  assert.match(ask!.why, /nincs commitolva, az ott marad: az új munkafa az utolsó commitból indul/)
  assert.equal(existsSync(tree), false)
  await yes(t, r, ask!, 1)
  assert.deepEqual(opened(r)[0], { ...START, folder: tree, from: folder })
  assert.deepEqual([existsSync(path.join(tree, 'a.txt')), existsSync(path.join(tree, 'uj.txt'))], [true, false])
}))

test('ownTree: false, a linked work tree and a folder outside git: the agent works in the folder itself', { skip }, (t) => rig(t, true, async (r) => {
  const folder = repo(r)
  const linked = path.join(home(r), 'masik'), plain = path.join(home(r), 'sima')
  git(folder, 'worktree', 'add', '-q', linked)
  mkdirSync(plain)
  await r.tool('start_machine', { ...START, folder, ownTree: false })
  await r.tool('start_machine', { ...START, folder: linked })
  await r.tool('start_machine', { ...START, folder: plain })
  assert.deepEqual(opened(r), [folder, linked, plain].map((f) => ({ ...START, folder: f })))
  // Asked for, a linked one gives a new tree as before.
  await r.tool('start_machine', { ...START, folder: linked, ownTree: true })
  assert.equal(opened(r)[3]!.folder, path.join(home(r), 'bolt-blue-kosar'))
}))

test('in a tracked folder of the repository the agent stands in the same folder of its tree', { skip }, (t) => rig(t, true, async (r) => {
  const folder = path.join(repo(r), 'api')
  mkdirSync(folder)
  writeFileSync(path.join(folder, 'b.txt'), 'x\n')
  git(folder, 'add', '-A')
  git(folder, 'commit', '-q', '-m', 'api')
  await r.tool('start_machine', { ...START, folder })
  assert.deepEqual(opened(r)[0], { ...START, folder: path.join(home(r), 'bolt-blue-kosar', 'api'), from: folder })
}))

test('a rule for plain starts covers one the app put apart by itself, and not one BLUE asked a tree for', { skip }, (t) => rig(t, false, async (r) => {
  const start = { ...START, folder: repo(r) }
  for (let n = 1; n <= 3; n++) {
    await r.tool('start_machine', start)
    await yes(t, r, (await r.asks())[0]!, n)
  }
  await r.call('blue.ruleAnswer', (await r.state()).offers[0]!.id, true)
  await r.tool('start_machine', start)
  assert.deepEqual([opened(r).length, (await r.asks()).length], [4, 0])
  assert.equal(opened(r)[3]!.folder, path.join(home(r), 'bolt-blue-kosar-4'))
  for (const special of [{ ownTree: true }, { profile: 'core' }, { account: 'claude4' }]) await r.tool('start_machine', { ...start, ...special })
  assert.deepEqual([opened(r).length, (await r.asks()).length], [4, 3])
}))

test('a plan gives every new agent a tree of its own, and is refused where two trees would have to be joined', { skip }, (t) => rig(t, false, async (r) => {
  const a = repo(r, 'a'), b = repo(r, 'b')
  const here = { ownTree: false }, own = { ownTree: true }
  for (const [steps, why] of [
    [[step('Egy', a), step('Kettő', a), step('Három', a, { after: [0, 1] })], /only one earlier step/],
    // Asked for by BLUE it is refused as ever, whatever repositories they are of.
    [[step('Egy', a, own), step('Kettő', b, own), step('Három', a, { ...own, after: [0, 1] })], /only one earlier step/],
    [[step('Egy', a, here), step('Kettő', a, here)], /same folder or work tree/]
  ] as const) {
    const answer = await plan(r, ...steps)
    assert.equal(answer.isError, true)
    assert.match(said(answer), why)
  }
  assert.equal((await r.asks()).length, 0)
  // One tree of another repository is nothing to join; one that only looks around has none.
  writeFileSync(path.join(a, 'uj.txt'), 'x\n')
  const answer = await plan(r, step('Egy', a), step('Kettő', b), step('Három', a, { after: [0, 1] }), step('Négy', b, here))
  assert.deepEqual([answer.isError, /uncommitted changes\. They stay there/.test(said(answer))], [undefined, true])
  const [ask] = await r.asks()
  assert.match(ask!.why, /nincs commitolva, az ott marad/)
  assert.deepEqual(ask!.steps!.map((s) => s.ownTree), [true, true, true, undefined])
  assert.match(ask!.why, /Három: saját munkafát kap \(a-blue-harom\); csak ezek sikeres ellenőrzése után indul: Egy, Kettő; a munkafája Egy commitjaiból indul/)
  await yes(t, r, ask!, 3)
  assert.deepEqual(opened(r).map((o) => o.folder), [path.join(home(r), 'a-blue-egy'), path.join(home(r), 'b-blue-ketto'), b])
}))

test('a step behind two repositories is built on the commits of its own one', { skip }, (t) => rig(t, false, async (r) => {
  mockClock(t)
  const a = repo(r, 'a'), b = repo(r, 'b')
  await plan(r, step('Egy', a), step('Kettő', b), step('Három', b, { after: [0, 1] }))
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, () => r.told().includes('Jóváhagyva'), 250)
  for (const tree of ['a-blue-egy', 'b-blue-ketto']) {
    const at = path.join(home(r), tree)
    writeFileSync(path.join(at, `${tree}.txt`), 'x\n')
    git(at, 'add', '-A')
    git(at, 'commit', '-q', '-m', 'work')
  }
  r.knobs.agents = r.knobs.agents.map((x) => ({ ...x, state: 'idle' }))
  await until(t, () => opened(r).length === 3, 10_000)
  assert.equal(existsSync(path.join(home(r), 'b-blue-harom', 'b-blue-ketto.txt')), true)
}))

test('BLUE lists the pieces of work, goes on with one in its folder, and removes only what loses nothing', { skip }, (t) => rig(t, true, async (r) => {
  const folder = repo(r)
  await r.tool('start_machine', { ...START, folder })
  const tree = path.join(home(r), 'bolt-blue-kosar')
  writeFileSync(path.join(tree, 'uj.txt'), 'a\nb\n')
  r.knobs.agents = r.knobs.agents.map((a) => a.own ? { ...a, folder: tree } : a)
  const [w, ...more] = await works(r)
  assert.equal(more.length, 0)
  assert.match(String(w!.id), UUID)
  assert.deepEqual([w!.name, w!.repo, w!.state, w!.agent, w!.added, w!.uncommitted, w!.pull, w!.folder], ['Kosár', 'bolt', 'working', 'tmux:default:%5', 2, 1, null, tree])
  assert.equal((await r.state()).run!.readElse, true)
  assert.match(said(await r.tool('remove_work', { id: w!.id })), /An agent is open in it/)
  r.knobs.agents = r.knobs.agents.filter((a) => !a.own)
  await r.tool('start_machine', { ...START, folder: tree })
  assert.deepEqual(opened(r)[1], { ...START, folder: tree, from: folder })
  const kept = await r.tool('remove_work', { id: w!.id })
  assert.deepEqual([kept.isError, said(kept), existsSync(tree)], [true, 'The work tree stays: it has uncommitted changes.', true])
  git(tree, 'stash', '-u')
  assert.match(said(await r.tool('remove_work', { id: w!.id })), /^Work tree removed; branch blue\/kosar-/)
  assert.deepEqual([existsSync(tree), await works(r), (await r.asks()).length], [false, [], 0])
  assert.equal((await r.tool('remove_work', { id: w!.id })).isError, true)
}))

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
test('after a phone message a removal is asked first', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.machinePhone', true)
  await r.tool('start_machine', { ...START, folder: repo(r) })
  const tree = path.join(home(r), 'bolt-blue-kosar')
  await r.call('blue.phone', true)
  await until(t, async () => (await r.state()).run!.phone === true)
  assert.equal((await r.tool('remove_work', { id: (await works(r))[0]!.id })).isError, undefined)
  assert.equal(existsSync(tree), true)
  await until(t, () => r.phone.state?.asks.length === 1)
  const [ask] = r.phone.state!.asks
  assert.equal(ask!.title, 'Munkamenet törlése: Kosár')
  assert.equal(JSON.stringify(ask).includes(home(r)), false)
  r.knobs.inbox.push({ id: id(11), kind: 'answer', text: 'yes', shop: null, ask: ask!.id })
  await until(t, () => !existsSync(tree))
  await until(t, () => r.told().includes('Work tree removed'))
  await r.call('blue.phone', false)
}))

test('without the owner\'s phone switch the new tools are closed after a phone message, like the others', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.phone', true)
  await until(t, async () => (await r.state()).run!.phone === true)
  for (const name of ['list_work', 'remove_work']) assert.match(said(await r.tool(name, { id: 'x' })), /^Refused: the owner has written from the phone/)
  await r.call('blue.phone', false)
}))

test('the owner starts, goes on with and removes a piece of work, without BLUE', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.agents = []
  r.knobs.projects = [{ name: 'Bolt', path: repo(r) }]
  await r.call('blue.stop')
  const view = (): Promise<BlueWorkView> => r.call('blue.workView')
  const { works: none, projects } = await view()
  assert.deepEqual([none, projects.map((p) => p.name)], [[], ['opus-5.6', 'Bolt']])
  const project = projects[1]!.id
  assert.match(project, UUID)
  const o = { project, task: 'Kosár gomb\u202e javítása', kind: 'claude' }
  await Promise.all([r.call('blue.workStart', o), r.call('blue.workStart', o)])
  const tree = path.join(home(r), 'bolt-blue-kosar-gomb-javitasa')
  assert.deepEqual(opened(r), [{ kind: 'claude', folder: tree, name: 'Kosár gomb javítása', task: 'Kosár gomb javítása', from: r.knobs.projects[0]!.path, owners: true }])
  r.knobs.agents = r.knobs.agents.map((a) => ({ ...a, folder: tree, state: 'question' }))
  const [w] = (await view()).works
  assert.deepEqual([w!.name, w!.state, w!.agent, w!.path], ['Kosár gomb javítása', 'waiting', 'tmux:default:%5', tree])
  await assert.rejects(r.call('blue.workContinue', w!.id, 'Tovább'), /már nyitva van egy ügynök/)
  assert.deepEqual(await r.call('blue.workRemove', w!.id), { removed: false, text: 'A munkafa megmarad: nyitva van benne egy ügynök. Előbb zárd be.' })
  r.knobs.agents = []
  assert.equal((await view()).works[0]!.state, 'closed')
  await r.call('blue.workContinue', w!.id, 'Tovább')
  assert.equal(opened(r)[1]!.folder, tree)
  r.knobs.agents = []
  writeFileSync(path.join(tree, 'uj.txt'), 'x\n')
  const kept = await r.call<{ removed: boolean; text: string }>('blue.workRemove', w!.id)
  assert.deepEqual([kept.removed, existsSync(path.join(tree, 'uj.txt'))], [false, true])
  assert.match(kept.text, /nem commitolt módosítás/)
  git(tree, 'stash', '-u')
  assert.equal((await r.call<{ removed: boolean }>('blue.workRemove', w!.id)).removed, true)
  assert.deepEqual([existsSync(tree), (await view()).works], [false, []])
  await assert.rejects(r.call('blue.workRemove', w!.id), /már nincs meg/)
  for (const wrong of [undefined, 'x', { ...o, project: r.knobs.projects[0]!.path }, { ...o, task: '' }, { ...o, kind: 'sh' }]) await assert.rejects(r.call('blue.workStart', wrong))
  r.knobs.free = 0
  await assert.rejects(r.call('blue.workStart', o), /memória/)
  assert.equal(opened(r).length, 2)
}))

test('with the switch off nothing of it can be seen or started, and one under way ends without its tree', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.projects = [{ name: 'Bolt', path: repo(r) }]
  const project = (await r.call<BlueWorkView>('blue.workView')).projects[1]!.id
  let go = (): void => undefined
  r.knobs.hold = new Promise((done) => { go = done })
  const start = assert.rejects(r.call('blue.workStart', { project, task: 'Kosár', kind: 'codex' }), /kikapcsoltad/)
  await until(t, () => opened(r).length === 1)
  await r.call('blue.machine', false, false)
  go()
  await start
  assert.equal(existsSync(path.join(home(r), 'bolt-blue-kosar')), false)
  for (const [channel, ...args] of [['blue.workView'], ['blue.workStart', { project, task: 'x', kind: 'claude' }], ['blue.workContinue', id(1), 'x'], ['blue.workRemove', id(1)]] as const) {
    await assert.rejects(r.call(channel, ...args), /kapcsold be/, channel)
  }
}))

test('the phone gets the pieces of work only while it may show words, without a path', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhoneWords', true)
  const folder = repo(r)
  r.knobs.projects = [{ name: 'A boltom', path: folder }]
  await r.tool('start_machine', { ...START, folder })
  const tree = path.join(home(r), 'bolt-blue-kosar')
  writeFileSync(path.join(tree, 'uj.txt'), 'a\nb\n')
  r.knobs.agents = r.knobs.agents.map((a) => a.own ? { ...a, folder: tree } : a)
  await r.call('blue.phone', true)
  await until(t, () => r.phone.state?.work?.[0]?.added === 2)
  const [w, ...more] = r.phone.state!.work!
  const { id: its, agent, branch, madeAt, ...rest } = w!
  assert.deepEqual([more.length, rest], [0, { name: 'Kosár', project: 'A boltom', state: 'working', added: 2, removed: 0, files: 1 }])
  assert.match(its, UUID)
  assert.match(branch, /^blue\/kosar-/)
  assert.equal(new Date(madeAt!).toISOString(), madeAt)
  // The same agent as in the list of the panels, which names the project too and not the tree's folder.
  const panel = r.phone.state!.panels!.find((p) => p.id === agent)
  assert.deepEqual([panel?.name, panel?.project], ['Kosár', 'A boltom'])
  assert.equal(JSON.stringify({ ...r.phone.state, messages: [], steps: [] }).includes(home(r)), false)
  await r.call('blue.machinePhoneWords', false)
  await until(t, () => r.phone.state?.panels !== undefined && r.phone.state.work === undefined && r.phone.state.pulls === undefined)
  r.knobs.skew += 60_000
  for (let i = 0; i < 5; i++) await settle()
  assert.equal(r.phone.state!.work, undefined)
  await r.call('blue.phone', false)
}))
