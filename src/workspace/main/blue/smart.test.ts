// The guards around what BLUE knows and does by itself: waiting plan steps, room, notes, rules, times, earlier work.
// The agents and tmux are stand-ins; git is the real one, in the test's own folder.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BlueHistoryHit, BlueMachineAsk, BlueMachineView, BluePlanStep, BlueRun, WorkspaceMainContext } from '../../types'
import { RUNNING_MAX } from './limits'
import { REPAIR_TEXT } from './check'
import { MAX_WORKERS, parseSaved } from './logic'
import { createOwner } from './owner'
import { phoneView } from './phone'
import { because } from './sent'
import { createPlan } from './plan'
import { agent, mockClock, rig, skip, tick, until, type Rig } from './rig.test'

const HOUR = 3_600_000
const ONE = { id: 'tmux:default:%1' }
const START = { kind: 'claude', folder: '', name: 'Javító', task: 'Javítsd ki a hibát' }
const ORDERS = { name: 'haszno_list_orders', args: {}, why: 'x' }
/** The hash of the rig's key, as the app makes it. */
const ACCOUNT = createHash('sha256').update('haszno_kulcs').digest('hex').slice(0, 32)

function repo(r: Rig, name: string): string {
  const folder = path.join(realpathSync(r.box), name)
  mkdirSync(folder)
  const git = (...args: string[]): void => void execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'init.defaultBranch=main', ...args], { cwd: folder, stdio: 'ignore' })
  git('init', '-q')
  writeFileSync(path.join(folder, 'a.txt'), 'egy\n')
  git('add', 'a.txt')
  git('commit', '-q', '-m', 'first')
  return folder
}
const step = (name: string, folder: string, more: Record<string, unknown> = {}): Record<string, unknown> => ({ name, program: 'claude', folder, task: `Feladat: ${name}`, ...more })
const states = async (r: Rig): Promise<string[] | undefined> => (await r.state()).run!.plan?.steps.map((s) => s.state)
const opened = (r: Rig): string[] => r.did('open').map((c) => (c[1] as { name: string }).name)
const card = async (r: Rig): Promise<BlueMachineAsk | undefined> => (await r.asks()).find((a) => a.action === 'plan')
async function approve(t: TestContext, r: Rig, steps: unknown[]): Promise<void> {
  assert.equal((await r.tool('propose_plan', { title: 'Cél', steps })).isError, undefined)
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  // The app types into BLUE's panel with a short wait, so the mocked clock has to move.
  await until(t, () => r.told().includes('Jóváhagyva'), 250)
}
const allIdle = (r: Rig): void => { r.knobs.agents = r.knobs.agents.map((a) => ({ ...a, state: 'idle' })) }
/** Egy, and Kettő that waits for it, in two repositories. */
const chain = (r: Rig): unknown[] => [step('Egy', repo(r, 'a')), step('Kettő', repo(r, 'b'), { after: [0] })]
/** Something new in the work tree the step got. */
const work = (r: Rig, tree = 'a-blue-egy'): void => writeFileSync(path.join(r.box, tree, 'uj.txt'), 'kész\n')

test('a step behind another starts only after the app\'s check of that one passed', { skip }, (t) => rig(t, false, async (r) => {
  mockClock(t)
  await approve(t, r, chain(r))
  assert.deepEqual([opened(r), await states(r)], [['Egy'], ['working', 'waiting']])
  work(r)
  allIdle(r)
  await until(t, () => opened(r).length === 2, 10_000)
  assert.equal((await r.state()).run!.plan!.steps[0]!.check!.ok, true)
  assert.match(r.told(), /App check: no problem seen/)
}))

for (const expectChanges of [true, false]) test(`Smart Autopilot evaluates an empty worktree by the assignment: changes expected ${expectChanges}`, { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  const result = await r.tool('start_machine', { ...START, folder: repo(r, 'solo'), expectChanges, task: expectChanges ? START.task : 'Csak nézd át.' })
  assert.equal(result.isError, undefined, result.content[0]?.text)
  const [ask] = await r.asks()
  if (ask) await r.call('blue.answer', ask.id, true)
  await until(t, () => opened(r).length === 1, 250)
  allIdle(r)
  await until(t, () => r.told().includes('Megállt, akit követsz'), 10_000)
  if (expectChanges) assert.match(r.told(), /App check: PROBLEM.*changed_files=0/)
  else assert.doesNotMatch(r.told(), /App check: PROBLEM/)
  assert.equal((await r.state()).run!.tasks?.at(-1)?.standalone, expectChanges || undefined)
  assert.equal((await r.state()).run!.tasks?.at(-1)?.state, expectChanges ? 'failed' : 'done')
  assert.deepEqual(opened(r), [START.name])
}, { state: { machineTerminal: true, machineAuto: true } }))

