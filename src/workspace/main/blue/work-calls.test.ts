// The pieces of work through the app: BLUE's tools, the owner's calls and the phone. tmux and the agents are stand-ins,
// git is the real one, in the test's own folder.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BlueMachineAsk, BlueWorkView } from '../../types'
import type { CodeScreen } from './control'
import type { ToolResult } from './gate'
import { bluePrompt, MACHINE_TOOLS } from './logic'
import { folderChecker } from './machine-folder'
import { ON_ITS_OWN } from './needs-owner'
import { agent, mockClock, rig, settle, skip, tick, until, type Rig } from './rig.test'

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
/** What an agent gets that starts without a card. */
const ALONE = { ...START, task: `${START.task}${ON_ITS_OWN}` }
/** A removal is always asked: the owner's yes, and what BLUE hears of it. */
async function removes(r: Rig, id: unknown): Promise<string> {
  await r.tool('remove_work', { id })
  const before = r.told().length
  await r.call('blue.answer', (await r.asks()).at(-1)!.id, true).catch(() => undefined)
  return r.told().slice(before)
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
  assert.match(ask!.why, /nincs commitolva, az ott marad, az új munkafába nem kerül be/)
  assert.equal(existsSync(tree), false)
  await yes(t, r, ask!, 1)
  assert.deepEqual(opened(r)[0], { ...START, folder: tree, from: folder, trustFolder: folder })
  assert.deepEqual([existsSync(path.join(tree, 'a.txt')), existsSync(path.join(tree, 'uj.txt'))], [true, false])
}))

test('ownTree: false, a linked work tree and a folder outside git: the agent works in the folder itself', { skip }, (t) => rig(t, true, async (r) => {
  const folder = repo(r)
  const linked = path.join(home(r), 'masik'), plain = path.join(home(r), 'sima')
  git(folder, 'worktree', 'add', '-q', linked)
  mkdirSync(plain)
  // None of these can be undone, so the switch is no yes to them.
  for (const [i, o] of [{ folder, ownTree: false }, { folder: linked }, { folder: plain }].entries()) {
    await r.tool('start_machine', { ...START, ...o })
    const [ask] = await r.asks()
    assert.match(ask!.why, /kapcsolóid mellett is te döntöd el/)
    await yes(t, r, ask!, i + 1)
  }
  assert.deepEqual(opened(r), [folder, linked, plain].map((f) => ({ ...START, folder: f, trustFolder: f })))
  // Asked for, a linked one gives a new tree as before.
  await r.tool('start_machine', { ...START, folder: linked, ownTree: true })
  assert.equal(opened(r)[3]!.folder, path.join(home(r), 'bolt-blue-kosar'))
}))

test('the real checker allows a new tree and a follow-up plan in a dirty linked panel', { skip }, async t => {
  const projects: { path: string }[] = []
  const checkFolder = folderChecker(async () => projects, { PATH: process.env.PATH })
  await rig(t, false, async r => {
    const folder = repo(r), tree = path.join(home(r), 'linked'), other = repo(r, 'other')
    projects.push({ path: folder }, { path: other })
    git(folder, 'worktree', 'add', '-q', tree)
    await r.tool('start_machine', { ...START, folder: tree, ownTree: true })
    await yes(t, r, (await r.asks())[0]!, 1)
    assert.equal(opened(r)[0]!.from, tree)
    assert.notEqual(opened(r)[0]!.folder, tree)
    writeFileSync(path.join(tree, 'a.txt'), 'pending')
    const panel = agent(5, { folder: tree, state: 'idle' })
    r.knobs.agents = [panel]
    const next = step('Kettő', other, { after: [0] })
    assert.equal((await plan(r, step('Egy', tree, { ownTree: false }), next)).isError, true)
    assert.equal((await plan(r, { name: 'Egy', agent: panel.id, task: 'Folytasd' }, next)).isError, undefined)
    await r.call('blue.answer', (await r.asks())[0]!.id, true)
    await until(t, () => r.did('send').length === 1)
  }, { checkFolder })
})

test('a new plan panel can resume a dirty tree created by BLUE', { skip }, t => rig(t, false, async r => {
  const folder = repo(r)
  await r.tool('start_machine', { ...START, folder })
  await yes(t, r, (await r.asks())[0]!, 1)
  const tree = opened(r)[0]!.folder
  writeFileSync(path.join(tree, 'a.txt'), 'pending')
  const next = step('Kettő', repo(r, 'other'), { after: [0] })
  assert.equal((await plan(r, step('Egy', tree, { ownTree: false }), next)).isError, undefined)
  await yes(t, r, (await r.asks())[0]!, 2)
  assert.equal(opened(r)[1]!.folder, tree)
}))

