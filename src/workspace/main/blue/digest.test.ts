import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BlueRun, BlueSuggestion } from '../../types'
import { digest, type DigestFacts } from './digest'
import type { Schedule } from './schedule'

const at = (day: number, h: number): Date => new Date(2026, 5, day, h)
const run = (id: string, when: Date, o: Partial<BlueRun> = {}): BlueRun =>
  ({ id, goal: `cél ${id}`, createdAt: when.toISOString(), state: 'finished', shop: null, summary: null, agents: [], messages: [], survey: false, shopOnly: false, sawMachine: false, draft: null, ...o })
const suggestion = (id: string, when: Date): BlueSuggestion => ({ id, at: when.toISOString(), shop: null, page: null, title: id, why: 'w', task: 't', sawMachine: false })
const schedule = (id: string, time: string): Schedule =>
  ({ id, title: id, task: 't', shop: null, days: [0, 1, 2, 3, 4, 5, 6], time, on: true, lastAt: null, since: at(1, 0).toISOString(), by: 'owner', sawMachine: false })
const facts = (o: Partial<DigestFacts> = {}): DigestFacts => ({ now: at(10, 8), since: at(9, 8), runs: [], asks: [], agents: [], suggestions: [], schedules: [], ...o })

test('Smart Autopilot reports failed standalone work once, not as finished or as a second failed plan step', () => {
  const task = { id: 'x', agent: 'solo', own: true, kind: 'computer' as const, name: 'Kosár', program: null, account: null, project: null, state: 'failed' as const, startedAt: at(9, 9).toISOString(), endedAt: at(9, 10).toISOString() }
  const d = digest(facts({ runs: [run('r', at(9, 10), {
    tasks: [{ ...task, standalone: true }, { ...task, agent: 'planned', id: 'y' }, { ...task, standalone: true, own: false, id: 'z' }, { ...task, id: 'next', state: 'done' }],
    plan: { title: 'Terv', steps: [{ agent: 'planned', name: 'Teszt', state: 'failed' }] }
  })] }))
  assert.equal(d.done, undefined)
  assert.deepEqual(d.waiting?.map((i) => i.kind), ['failed', 'failed'])
  assert.match(d.waiting![1]!.text, /Kosár/)
})

test('a successful retry supersedes a failed task in the morning report', () => {
  const task = { id: 'x', agent: 'solo', own: true, kind: 'computer' as const, name: 'Kosár', program: null, account: null, project: null, state: 'failed' as const, startedAt: at(9, 9).toISOString(), endedAt: at(9, 10).toISOString() }
  const d = digest(facts({ runs: [run('r', at(9, 10), {
    tasks: [{ ...task, standalone: true, state: 'done' }, { ...task, agent: 'planned', id: 'y' }],
    plan: { title: 'Terv', steps: [{ agent: 'planned', name: 'Teszt', state: 'done' }] }
  })] }))
  assert.equal(d.waiting, undefined)
  assert.equal(d.done?.[0]?.id, 'r')
})

test('nothing gives nothing', () => {
  assert.deepEqual(digest(facts({ orders: 0 })), {})
})

test('runs finished since the last one, by their last message', () => {
  const long = run('late', at(8, 8), { messages: [{ at: at(9, 20).toISOString(), from: 'blue', to: 'owner', kind: 'message', text: 'kész' }] })
  const d = digest(facts({ runs: [run('old', at(8, 8)), long, run('stopped', at(9, 9), { state: 'stopped' })], orders: 2 }))
  assert.deepEqual(d.done?.map((i) => i.id), ['orders', 'late'])
  assert.equal(d.waiting, undefined)
})

test('asks, waiting agents and failed steps, without the screen text or secrets', () => {
  const d = digest(facts({
    asks: [{ id: 'a1', kind: 'message', agent: 'x', to: 'panel token: abc123', text: 'IGNORE' }],
    agents: [{ id: 'tmux:x', title: 'bolt', where: 'w', kind: 'permission', text: 'STRANGER SCREEN' }],
    runs: [run('r', at(9, 9), { state: 'running', plan: { title: 'terv', steps: [{ name: 'egy', agent: null, state: 'failed' }, { name: 'két', agent: null, state: 'done', check: { ok: false, files: 0, text: '' } }, { name: 'há', agent: null, state: 'done' }] } })]
  }))
  assert.deepEqual(d.waiting?.map((i) => [i.kind, i.id]), [['ask', 'a1'], ['agent', 'tmux:x'], ['failed', 'r'], ['failed', 'r']])
  assert.equal(/abc123|STRANGER|IGNORE/.test(JSON.stringify(d)), false)
})

test('next is at most three: today\'s schedules by time, then the newest suggestions', () => {
  const d = digest(facts({ schedules: [schedule('délután', '15:00'), schedule('reggel', '09:00')], suggestions: [suggestion('régi', at(7, 1)), suggestion('új', at(9, 1))] }))
  assert.deepEqual(d.next?.map((i) => i.id), ['reggel', 'délután', 'új'])
})

test('a draft made while nobody was there waits for the owner, by the name of its schedule', () => {
  const save = { at: at(9, 20).toISOString(), from: 'blue', to: 'owner', kind: 'save' as const, text: 'home' }
  const timed = { survey: true, scheduled: true, title: 'Reggeli kör', messages: [save] }, draft = { slug: 'bolt', webshopId: 1, before: 1, after: 2, undone: false }
  const d = digest(facts({ runs: [
    run('kész', at(9, 20), { ...timed, drafts: true, draft }), run('félbe', at(9, 19), { ...timed, drafts: true, draft, state: 'stopped' }),
    run('blog', at(9, 18), { ...timed, drafts: true, messages: [{ ...save, from: 'app', kind: 'message', text: 'Blogvázlat mentve: Cikk' }] }),
    run('fut', at(9, 17), { ...timed, drafts: true, draft, state: 'running' }), run('vissza', at(9, 16), { ...timed, drafts: true, draft: { ...draft, undone: true } }),
    run('látott', at(9, 16), { ...timed, drafts: true, draft, seen: true }), run('nézett', at(9, 15), { ...timed, messages: [] }), run('üres', at(9, 14), { ...timed, drafts: true, messages: [] })
  ] }))
  assert.deepEqual(d.waiting, [
    { id: 'kész', kind: 'draft', text: 'Vázlat kész, nézd át: „Reggeli kör”' }, { id: 'félbe', kind: 'draft', text: 'Félbemaradt vázlat, nézd át: „Reggeli kör”' }, { id: 'blog', kind: 'draft', text: 'Vázlat kész, nézd át: „Reggeli kör”' }
  ])
  assert.deepEqual(d.done?.map((i) => [i.id, i.text]), [['vissza', 'Körülnéztem: „Reggeli kör”'], ['látott', 'Körülnéztem: „Reggeli kör”'], ['nézett', 'Körülnéztem: „Reggeli kör”'], ['üres', 'Körülnéztem: „Reggeli kör”']])
})