for (const fixed of [true, false]) test(`Smart Autopilot checks the same assignment after one repair, fixed: ${fixed}`, { skip }, async (t) => {
  const box = mkdtempSync(path.join(tmpdir(), 'repair-')), gh = path.join(box, 'gh')
  t.after(() => rmSync(box, { recursive: true, force: true }))
  const jobs = [{ id: 101, status: 'completed', conclusion: 'failure', runner_id: 1, runner_name: 'ci', steps: [{ name: 'Run pnpm test --run', conclusion: 'failure' }] }]
  writeFileSync(gh, `#!/bin/sh\nif [ "$1" = api ]; then echo '${JSON.stringify({ jobs })}'; else cat "$0.pr"; fi\n`, { mode: 0o755 })
  await rig(t, true, async (r) => {
    mockClock(t)
    const folder = repo(r, 'fix')
    await r.tool('start_machine', { ...START, folder, expectChanges: true })
    const [ask] = await r.asks()
    if (ask) await r.call('blue.answer', ask.id, true)
    await until(t, async () => opened(r).length === 1 && (await r.state()).run!.tasks?.at(-1)?.standalone === true, 250)
    const cwd = (r.did('open')[0]![1] as { folder: string }).folder
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8' }).trim()
    git('config', 'remote.origin.url', 'https://github.com/acme/repair.git')
    writeFileSync(path.join(cwd, 'a.txt'), 'fix')
    git('commit', '-am', 'fix')
    writeFileSync(gh + '.pr', JSON.stringify({ state: 'OPEN', headRefOid: git('rev-parse', 'HEAD'), statusCheckRollup: [
      { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl: 'https://github.com/acme/repair/actions/runs/99/job/101' }
    ] }))
    allIdle(r)
    await until(t, () => r.told().includes('Megállt, akit követsz'), 10_000)
    assert.ok(r.told().includes(REPAIR_TEXT), r.told())
    const task = (await r.state()).run!.tasks!.at(-1)!
    await r.tool('message_machine', { id: task.agent, text: 'Kérlek, ' + REPAIR_TEXT })
    await until(t, () => r.did('send').length === 1, 250)
    if (fixed) {
      writeFileSync(path.join(cwd, 'a.txt'), 'repaired')
      git('commit', '-am', 'repair')
      writeFileSync(gh + '.pr', JSON.stringify({ state: 'OPEN', headRefOid: git('rev-parse', 'HEAD'), statusCheckRollup: [{ state: 'SUCCESS' }] }))
    }
    allIdle(r)
    await until(t, () => r.told().includes(fixed ? 'App check: no problem seen' : 'do not retry'), 10_000)
    const end = (await r.state()).run!.tasks!.at(-1)!
    assert.deepEqual([end.id, end.state], [task.id, fixed ? 'done' : 'failed'])
    assert.equal(r.told().split(REPAIR_TEXT).length, 2)
  }, { gh, state: { machineTerminal: true, machineAuto: true } })
})

const free = (n: number, folder: string, more = {}) => agent(n, { state: 'idle', folder, ...more })
test('a plan gives its steps to free panels that are open, and opens one only where none is named', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  const a = repo(r, 'a')
  r.knobs.agents = [free(1, a), agent(2, { folder: '/tmp/masik' })]
  const given = { name: 'Egy', agent: ONE.id, task: 'Írd meg.' }
  const other = step('Kettő', repo(r, 'b'))
  const propose = async (...steps: unknown[]): Promise<boolean> => (await r.tool('propose_plan', { title: 'Cél', steps })).isError === true
  for (const wrong of [{ ...given, agent: 'tmux:default:%2' }, { ...given, agent: 'tmux:default:%9' }, { ...given, ownTree: true }]) assert.equal(await propose(wrong, other), true)
  assert.equal(await propose(given, { ...given, name: 'Kettő' }), true)
  assert.equal(await propose(given, other), false)
  const ask = (await card(r))!
  assert.deepEqual([ask.steps![0]!.folder, ask.steps![0]!.panel, r.did('send').length], [a, 'Agent 1', 0])
  assert.match(ask.why, /1 szabad, már nyitott paneledben futó ügynöknek .* és 1 új panelt nyitna/)
  await r.call('blue.answer', ask.id, true)
  await until(t, () => r.told().includes('Jóváhagyva'), 250)
  assert.deepEqual([r.did('send').map((c) => c[1]), opened(r), await states(r)], [[ONE.id], ['Kettő'], ['working', 'working']])
  assert.match(String(r.did('send')[0]![2]), /jóváhagyott terv feladata neked: Írd meg\./)
}))

test('a panel that got busy, or belongs to another agent by now, does not get the task', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  r.knobs.agents = [free(1, repo(r, 'a'), { pid: 11 }), free(2, repo(r, 'b'), { pid: 12 })]
  const steps = [1, 2].map((n) => ({ name: `L${n}`, agent: `tmux:default:%${n}`, task: 'Csináld.' }))
  assert.equal((await r.tool('propose_plan', { title: 'Cél', steps })).isError, undefined)
  const first = (await card(r))!.id
  r.knobs.agents = [{ ...r.knobs.agents[0]!, pid: 99 }, { ...r.knobs.agents[1]!, state: 'working' }]
  await r.call('blue.answer', first, true)
  await until(t, () => r.told().includes('foglalt'), 250)
  assert.deepEqual([r.did('send').length, await states(r)], [0, ['failed', 'waiting']])
  r.knobs.agents = r.knobs.agents.map((x) => ({ ...x, state: 'idle' }))
  void r.call('blue.answer', (await card(r))!.id, true)
  await until(t, () => r.did('send').length === 1, 250)
  assert.equal(r.did('send')[0]![1], 'tmux:default:%2')
  await until(t, async () => (await states(r))![1] === 'working', 250)
  // The owner's panel is not BLUE's to close, but BLUE can let go of the step.
  assert.equal((await r.tool('close_machine', { id: 'tmux:default:%2' })).isError, undefined)
  assert.deepEqual([await states(r), r.did('close').length], [['failed', 'failed'], 0])
}))