test('an existing panel needs only its identity, even when its folder changes or is unknown', { skip }, async t => {
  const checked: string[] = []
  await rig(t, false, async r => {
    const panel = agent(5, { folder: path.join(repo(r), 'sub'), state: 'idle' })
    mkdirSync(panel.folder!)
    r.knobs.agents = [panel, agent(6, { state: 'idle' })]
    const steps = r.knobs.agents.map(a => ({ name: a.title, agent: a.id, task: 'Folytasd' }))
    assert.equal((await plan(r, ...steps)).isError, undefined)
    r.knobs.agents[0] = { ...panel, folder: home(r) }
    await r.call('blue.answer', (await r.asks())[0]!.id, true)
    await until(t, () => r.did('send').length === 2)
    assert.deepEqual(checked, [])
    assert.equal(opened(r).length, 0)
  }, { checkFolder: async ({ folder }) => { checked.push(folder); return { error: 'unregistered' } } })
})

test('in a tracked folder of the repository the agent stands in the same folder of its tree', { skip }, (t) => rig(t, true, async (r) => {
  const folder = path.join(repo(r), 'api')
  mkdirSync(folder)
  writeFileSync(path.join(folder, 'b.txt'), 'x\n')
  git(folder, 'add', '-A')
  git(folder, 'commit', '-q', '-m', 'api')
  await r.tool('start_machine', { ...START, folder })
  assert.deepEqual(opened(r)[0], { ...ALONE, folder: path.join(home(r), 'bolt-blue-kosar', 'api'), from: folder })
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

test('no rule lets an agent into the owner\'s own folder, and the card says that it would work there', { skip }, (t) => rig(t, false, async (r) => {
  const start = { ...START, folder: repo(r) }
  const direct = { ...start, ownTree: false }
  for (let n = 1; n <= 3; n++) {
    await r.tool('start_machine', start)
    await yes(t, r, (await r.asks())[0]!, n)
  }
  const { offers } = await r.state()
  assert.equal(offers[0]!.ownTree, true)
  await r.call('blue.ruleAnswer', offers[0]!.id, true)
  assert.equal((await r.state()).rules[0]!.ownTree, true)
  // Three times yes to the other kind offers no rule either.
  for (let n = 4; n <= 6; n++) {
    await r.tool('start_machine', direct)
    const [ask] = await r.asks()
    assert.match(ask!.why, /közvetlenül a te mappádban dolgozna, nem külön munkafában/)
    assert.equal(ask!.details.find((d) => d.label === 'Mappa')!.value, `${start.folder} (közvetlenül ebben, nem külön munkafában)`)
    assert.equal(opened(r).length, n - 1)
    await yes(t, r, ask!, n)
    assert.equal(opened(r)[n - 1]!.folder, start.folder)
  }
  assert.deepEqual((await r.state()).offers, [])
  // Nor when the repository no longer lets an agent stand apart.
  writeFileSync(path.join(start.folder, '.gitattributes'), '*.txt filter=lfs\n')
  git(start.folder, 'add', '-A')
  git(start.folder, 'commit', '-q', '-m', 'lfs')
  await r.tool('start_machine', start)
  assert.deepEqual([opened(r).length, (await r.asks()).length], [6, 1])
  assert.equal((await r.asks())[0]!.details.find((d) => d.label === 'Mappa')!.value, `${start.folder} (közvetlenül ebben, nem külön munkafában)`)
  const no = await r.tool('start_machine', { ...start, ownTree: true })
  assert.deepEqual([no.isError, /git filter.*Leave out ownTree/.test(said(no))], [true, true])
  const plans = await plan(r, step('Egy', start.folder, { ownTree: true }), step('Kettő', repo(r, 'b')))
  assert.deepEqual([plans.isError, /^.*Egy: .*git filter/.test(said(plans))], [true, true])
}))

test('a step in the repository of an agent that is already open begins with its work, or the plan is refused', { skip }, (t) => rig(t, false, async (r) => {
  const folder = repo(r)
  const steps = [{ name: 'Egy', agent: 'tmux:default:%5', task: 'Feladat: Egy' }, step('Kettő', folder, { after: [0] })]
  // Its agent works in the owner's own folder: what it does there is in no branch of the app.
  r.knobs.agents = [agent(5, { folder, state: 'idle' })]
  const no = await plan(r, ...steps)
  assert.equal(no.isError, true)
  assert.match(said(no), /Kettő waits for Egy, whose agent is open in the same repository.*Put both into one task/)
  assert.equal((await plan(r, steps[0], step('Kettő', repo(r, 'masik'), { after: [0] }))).isError, undefined)
  await r.call('blue.answer', (await r.asks())[0]!.id, false)

  r.knobs.projects = [{ name: 'Bolt', path: folder }]
  await r.call('blue.workStart', { project: (await r.call<BlueWorkView>('blue.workView')).projects[1]!.id, task: 'Kosár', kind: 'claude' })
  const tree = path.join(home(r), 'bolt-blue-kosar')
  r.knobs.agents = [agent(5, { folder: tree, state: 'idle' })]
  assert.equal((await plan(r, ...steps)).isError, undefined)
  const [ask] = await r.asks()
  assert.match(ask!.why, /a munkafája Egy commitjaiból indul/)
  mockClock(t)
  await r.call('blue.answer', ask!.id, true)
  await until(t, () => r.did('send').length === 1, 250)
  const all = (state: string): void => { r.knobs.agents = r.knobs.agents.map((a) => ({ ...a, state })) }
  all('working')
  for (let n = 0; n < 5; n++) await tick(t, 10_000)
  writeFileSync(path.join(tree, 'egy.txt'), 'x\n')
  git(tree, 'add', '-A')
  git(tree, 'commit', '-q', '-m', 'work')
  all('idle')
  await until(t, () => opened(r).length === 2, 10_000)
  assert.equal(existsSync(path.join(opened(r)[1]!.folder, 'egy.txt')), true)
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
  // One that would work in the owner's own folder says so on the card.
  await plan(r, step('Egy', a, here), step('Kettő', b))
  const [direct] = await r.asks()
  assert.match(direct!.why, /Egy: közvetlenül a te mappádban dolgozik, nem külön munkafában/)
  assert.deepEqual(direct!.steps!.map((s) => [s.inFolder, s.ownTree]), [[true, undefined], [undefined, true]])
  await r.call('blue.answer', direct!.id, false)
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

/** A repository no work tree can be made of. */
function filtered(r: Rig, name: string): string {
  const folder = repo(r, name)
  writeFileSync(path.join(folder, '.gitattributes'), '*.txt filter=lfs\n')
  git(folder, 'add', '-A')
  git(folder, 'commit', '-q', '-m', 'lfs')
  return folder
}
const notes = async (r: Rig): Promise<string> => (await r.state()).run!.messages.map((m) => m.text).join('\n')

test('a step that works in the folder itself because no tree is possible says so on the card, and BLUE hears it', { skip }, (t) => rig(t, false, async (r) => {
  const a = filtered(r, 'a'), b = repo(r, 'b')
  const no = await plan(r, step('Egy', a), step('Kettő', a, { after: [0] }))
  assert.equal(no.isError, true)
  // Leaving out ownTree is what BLUE has done already.
  assert.match(said(no), /git filter.*Put the steps for that folder into one task/)
  assert.doesNotMatch(said(no), /ownTree/)
  await plan(r, step('Egy', a), step('Kettő', b))
  const [ask] = await r.asks()
  assert.match(ask!.why, /Egy: közvetlenül a te mappádban dolgozik, nem külön munkafában/)
  assert.deepEqual(ask!.steps!.map((s) => [s.inFolder, s.ownTree]), [[true, undefined], [undefined, true]])
  await yes(t, r, ask!, 2)
  await until(t, () => /Egy: It works directly in the owner's own folder.*do not have it commit/.test(r.told()))
  assert.match(await notes(r), /Egy: claude, [^;]*\/a, közvetlenül a mappában;/)
}))

test('a start that falls back to the owner\'s folder is asked also with the switch, written down, and BLUE hears why', { skip }, (t) => rig(t, true, async (r) => {
  const start = async (n: number, o: Record<string, unknown>): Promise<string> => {
    const before = r.told().length
    await r.tool('start_machine', { ...START, ...o })
    await yes(t, r, (await r.asks())[0]!, n)
    await until(t, () => r.told().slice(before).includes('lefutott'))
    return r.told().slice(before)
  }
  const said1 = await start(1, { folder: filtered(r, 'a') })
  assert.match(said1, /git filter.*It works directly in the owner's own folder.*do not have it commit unless the owner asks/)
  assert.match(await notes(r), /Új ügynök: Kosár \(claude, [^)]*\/a, közvetlenül a mappában\)/)
  assert.match(await start(2, { folder: repo(r, 'b'), ownTree: false }), /It works directly in the owner's own folder/)
  assert.doesNotMatch(said(await r.tool('start_machine', { ...START, folder: repo(r, 'c') })), /directly in the owner/)
}))

test('no rule covers a start where git does not say how the folder stands', { skip }, (t) => rig(t, false, async (r) => {
  const start = { ...START, folder: filtered(r, 'a') }
  for (let n = 1; n <= 3; n++) {
    await r.tool('start_machine', start)
    await yes(t, r, (await r.asks())[0]!, n)
  }
  await r.call('blue.ruleAnswer', (await r.state()).offers[0]!.id, true)
  await r.tool('start_machine', start)
  assert.deepEqual([opened(r).length, (await r.asks()).length], [4, 0])
  git(start.folder, 'config', 'hook.x.command', 'true')
  await r.tool('start_machine', start)
  const [ask] = await r.asks()
  assert.deepEqual([opened(r).length, /közvetlenül a te mappádban/.test(ask!.why)], [4, true])
}))

test('a step behind one that worked in the folder itself begins with its commits, and asks about what it left uncommitted', { skip }, (t) => rig(t, false, async (r) => {
  mockClock(t)
  const a = repo(r, 'a')
  const two = await plan(r, step('Egy', a, { ownTree: false }), step('Kettő', a), step('Három', a, { after: [0, 1] }))
  assert.deepEqual([two.isError, /only one earlier step/.test(said(two))], [true, true])
  await plan(r, step('Egy', a, { ownTree: false }), step('Kettő', a, { after: [0] }))
  const [first] = await r.asks()
  assert.match(first!.why, /a munkafája Egy commitjaiból indul/)
  await r.call('blue.answer', first!.id, true)
  await until(t, () => r.told().includes('Jóváhagyva'), 250)
  writeFileSync(path.join(a, 'commit.txt'), 'x\n')
  git(a, 'add', '-A')
  git(a, 'commit', '-q', '-m', 'work')
  writeFileSync(path.join(a, 'maradt.txt'), 'x\n')
  r.knobs.agents = r.knobs.agents.map((x) => ({ ...x, state: 'idle' }))
  await until(t, async () => (await r.asks()).length === 1, 10_000)
  const [ask] = await r.asks()
  assert.match(ask!.why, /Nem commitolt módosítások vannak abban a mappában, ahol a\(z\) Egy dolgozott \([^)]*\/a\).*ezek nélkül indul/)
  assert.equal(opened(r).length, 1)
  await r.call('blue.answer', ask!.id, true)
  await until(t, () => opened(r).length === 2, 250)
  assert.deepEqual(['commit.txt', 'maradt.txt'].map((f) => existsSync(path.join(home(r), 'a-blue-ketto', f))), [true, false])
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
  // BLUE's own tree: that can be undone, so nothing is asked.
  assert.deepEqual(opened(r)[1], { ...ALONE, folder: tree, from: folder })
  assert.deepEqual([(await r.asks()).length, /The work tree stays: it has uncommitted changes\./.test(await removes(r, w!.id)), existsSync(tree)], [0, true, true])
  git(tree, 'stash', '-u')
  assert.match(await removes(r, w!.id), /Work tree removed; branch blue\/kosar-/)
  assert.deepEqual([existsSync(tree), await works(r), (await r.asks()).length], [false, [], 0])
  assert.equal((await r.tool('remove_work', { id: w!.id })).isError, true)
}))

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
test('BLUE removes neither what the owner started nor what only an ignored file would lose', { skip }, (t) => rig(t, true, async (r) => {
  const folder = repo(r)
  writeFileSync(path.join(folder, '.gitignore'), 'out/\n')
  git(folder, 'add', '-A')
  git(folder, 'commit', '-q', '-m', 'ignore')
  r.knobs.projects = [{ name: 'Bolt', path: folder }]
  await r.tool('start_machine', { ...START, folder })
  const tree = path.join(home(r), 'bolt-blue-kosar')
  mkdirSync(path.join(tree, 'out'))
  writeFileSync(path.join(tree, 'out', 'film.mp4'), 'x\n')
  r.knobs.agents = []
  const [w] = await works(r)
  const kept = await removes(r, w!.id)
  assert.equal(existsSync(tree), true)
  assert.match(kept, /ignored files that exist only there: out\/\. Only the owner can remove it with them/)
  // The owner sees what it is, and removes it with a second yes to just that.
  type Answer = { removed: boolean; text: string; lost?: string; names?: string[] }
  const first = await r.call<Answer>('blue.workRemove', w!.id)
  assert.deepEqual(first.names, ['out/ (1 fájl)'])
  assert.deepEqual([first.removed, /: out\/\.$/.test(first.text), typeof first.lost], [false, true, 'string'])
  writeFileSync(path.join(tree, 'out', 'masik.mp4'), 'x\n')
  const changed = await r.call<Answer>('blue.workRemove', w!.id, first.lost)
  assert.deepEqual([changed.removed, changed.lost !== first.lost], [false, true])
  assert.equal((await r.call<Answer>('blue.workRemove', w!.id, changed.lost)).removed, true)
  assert.equal(existsSync(tree), false)

  const project = (await r.call<BlueWorkView>('blue.workView')).projects[1]!.id
  await r.call('blue.workStart', { project, task: 'Az enyém', kind: 'claude' })
  r.knobs.agents = []
  const [mine] = await works(r)
  assert.equal(mine!.startedBy, 'owner')
  // An older app did not write down who started it: it may be the owner's.
  const list = path.join(r.box, 'blue-trees.json')
  writeFileSync(list, readFileSync(list, 'utf8').replace(',"owners":true', ''))
  assert.equal((await works(r))[0]!.startedBy, undefined)
  const no = await r.tool('remove_work', { id: mine!.id })
  assert.deepEqual([no.isError, /You did not start this one/.test(said(no)), (await works(r)).length], [true, true, 1])
}))

test('a tree stays when another agent or a terminal is in it, also when the panel it was made for is closed', { skip }, (t) => rig(t, true, async (r) => {
  await r.tool('start_machine', { ...START, folder: repo(r) })
  const tree = path.join(home(r), 'bolt-blue-kosar')
  const own = r.knobs.agents.find((a) => a.own)!
  const { id } = (await works(r))[0]!
  // The panel of the first is closed while a second one works in its tree.
  r.knobs.agents = [{ ...own, folder: tree, state: 'idle' }, { ...own, id: 'tmux:default:%9', own: undefined, folder: tree }]
  await r.tool('close_machine', { id: own.id })
  assert.equal(r.did('close').length, 1)
  assert.equal(existsSync(tree), true)
  r.knobs.agents = []
  r.knobs.folders = null
  assert.match(await removes(r, id), /cannot be told now whether anyone works in it/)
  r.knobs.folders = [tree]
  assert.match(await removes(r, id), /a terminal is open in it/)
  r.knobs.folders = []
  r.knobs.terminals = [tree]
  assert.match(await removes(r, id), /a terminal is open in it/)
  assert.equal(existsSync(tree), true)
  r.knobs.terminals = []
  assert.match(await removes(r, id), /Work tree removed/)
}))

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
  // The words switch is off: neither its name nor its branch goes out, as with the panels. The computer's own card has them.
  assert.equal(ask!.title, 'Egy munkamenet törlése')
  assert.deepEqual([JSON.stringify(ask).includes(home(r)), /kos[aá]r/i.test(JSON.stringify(ask))], [false, false])
  assert.deepEqual((await r.asks()).map((a) => [a.title, a.details.some((d) => d.value.startsWith('blue/kosar-'))]), [['Munkamenet törlése: Kosár', true]])
  r.knobs.inbox.push({ id: id(11), kind: 'answer', text: 'yes', shop: null, ask: ask!.id })
  await until(t, () => !existsSync(tree))
  await until(t, () => r.told().includes('Work tree removed'))
  await r.call('blue.phone', false)
}))

test('without the owner\'s phone switch the new tools are closed after a phone message, like the others', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.phone', true)
  await until(t, async () => (await r.state()).run!.phone === true)
  for (const name of ['list_work', 'list_repos', 'remove_work']) assert.match(said(await r.tool(name, { id: 'x' })), /^Refused: the owner has written from the phone/)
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
  assert.equal(await r.call('blue.workCount'), 0)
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
  for (const [channel, ...args] of [['blue.workView'], ['blue.workCount'], ['blue.workStart', { project, task: 'x', kind: 'claude' }], ['blue.workContinue', id(1), 'x'], ['blue.workRemove', id(1)]] as const) {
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
  // So the page opens the chat of the agent that works on it, and gets that one.
  assert.equal(panel?.chat, true)
  r.phone.wanted = [agent!]
  await until(t, () => r.phone.chats.length > 0)
  assert.deepEqual([...new Set(r.phone.chats.map((c) => c.agent))], [agent])
  assert.equal(JSON.stringify(r.phone.chats).includes(home(r)), false)
  r.phone.wanted = undefined
  // The stand-in for GitHub writes the folder into the title of its pull request.
  assert.equal(JSON.stringify({ ...r.phone.state, messages: [], steps: [], pulls: [] }).includes(home(r)), false)
  await r.call('blue.machinePhoneWords', false)
  await until(t, () => r.phone.state?.panels !== undefined && r.phone.state.work === undefined && r.phone.state.pulls === undefined)
  r.knobs.skew += 60_000
  for (let i = 0; i < 5; i++) await settle()
  assert.equal(r.phone.state!.work, undefined)
  await r.call('blue.phone', false)
}))

test('BLUE gets all projects at once, and the phone their numbers only while it may show words, without a path', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhoneWords', true)
  const folder = repo(r)
  git(folder, 'remote', 'add', 'origin', 'https://github.com/pelda/bolt.git')
  writeFileSync(path.join(folder, 'uj.txt'), 'x')
  r.knobs.projects = [{ name: 'A boltom', path: folder }]
  await r.tool('start_machine', { ...START, folder })
  const { projects } = JSON.parse(said(await r.tool('list_repos'))) as { projects: Record<string, unknown>[] }
  assert.deepEqual(projects.map((p) => [p.name, p.folder, typeof p.unknown]), [['opus-5.6', '/home/teszt/trading/opus-5.6', 'string'], ['A boltom', folder, 'undefined']])
  const bolt = projects[1]!
  assert.deepEqual([bolt.repo, bolt.branch, bolt.uncommitted, bolt.ahead, (bolt.workTrees as { branch: string }[]).map((w) => w.branch.slice(0, 11))], ['pelda/bolt', 'main', 1, null, ['blue/kosar-']])
  // There is no gh here.
  assert.match(bolt.pulls as string, /gh program is not on this computer/)
  assert.equal((JSON.parse(said(await r.tool('list_repos', { project: 'boltom' }))) as { projects: unknown[] }).projects.length, 1)
  assert.match(said(await r.tool('list_repos', { project: 'nincs' })), /no such project.*A boltom/)
  assert.equal((await r.tool('list_repos', { project: 7 })).isError, true)

  await r.call('blue.phone', true)
  await until(t, () => r.phone.state?.repos !== undefined)
  assert.deepEqual(r.phone.state!.repos, [{ name: 'A boltom', repo: 'pelda/bolt', branch: 'main', uncommitted: 1, ahead: null, behind: null }])
  assert.equal(JSON.stringify({ ...r.phone.state, messages: [], pulls: [] }).includes(home(r)), false)
  await r.call('blue.machinePhoneWords', false)
  await until(t, () => r.phone.state?.panels !== undefined && r.phone.state.repos === undefined)
  await r.call('blue.phone', false)
}))

test('a task that has ended in a work tree is listed under the project the tree was made from', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhoneWords', true)
  const folder = repo(r)
  await r.tool('start_machine', { ...START, folder })
  // The owner's own agent works in that tree beside it.
  const tree = path.join(home(r), 'bolt-blue-kosar')
  r.knobs.agents = r.knobs.agents.map((a) => a.own ? { ...a, folder: tree } : a.id === agent(2).id ? { ...a, title: 'Sajat', folder: tree, state: 'working' } : a)
  await r.call('blue.phone', true)
  await until(t, () => r.phone.state?.panels?.some((p) => p.name === 'Sajat' && p.state === 'working') === true)
  r.knobs.agents = r.knobs.agents.map((a) => a.title === 'Sajat' ? { ...a, state: 'idle' } : a)
  // The app looks at the panels every few seconds, and twice.
  await until(t, () => { r.knobs.skew += 100; return r.phone.state?.done?.some((d) => d.name === 'Sajat') === true })
  assert.equal(r.phone.state!.done!.find((d) => d.name === 'Sajat')!.project, 'bolt')
  await r.call('blue.phone', false)
}))

