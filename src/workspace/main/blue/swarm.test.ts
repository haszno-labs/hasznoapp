import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BlueRun } from '../../types'
import type { MachineAgent } from './machine'
import { createMeter } from './spent'
import { createSwarm, membersOf, type Look, type Member, type Source } from './swarm'

const T0 = Date.UTC(2026, 11, 28, 8)
const at = (s: number): string => new Date(T0 + s * 1000).toISOString()
function folder(t: TestContext): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'swarm-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
interface Said { id: string; s: number; use?: [input: number, write: number, read: number, output: number]; tool?: [id: string, name: string]; stop?: string; more?: object }
/** One line of Claude Code's record, with words that must not go anywhere. */
const claude = ({ id, s, use, tool, stop = tool ? 'tool_use' : 'end_turn', more }: Said): string => `${JSON.stringify({ isSidechain: false, ...more, message: { id, model: 'claude-x', type: 'message', role: 'assistant', content: [tool ? { type: 'tool_use', id: tool[0], name: tool[1], input: { command: 'TITKOS' } } : { type: 'text', text: 'TITKOS' }], stop_reason: stop, ...(use ? { usage: { input_tokens: use[0], cache_creation_input_tokens: use[1], cache_read_input_tokens: use[2], output_tokens: use[3] } } : {}) }, type: 'assistant', timestamp: at(s) })}\n`
const back = (tool: string, s: number, more = {}): string => `${JSON.stringify({ isSidechain: false, ...more, type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: tool, content: 'TITKOS "type":"assistant" "usage"' }] }, timestamp: at(s) })}\n`
const ownWords = (s: number, more = {}): string => `${JSON.stringify({ isSidechain: false, ...more, type: 'user', message: { role: 'user', content: 'TITKOS' }, timestamp: at(s) })}\n`

const member = (key: string, files: Source[] | null, more: Partial<Member> = {}): Member => ({ key, name: key, project: null, state: 'working', files: files && (async () => files), ...more })
const look = (members: Member[], more: Partial<Look> = {}): Look => ({ run: 'r', members, turn: T0, credits: 0, unsaid: 0, since: { credits: 0, unsaid: 0, thought: null }, names: true, ...more })
const swarmAt = (now: { s: number }, size = 0): ReturnType<typeof createSwarm> => createSwarm({ now: () => T0 + now.s * 1000, size: async () => size, log: (m, err) => { throw new Error(m, { cause: err }) }, waitMs: 5000 })

test('one answer in several lines is one call, a tool counts once, and what grows is added at the next look', async (t) => {
  const file = path.join(folder(t), 'a.jsonl'), now = { s: 60 }, swarm = swarmAt(now, 200_000), of = look([member('blue', [{ file, kind: 'claude' }], { team: true })])
  // The same id three times: the use of the whole each time, and the output grows while it is written.
  writeFileSync(file, ownWords(0) + claude({ id: 'm1', s: 1, use: [3, 100, 1000, 1], stop: 'tool_use' }) + claude({ id: 'm1', s: 2, use: [3, 100, 1000, 50], tool: ['t1', 'Bash'] }) + claude({ id: 'm1', s: 2, use: [3, 100, 1000, 50], tool: ['t2', 'Read'] }) + back('t1', 3))
  const first = (await swarm.look(of))!, [w] = first.workers
  assert.deepEqual(first.total, { input: 3, cacheWrite: 100, cacheRead: 1000, output: 50, calls: 1 })
  assert.deepEqual([w!.used, w!.tools, w!.tool, w!.context, first.missing, first.turn.used, first.turn.last], [first.total, 2, 'Read', { used: 1103, max: 200_000 }, 0, first.total, at(1)])
  // Half a line says nothing yet, and no other figure moves.
  const next = claude({ id: 'm2', s: 9, use: [5, 0, 1100, 20] })
  appendFileSync(file, back('t2', 5) + next.slice(0, 80))
  assert.deepEqual((await swarm.look(of))!.total, first.total)
  appendFileSync(file, next.slice(80))
  const second = (await swarm.look(of))!
  assert.deepEqual(second.total, { input: 8, cacheWrite: 100, cacheRead: 2100, output: 70, calls: 2 })
  assert.equal(second.workers[0]!.tool, undefined)
  // Not one word of the record.
  assert.doesNotMatch(JSON.stringify(second), /TITKOS/)
})