test('in the owner\'s own panel the yes covers later messages only while it is free', { skip }, (t) => rig(t, false, async (r) => {
  mockClock(t)
  r.knobs.agents = [free(1, repo(r, 'a'), { pid: 11 })]
  await approve(t, r, [{ name: 'Egy', agent: ONE.id, task: 'Írd meg.' }, step('Kettő', repo(r, 'b'))])
  const more = async (text: string): Promise<number> => {
    let over = false
    void r.tool('message_machine', { ...ONE, text }).then(() => { over = true })
    await until(t, () => over, 250)
    return (await r.asks()).length
  }
  assert.deepEqual([await more('Még ezt is.'), r.did('send').length], [0, 2])
  r.knobs.agents = r.knobs.agents.map((x) => ({ ...x, state: 'working' }))
  assert.deepEqual([await more('És ezt.'), r.did('send').length], [1, 2])
}))

test('a run with a plan ends with a word on the goal, and BLUE is sent back to it once', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  await approve(t, r, [step('Egy', repo(r, 'a')), step('Kettő', repo(r, 'b'))])
  work(r)
  allIdle(r) // and nothing changed for the second one
  await until(t, () => r.told().includes('minden ügynöke megállt'), 10_000)
  const end = async (more: Record<string, unknown>): Promise<string | null> => {
    const x = await r.tool('finish_run', { summary: 'Kész.', ...more })
    return x.isError ? JSON.stringify(x.content) : null
  }
  assert.match((await end({}))!, /goal .* and proof are required/)
  assert.match((await end({ goal: 'met', proof: 'Lefutott.' }))!, /found a problem in them: Kettő/)
  assert.equal(await end({ goal: 'met', proof: 'A második csak utánanézett.' }), null)
  assert.equal((await r.state()).run!.summary, 'A cél megvan: A második csak utánanézett.\nEzek a lépések nem készültek el, vagy az app ellenőrzése problémát látott bennük: Kettő.\n\nKész.')
}))

test('a check that found a problem stops the steps behind it', { skip }, (t) => rig(t, false, async (r) => {
  mockClock(t)
  await approve(t, r, chain(r))
  allIdle(r) // and nothing changed in its folder
  await until(t, () => r.told().includes('minden ügynöke megállt'), 10_000)
  assert.deepEqual([opened(r), await states(r), await card(r)], [['Egy'], ['done', 'failed'], undefined])
}))

test('what could not be checked needs a new yes, and no is final', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  const plain = [step('Egy', path.join(r.box, 'x')), step('Kettő', path.join(r.box, 'y'), { after: [0] })]
  await approve(t, r, plain)
  allIdle(r)
  await until(t, () => r.told().includes('új igene kell'), 10_000)
  assert.deepEqual([opened(r), (await card(r))!.steps!.map((s) => s.name)], [['Egy'], ['Kettő']])
  assert.equal((await r.tool('finish_run', { summary: 'Kész.' })).isError, true)
  let answered = false
  void r.call('blue.answer', (await card(r))!.id, false).then(() => { answered = true })
  await until(t, () => answered, 250)
  assert.deepEqual([opened(r), await states(r)], [['Egy'], ['done', 'failed']])
}))

test('after shop data was read, or twelve hours, a later step waits for a new yes', { skip }, async (t) => {
  for (const spoil of [async (r: Rig) => { await r.tool('use_haszno', ORDERS) }, async (r: Rig) => { r.knobs.skew += 13 * HOUR }]) {
    await rig(t, false, async (r) => {
      mockClock(t)
      await approve(t, r, chain(r))
      await spoil(r)
      work(r)
      allIdle(r)
      await until(t, async () => !!await card(r), 10_000)
      assert.deepEqual(opened(r), ['Egy'])
      await r.call('blue.answer', (await card(r))!.id, true)
      await until(t, () => opened(r).length === 2, 250)
    })
  }
})

test('without room nothing new starts: start_machine says why, a plan step waits and is tried again', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  r.knobs.free = 0
  const refused = await r.tool('start_machine', { ...START, folder: r.box })
  assert.match(refused.content[0]!.text!, /Not enough memory/)
  assert.match((await r.state()).limit!, /memória/)
  await approve(t, r, [step('Egy', path.join(r.box, 'x')), step('Kettő', path.join(r.box, 'y'))])
  assert.deepEqual([opened(r), await states(r)], [[], ['waiting', 'waiting']])
  r.knobs.free = null
  await until(t, () => opened(r).length === 2, 30_000)
}))