test('while nobody has the phone page open git is not asked for it', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhoneWords', true)
  await r.tool('start_machine', { ...START, folder: repo(r) })
  writeFileSync(path.join(home(r), 'bolt-blue-kosar', 'uj.txt'), 'a\nb\n')
  mockClock(t)
  r.knobs.poll = 60
  await r.call('blue.phone', true)
  await until(t, () => r.phone.state?.work?.length === 1, 1000)
  for (let n = 0; n < 6; n++) {
    r.knobs.skew += 60_000
    await tick(t, 60_000)
    await settle()
  }
  assert.equal(r.phone.state!.work![0]!.added, 0)
  // Somebody opens it: what git says comes by itself.
  r.knobs.poll = 2
  await until(t, () => r.phone.state?.work?.[0]?.added === 2, 5000)
  await r.call('blue.phone', false)
}))

test('the phone never waits for git', { skip }, async (t) => {
  const box = mkdtempSync(path.join(tmpdir(), 'hg-')), before = process.env.PATH
  const hold = path.join(box, 'hold')
  writeFileSync(path.join(box, 'git'), `#!/bin/sh\nwhile [ -f '${hold}' ]; do sleep 0.05; done\nPATH='${before}'\nexec git "$@"\n`)
  chmodSync(path.join(box, 'git'), 0o755)
  process.env.PATH = `${box}:${before}`
  try {
    await rig(t, true, async (r) => {
      await r.call('blue.machinePhone', true)
      await r.call('blue.machinePhoneWords', true)
      await r.tool('start_machine', { ...START, folder: repo(r) })
      const tree = path.join(home(r), 'bolt-blue-kosar')
      const all = (state: string): void => { r.knobs.agents = r.knobs.agents.map((a) => ({ ...a, state, ...(a.own ? { folder: tree } : {}) })) }
      all('working')
      mockClock(t)
      await r.call('blue.phone', true)
      await until(t, () => r.phone.state?.work?.[0]?.state === 'working', 1000)
      for (let n = 0; n < 5; n++) await tick(t, 2000)
      writeFileSync(hold, '')
      r.knobs.skew += 21_000
      all('idle')
      await tick(t, 2000)
      // The clock stands still now, so whatever waits for git, even for a second, is still waiting.
      for (let n = 0; n < 15; n++) await settle()
      assert.equal(r.phone.state!.work![0]!.state, 'idle')
      rmSync(hold)
      await r.call('blue.phone', false)
    })
  } finally {
    process.env.PATH = before
    rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
})

test('a pull request whose checks GitHub never started may be merged, and the question says that none has run', { skip }, async (t) => {
  const box = mkdtempSync(path.join(tmpdir(), 'hgh-')), gh = path.join(box, 'gh')
  const pull = { number: 7, title: 'Kosár', headRefName: 'kosar', baseRefName: 'main', state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', reviewDecision: '', updatedAt: '', headRefOid: 'a'.repeat(40), author: { login: 'pelda' }, headRepository: { name: 'szamla' }, headRepositoryOwner: { login: 'pelda' },
    statusCheckRollup: [{ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl: 'https://github.com/pelda/szamla/actions/runs/1/job/5' }] }
  writeFileSync(gh, `#!/bin/sh\necho "$1 $2" >> '${box}/asked'\ncase "$1 $2" in\n  *annotations) cat '${box}/note' ;;\n  api*) echo '${JSON.stringify({ jobs: [{ id: 5, status: 'completed', conclusion: 'failure', steps: [], runner_id: 0, runner_name: '' }] })}' ;;\n  'pr view') echo '${JSON.stringify(pull)}' ;;\n  'pr list') echo '${JSON.stringify([pull])}' ;;\nesac\n`)
  const note = (...messages: string[]): void => writeFileSync(path.join(box, 'note'), JSON.stringify(messages.map((message) => ({ annotation_level: 'failure', message }))))
  note()
  chmodSync(gh, 0o755)
  try {
    await rig(t, true, async (r) => {
      const folder = repo(r)
      git(folder, 'remote', 'add', 'origin', 'https://github.com/pelda/szamla.git')
      git(folder, 'worktree', 'add', '-q', '-b', 'agent/gx', path.join(folder, '.worktrees', 'gx'))
      r.knobs.projects = [{ name: 'Bolt', path: folder }]
      const { projects } = JSON.parse(said(await r.tool('list_repos', { project: 'Bolt' }))) as { projects: Record<string, unknown>[] }
      assert.deepEqual([(projects[0]!.pulls as Record<string, unknown>[]).map((p) => [p.checks, p.failed, p.unstarted]), projects[0]!.otherWorkTrees], [[['no-checks', undefined, 1]], [{ folder: path.join(folder, '.worktrees', 'gx'), branch: 'agent/gx', uncommitted: 0 }]])
      // Without GitHub's own word that it refused to start it, it failed: a deployment rule leaves no steps and no runner either.
      assert.match(said(await r.tool('merge_pull', { folder, number: 7, why: 'Kész.' })), /1 of its GitHub checks failed\./)
      assert.equal((await r.asks()).length, 0)
      note('The job was not started because recent account payments have failed.')
      await r.tool('merge_pull', { folder, number: 7, why: 'Kész.' })
      const [ask] = await r.asks()
      assert.match(ask!.details.find((d) => d.label === 'GitHub-ellenőrzések')!.value, /^egyetlen ellenőrzés sem futott le rajta: a GitHub 1 ellenőrzést el sem indított/)
      assert.doesNotMatch(readFileSync(path.join(box, 'asked'), 'utf8'), /pr merge/)
      await r.call('blue.answer', ask!.id, true)
      await until(t, () => readFileSync(path.join(box, 'asked'), 'utf8').includes('pr merge'))
    }, { gh })
  } finally { rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) }
})