test('a compaction empties the context and takes nothing away from what was used', async (t) => {
  const file = path.join(folder(t), 'a.jsonl'), swarm = swarmAt({ s: 60 }), of = look([member('blue', [{ file, kind: 'claude' }])])
  writeFileSync(file, claude({ id: 'm1', s: 1, use: [0, 0, 150_000, 10] }) + `${JSON.stringify({ type: 'system', subtype: 'compact_boundary', compactMetadata: { preTokens: 150_010 }, timestamp: at(2) })}\n`)
  const compacted = (await swarm.look(of))!
  assert.deepEqual([compacted.total!.cacheRead, compacted.workers[0]!.context], [150_000, undefined])
  // Its kept messages stand there once more, and it goes on.
  appendFileSync(file, claude({ id: 'm1', s: 1, use: [0, 0, 150_000, 10] }) + claude({ id: 'm2', s: 5, use: [0, 9000, 0, 10] }))
  const on = (await swarm.look(of))!
  assert.deepEqual([on.total, on.workers[0]!.context], [{ input: 0, cacheWrite: 9000, cacheRead: 150_000, output: 20, calls: 2 }, { used: 9000 }])
})

test('helpers have rows of their own, from their own records and from inside an older one', async (t) => {
  const dir = folder(t), file = path.join(dir, 'sess.jsonl'), sub = path.join(dir, 'sess', 'subagents'), now = { s: 60 }, swarm = swarmAt(now)
  mkdirSync(path.join(sub, 'workflows', 'wf_1'), { recursive: true })
  const helper = (id: string, where: string, type: string | null, lines: string): void => { writeFileSync(path.join(sub, where, `agent-${id}.jsonl`), lines); if (type) writeFileSync(path.join(sub, where, `agent-${id}.meta.json`), JSON.stringify({ agentType: type, description: 'TITKOS' })) }
  const aside = { isSidechain: true }
  writeFileSync(file, claude({ id: 'm1', s: 1, use: [1, 0, 0, 1], tool: ['t1', 'Task'] }) + claude({ id: 's1', s: 4, use: [10, 0, 0, 5], tool: ['t9', 'Grep'], more: { isSidechain: true, agentId: 'old' } }))
  helper('a1', '', 'Explore', ownWords(2, aside) + claude({ id: 'h1', s: 5, use: [100, 0, 0, 7], more: aside }))
  helper('a2', '', 'Explore', ownWords(3, aside) + claude({ id: 'h2', s: 6, use: [200, 0, 0, 7], tool: ['t3', 'Bash'], more: aside }))
  helper('a3', 'workflows/wf_1', null, ownWords(4, aside) + claude({ id: 'h3', s: 7, use: [400, 0, 0, 7], tool: ['t4', 'SubagentHandback'], more: aside }))
  // An answer of the main record that a helper took along is not used twice.
  appendFileSync(path.join(sub, 'agent-a2.jsonl'), claude({ id: 'm1', s: 1, use: [1, 0, 0, 1], tool: ['t1', 'Task'], more: aside }).replace(at(1), at(6)))
  const list = [member('blue', []), member('panel', [{ file, kind: 'claude' }])], one = (await swarm.look(look(list)))!
  assert.deepEqual(one.workers.map((w) => [w.name, w.under, w.state, w.used?.input]), [['blue', null, 'working', undefined], ['panel', 'blue', 'working', 1], ['Explore', 'panel', 'done', 100], ['Explore 2', 'panel', 'working', 200], ['Segéd', 'panel', 'working', 10], ['Segéd 2', 'panel', 'done', 400]])
  assert.deepEqual([one.total!.input, one.total!.calls, one.team], [711, 5, null])
  assert.equal(one.workers.find((w) => w.name === 'Explore')!.ended, at(5))
  // The one they help has stopped, and they write nothing more. Where names may come from the shop no kind of helper is told.
  now.s = 200
  const later = (await swarm.look(look([list[0]!, { ...list[1]!, state: 'stopped' }], { names: false })))!
  assert.deepEqual(later.workers.slice(2).map((w) => [w.name, w.state]), [['Segéd', 'done'], ['Segéd 2', 'stopped'], ['Segéd 3', 'stopped'], ['Segéd 4', 'done']])
  // Asked to go on, it is at work again.
  appendFileSync(path.join(sub, 'agent-a1.jsonl'), ownWords(205, aside) + claude({ id: 'h4', s: 206, use: [1000, 0, 0, 1], tool: ['t5', 'Read'], more: aside }))
  now.s = 220
  assert.deepEqual((({ state, tool, used }) => [state, tool, used!.input])((await swarm.look(look(list)))!.workers[2]!), ['working', 'Read', 1100])
})