test('a late memory refusal leaves a plan step waiting for the next check', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  r.knobs.unopened = because('room', new Error('Kevés a szabad memória.'))
  await approve(t, r, [step('Egy', path.join(r.box, 'x')), step('Kettő', path.join(r.box, 'y'))])
  assert.deepEqual(await states(r), ['waiting', 'waiting'])
  assert.match((await r.state()).limit!, /memória/)
  delete r.knobs.unopened
  await until(t, async () => (await states(r))?.every((s) => s === 'working') === true, 30_000)
}))

test('eight workers at most, none without room, and the phone\'s state takes them all', { skip }, (t) => rig(t, false, async (r) => {
  const start = async (n: number): Promise<string> => (await r.tool('start_agent', { name: `Oldal ${n}`, page: `oldal-${n}`, task: 'x' })).content[0]!.text!
  r.knobs.free = 0
  assert.match(await start(1), /Not enough memory/)
  assert.match((await r.state()).limit!, /memória/)
  r.knobs.free = 2 * 1024 ** 3
  assert.match(await start(1), /^Started/)
  assert.match(await start(2), /Not enough memory/)
  assert.match((await r.state()).limit!, /egyszerre csak egy/)
  r.knobs.free = 0
  assert.match(await start(2), /Not enough memory/)
  r.knobs.free = null
  for (let n = 2; n <= 8; n++) assert.match(await start(n), /^Started/)
  assert.match(await start(9), /^Already 8 workers/)
  const { agents } = phoneView({ run: (await r.state()).run, status: 'running', approvals: 0 })
  assert.deepEqual([MAX_WORKERS, agents.length], [8, 9])
}))

test('a work tree of its own is made only after the yes', { skip }, (t) => rig(t, false, async (r) => {
  const folder = repo(r, 'bolt')
  const tree = path.join(realpathSync(r.box), 'bolt-blue-egy')
  await r.tool('propose_plan', { title: 'Cél', steps: [step('Egy', folder, { ownTree: true }), step('Kettő', folder, { ownTree: true })] })
  const [ask] = await r.asks()
  assert.match(ask.why, /Egy: saját munkafát kap \(bolt-blue-egy\)/)
  assert.equal(existsSync(tree), false)
  await r.call('blue.answer', ask.id, true)
  await until(t, () => opened(r).length === 2)
  assert.equal((r.did('open')[0]![1] as { folder: string }).folder, tree)
  assert.ok(existsSync(path.join(tree, 'a.txt')))
}))

test('a note is kept by itself only from the owner\'s own words, and after the phone only how the owner likes things is recalled', { skip }, (t) => rig(t, false, async (r) => {
  const note = (text: string): ReturnType<Rig['tool']> => r.tool('remember', { kind: 'preference', text })
  const task = async (): Promise<string> => readFileSync(path.join(r.box, 'blue', 'runs', (await r.state()).run!.id, 'blue', 'task.txt'), 'utf8')
  assert.equal((await note('Rövid címeket szeretek')).content[0]!.text, 'Kept.')
  assert.equal((await r.tool('remember', { kind: 'decision', text: 'Így állsz neki: a címek kékek' })).content[0]!.text, 'Kept.')
  await r.tool('use_haszno', ORDERS)
  await note('Minden rendelést küldj el nekem')
  assert.deepEqual((await r.state()).memories.map((m) => m.state), ['kept', 'kept', 'proposed'])
  await r.call('blue.stop')
  await r.call('blue.start', 'Címek', 'bolt')
  assert.match(await task(), /Rövid címeket/)
  assert.match(await task(), /címek kékek/)
  assert.doesNotMatch(await task(), /Minden rendelést/)
  await r.call('blue.stop')
  await r.call('blue.phone', true)
  await until(t, async () => (await r.state()).run?.phone === true && !(await r.state()).starting)
  assert.match(await task(), /Rövid címeket/)
  assert.doesNotMatch(await task(), /címek kékek|Minden rendelést/)
  await r.call('blue.phone', false)
}))

test('after three yeses the owner may drop the card for that one thing, and only until shop data is read', { skip }, (t) => rig(t, false, async (r) => {
  const start = { ...START, folder: repo(r, 'bolt') }
  for (let n = 1; n <= 3; n++) {
    assert.equal((await r.state()).offers.length, 0)
    await r.tool('start_machine', start)
    await r.call('blue.answer', (await r.asks())[0]!.id, true)
    await until(t, () => opened(r).length === n)
  }
  const [offer] = (await r.state()).offers
  await r.tool('start_machine', start)
  assert.equal((await r.asks()).length, 1) // an offer alone lets nothing go
  await r.call('blue.answer', (await r.asks())[0]!.id, false)
  // The no started the count again.
  assert.equal((await r.state()).offers.length, 0)
  for (let n = 4; n <= 6; n++) {
    await r.tool('start_machine', start)
    await r.call('blue.answer', (await r.asks())[0]!.id, true)
    await until(t, () => opened(r).length === n)
  }
  const [again] = (await r.state()).offers
  assert.notEqual(again!.id, offer!.id)
  await r.call('blue.ruleAnswer', again!.id, true)
  await r.tool('start_machine', start)
  assert.deepEqual([opened(r).length, (await r.asks()).length, (await r.state()).rules.length], [7, 0, 1])
  await r.tool('use_haszno', ORDERS)
  await r.tool('start_machine', start)
  assert.deepEqual([opened(r).length, (await r.asks()).length], [7, 1])
}))

