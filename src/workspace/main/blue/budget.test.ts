// The budget of a task: told once at 80 %, nothing new at 100 %, raised only by the owner, and without one everything is as before.
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { test } from 'node:test'
import type { BlueBudget, BlueBudgetOffer, BlueRun } from '../../types'
import type { RunSpent } from '../../spent'
import { createBudget, estimate, keptBudget, parseBudget, usedOf } from './budget'
import { ok } from './gate'
import { parseSaved } from './logic'
import { repoIn, rig, settle, skip, until, type Rig } from './rig.test'

const spent = (tokens: number, credits = 0, more: Partial<RunSpent> = {}): RunSpent => ({ claude: { input: tokens, output: 0, cacheRead: 0, cacheWrite: 0, ms: null, agents: 1 }, missing: 0, credits, unsaid: 0, ...more })
const runOf = (more: Partial<BlueRun> = {}): BlueRun => ({ id: 'r', state: 'running', survey: false, spent: spent(0), ...more } as BlueRun)

function desk(run: BlueRun, credits = false) {
  const d = { run, credits, open: true, told: [] as string[], went: 0, looks: 0, past: [] as BlueRun[] }
  const budget = createBudget({
    run: () => d.run, set: (b) => { d.run = { ...d.run, budget: b } }, look: async () => { d.looks++ }, past: () => d.past,
    credits: () => d.credits, open: () => d.open, tell: (title) => { d.told.push(title) }, goOn: () => { d.went++ }
  })
  return { d, budget, use(n: number) { d.run = { ...d.run, spent: spent(n, n) }; budget.check() } }
}
const EIGHTY = 'A feladat kerete 80%-on jár', FULL = 'Elfogyott a feladat kerete'

test('80 % is told once, the end once, and a restart tells neither again', async () => {
  const { d, budget, use } = desk(runOf({ budget: { unit: 'tokens', limit: 1000 } }))
  for (const n of [799, 800, 850, 999]) use(n)
  assert.deepEqual([d.told, await budget.no(), budget.view()!.ask], [[EIGHTY], null, false])
  use(1000); use(1200)
  assert.deepEqual([d.told, budget.view()!.ask], [[EIGHTY, FULL], true])
  // From the file, as after a restart.
  const again = desk(runOf({ spent: d.run.spent!, budget: parseBudget(JSON.parse(JSON.stringify(d.run.budget)))! }))
  again.use(1300)
  assert.deepEqual([again.d.told, again.budget.view()!.ask, !!await again.budget.no()], [[], true, true])
})

test('agents side by side at the limit: each is refused, and one notice comes of it', async () => {
  const { d, budget } = desk(runOf({ spent: spent(1500), budget: { unit: 'tokens', limit: 1000 } }))
  const all = await Promise.all([1, 2, 3].map(() => budget.no()))
  assert.deepEqual([all.every((x) => /used up/.test(x!)), d.told, d.run.budget], [true, [FULL], { unit: 'tokens', limit: 1000, said: 100, held: true }])
  await assert.rejects(budget.blocks(), /Előbb emeld a keretet/)
})

test('raised it goes on, lowered it stops, and a wrong figure changes nothing', async () => {
  const { d, budget, use } = desk(runOf({ budget: { unit: 'tokens', limit: 1000 } }))
  use(1000)
  await budget.no()
  for (const bad of [900, 1000, 0, -5, 1.5, NaN, '2000', null]) assert.throws(() => budget.raise(bad))
  assert.equal(d.run.budget!.limit, 1000)
  budget.raise(5000)
  assert.deepEqual([d.run.budget, d.went, await budget.no(), budget.view()!.ask], [{ unit: 'tokens', limit: 5000 }, 1, null, false])
  use(4100)
  budget.raise(500)
  assert.deepEqual([d.told, d.went, !!await budget.no()], [[FULL, EIGHTY, FULL], 1, true])
})

