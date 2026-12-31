// A plan over a restart: what is kept of it, and that nothing of it begins again without a new yes.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { MachineAgent } from './machine'
import { afterRestart, createPlanStore, KEPT_MS, sameMark, type KeptPlan } from './plan-store'
import { mockClock, repoIn, rig, settle, skip, until, type Rig } from './rig.test'

const ACCOUNT = 'a'.repeat(32)
const OF = { run: 'r1', shop: 'bolt', now: 5000 }
const kept = (): KeptPlan => ({ run: 'r1', shop: 'bolt', at: 1000, title: 'Cél', steps: [
  { step: { name: 'Egy', program: 'claude', folder: '/tmp/a', task: 'x' }, state: 'working', agent: 'tmux:default:%5', pid: 50, mark: { top: '/tmp/a', head: null, dirty: {} } },
  { step: { name: 'Kettő', program: 'codex', folder: '/tmp/b', task: 'y', after: [0] }, state: 'waiting', agent: null }
] })

test('the file: private, and only of this account, run, shop and day', { skip: process.platform === 'win32' }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'plan-'))
  try {
    const store = createPlanStore({ dir, log: () => undefined }), file = path.join(dir, `plan-${ACCOUNT}.json`)
    assert.equal(store.write(ACCOUNT, kept()), true)
    assert.equal(statSync(file).mode & 0o777, 0o600)
    assert.deepEqual(readdirSync(dir), [path.basename(file)])
    assert.deepEqual(store.read(ACCOUNT, OF), kept())
    for (const other of [{ run: 'r2' }, { shop: 'masik' }, { now: 1000 + KEPT_MS + 1 }, { now: 999 }]) assert.equal(store.read(ACCOUNT, { ...OF, ...other }), null)
    assert.equal(store.read('b'.repeat(32), OF), null)
    assert.equal(store.read('../x', OF), null)
    const good = readFileSync(file, 'utf8')
    // Copied from another account's, cut in two, and with a field that is not what it should be.
    writeFileSync(path.join(dir, `plan-${'b'.repeat(32)}.json`), good)
    assert.equal(store.read('b'.repeat(32), OF), null)
    for (const bad of [good.slice(0, 80), '', 'null', good.replace('"waiting"', '"new"'), good.replace('"after":[0]', '"after":[1]'), good.replace('"pid":50', '"pid":"50"'), good.replace('"task":"y"', '"task":7')]) {
      assert.notEqual(bad, good)
      writeFileSync(file, bad)
      assert.equal(store.read(ACCOUNT, OF), null, bad.slice(0, 40))
    }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('a full disk leaves no older state behind', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'plan-'))
  try {
    createPlanStore({ dir, log: () => undefined }).write(ACCOUNT, kept())
    const full = createPlanStore({ dir, log: () => undefined, write: () => { throw new Error('ENOSPC') } })
    assert.equal(full.write(ACCOUNT, kept()), true)
    assert.deepEqual(readdirSync(dir), [])
    // Where it cannot be taken away either, the caller hears it.
    mkdirSync(path.join(dir, `plan-${ACCOUNT}.json`))
    assert.equal(full.write(ACCOUNT, kept()), false)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('only the very same agent goes on; of any other nobody knows', () => {
  const it: MachineAgent = { id: 'tmux:default:%5', kind: 'claude', title: 'Egy', where: 'a', state: 'idle', pid: 50 }
  const of = (agents: MachineAgent[] | null, k = kept()) => { const x = afterRestart(k, agents); return [x.steps.map((s) => s.state), x.unknown] }
  assert.deepEqual(of([it]), [['working', 'waiting'], []])
  for (const agents of [[], null, [{ ...it, pid: 51 }], [{ ...it, kind: 'codex' as const }], [{ ...it, pid: undefined }]]) assert.deepEqual(of(agents), [['done', 'waiting'], [0]])
  assert.equal(afterRestart(kept(), []).steps[0]!.check!.ok, null)
  const cut = kept()
  Object.assign(cut.steps[0]!, { state: 'waiting', agent: null, opening: true })
  assert.deepEqual(of([it], cut), [['done', 'waiting'], [0]])
  const mark = { top: '/a', head: 'h', dirty: { x: '1' } }
  assert.deepEqual([sameMark(mark, { ...mark }), sameMark(mark, { ...mark, head: 'i' }), sameMark(mark, { ...mark, dirty: { x: '2' } }), sameMark(mark, { ...mark, dirty: { y: '1' } }), sameMark(null, null)], [true, false, false, false, false])
})

// ── Through the app ─────────────────────────────────────────────────────────

const STEPS = [
  { name: 'Egy', program: 'claude', folder: '/tmp/bolt-a', task: 'Első' },
  { name: 'Kettő', program: 'claude', folder: '/tmp/bolt-b', task: 'Második', after: [0] },
  { name: 'Három', program: 'codex', folder: '/tmp/bolt-c', task: 'Harmadik', after: [0] }
]
const states = async (r: Rig): Promise<string[] | undefined> => (await r.state()).run!.plan?.steps.map((s) => s.state)
const files = (r: Rig): string[] => readdirSync(path.join(r.box, 'blue')).filter((f) => /^plan-/.test(f))
const onDisk = (r: Rig): { at: number; account: string; steps: { state: string; agent: string | null; opening?: true }[] } => JSON.parse(readFileSync(path.join(r.box, 'blue', files(r)[0]!), 'utf8'))
const opened = (r: Rig): string[] => r.did('open').map((c) => (c[1] as { name: string }).name)
async function begin(t: TestContext, r: Rig, steps: unknown[] = STEPS, step = 0): Promise<void> {
  const said = await r.tool('propose_plan', { title: 'Cél', steps })
  assert.equal(said.isError, undefined, said.content[0]!.text)
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, async () => (await states(r))?.[0] === 'working', step)
}
const card = async (t: TestContext, r: Rig) => { await until(t, async () => (await r.asks()).length === 1); return (await r.asks())[0]! }

