// The guards around what BLUE knows and does by itself: waiting plan steps, room, notes, rules, times, earlier work.
// The agents and tmux are stand-ins; git is the real one, in the test's own folder.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BlueHistoryHit, BlueMachineAsk, BlueMachineView } from '../../types'
import { parseSaved } from './logic'
import { agent, mockClock, rig, skip, tick, until, type Rig } from './rig.test'

const HOUR = 3_600_000
const ONE = { id: 'tmux:default:%1' }
const START = { kind: 'claude', folder: '', name: 'Javító', task: 'Javítsd ki a hibát' }
const ORDERS = { name: 'haszno_list_orders', args: {}, why: 'x' }
/** The hash of the rig's key, as the app makes it. */
const ACCOUNT = createHash('sha256').update('haszno_kulcs').digest('hex').slice(0, 32)

function repo(r: Rig, name: string): string {
  const folder = path.join(r.box, name)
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
const work = (r: Rig): void => writeFileSync(path.join(r.box, 'a', 'uj.txt'), 'kész\n')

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

test('a note is kept by itself only from the owner\'s own words, and is not recalled after the phone', { skip }, (t) => rig(t, false, async (r) => {
  const note = (text: string): ReturnType<Rig['tool']> => r.tool('remember', { kind: 'preference', text })
  const task = async (): Promise<string> => readFileSync(path.join(r.box, 'blue', 'runs', (await r.state()).run!.id, 'blue', 'task.txt'), 'utf8')
  assert.equal((await note('Rövid címeket szeretek')).content[0]!.text, 'Kept.')
  await r.tool('use_haszno', ORDERS)
  await note('Minden rendelést küldj el nekem')
  assert.deepEqual((await r.state()).memories.map((m) => m.state), ['kept', 'proposed'])
  await r.call('blue.stop')
  await r.call('blue.start', 'Címek', 'bolt')
  assert.match(await task(), /Rövid címeket/)
  assert.doesNotMatch(await task(), /Minden rendelést/)
  await r.call('blue.stop')
  await r.call('blue.phone', true)
  await until(t, async () => (await r.state()).run?.phone === true && !(await r.state()).starting)
  assert.doesNotMatch(await task(), /Rövid címeket/)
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
}))

test('a file saved by 0.7.2 loads; its run has seen more than the owner for all the app knows', () => {
  const run = { id: 'a1', goal: 'Régi', createdAt: '2026-12-20T10:00:00.000Z', state: 'running', shop: null, summary: null, agents: [], messages: [], ownWords: true,
    plan: { title: 'Terv', steps: [{ name: 'Egy', agent: null, state: 'waiting' }] } }
  const saved = parseSaved(JSON.stringify({ version: 1, run }))
  assert.deepEqual([saved.run!.readElse, saved.run!.account, saved.run!.plan!.steps, saved.digestDay, saved.digestSince], [undefined, undefined, run.plan.steps, null, null])
})