/** What BLUE Code gets to see, through the app's own socket. */
const screen = (r: Rig): Promise<CodeScreen> => new Promise((resolve, reject) => {
  request({ socketPath: path.join(r.box, 'blue', 'control.sock'), path: '/screen', agent: false }, (res) => {
    let text = ''
    res.setEncoding('utf8').on('data', (d: string) => { text += d }).on('end', () => resolve(JSON.parse(text) as CodeScreen))
  }).on('error', reject).end()
})
test('BLUE codes directly only after an exact local approval; undo preserves outside work', { skip }, (t) => rig(t, true, async (r) => {
  const folder = repo(r), file = path.join(folder, 'a.txt')
  const edit = (action: string, extra = {}) => r.tool('edit_machine', { folder, action, ...extra })
  const replace = () => edit('edit', { path: 'a.txt', before: 'egy', after: 'kettő' })
  const accept = async (action: string) => {
    const [ask] = await r.asks()
    assert.equal(ask!.action, action)
    await r.call('blue.answer', ask!.id, true)
  }
  assert.ok((await replace()).isError)
  await r.tool('inspect_machine', { folder })
  await accept('inspect')
  assert.ok((await replace()).isError) // protected base
  git(folder, 'checkout', '-qb', 'agent/test')
  assert.ok(!(await edit('checkpoint', { name: 'first' })).isError)
  for (const p of ['../other', '.env', '/etc/passwd']) assert.ok((await edit('edit', { path: p, before: '', after: 'x' })).isError)
  const hash = (s: string): string => createHash('sha256').update(s).digest('hex'), egy = hash('egy\n'), ketto = hash('kettő\n')
  // What /fix --auto of BLUE Code may commit: nothing while the card waits, though the step is done by then, and nothing after a no.
  await replace()
  assert.deepEqual([(await screen(r)).steps.at(-1)!.state, (await screen(r)).written], ['done', []])
  await r.call('blue.answer', (await r.asks())[0]!.id, false)
  await settle()
  assert.deepEqual((await screen(r)).written, [])
  await replace()
  assert.equal(readFileSync(file, 'utf8'), 'egy\n')
  await accept('edit')
  await until(t, () => readFileSync(file, 'utf8') === 'kettő\n')
  await until(t, async () => (await screen(r)).written!.length === 1)
  const { id: _, ...first } = (await screen(r)).written![0]!
  assert.deepEqual(first, { folder: realpathSync(folder), file: 'a.txt', was: egy, is: ketto })
  assert.equal(r.did('open').length, 0)
  await edit('edit', { path: 'new.ts', before: '', after: 'export const a = 1' })
  await accept('edit')
  await until(t, () => existsSync(path.join(folder, 'new.ts')))
  await edit('undo')
  await accept('edit')
  await until(t, () => !existsSync(path.join(folder, 'new.ts')))
  await until(t, async () => (await screen(r)).written!.length === 3)
  assert.deepEqual((await screen(r)).written!.slice(1).map((w) => [w.file, w.was, w.is, w.back]), [['new.ts', null, hash('export const a = 1'), undefined], ['new.ts', hash('export const a = 1'), null, true]])
  git(folder, 'checkout', '-qb', 'agent/other')
  assert.ok(!(await edit('checkpoint', { name: 'first' })).isError)
  assert.ok((await edit('undo')).isError)
  git(folder, 'checkout', '-q', 'agent/test')
  await r.tool('inspect_machine', { folder: repo(r, 'second') })
  await accept('inspect')
  await r.tool('inspect_machine', { folder })
  await accept('inspect')
  await edit('restore', { name: 'first' })
  await accept('edit')
  await until(t, () => readFileSync(file, 'utf8') === 'egy\n')
  await replace()
  writeFileSync(file, 'manual')
  await assert.rejects(accept('edit'), /Nem sikerült/)
  await settle()
  assert.equal(readFileSync(file, 'utf8'), 'manual')
}))