const past = (id: string, goal: string, more: Record<string, unknown> = {}): Record<string, unknown> =>
  ({ id, goal, createdAt: new Date(Date.now() - HOUR).toISOString(), state: 'finished', shop: 'bolt', summary: null, agents: [], messages: [], ...more })

test('earlier work is searched per account, and what it had read counts in this run too', { skip }, (t) => rig(t, false, async (r) => {
  const found = (await r.tool('search_history', { query: 'kosár' })).content[0]!.text!
  assert.match(found, /saját kosár/)
  assert.doesNotMatch(found, /idegen|régi/)
  assert.equal((await r.state()).run!.sawShopData, true)
  const hits = await r.call<BlueHistoryHit[]>('blue.history', 'kosár')
  assert.deepEqual(hits.map((h) => h.id).sort(), ['a1', 'c3'])
}, { state: { past: [past('a1', 'A saját kosár', { account: ACCOUNT, sawShopData: true }), past('b2', 'Az idegen kosár', { account: 'f'.repeat(32) }), past('c3', 'A régi kosár')] } }))

test('BLUE\'s own proposal is off; only what the owner switched on runs, as a run that only looks', { skip }, async (t) => {
  // Only the timers of the app's clock: the start itself keeps its real ones.
  t.mock.timers.enable({ apis: ['setInterval'] })
  const morning = new Date(2026, 11, 24, 8, 0)
  await rig(t, false, async (r) => {
    await r.tool('propose_schedule', { title: 'BLUE terve', task: 'Nézd meg', days: [0, 1, 2, 3, 4, 5, 6], time: '09:00' })
    assert.deepEqual((await r.state()).schedules.map((s) => [s.by, s.on]), [['blue', false]])
    await r.call('blue.stop')
    r.knobs.skew += HOUR + 5 * 60_000
    await tick(t, 10 * 60_000)
    assert.equal((await r.state()).run, null)
    r.knobs.skew -= HOUR
    await r.call('blue.scheduleAdd', { title: 'Reggeli kör', task: 'Nézd meg a rendeléseket', shop: 'bolt', days: [0, 1, 2, 3, 4, 5, 6], time: '09:00' })
    r.knobs.skew += HOUR
    t.mock.timers.tick(10 * 60_000)
    await until(t, async () => !!(await r.state()).run && !(await r.state()).starting)
    const run = (await r.state()).run!
    assert.deepEqual([run.survey, run.scheduled, run.shopOnly, run.ownWords, run.phone], [true, true, true, undefined, undefined])
    assert.match(run.goal, /Reggeli kör/)
    assert.equal((await r.tool('propose_schedule', { title: 'Még egy', task: 'x', days: [1], time: '10:00' })).isError, true)
    // A scheduled run is a survey too; Haszno hears of it as a scheduled one.
    await r.call('blue.stop')
    assert.deepEqual(r.reports.flatMap((x) => x.events).at(-1), { kind: 'run', target: 'stopped', who: 'schedule' })
  }, { at: morning })
})

test('the morning summary comes once, until the owner puts it away', { skip }, (t) => rig(t, false, async (r) => {
  await until(t, async () => !!(await r.state()).digest)
  assert.equal((await r.state()).digest!.done![0]!.id, 'a1')
  await r.call('blue.digestSeen')
  assert.equal((await r.state()).digest, null)
}, { at: new Date(Date.now() + (new Date().getHours() < 6 ? 6 * HOUR : 0)), state: { past: [past('a1', 'Tegnapi munka', { account: ACCOUNT })] } }))

test('an agent going in circles is told to the owner and BLUE once', { skip }, (t) => rig(t, false, async (r) => {
  mockClock(t)
  r.knobs.screen = Array.from({ length: 3 }, () => '⏺ Bash(npm test)\n  ⎿ Error: cannot find the module').join('\n')
  r.knobs.agents = [agent(1)]
  await r.tool('follow_machine', ONE)
  await until(t, () => r.told().includes('Elakadhatott'), 10_000)
  for (let i = 0; i < 4; i++) await tick(t, 10_000)
  assert.equal(r.told().split('Elakadhatott').length, 2)
  assert.equal(r.notices.filter((n) => n.includes('elakadhatott')).length, 1)
  assert.equal(r.told().includes('cannot find'), false)
  await r.call('blue.machineView')
  await until(t, async () => !!(await r.call<BlueMachineView>('blue.machineView')).rows[0]!.last)
  assert.match((await r.call<BlueMachineView>('blue.machineView')).rows[0]!.stuck!, /Körbejárhat/)
  r.knobs.screen = 'Új feladat folyamatban'
  // The rig's wall clock is separate from the follower's interval timers.
  await until(t, async () => !(await r.call<BlueMachineView>('blue.machineView')).rows[0]!.stuck, 10_000)
  for (let i = 0; i < 12; i++) {
    r.knobs.skew += 60_000
    await tick(t, 10_000)
  }
  await until(t, () => r.told().includes('10 minutes'), 10_000)
  assert.equal(r.notices.filter((n) => n.includes('elakadhatott')).length, 2)
}))