test('two restarts in a row: the waiting steps stand behind one card, and one new yes lets them go on', { skip }, (t) => rig(t, true, async (r) => {
  // On the real clock: a mocked one could not clear what the closed app had set before it, and the process would never end.
  await begin(t, r)
  assert.deepEqual(onDisk(r).steps.map((s) => [s.state, !!s.agent, s.opening]), [['working', true, undefined], ['waiting', false, undefined], ['waiting', false, undefined]])
  const { at } = onDisk(r)
  for (let i = 0; i < 2; i++) {
    await r.restart()
    const ask = await card(t, r)
    assert.deepEqual([ask.action, ask.steps!.map((s) => s.name)], ['plan', ['Kettő', 'Három']])
    assert.match(ask.why, /újraindult.*korábbi igened már nem érvényes.*megbízhatónak/)
    assert.deepEqual(await states(r), ['working', 'waiting', 'waiting'])
    assert.equal(onDisk(r).at, at)
  }
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await settle()
  assert.deepEqual(opened(r), ['Egy'])
  // The folder is no repository, so its end cannot be checked: that is asked as ever.
  r.knobs.agents = r.knobs.agents.map((a) => ({ ...a, state: 'idle' }))
  // The app looks at its agents every ten seconds.
  await new Promise((done) => setTimeout(done, 10_000))
  await until(t, async () => (await states(r))?.[0] === 'done' && (await r.asks()).length === 1)
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, () => opened(r).length === 3)
  assert.deepEqual(opened(r), ['Egy', 'Kettő', 'Három'])
}))

test('an agent that is gone, or another one in its panel: nobody knows, and the one yes names it', { skip }, (t) => rig(t, true, async (r) => {
  await begin(t, r)
  r.knobs.agents = r.knobs.agents.map((a) => a.own ? { ...a, pid: 9999 } : a)
  await r.restart()
  const ask = await card(t, r)
  assert.match(ask.why, /Nincs ellenőrizve: Egy/)
  assert.match((await r.state()).run!.plan!.steps[0]!.check!.text, /nem tudni, elkészült-e/)
  await settle()
  assert.deepEqual(opened(r), ['Egy'])
  await r.call('blue.answer', ask.id, true)
  await until(t, () => opened(r).length === 3)
  assert.deepEqual(opened(r), ['Egy', 'Kettő', 'Három'])
}))

test('the app ends between opening an agent and writing it down: no second one is opened', { skip }, (t) => rig(t, true, async (r) => {
  let release!: () => void
  r.knobs.hold = new Promise((done) => { release = done })
  await r.tool('propose_plan', { title: 'Cél', steps: STEPS })
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, () => opened(r).length === 1)
  assert.deepEqual(onDisk(r).steps.map((s) => [s.state, s.opening]), [['waiting', true], ['waiting', undefined], ['waiting', undefined]])
  await r.restart()
  const ask = await card(t, r)
  release()
  assert.deepEqual([ask.steps!.map((s) => s.name), await states(r)], [['Kettő', 'Három'], ['done', 'waiting', 'waiting']])
  await r.call('blue.answer', ask.id, true)
  await until(t, () => opened(r).length === 3)
  assert.deepEqual(opened(r), ['Egy', 'Kettő', 'Három'])
}))

test('no discards what is left, also for the next start; so does stop', { skip }, (t) => rig(t, true, async (r) => {
  await begin(t, r)
  await r.restart()
  await r.call('blue.answer', (await card(t, r)).id, false)
  assert.deepEqual(await states(r), ['working', 'failed', 'failed'])
  await r.restart()
  await settle()
  assert.deepEqual([(await r.asks()).length, await states(r), opened(r)], [0, ['working', 'failed', 'failed'], ['Egy']])
  await r.call('blue.stop')
  assert.deepEqual(files(r), [])
}))