test('a helper that was stopped stays so, whatever the one it helps does next; one that waits or is in a tool has not stopped', async (t) => {
  const aside = { isSidechain: true }, words = (s: number, text: string): string => ownWords(s, aside).replace('TITKOS', text)
  const make = (): { now: { s: number }; at: (s: number, state: Member['state']) => Promise<string>; put: (id: string, lines: string) => void; say: (lines: string) => void } => {
    const dir = folder(t), file = path.join(dir, 'sess.jsonl'), now = { s: 0 }, swarm = swarmAt(now)
    mkdirSync(path.join(dir, 'sess', 'subagents'), { recursive: true })
    writeFileSync(file, ownWords(0) + claude({ id: 'm1', s: 1, use: [1, 0, 0, 1], tool: ['t1', 'Agent'] }))
    return { now, put: (id, lines) => appendFileSync(path.join(dir, 'sess', 'subagents', `agent-${id}.jsonl`), lines), say: (lines) => appendFileSync(file, lines), at: async (s, state) => { now.s = s; return (await swarm.look(look([member('blue', []), member('p', [{ file, kind: 'claude' }], { state })])))!.workers.slice(2).map((w) => w.state).join() } }
  }
  const inTool = words(2, 'x') + claude({ id: 'h1', s: 5, use: [1, 0, 0, 1], tool: ['t2', 'Bash'], more: aside })
  // Interrupted: at once, and still when the panel is at something else; asked to go on, it works.
  const a = make()
  a.put('x', inTool + words(9, '[Request interrupted by user for tool use]'))
  assert.deepEqual([await a.at(10, 'working'), await a.at(200, 'idle'), await a.at(7200, 'working')], ['stopped', 'stopped', 'stopped'])
  a.put('x', words(7201, 'tovább') + claude({ id: 'h2', s: 7202, use: [1, 0, 0, 1], tool: ['t3', 'Bash'], more: aside }))
  assert.equal(await a.at(7215, 'working'), 'working')
  // It fell silent in a tool while its panel rested: found to have stopped, that stays until it writes again.
  const b = make()
  b.put('x', inTool)
  // The panel waits for a yes, maybe for this very tool; and a tool takes as long as it takes.
  assert.deepEqual([await b.at(70, 'waiting'), await b.at(4000, 'working'), await b.at(4010, 'idle'), await b.at(4020, 'working'), await b.at(4030, 'waiting')], ['working', 'working', 'stopped', 'stopped', 'stopped'])
  // In no tool, and silent for longer than an answer takes.
  const c = make()
  c.put('x', inTool + back('t2', 8, aside))
  assert.deepEqual([await c.at(300, 'working'), await c.at(700, 'working')], ['working', 'stopped'])
  // Killed or failed: the program tells it to the one it helped.
  const d = make(), told = (id: string, s: number, how: string): string => `${JSON.stringify({ type: 'queue-operation', operation: 'enqueue', timestamp: at(s), content: `<task-notification>\n<task-id>${id}</task-id>\n<status>${how}</status>\n<summary>TITKOS <status>completed</status></summary>` })}\n`
  for (const id of ['k', 'l', 'm']) d.put(id, inTool.replaceAll('h1', id))
  assert.equal(await d.at(10, 'working'), 'working,working,working')
  d.say(told('k', 12, 'killed') + told('l', 12, 'failed') + told('m', 3, 'killed'))
  assert.equal(await d.at(20, 'working'), 'stopped,failed,working')
})