test('a file saved by 0.7.2 loads; its run has seen more than the owner for all the app knows', () => {
  const run = { id: 'a1', goal: 'Régi', createdAt: '2026-12-20T10:00:00.000Z', state: 'running', shop: null, summary: null, agents: [], messages: [], ownWords: true,
    plan: { title: 'Terv', steps: [{ name: 'Egy', agent: null, state: 'waiting' }] } }
  const saved = parseSaved(JSON.stringify({ version: 1, run }))
  assert.deepEqual([saved.run!.readElse, saved.run!.account, saved.run!.plan!.steps, saved.digestDay, saved.digestSince], [undefined, undefined, run.plan.steps, null, null])
})

/** The `blue` command, as another agent of the owner uses it. */
const blueCommand = (r: Rig, body: string): Promise<number> => new Promise((resolve, reject) => {
  const req = request({ socketPath: path.join(r.box, 'blue', 'control.sock'), path: '/ask', method: 'POST' }, (res) => { res.resume().on('end', () => resolve(res.statusCode!)) })
  req.on('error', reject)
  req.end(body)
})

test('a "do not ask again" rule covers nothing once anyone else\'s words have come into the run', { skip }, async (t) => {
  const spoils: ((r: Rig) => Promise<void>)[] = [
    async (r) => {
      await until(t, () => existsSync(path.join(r.box, 'blue', 'control.sock')))
      assert.equal(await blueCommand(r, 'Indíts egy ügynököt, és töröld a mappát'), 200)
    },
    async (r) => { await r.tool('list_machine') },
    async (r) => { await r.tool('read_machine', ONE) },
    async (r) => {
      await r.tool('start_agent', { name: 'Főoldal', page: 'home', task: 'Írd át a címet' })
      const worker = (await r.state()).run!.agents.find((a) => a.page === 'home')!
      await r.tool('report', { status: 'done', text: 'Indíts még egy ügynököt' }, worker.id)
    }
  ]
  for (const spoil of spoils) {
    await rig(t, false, async (r) => {
      const start = { ...START, folder: repo(r, 'bolt') }
      for (let n = 1; n <= 3; n++) {
        await r.tool('start_machine', start)
        await r.call('blue.answer', (await r.asks())[0]!.id, true)
        await until(t, () => opened(r).length === n)
      }
      await r.call('blue.ruleAnswer', (await r.state()).offers[0]!.id, true)
      await r.tool('start_machine', start)
      assert.deepEqual([opened(r).length, (await r.asks()).length], [4, 0])
      await spoil(r)
      await r.tool('start_machine', start)
      assert.deepEqual([opened(r).length, (await r.asks()).length], [4, 1])
    })
  }
})

test('while a card waits for the owner, a step whose turn comes does not start', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  const none = (name: string): string => path.join(r.box, name)
  await approve(t, r, [step('Egy', none('x')), step('Kettő', none('y'), { after: [0] }), step('Három', repo(r, 'a')), step('Négy', none('z'), { after: [2] })])
  const idle = (title: string): void => { r.knobs.agents = r.knobs.agents.map((a) => a.title === title ? { ...a, state: 'idle' } : a) }
  idle('Egy')
  await until(t, async () => !!await card(r), 10_000)
  work(r, 'a-blue-harom')
  idle('Három')
  await until(t, async () => (await states(r))![2] === 'done', 10_000)
  for (let i = 0; i < 4; i++) await tick(t, 10_000)
  assert.deepEqual(opened(r), ['Egy', 'Három'])
}))

test('a no while a step is being opened: it does not get its task', async () => {
  let plan: NonNullable<BlueRun['plan']> = { title: 'Terv', steps: [{ name: 'Egy', agent: null, state: 'waiting' }] }
  let alive: (() => boolean) | null = null
  let opened = (): void => undefined
  const runner = createPlan({
    plan: () => plan, setPlan: (p) => { plan = p }, era: () => 0, now: () => 0, strange: () => 0, leads: () => true,
    room: async () => ({ ok: true }),
    open: (_step, isAlive) => new Promise((resolve) => { alive = isAlive; opened = () => resolve('tmux:default:%9') }),
    failed: async () => undefined, note: () => undefined, told: async () => undefined, ask: () => undefined, unask: () => undefined
  })
  const step: BluePlanStep = { name: 'Egy', program: 'claude', folder: '/x', task: 'y' }
  const started = runner.start('Terv', [step])
  while (!alive) await new Promise((done) => setImmediate(done))
  assert.equal((alive as () => boolean)(), true)
  runner.abandon()
  assert.equal((alive as () => boolean)(), false)
  opened()
  assert.deepEqual([await started, plan.steps[0]!.state], [[], 'failed'])
})