for (const [what, spoil] of [
  ['damaged', (r) => writeFileSync(path.join(r.box, 'blue', files(r)[0]!), '{"version":1,')],
  ['too old', (r) => { r.knobs.skew += KEPT_MS + 60_000 }],
  ['another account\'s', (r) => { r.knobs.token = 'masik-kulcs' }]
] as [string, (r: Rig) => void][]) test(`a file that is ${what} starts nothing and shows no card`, { skip }, (t) => rig(t, true, async (r) => {
  await begin(t, r)
  assert.equal(files(r).length, 1)
  spoil(r)
  await r.restart()
  await until(t, async () => (await states(r))?.[1] === 'failed')
  await settle()
  assert.deepEqual([(await r.asks()).length, await states(r), opened(r), files(r)], [0, ['working', 'failed', 'failed'], ['Egy'], []])
}))

test('where the state cannot be written, no agent is opened', { skip }, (t) => rig(t, true, async (r) => {
  await r.tool('propose_plan', { title: 'Cél', steps: STEPS })
  const state = JSON.parse(readFileSync(path.join(r.box, 'blue', 'state.json'), 'utf8')) as { account: string }
  mkdirSync(path.join(r.box, 'blue', `plan-${state.account}.json`))
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  assert.match((await card(t, r)).why, /Nem tudom elmenteni/)
  assert.deepEqual(opened(r), [])
}))

test('a passed check counts after a restart only for the same work tree', { skip }, (t) => rig(t, true, async (r) => {
  const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'init.defaultBranch=main', ...args], { cwd, stdio: 'pipe' }).toString()
  const folder = path.join(realpathSync(r.box), 'bolt')
  mkdirSync(folder)
  git(folder, 'init', '-q')
  writeFileSync(path.join(folder, 'a.txt'), 'egy\n')
  git(folder, 'add', '.')
  git(folder, 'commit', '-q', '-m', 'first')
  mockClock(t)
  await begin(t, r, [{ ...STEPS[0], folder }, { ...STEPS[1], after: undefined }, { ...STEPS[2], after: [0, 1] }], 250)
  await until(t, async () => (await states(r))?.[1] === 'working', 250)
  const tree = (r.did('open')[0]![1] as { folder: string }).folder
  assert.equal(existsSync(tree), true)
  writeFileSync(path.join(tree, 'a.txt'), 'kettő\n')
  r.knobs.agents = r.knobs.agents.map((a) => a.title === 'Egy' ? { ...a, state: 'idle' } : a)
  await until(t, async () => (await states(r))?.[0] === 'done', 10_000)
  const check = async () => (await r.state()).run!.plan!.steps[0]!.check!
  const first = await check()
  assert.equal(first.ok, true, first.text)
  // The real clock again: the mocked one cannot clear what the app had set before it, and the process would never end.
  t.mock.timers.reset()
  await r.restart()
  await card(t, r)
  assert.deepEqual(await check(), first)
  // Left in the middle of a merge while the app was closed: the old "passed" is worth nothing, and what waits for it never starts.
  writeFileSync(path.join(tree, 'a.txt'), '<<<<<<< a\negy\n=======\nkettő\n>>>>>>> b\n')
  await r.restart()
  await until(t, async () => (await states(r))?.[2] === 'failed')
  assert.equal((await check()).ok, false)
  assert.deepEqual([(await r.asks()).length, opened(r).length], [0, 2])
}))

test('with an allowed test a tree that changed while the app was closed is not settled, and the card names the step', { skip }, (t) => rig(t, true, async (r) => {
  const folder = repoIn(r, 'bolt')
  mockClock(t)
  writeFileSync(path.join(r.box, 'command'), 'echo "Ezen a gépen fut: x." >&2\necho "# pass 3"\n')
  await r.tool('propose_test', { folder, command: 'npm test' })
  // It ends when BLUE was told, which waits for the mocked clock.
  void r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, () => r.told().includes('Jóváhagyva'), 250)
  await begin(t, r, [{ ...STEPS[0], folder }, { ...STEPS[1], after: undefined }, { ...STEPS[2], after: [0, 1] }], 250)
  await until(t, async () => (await states(r))?.[1] === 'working', 250)
  const tree = (r.did('open')[0]![1] as { folder: string }).folder
  writeFileSync(path.join(tree, 'a.txt'), 'kettő\n')
  r.knobs.agents = r.knobs.agents.map((a) => a.title === 'Egy' ? { ...a, state: 'idle' } : a)
  await until(t, async () => (await states(r))?.[0] === 'done', 10_000)
  const check = async () => (await r.state()).run!.plan!.steps[0]!.check!
  const first = await check()
  assert.equal(first.ok, true, first.text)
  assert.match(first.text, /3 sikeres/)
  t.mock.timers.reset()
  await r.restart()
  assert.doesNotMatch((await card(t, r)).why, /Nincs ellenőrizve/)
  assert.deepEqual(await check(), first)
  writeFileSync(path.join(tree, 'a.txt'), 'három\n')
  await r.restart()
  assert.match((await card(t, r)).why, /Nincs ellenőrizve: Egy/)
  assert.equal((await check()).ok, null)
  assert.match((await check()).text, /Nem futott le a teszt/)
}))