test('after a restart of the app the sums are "at least" where something may be missing; too many workers are told together', async (t) => {
  const dir = folder(t), file = path.join(dir, 'a.jsonl')
  writeFileSync(file, claude({ id: 'm1', s: 500, use: [10, 0, 0, 1] }))
  const of = (more: Partial<Member>, o: Partial<Look> = {}): Look => look([member('blue', []), member('a', [{ file, kind: 'claude' }], { from: T0, ...more })], o)
  const after = swarmAt({ s: 600 })
  assert.deepEqual([(await after.look(of({ first: T0 })))!.part, (await after.look(of({ first: T0 + 490_000 })))!.part, (await swarmAt({ s: -5 }).look(of({ first: T0 })))!.part], [true, undefined, undefined])
  const turn = (await after.look(of({}, { since: { credits: 0, unsaid: 0, thought: null, part: true } })))!
  assert.deepEqual([turn.part, turn.turn.part], [undefined, true])
  const sub = path.join(dir, 'a', 'subagents')
  mkdirSync(sub, { recursive: true })
  for (let i = 0; i < 160; i++) writeFileSync(path.join(sub, `agent-${i}.jsonl`), claude({ id: `h${i}`, s: 510 + i, use: [1, 0, 0, 0], more: { isSidechain: true } }))
  const many = (await swarmAt({ s: 900 }).look(of({})))!
  assert.deepEqual([many.workers.length, many.more], [150, { count: 12, used: { input: 12, output: 0, cacheRead: 0, cacheWrite: 0, calls: 12 } }])
  assert.equal(many.workers.reduce((n, w) => n + (w.used?.input ?? 0), 0) + many.more!.used!.input, many.total!.input)
})

test('where nothing was written the figures are the same ones, and time still passes', async (t) => {
  const file = path.join(folder(t), 'a.jsonl'), now = { s: 60 }, swarm = swarmAt(now), of = (more: Partial<Look> = {}): Look => look([member('blue', [{ file, kind: 'claude' }])], more)
  writeFileSync(file, claude({ id: 'm1', s: 1, use: [1, 0, 0, 1] }))
  const one = await swarm.look(of())
  assert.equal(await swarm.look(of()), one)
  assert.notEqual(await swarm.look(of({ credits: 1 })), one)
  const two = await swarm.look(of())
  now.s += 6
  assert.notEqual(await swarm.look(of()), two)
  appendFileSync(file, claude({ id: 'm2', s: 2, use: [1, 0, 0, 1] }))
  assert.equal((await swarm.look(of()))!.total!.input, 2)
})

test('a conversation gone on with in a new record counts once, in the swarm as in the use of the run', async (t) => {
  const dir = folder(t), one = path.join(dir, 'one.jsonl'), two = path.join(dir, 'two.jsonl'), old = claude({ id: 'm1', s: 1, use: [10, 0, 0, 1] }), box = path.join(dir, 'blue')
  writeFileSync(one, old)
  writeFileSync(two, old + claude({ id: 'm2', s: 2, use: [30, 0, 0, 2] }))
  mkdirSync(box)
  writeFileSync(path.join(box, 'logs.json'), JSON.stringify([{ log: one, ms: 5 }]))
  writeFileSync(path.join(box, 'status.json'), JSON.stringify({ transcript_path: two }))
  const run = { id: 'r', createdAt: at(0), agents: [{ id: 'blue', name: 'BLUE', state: 'working' }] } as unknown as BlueRun
  const members = membersOf({ run, turn: T0, panels: [], team: [], named: (n) => n, project: (p) => p, dirOf: () => box, files: async () => [] })
  const seen = (await swarmAt({ s: 60 }).look(look(members)))!, { claude: used } = await createMeter().read([box])
  assert.deepEqual(seen.total, { input: 40, cacheWrite: 0, cacheRead: 0, output: 3, calls: 2 })
  assert.deepEqual([used!.input, used!.output, used!.agents], [seen.team!.input, seen.team!.output, 2])
})