test('inspect_machine reads the approved folder only, even when automatic actions are on', { skip }, (t) => rig(t, true, async (r) => {
  r.knobs.ego = true
  writeFileSync(path.join(r.box, 'spaces.json'), JSON.stringify({ spaces: [] }))
  assert.equal(said(await r.tool('list_browser')), '[]')
  assert.match(said(await r.tool('list_machine')), /"collisions"/)
  assert.deepEqual(await r.asks(), [])
  const folder = repo(r)
  const inspect = (file = '') => r.tool('inspect_machine', { folder, path: file })
  writeFileSync(path.join(folder, '.env'), 'private')
  symlinkSync(path.join(home(r), 'blue'), path.join(folder, 'outside'))
  assert.doesNotMatch(said(await inspect('a.txt')), /egy/)
  const [ask] = await r.asks()
  assert.equal(ask!.action, 'inspect')
  await r.call('blue.answer', ask!.id, true)
  const list = said(await inspect())
  assert.match(list, /a\.txt/)
  assert.doesNotMatch(list, /outside|\.env|\.git/)
  assert.match(said(await inspect('a.txt')), /egy/)
  for (const file of ['../blue/state.json', 'outside/state.json', '.env', '/etc/passwd']) assert.ok((await inspect(file)).isError)
  await r.tool('inspect_machine', { folder: repo(r, 'other') })
  assert.equal((await r.asks())[0]!.action, 'inspect')
}))

test('BLUE looks at all repositories at once, and its tools for them are there in the same runs as git_folder', () => {
  const names = MACHINE_TOOLS.map((x) => x.name)
  assert.ok(names.includes('list_repos') && names.includes('git_folder'))
  assert.match(bluePrompt(null, true), /call list_repos once, not folder by folder/)
  assert.match(bluePrompt(null, true), /Never a force-push, and never a merge without merge_pull/)
  assert.doesNotMatch(bluePrompt(null), /list_repos/)
})

test('BLUE hears what a new tree does not have, and where the result has to be', () => {
  const said = bluePrompt(null, true)
  assert.match(said, /What git ignores \(\.env, node_modules\) is not in a new tree\./)
  assert.match(said, /Have the agent commit its work there, and tell the owner the branch or pull request/)
})