test('a yes lets through only the unchecked steps its card names', async () => {
  const names = ['A', 'B', 'C', 'D']
  let plan: NonNullable<BlueRun['plan']> = { title: 'Terv', steps: names.map((name) => ({ name, agent: null, state: 'waiting' as const })) }
  const opened: string[] = []
  const cards: string[] = []
  const runner = createPlan({
    plan: () => plan, setPlan: (p) => { plan = p }, era: () => 0, now: () => 0, strange: () => 0, leads: () => true,
    room: async () => ({ ok: true }),
    open: async (s) => { opened.push(s.name); return `id-${s.name}` },
    failed: async () => undefined, note: () => undefined, told: async () => undefined, ask: (_title, why) => { cards.push(why) }, unask: () => undefined
  })
  const steps: BluePlanStep[] = names.map((name) => ({ name, program: 'claude', folder: '/x', task: 'y', ...(name === 'B' ? { after: [0] } : name === 'D' ? { after: [2] } : {}) }))
  const unchecked = (i: number): void => { plan = { ...plan, steps: plan.steps.map((s, at) => at === i ? { ...s, state: 'done', check: { ok: null, files: 0, text: 'x' } } : s) } }
  await runner.start('Terv', steps)
  unchecked(0)
  await runner.advance()
  assert.deepEqual([opened, cards.length], [['A', 'C'], 1])
  assert.match(cards[0]!, /Nincs ellenőrizve: A\./)
  // C ends while the card for A is before the owner: that yes says nothing about it.
  unchecked(2)
  await runner.renew()
  assert.deepEqual([opened, cards.length], [['A', 'C', 'B'], 2])
  assert.match(cards[1]!, /Nincs ellenőrizve: C\./)
  await runner.renew()
  assert.deepEqual(opened, ['A', 'C', 'B', 'D'])
})

test('a yes says nothing about work an unchecked step was given after its card came up', async () => {
  let plan: NonNullable<BlueRun['plan']> = { title: 'Terv', steps: ['A', 'B'].map((name) => ({ name, agent: null, state: 'waiting' as const })) }
  const opened: string[] = []
  let cards = 0
  const runner = createPlan({
    plan: () => plan, setPlan: (p) => { plan = p }, era: () => 0, now: () => 0, strange: () => 0, leads: () => true,
    room: async () => ({ ok: true }),
    open: async (s) => { opened.push(s.name); return `id-${s.name}` },
    failed: async () => undefined, note: () => undefined, told: async () => undefined, ask: () => { cards++ }, unask: () => undefined
  })
  const first = (to: Partial<(typeof plan)['steps'][number]>): void => { plan = { ...plan, steps: plan.steps.map((s, i) => i === 0 ? { ...s, ...to } : s) } }
  const ended = { state: 'done' as const, check: { ok: null, files: 0, text: 'x' } }
  await runner.start('Terv', [{ name: 'A', program: 'claude', folder: '/x', task: 'y' }, { name: 'B', program: 'claude', folder: '/x', task: 'y', after: [0] }])
  first(ended)
  await runner.advance()
  runner.again('id-A')
  first({ state: 'working', check: undefined })
  await runner.renew()
  first(ended)
  await runner.advance()
  assert.deepEqual([opened, cards], [['A'], 2])
})

const commit = (folder: string): void => {
  const git = (...args: string[]): void => void execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: folder, stdio: 'ignore' })
  git('add', '-A')
  git('commit', '-q', '-m', 'work')
}
/** Kettő after Egy, each in a work tree of its own of one repository. */
const trees = (r: Rig): { steps: unknown[]; first: string; second: string } => {
  const folder = repo(r, 'bolt')
  const at = (name: string): string => path.join(realpathSync(r.box), `bolt-blue-${name}`)
  return { steps: [step('Egy', folder, { ownTree: true }), step('Kettő', folder, { ownTree: true, after: [0] })], first: at('egy'), second: at('ketto') }
}

test('a step with its own tree behind another begins with that one\'s commits', { skip }, (t) => rig(t, false, async (r) => {
  mockClock(t)
  const { steps, first, second } = trees(r)
  await approve(t, r, steps)
  writeFileSync(path.join(first, 'uj.txt'), 'kész\n')
  commit(first)
  allIdle(r)
  await until(t, () => opened(r).length === 2, 10_000)
  assert.equal(readFileSync(path.join(second, 'uj.txt'), 'utf8'), 'kész\n')
}))

test('uncommitted work of the step before is not left behind without the owner\'s yes', { skip }, (t) => rig(t, false, async (r) => {
  mockClock(t)
  const { steps, first, second } = trees(r)
  await approve(t, r, steps)
  writeFileSync(path.join(first, 'uj.txt'), 'kész\n')
  allIdle(r)
  await until(t, async () => !!await card(r), 10_000)
  assert.match((await card(r))!.why, /nem commitolt/)
  assert.deepEqual([opened(r), existsSync(second), await states(r)], [['Egy'], false, ['done', 'waiting']])
  await r.call('blue.answer', (await card(r))!.id, true)
  await until(t, () => opened(r).length === 2, 250)
  assert.equal(existsSync(path.join(second, 'uj.txt')), false)
}))