test('of an agent of the owner only what came after BLUE gave it work counts; the turn counts from the last message', async (t) => {
  const file = path.join(folder(t), 'a.jsonl'), swarm = swarmAt({ s: 600 })
  // A long life before: the reading begins near the end of the record, not at its beginning.
  const before = Array.from({ length: 60 }, (_, i) => claude({ id: `o${i}`, s: i, use: [1, 0, 0, 1] }) + `${JSON.stringify({ type: 'attachment', text: 'x'.repeat(100_000), timestamp: at(i) })}\n`).join('')
  writeFileSync(file, before + claude({ id: 'n1', s: 100, use: [10, 0, 0, 1], tool: ['t1', 'Bash'] }) + claude({ id: 'n2', s: 200, use: [100, 0, 0, 1] }))
  const seen = (await swarm.look(look([member('blue', null, { state: 'idle' }), member('x', [{ file, kind: 'claude' }], { from: T0 + 90_000 })], { turn: T0 + 150_000 })))!
  assert.deepEqual([seen.total!.input, seen.workers[1]!.tools, seen.turn.used!.input, seen.turn.last], [110, 1, 100, at(200)])
})

test('Codex: the sum it tells again is no new call, and a resumed one brings only what is new', async (t) => {
  const dir = folder(t), file = path.join(dir, 'rollout-1.jsonl'), swarm = swarmAt({ s: 60 }), of = look([member('c', [{ file, kind: 'codex' }])])
  const line = (s: number, type: string, payload: object): string => `${JSON.stringify({ timestamp: at(s), type, payload })}\n`
  const use = (input: number, cached: number, output: number): object => ({ input_tokens: input, cached_input_tokens: cached, output_tokens: output, reasoning_output_tokens: 1, total_tokens: input + output })
  const count = (s: number, total: object, last: object): string => line(s, 'event_msg', { type: 'token_count', info: { total_token_usage: total, last_token_usage: last, model_context_window: 258_400 } })
  // Taken up again: the first sum holds an earlier life.
  writeFileSync(file, line(0, 'session_meta', { id: 'x' }) + line(1, 'response_item', { type: 'function_call', name: 'shell', call_id: 'c1', arguments: 'TITKOS' }) + count(2, use(9000, 8000, 500), use(1000, 800, 50)))
  const one = (await swarm.look(of))!
  assert.deepEqual([one.total, one.workers[0]!.tool, one.workers[0]!.tools], [{ input: 200, cacheRead: 800, cacheWrite: 0, output: 50, calls: 1 }, 'shell', 1])
  // Said again with news of the plan only; then nothing about tokens; then one more call.
  appendFileSync(file, line(3, 'response_item', { type: 'function_call_output', call_id: 'c1' }) + count(3, use(9000, 8000, 500), use(1000, 800, 50)) + line(4, 'event_msg', { type: 'token_count', info: null }) + count(5, use(10_500, 9400, 520), use(1500, 1400, 20)))
  const two = (await swarm.look(of))!
  assert.deepEqual([two.total, two.workers[0]!.tool, two.workers[0]!.context], [{ input: 300, cacheRead: 2200, cacheWrite: 0, output: 70, calls: 2 }, undefined, { used: 1520, max: 258_400 }])
})