test('a limit that was set but cannot be read holds what is new until the owner gives one again', async () => {
  assert.equal(keptBudget(undefined), undefined)
  assert.deepEqual(keptBudget({ unit: 'credits', limit: 5 }), { unit: 'credits', limit: 5 })
  for (const bad of [null, 7, {}, { unit: 'tokens', limit: 'sok' }, { unit: 'Ft', limit: 5 }]) assert.deepEqual(keptBudget(bad), { unit: 'tokens', limit: 1, broken: true }, JSON.stringify(bad))
  const { d, budget } = desk(runOf({ budget: keptBudget({ unit: 'credits', limit: -1 })! }))
  assert.match((await budget.no())!, /Only the owner can raise it/)
  assert.ok(await budget.no('call'))
  budget.check()
  assert.deepEqual([d.told, budget.view()!.ask, budget.view()!.broken], [['A feladat kerete nem olvasható'], true, true])
  assert.match(budget.view()!.line, /megsérült a mentésben/)
  await assert.rejects(budget.blocks(), /nem olvasható/)
  // It is still held after one more restart.
  assert.equal(keptBudget(JSON.parse(JSON.stringify(d.run.budget)))!.broken, true)
  budget.raise(500)
  assert.deepEqual([d.run.budget, await budget.no(), d.went, budget.view()!.ask], [{ unit: 'credits', limit: 500 }, null, 1, false])
})

test('no limit is today\'s behaviour, and a run being closed asks nothing', async () => {
  const none = desk(runOf({ spent: spent(1e9, 1e9) }))
  none.budget.check()
  assert.deepEqual([await none.budget.no(), none.budget.view(), none.d.looks, none.d.told], [null, null, 0, []])
  assert.throws(() => none.budget.raise(5))
  for (const over of [{ open: false }, { state: 'finished' as const }]) {
    const x = desk(runOf({ budget: { unit: 'tokens', limit: 10 }, ...('state' in over ? over : {}) }))
    if ('open' in over) x.d.open = false
    x.use(50)
    assert.deepEqual(x.d.told, [])
  }
})

test('the unit stays when the payer is switched; what is not known is "at least", and tokens never become credits', async () => {
  const { d, budget } = desk(runOf({ spent: spent(9000, 40), credits: true, budget: { unit: 'credits', limit: 100 } }), true)
  assert.equal(budget.view()!.line, 'Keret: legfeljebb 100 Haszno-kredit. Eddig legalább 40 Haszno-kredit fogyott (40%).')
  d.credits = false
  assert.match(budget.view()!.line, /legalább 40 Haszno-kredit/)
  assert.throws(() => budget.begin({ unit: 'credits', limit: 5 }), /megváltozott/)
  assert.deepEqual([budget.begin({ unit: 'tokens', limit: 5, said: 100 }), budget.begin(null)], [{ unit: 'tokens', limit: 5 }, undefined])
  for (const bad of [{ unit: 'tokens', limit: NaN }, { unit: 'Ft', limit: 5 }, 'x', 7]) assert.throws(() => budget.begin(bad))
  assert.deepEqual(budget.offer({ store: false }).map((o) => o.unit), ['tokens'])
  // A paid call uses no tokens.
  const t = desk(runOf({ spent: spent(10), budget: { unit: 'tokens', limit: 10 } }))
  assert.equal(await t.budget.no('call'), null)
  assert.deepEqual([usedOf('tokens', runOf()).least, usedOf('tokens', runOf({ spent: spent(1, 0, { missing: 1 }) })).least, usedOf('credits', runOf({ spent: spent(1, 3, { unsaid: 1 }) }))], [false, true, { n: 3, least: true }])
})

test('the estimate: the middle half of at least 5 finished runs of the same kind', () => {
  const done = (n: number, more: Partial<BlueRun> = {}): BlueRun => runOf({ state: 'finished', spent: spent(n), ...more })
  const five = [500, 100, 300, 200, 400].map((n) => done(n)), like = { survey: false }
  const others = [done(9e6, { survey: true }), done(9e6, { state: 'stopped' }), done(9e6, { credits: true }), done(9e6, { scheduled: true }), done(9e6, { spent: undefined })]
  assert.equal(estimate('tokens', like, [...five, ...others]), 'Becslés 5 korábbi hasonló futásodból: általában 200 – 400 token.')
  assert.match(estimate('tokens', like, [...five.slice(1), ...others]), /még nincs elég adat/)
  assert.match(estimate('tokens', like, [...five, done(300, { spent: spent(300, 0, { missing: 1 }) })]), /legalább/)
})