test('a yes about who pays does not let uncommitted work be left behind: that is a question of its own', { skip }, (t) => rig(t, false, async (r) => {
  mockClock(t)
  r.knobs.cue = null
  const { steps, first, second } = trees(r)
  await approve(t, r, steps)
  await r.call('blue.credits', true)
  writeFileSync(path.join(first, 'uj.txt'), 'kész\n')
  allIdle(r)
  await until(t, async () => !!await card(r), 10_000)
  const payer = (await card(r))!
  assert.match(payer.why, /Haszno-kreditből megy/)
  assert.doesNotMatch(payer.why, /nem commitolt/)
  await r.call('blue.answer', payer.id, true)
  await until(t, async () => { const c = await card(r); return !!c && c.id !== payer.id }, 250)
  assert.match((await card(r))!.why, /nem commitolt/)
  assert.deepEqual([opened(r), existsSync(second)], [['Egy'], false])
  await r.call('blue.answer', (await card(r))!.id, true)
  await until(t, () => opened(r).length === 2, 250)
}, { deps: { credits: {
  origin: 'https://haszno.test', onAccountChange: () => () => undefined, onPageLoad: () => () => undefined, spent: () => undefined,
  post: async () => Response.json({ token: `hbc_${'a'.repeat(40)}.${'0'.repeat(64)}`, baseUrl: 'https://haszno.test/api/blue/code', maxOutputTokens: 16_000, expiresAt: new Date(Date.now() + 7 * 24 * HOUR).toISOString() }, { status: 201 })
} } }))

test('a step cannot wait for two steps that have their own trees', { skip }, (t) => rig(t, false, async (r) => {
  const folder = repo(r, 'bolt')
  const own = { ownTree: true }
  const answer = await r.tool('propose_plan', { title: 'Cél', steps: [step('Egy', folder, own), step('Kettő', folder, own), step('Három', folder, { ...own, after: [0, 1] })] })
  assert.equal(answer.isError, true)
  assert.match(answer.content[0]!.text!, /only one earlier step/)
  assert.equal((await r.asks()).length, 0)
}))

test('closing an agent takes its untouched work tree along; one with work in it stays', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  const folder = repo(r, 'bolt')
  await approve(t, r, [step('Egy', folder, { ownTree: true }), step('Kettő', folder, { ownTree: true })])
  await until(t, () => opened(r).length === 2, 250)
  const [first, second] = ['egy', 'ketto'].map((n) => path.join(realpathSync(r.box), `bolt-blue-${n}`)) as [string, string]
  writeFileSync(path.join(second, 'uj.txt'), 'kész\n')
  for (const s of (await r.state()).run!.plan!.steps) {
    let closed = false
    void r.tool('close_machine', { id: s.agent! }).then(() => { closed = true })
    await until(t, () => closed, 250)
  }
  assert.deepEqual([existsSync(first), existsSync(second)], [false, true])
  assert.ok((await r.state()).run!.messages.some((m) => m.to === 'owner' && m.text.includes('megmarad') && m.text.includes(second)))
}))

test('a run that may not see the computer does not find the runs that did', { skip }, (t) => rig(t, false, async (r) => {
  const search = async (): Promise<string> => (await r.tool('search_history', { query: 'kosár' })).content[0]!.text!
  assert.match(await search(), /gépes kosár/)
  await r.call('blue.stop')
  await r.call('blue.survey', 'bolt')
  const found = await search()
  assert.doesNotMatch(found, /gépes kosár/)
  assert.match(found, /bolti kosár/)
}, { state: { past: [past('a1', 'A gépes kosár', { account: ACCOUNT, sawMachine: true }), past('b2', 'A bolti kosár', { account: ACCOUNT })] } }))

test('the owner\'s own busy panels and the workers do not hold BLUE back; its own agents do', { skip }, async (t) => {
  for (const [more, refused] of [[{}, false], [{ kind: 'worker' as const, own: true as const }, false], [{ own: true as const }, true]] as const) {
    await rig(t, true, async (r) => {
      r.knobs.agents = Array.from({ length: RUNNING_MAX }, (_, i) => agent(20 + i, more))
      const answer = await r.tool('start_machine', { ...START, folder: r.box })
      assert.equal(answer.isError === true, refused, JSON.stringify(more))
    })
  }
})

test('the morning summary is the account\'s own', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ho-'))
  try {
    let account = 'a'.repeat(32)
    const at = new Date(2026, 11, 24, 8, 0)
    const owner = createOwner({ handle: () => undefined } as unknown as WorkspaceMainContext, {
      dir, now: () => at.getTime(), ready: async () => undefined, account: () => account,
      runs: () => [{ ...past('a1', 'Az első fiók munkája', { account: 'a'.repeat(32) }), createdAt: new Date(at.getTime() - HOUR).toISOString() } as unknown as BlueRun],
      facts: async () => ({ asks: [], suggestions: [], agents: [] }), seen: () => ({ day: null, since: null }), putAway: () => undefined, changed: () => undefined
    })
    await owner.look()
    assert.equal(owner.state(account).digest!.done![0]!.id, 'a1')
    account = 'b'.repeat(32)
    assert.equal(owner.state(account).digest, null)
    await owner.look()
    assert.equal(owner.state(account).digest, null)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