test('what nobody has noted is not known, never 0', async (t) => {
  const dir = folder(t), file = path.join(dir, 'a.jsonl'), swarm = swarmAt({ s: 60 })
  // An error the program wrote itself used nothing, and an answer without figures is no call.
  writeFileSync(file, claude({ id: 'e', s: 1, use: [0, 0, 0, 0] }) + claude({ id: 'n', s: 2 }))
  const seen = (await swarm.look(look([
    member('blue', [{ file, kind: 'claude' }]), member('lost', [{ file: path.join(dir, 'nincs.jsonl'), kind: 'claude' }]), member('worker', null), member('later', null, { state: 'queued' }), member('new', [], { since: T0 + 55_000 }),
    member('ideas', null, { state: 'done', team: true, fixed: { input: 5, output: 5, cacheRead: 0, cacheWrite: 0 } })
  ], { credits: 7, since: { credits: 3, unsaid: 1, thought: { input: 5, output: 5, cacheRead: 0, cacheWrite: 0, ms: null, agents: 1 } } })))!
  assert.deepEqual(seen.workers.map((w) => w.used), [{ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 }, null, null, null, null, { input: 5, output: 5, cacheRead: 0, cacheWrite: 0 }])
  assert.deepEqual([seen.missing, seen.total!.input, seen.team!.input, seen.turn.used!.input, seen.turn.credits, seen.credits], [2, 5, 5, 5, 3, 7])
  // Nothing at all is known: no sum either.
  assert.equal((await swarm.look(look([member('worker', null)], { run: 'r2' })))!.total, null)
})

test('who is in the run: BLUE, its team, the agents it gave work and those of a workflow', () => {
  const task = (more: object): object => ({ id: 'i', kind: 'computer', name: 'Titkos név', program: 'Claude Code', account: null, project: 'munka', state: 'working', startedAt: at(10), endedAt: null, own: true, ...more })
  const run = {
    id: 'r', createdAt: at(0), agents: [{ id: 'blue', name: 'BLUE', state: 'done' }, { id: 'w1', name: 'Panni', state: 'blocked' }],
    tasks: [task({ agent: 'w1', kind: 'webshop', endedAt: at(30) }), task({ agent: 'tmux:d:%1', pid: 5 }), task({ agent: 'tmux:d:%2', own: false, startedAt: at(20), endedAt: at(40), state: 'done' }), task({ agent: 'tmux:d:%2', own: false, startedAt: at(50) }), task({ agent: 'fcc:1', program: 'Háttérmunkás' })],
    workflow: { id: 'f', phases: [{ title: '1', agents: [{ name: 'x', state: 'waiting' }, { name: 'y', state: 'skipped' }] }] }
  } as unknown as BlueRun
  const panel = (id: string, pid: number, state: 'working' | 'waiting'): { id: string; project: null; state: typeof state; agent: MachineAgent } => ({ id, project: null, state, agent: { id, kind: 'claude', title: '', where: '', state, pid } })
  const members = membersOf({ run, turn: T0 + 5000, panels: [panel('tmux:d:%9', 1, 'working'), panel('tmux:d:%1', 5, 'waiting')], team: ['w1'], named: () => 'Ügynök', project: () => null, dirOf: (id) => id, files: async () => [] })
  // One that is skipped never began: it used nothing, and that is known.
  assert.deepEqual([members.at(-1)!.fixed, members.at(-2)!.fixed, members[3]!.before, members[3]!.first], [{ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, undefined, 20_000, T0 + 20_000])
  assert.deepEqual(members.map((m) => [m.name, m.state, m.row, m.files === null, m.from === undefined ? undefined : (m.from - T0) / 1000, m.since === undefined ? undefined : (m.since - T0) / 1000]), [
    ['BLUE', 'idle', undefined, false, undefined, 5], ['Ügynök', 'failed', 1, false, undefined, 10],
    // Its panel waits for the owner. Another one's own agent counts from the first work BLUE gave it.
    ['Ügynök', 'waiting', 3, false, 0, 10], ['Ügynök', 'working', undefined, false, 20, 50], ['Ügynök', 'working', undefined, true, 0, 10],
    ['Ügynök', 'queued', undefined, true, undefined, undefined], ['Ügynök', 'stopped', undefined, true, undefined, undefined]
  ])
})