const usage = (id: string, input: number): string => `${JSON.stringify({ type: 'assistant', message: { id, usage: { input_tokens: input } } })}\n`
async function begin(r: Rig, budget: Pick<BlueBudget, 'unit' | 'limit'>): Promise<(id: string, n: number) => void> {
  await r.call('blue.stop')
  await r.call('blue.start', 'Munka', 'bolt', null, false, null, budget)
  const runs = path.join(r.box, 'blue', 'runs'), dir = path.join(runs, readdirSync(runs)[0]!, 'blue'), log = path.join(r.box, 'b.jsonl')
  mkdirSync(dir, { recursive: true })
  writeFileSync(log, '')
  writeFileSync(path.join(dir, 'status.json'), JSON.stringify({ transcript_path: log }))
  return (id, n) => appendFileSync(log, usage(id, n))
}
const START = { name: 'Egy', page: 'home', task: 'Írd át' }
const titled = (r: Rig, title: string): number => r.notices.filter((n) => n === title).length

test('in the app: at the limit no agent and no plan starts, after a restart neither, and the owner\'s raise lets them go', { skip }, (t) => rig(t, true, async (r) => {
  const used = await begin(r, { unit: 'tokens', limit: 1000 })
  const machine = { kind: 'claude', folder: repoIn(r), name: 'Gép', task: 'x' }, plan = { title: 'Terv', steps: ['egy', 'ketto'].map((name) => ({ program: 'claude', folder: repoIn(r, name), name, task: 'Javítsd' })) }
  used('a', 850)
  assert.equal((await r.tool('start_agent', START)).isError, undefined)
  assert.equal(titled(r, EIGHTY), 1)
  used('b', 400)
  const no = await Promise.all([r.tool('start_agent', { ...START, name: 'Kettő', page: 'rolunk' }), r.tool('start_machine', machine), r.tool('propose_plan', plan)])
  assert.deepEqual(no.map((x) => [x.isError, /used up/.test(x.content[0]!.text!)]), [[true, true], [true, true], [true, true]])
  const s = await r.state()
  assert.deepEqual([s.budget!.ask, s.asks.length, r.did('open').length, titled(r, EIGHTY), titled(r, FULL)], [true, 0, 0, 1, 1])
  // The words of the notice stay off the phone.
  assert.ok(s.run!.messages.filter((m) => m.text.includes('keret')).every((m) => m.local))
  await settle()
  await r.restart()
  const { budget, run } = await r.state()
  assert.deepEqual([budget!.ask, run!.budget!.limit, run!.spent!.claude!.input], [true, 1000, 1250])
  assert.equal((await r.tool('start_machine', machine)).isError, true)
  await assert.rejects(r.call('blue.budgetRaise', 1250), /nagyobb keretet/)
  await r.call('blue.budgetRaise', 9000)
  await until(t, () => r.told().includes('megemelte a feladat keretét'))
  assert.equal((await r.state()).budget!.ask, false)
  await r.tool('propose_plan', plan)
  await r.call('blue.answer', (await r.asks()).at(-1)!.id, true)
  await until(t, () => r.did('open').length === 2)
  assert.deepEqual([titled(r, EIGHTY), titled(r, FULL)], [1, 1])
}))

test('in the app: at the limit no ideas are gathered, and only who is at work or asks gets a word', { skip }, (t) => rig(t, false, async (r) => {
  const used = await begin(r, { unit: 'tokens', limit: 1000 })
  await r.tool('start_agent', START)
  const id = (await r.state()).run!.agents[1]!.id, [one] = r.knobs.agents
  const team = (): Promise<{ isError?: boolean }> => r.tool('message_agent', { name: 'Egy', text: 'Még ezt is' })
  const other = (): Promise<{ isError?: boolean }> => r.tool('message_machine', { id: one!.id, text: 'Még ezt is' })
  const as = (state: string): void => { r.knobs.agents = r.knobs.agents.map((a) => a.id === one!.id ? { ...a, state } : a) }
  // One card from before the limit, to an agent at rest.
  as('idle')
  await other()
  const [card] = await r.asks()
  used('a', 5000)
  const ideas = await r.tool('gather_ideas', { topic: 'Kosár', angles: ['Érintés', 'Sebesség', 'Biztonság'] })
  assert.match(ideas.content[0]!.text!, /used up/)
  assert.equal(ideas.isError, true)
  assert.equal((await team()).isError, undefined)
  assert.equal((await r.tool('report', { status: 'blocked', text: 'Melyik szín?' }, id)).isError, undefined)
  assert.equal((await team()).isError, undefined)
  await r.tool('report', { status: 'done', text: 'Kész' }, id)
  assert.equal((await team()).isError, true)
  assert.equal((await other()).isError, true)
  await assert.rejects(r.call('blue.answer', card!.id, true), /Előbb emeld a keretet/)
  assert.deepEqual((await r.asks()).map((a) => a.id), [card!.id])
  as('working')
  assert.equal((await other()).isError, undefined)
  assert.ok(r.noticed.some((x) => JSON.stringify(x).includes('pihenő ügynököknek sem ad új feladatot')))
}))

test('a damaged budget in the saved state is no missing one', () => {
  const run = { id: '0a', goal: 'x', createdAt: '2026-01-02T10:00:00Z', state: 'running', shop: null, summary: null, agents: [], messages: [] }
  const read = (more: object): BlueRun | null => parseSaved(JSON.stringify({ version: 1, run: { ...run, ...more } })).run
  assert.deepEqual([read({})!.budget, read({ budget: { unit: 'tokens', limit: null } })!.budget], [undefined, { unit: 'tokens', limit: 1, broken: true }])
})

test('in the app: a step of a plan that waits does not start at the limit, and a yes to an older card starts nothing', { skip }, (t) => rig(t, false, async (r) => {
  const used = await begin(r, { unit: 'tokens', limit: 1000 })
  await r.tool('propose_plan', { title: 'Terv', steps: ['egy', 'ketto'].map((name) => ({ program: 'claude', folder: repoIn(r, name), name, task: 'Javítsd' })) })
  const card = (await r.asks()).at(-1)!
  used('a', 5000)
  await assert.rejects(r.call('blue.answer', card.id, true), /Elfogyott a feladat kerete/)
  assert.deepEqual([(await r.asks()).map((a) => a.id), r.did('open').length], [[card.id], 0])
  await r.call('blue.budgetRaise', 6000)
  // The limit is reached while the first step opens: that one is finished, the second one waits, with no card of its own.
  let opened = (): void => undefined
  r.knobs.hold = new Promise<void>((done) => { opened = done })
  await r.call('blue.answer', card.id, true)
  await until(t, () => r.did('open').length === 1)
  used('b', 2000)
  opened()
  await until(t, async () => (await r.state()).budget!.ask)
  await settle()
  const { run, asks } = await r.state()
  assert.deepEqual([r.did('open').length, run!.plan!.steps.map((x) => x.state), asks.length], [1, ['working', 'waiting'], 0])
  await r.call('blue.budgetRaise', 9000)
  await until(t, () => r.did('open').length === 2)
}))

test('in the app: no limit is as before, a wrong one starts nothing, and the units follow the payer', { skip }, (t) => rig(t, true, async (r) => {
  r.knobs.tools = [{ name: 'haszno_x', description: 'x', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } }]
  r.knobs.answer = (name) => name === 'haszno_x' ? ok({ credits: { charged: 1e6 } }) : undefined
  await r.tool('use_haszno', { name: 'haszno_x', args: {}, why: 'x' })
  assert.equal((await r.tool('start_agent', START)).isError, undefined)
  const s = await r.state()
  assert.deepEqual([s.budget, s.run!.budget], [null, undefined])
  assert.deepEqual((await r.call<BlueBudgetOffer[]>('blue.budgetOffer', false)).map((o) => o.unit), ['tokens'])
  await r.call('blue.stop')
  for (const bad of [{ unit: 'tokens', limit: 0 }, { unit: 'credits', limit: 5 }]) await assert.rejects(r.call('blue.start', 'Munka', 'bolt', null, false, null, bad))
  assert.equal((await r.state()).run, null)
}))
