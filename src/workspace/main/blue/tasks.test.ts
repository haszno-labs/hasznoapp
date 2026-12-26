// Who had which task and how it ended, what the phone gets of it, and what a stop from there does to it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BlueRun, BlueTask } from '../../types'
import { metaOf } from '../../renderer/blue/fleet'
import { farOf } from './far'
import { parseSaved } from './logic'
import { accountName, withoutPlaces } from './outward'
import { createPhone, fitState, phoneView, type PhoneState } from './phone'
import { agent, repoIn, rig, skip, until, type Rig } from './rig.test'
import { createTasks, DONE_SENT, folderName, pick, workOf, type DoneTask } from './tasks'

const at = '2026-12-25T10:00:00.000Z'
const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const task = (n: number, over: Partial<BlueTask> = {}): BlueTask => ({ id: uuid(n), agent: `tmux:default:%${n}`, own: true, kind: 'computer', name: `Feladat ${n}`, program: 'Claude Code', account: null, project: 'bolt', state: 'working', startedAt: new Date(Date.parse(at) + n * 1000).toISOString(), endedAt: null, ...over })
const over = { state: 'done' as const, endedAt: at }
const newRun = (tasks: BlueTask[] = []): BlueRun => ({ id: '1', goal: 'cél', createdAt: at, state: 'running', shop: 'bolt', summary: null, messages: [], survey: false, shopOnly: false, sawMachine: true, draft: null, tasks,
  agents: [{ id: 'blue', name: 'BLUE', page: null, state: 'working', pane: null }] })
const ALL = { run: true, panels: true, words: true, kept: false }
function box(tasks: BlueTask[] = []) {
  const k = { run: newRun(tasks) as BlueRun | null, now: Date.parse(at) }
  const t = createTasks({ run: () => k.run, now: () => k.now, save: (list) => { k.run = { ...k.run!, tasks: list } } })
  const look = (agents: Parameters<typeof t.seen>[0], followed = false): DoneTask[] => { k.now += 5000; t.seen(agents, new Set(), () => followed); return t.done(ALL) }
  return Object.assign(k, { t, look })
}

test('an account goes as authmux names it, and neither a path nor an address goes in a name, a project or a line', () => {
  assert.deepEqual([accountName('claude4'), accountName('anna.kis@pelda.hu'), accountName(null), accountName(undefined), accountName('')], ['claude4', 'anna.kis', null, null, null])
  const k = box()
  k.t.start(workOf(agent(1), { name: 'Egy', folder: '/home/teszt/bolt/', account: 'claude4' }))
  k.t.start(workOf(agent(2, { account: 'anna@pelda.hu' }), { name: 'Kettő' }))
  k.t.start(workOf(agent(3, { kind: 'codex' })))
  for (const n of [3, 2, 1]) { k.now += 1000; k.t.over(`tmux:default:%${n}`, 'done') }
  assert.deepEqual(k.t.done(ALL).map((x) => [x.name, x.kind, x.account, x.project]), [['Egy', 'claude', 'claude4', 'bolt'], ['Kettő', 'claude', 'anna', undefined], ['Agent 3', 'codex', undefined, undefined]])
  // A panel's title is often what its shell writes there.
  for (const title of ['anna@gep: ~/ugyfelek/x', '✳ ~/ugyfelek', 'gep:/home/anna/x', '/home/anna/x', 'C:\\anna', 'Levél neki: anna@pelda.hu', 'ａnna＠gep']) {
    k.now += 1000
    k.t.start(workOf(agent(9, { title, folder: '/home/teszt/anna@pelda.hu' })))
    k.t.over('tmux:default:%9', 'done')
    const [last] = k.t.done(ALL)
    assert.deepEqual([last!.name, last!.project], ['Claude Code', undefined], title)
    assert.equal(farOf([agent(9, { title })], [], [], true).panels[0]!.name, 'Claude Code', title)
  }
  const [panel] = farOf([agent(9, { title: '✳ Kosár/pénztár javítása', account: 'anna@pelda.hu' })], [], [], true, () => ({ project: 'anna@pelda.hu', doing: 'Read(~/titok) anna@gep C:\\Users\\anna\\x.ts src/a/b.ts' })).panels
  assert.deepEqual([panel!.name, panel!.account, panel!.project, panel!.doing], ['Kosár/pénztár javítása', 'anna', undefined, 'Read(…/titok) … …/x.ts …/b.ts'])
  assert.equal(farOf([agent(9, { account: 'claude4' })], [], [], false).panels[0]!.account, undefined)
  assert.deepEqual([withoutPlaces('24/24 kész, nézd: https://haszno.test/a/b'), withoutPlaces('anna@gep:~$')], ['24/24 kész, nézd: https://haszno.test/a/b', '…'])
  assert.deepEqual([folderName('/home/teszt/bolt'), folderName('~'), folderName(undefined)], ['bolt', null, null])
})

test('names, projects and accounts of the computer stay here without the second switch, its agents without the first', () => {
  const k = box([task(1, { ...over, account: 'claude4', project: 'titok' }), task(2, { ...over, kind: 'webshop', agent: 'w-1', name: 'Főoldal', project: 'bolt', account: 'claude4' })])
  const view = (o: Partial<typeof ALL>): unknown => k.t.done({ ...ALL, ...o }).map((x) => [x.name, x.project, x.account])
  assert.deepEqual(view({ words: false }), [['Claude Code', undefined, undefined], ['Főoldal', 'bolt', undefined]])
  assert.deepEqual(view({ panels: false, words: false, kept: true }), [['Ügynök', undefined, undefined]])
  assert.deepEqual(view({}), [['Feladat 1', 'titok', 'claude4'], ['Főoldal', 'bolt', 'claude4']])
  // A run of another key.
  assert.deepEqual(view({ run: false }), [])
  assert.doesNotMatch(JSON.stringify(k.t.done(ALL)), /tmux|\/home|w-1/)
})

test('a foreign agent has a task from when it was first seen at work until it rests', () => {
  const k = box()
  // At work before anyone looked: when it began is not known.
  k.look([agent(2), agent(1, { state: 'idle' })])
  k.look([agent(1)])
  const began = new Date(k.now).toISOString()
  // Gone, or at rest, only once may be a screen in motion.
  assert.deepEqual(k.look([agent(1, { state: 'permission' })]).map((x) => [x.name, x.state, x.since]), [['Agent 2', 'stopped', undefined]])
  assert.deepEqual(k.look([agent(1, { state: 'idle' })]).map((x) => [x.name, x.state, x.since]), [['Agent 2', 'stopped', undefined]])
  assert.deepEqual(k.look([agent(1, { state: 'idle' })]).map((x) => [x.name, x.state, x.since]), [['Agent 1', 'done', began], ['Agent 2', 'stopped', undefined]])
  // New work is a new task, and one that BLUE gives is no foreign one any more.
  k.look([agent(1)])
  k.t.again(workOf(agent(1)))
  assert.deepEqual([k.run!.tasks!.length, k.t.works('tmux:default:%1')], [1, true])
  for (let i = 0; i < 2; i++) k.look([agent(1, { state: 'idle' })])
  assert.equal(k.t.done(ALL).filter((x) => x.name === 'Agent 1').length, 2)
  // Another run does not show the ended ones of the last.
  k.run = { ...newRun(), id: '2' }
  assert.deepEqual(k.look([]), [])
})

test('one of the run ends by what the app is told while it is followed, and by two looks when it is not', () => {
  const k = box([task(1), task(2, { pid: 20 })])
  const states = (): unknown => k.run!.tasks!.map((x) => x.state)
  const idle = [agent(1, { state: 'idle' })]
  for (let i = 0; i < 3; i++) k.look([...idle, agent(2, { pid: 20 })], true)
  assert.deepEqual(states(), ['working', 'working'])
  k.look([...idle, agent(2, { pid: 21, state: 'idle' })])
  k.look([...idle, agent(2, { pid: 21, state: 'idle' })])
  // The panel of the second holds another agent by now.
  assert.deepEqual(states(), ['done', 'stopped'])
  k.t.again(workOf(agent(1)))
  assert.deepEqual(k.run!.tasks!.map((x) => [x.id, x.state]), [[uuid(2), 'stopped'], [uuid(1), 'working']])
  k.t.over('tmux:default:%1', 'failed')
  k.t.over('tmux:default:%1', 'done')
  assert.equal(k.t.done(ALL).find((x) => x.id === uuid(1))!.state, 'failed')
  // Stopped by the owner is not done; new work begins anew.
  k.t.again(workOf(agent(1)))
  k.t.halted('tmux:default:%1')
  k.t.over('tmux:default:%1', 'done')
  assert.equal(k.t.done(ALL).find((x) => x.id === uuid(1))!.state, 'stopped')
})

test('what the owner does later in a panel BLUE has finished with is the owner\'s own: another task', () => {
  const k = box([task(1, { pid: 11, ...over })])
  const busy = [agent(1, { pid: 11, own: true })], rest = [agent(1, { pid: 11, own: true, state: 'idle' })]
  // The first look may be from before the end.
  for (const list of [busy, rest, rest]) assert.deepEqual(k.look(list).map((x) => x.id), [uuid(1)])
  for (const list of [busy, busy, rest, rest]) k.look(list)
  assert.deepEqual([k.t.done(ALL).map((x) => x.id === uuid(1)), k.run!.tasks!.length, k.t.works('tmux:default:%1')], [[false, true], 1, false])
  // More work of BLUE for it: its own task goes on.
  for (const list of [busy, busy]) k.look(list)
  k.t.again(workOf(busy[0]!))
  for (const list of [busy, rest, rest]) k.look(list, true)
  assert.deepEqual([k.t.works('tmux:default:%1'), k.t.done(ALL).length], [true, 1])
})

test('kept: one at work never gives way to one that has ended; sent: the newest twenty', () => {
  const list = [task(1), ...Array.from({ length: 40 }, (_, i) => task(i + 2, { ...over, endedAt: new Date(Date.parse(at) + i * 1000).toISOString() })), task(50)]
  const got = pick(list, 30)
  assert.deepEqual([got.length, got[0]!.id, got[1]!.id, got.at(-1)!.id], [30, uuid(1), uuid(14), uuid(50)])
  const sent = box(list).t.done(ALL)
  assert.deepEqual([sent.length, sent[0]!.id, sent.at(-1)!.id], [DONE_SENT, uuid(41), uuid(22)])
})

const ended = (n: number): DoneTask => ({ id: uuid(n), name: `Feladat ${n}`, kind: 'claude', state: 'done', since: at, endedAt: at })
test('too large a state loses what has ended first, the oldest of it before the rest', () => {
  const messages = Array.from({ length: 40 }, () => ({ at, from: 'BLUE', kind: 'message' as const, text: 'á'.repeat(790) }))
  const view = { ...phoneView({ run: newRun(), status: 'running', approvals: 0 }), messages, done: Array.from({ length: 20 }, (_, i) => ended(i)) }
  const fitted = fitState(view, [])
  assert.deepEqual([fitted.done, fitted.messages.length < 40], [undefined, true])
  const less = fitState({ ...view, messages: messages.slice(0, 39) }, [])
  assert.ok(!less.done || less.done[0]!.id === uuid(0))
  assert.equal(fitState({ ...view, messages: messages.slice(0, 5) }, []).done!.length, 20)
})

/** The fields of a state, those of its lists too. */
const fieldsOf = (s: PhoneState): string[] => [...Object.keys(s), ...['agents', 'panels', 'questions'].flatMap((l) => ((s as unknown as Record<string, object[]>)[l] ?? []).flatMap((x) => Object.keys(x).map((f) => `${l}.${f}`)))]
test('each older server gets all it knows: the newest fields go first, in any mix, then the ideas, the ids, the projects, the rest', async () => {
  const IDEAS = ['ideas'], PULLS = ['pulls'], HANDS = ['panels.takes', 'questions.options'], OURS = ['permissions', 'runPulls', 'prompts', 'done', 'agents.account', 'panels.account'], IDS = ['agents.id', 'agents.since', 'agents.stops', 'panels.id', 'panels.since', 'panels.stops', 'panels.kind', 'panels.own']
  const LEAN = ['chats', 'panels.project', 'panels.doing'], OLD = ['panels', 'questions', 'steps', 'projects', 'takesPictures']
  const run = async (refuses: string[]): Promise<{ states: string[][]; last: string[]; link: string }> => {
    let last: string[] = []
    const states: string[][] = [], waits: (() => void)[] = []
    let now = 0
    const phone = createPhone({
      origin: 'https://haszno.test', name: 'gép', key: () => 'k', now: () => now, later: (fn) => { waits.push(fn); return () => { waits.splice(waits.indexOf(fn), 1) } },
      fetch: (async (_url: string, init: RequestInit) => {
        const { state } = JSON.parse(init.body as string) as { state?: PhoneState }
        if (state) states.push(fieldsOf(state))
        const refused = state && fieldsOf(state).some((f) => refuses.includes(f))
        if (state && !refused) last = fieldsOf(state)
        return refused ? new Response('{}', { status: 400 }) : new Response(JSON.stringify({ commands: [], pollSeconds: 3 }))
      }) as typeof fetch,
      view: async () => ({ ...phoneView({ run: { ...newRun(), workflow: { id: uuid(7), title: 'x', state: 'done', startedAt: at, endedAt: at, phases: [{ title: 'x', agents: [{ name: 'x', state: 'done', free: true, write: false }] }] }, ideas: { topic: 'x', state: 'done', startedAt: at, endedAt: at, thinkers: [], choosing: 'done', list: [] }, agents: [...newRun().agents, { id: 'w', name: 'Panni', page: 'home', state: 'working', pane: null }], prompts: ['Tovább'], pulls: [{ repo: 'a/b', number: 1, title: 'x', state: 'open', additions: 1, deletions: 1, files: 1 }] }, status: 'running', approvals: 0, pulls: true, steps: [],
        member: () => ({ id: uuid(3), since: at, account: 'claude4' }), past: [{ ...newRun(), id: '0', ownWords: true }] }), permissions: { free: true, accounts: false, machine: true, words: false }, tries: [{ id: uuid(8), from: 'BLUE', title: 'x', live: true, link: 'https://haszno.com/', steps: [] }], pulls: [{ repo: 'a/b', number: 2, title: 'y', added: 1, removed: 0, draft: false, checks: 'passed' as const }], done: [ended(1)], work: [{ id: uuid(6), name: 'x', project: 'bolt', branch: 'blue/x-a1b2c3', state: 'closed' as const, added: 1, removed: 0, files: 1 }], questions: [{ id: uuid(5), agent: uuid(4), name: 'x', kind: 'permission' as const, text: 'Mehet?', options: [{ key: '1', label: 'Yes' }, { key: '2', label: 'No' }] }], projects: ['bolt'], takesPictures: true as const, takesFiles: true as const, app: { version: '0.8.21', asked: false },
        panels: [{ id: uuid(4), name: 'x', state: 'working' as const, kind: 'claude' as const, own: true as const, chat: true as const, stops: true as const, takes: true as const, since: at, account: 'claude4', project: 'bolt', doing: 'x' }] }),
      shops: async () => [], picture: () => null, command: async () => undefined, explain: String,
      memory: { device: () => 'd', find: () => undefined, answered: () => [], remember: () => true }, changed: () => undefined, log: () => undefined
    })
    await phone.set(true)
    for (let i = 0; i < 28; i++) { waits.shift()?.(); now += 3000; for (let j = 0; j < 100; j++) await new Promise((done) => setImmediate(done)) }
    const { link } = phone.status()
    phone.dispose()
    return { states, last, link }
  }
  const TRIES = ['tries'], PAIRS = ['pairsAgain'], WORK = ['work'], FILES = ['takesFiles'], APP = ['app'], FLOW = ['workflow'], CHATS = ['panels.chat', 'questions.agent'], older = [IDEAS, IDS, LEAN, OLD]
  // Of the first ten a server may lack any; it has the older ones only when it has all before them.
  const free = [TRIES, CHATS, PAIRS, FILES, WORK, OURS, FLOW, APP, HANDS, PULLS]
  const servers = [...Array.from({ length: 2 ** free.length }, (_, bits) => free.filter((_g, i) => bits & 1 << i)), ...older.map((_, i) => [...free, ...older.slice(0, i + 1)])]
  for (const refuses of servers) {
    const { states, last, link } = await run(refuses.flat())
    const known = [...free, ...older].filter((g) => !refuses.includes(g)).flat()
    assert.deepEqual([last.filter((f) => [...free, ...older].flat().includes(f)).sort(), link], [[...known].sort(), 'connected'], refuses.flat().join())
    // No try is made twice.
    assert.equal(new Set(states.map((s) => s.join())).size, states.length)
    // One with everything, one without each, one without all, and each again.
    assert.ok(states.length <= 2 * free.length + 2, `${states.length}: ${refuses.join()}`)
  }
})

test('a server that does not know the switch for terminals gets the other permissions, also when it lacks more', async () => {
  for (const app of [false, true]) {
    let last: PhoneState | undefined, tries = 0
    const waits: (() => void)[] = []
    let now = 0
    const phone = createPhone({
      origin: 'https://haszno.test', name: 'gép', key: () => 'k', now: () => now, later: (fn) => { waits.push(fn); return () => { waits.splice(waits.indexOf(fn), 1) } },
      fetch: (async (_url: string, init: RequestInit) => {
        const { state } = JSON.parse(init.body as string) as { state?: PhoneState }
        if (state) tries++
        if ((state?.permissions && 'terminal' in state.permissions) || (app && state?.app)) return new Response('{}', { status: 400 })
        if (state) last = state
        return new Response(JSON.stringify({ commands: [], pollSeconds: 3 }))
      }) as typeof fetch,
      view: async () => ({ ...phoneView({ run: newRun(), status: 'running', approvals: 0 }), permissions: { free: true, accounts: false, machine: true, words: false, terminal: true }, done: [ended(1)], app: { version: '0.8.26', asked: false } }),
      shops: async () => [], picture: () => null, command: async () => undefined, explain: String,
      memory: { device: () => 'd', find: () => undefined, answered: () => [], remember: () => true }, changed: () => undefined, log: () => undefined
    })
    await phone.set(true)
    for (let i = 0; i < 28; i++) { waits.shift()?.(); now += 3000; for (let j = 0; j < 50; j++) await new Promise((done) => setImmediate(done)) }
    phone.dispose()
    assert.deepEqual([last?.permissions, last?.done?.length, !!last?.app], [{ free: true, accounts: false, machine: true, words: false }, 1, !app])
    if (!app) assert.equal(tries, 2)
  }
})

test('the saved tasks are read field by field', () => {
  const saved = (tasks: unknown): BlueTask[] | undefined => parseSaved(JSON.stringify({ version: 1, run: { ...newRun(), tasks } })).run?.tasks
  assert.deepEqual(saved([task(1, { account: 'claude4', pid: 7 }), { ...task(2), more: 1 }, { ...task(3), state: 'x' }, { ...task(4), endedAt: at }, { ...task(5), startedAt: 'x' }]), [task(1, { account: 'claude4', pid: 7 }), task(2)])
  assert.equal(saved('x'), undefined)
  assert.match(metaOf({ id: 'x', kind: 'claude', title: 't', where: 'a:0', state: 'idle', own: false, followed: false, repo: null, branch: null, changed: 0, account: 'claude4' }), /fiók: claude4/)
})

// ── Through the app ─────────────────────────────────────────────────────

let commands = 100
/** The phone's command, and the app's answer to it. */
async function halt(t: Parameters<typeof until>[0], r: Rig, ask: string): Promise<{ ok: boolean; error?: string }> {
  const id = uuid(commands++)
  r.knobs.inbox.push({ id, kind: 'halt', text: '', shop: null, ask })
  await until(t, () => r.phone.acks.some((a) => a.id === id))
  const { ok, error } = r.phone.acks.find((a) => a.id === id)!
  return { ok, ...(error ? { error } : {}) }
}
const panel = (r: Rig, name: string): NonNullable<PhoneState['panels']>[number] | undefined => r.phone.state?.panels?.find((x) => x.name === name)
const ends = (r: Rig): unknown[] => (r.phone.state?.done ?? []).map((x) => [x.name, x.state])
async function link(t: Parameters<typeof until>[0], r: Rig): Promise<void> {
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhoneWords', true)
  await r.call('blue.phone', true)
  await until(t, () => (r.phone.state?.panels?.length ?? 0) > 0)
}

test('the owner stops one of two from the phone: it is listed as stopped, the other goes on', { skip }, (t) => rig(t, true, async (r) => {
  await r.tool('start_agent', { name: 'Főoldal', page: 'home', task: 'Új cím' })
  const folder = repoIn(r)
  await r.tool('start_machine', { kind: 'claude', folder, name: 'Javító', task: 'Javítsd' })
  await r.tool('start_machine', { kind: 'claude', folder, name: 'Tesztelő', task: 'Teszteld' })
  // Without its process the next agent in the same panel would look like this one.
  r.knobs.agents = r.knobs.agents.map((a) => a.title === 'Agent 1' ? { ...a, pid: undefined } : a.title === 'Tesztelő' ? { ...a, account: 'claude4' } : a)
  await link(t, r)
  await until(t, () => panel(r, 'Tesztelő') !== undefined && panel(r, 'Agent 1') !== undefined)
  assert.deepEqual(['Javító', 'Tesztelő', 'Agent 1'].map((n) => { const x = panel(r, n)!; return [x.account, x.stops] }), [[undefined, true], ['claude4', true], [undefined, undefined]])
  assert.match((await halt(t, r, panel(r, 'Agent 1')!.id!)).error!, /Nem biztos/)
  assert.deepEqual(r.did('interrupt'), [])

  assert.deepEqual(await halt(t, r, panel(r, 'Javító')!.id!), { ok: true })
  await until(t, () => ends(r).length > 0)
  assert.deepEqual([ends(r), r.did('close'), panel(r, 'Tesztelő')!.state], [[['Javító', 'stopped']], [], 'working'])
  assert.deepEqual(await halt(t, r, r.phone.state!.agents.find((a) => a.name === 'Főoldal')!.id!), { ok: true })
  await until(t, () => ends(r).length > 1)
  assert.deepEqual(ends(r)[0], ['Főoldal', 'stopped'])
  assert.doesNotMatch(JSON.stringify([r.phone.state!.done, r.phone.state!.panels]), /tmux|\/tmp/)

  // Without the first switch the phone sees none of the computer's agents, ended ones neither.
  await r.call('blue.machinePhone', false)
  await until(t, () => r.phone.state?.panels === undefined)
  assert.deepEqual(r.phone.state!.done?.map((x) => x.state), ['stopped'])
  await r.call('blue.phone', false)
}, { interrupts: true }))

test('the owner stops a step of a plan: what builds on it does not start, the rest goes on', { skip }, (t) => rig(t, true, async (r) => {
  const step = (name: string, more: Record<string, unknown> = {}): Record<string, unknown> => ({ name, program: 'claude', folder: `/tmp/${name}`, task: 'x', ...more })
  await r.tool('propose_plan', { title: 'Terv', steps: [step('Egy'), step('Ketto'), step('Harom', { after: [0] })] })
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, () => r.did('open').length === 2)
  await link(t, r)
  await until(t, () => panel(r, 'Egy') !== undefined)
  assert.deepEqual(await halt(t, r, panel(r, 'Egy')!.id!), { ok: true })
  await until(t, () => ends(r).length > 0)
  assert.deepEqual([ends(r), r.did('open').length, (await r.state()).run!.plan!.steps[1]!.state], [[['Egy', 'stopped']], 2, 'working'])
  await r.call('blue.phone', false)
}, { interrupts: true }))

test('an agent stopped at the computer, by the owner or by BLUE, is listed as stopped on the phone', { skip }, (t) => rig(t, true, async (r) => {
  r.knobs.agents = r.knobs.agents.map((a) => ({ ...a, state: 'working' }))
  await link(t, r)
  await until(t, () => ['Agent 1', 'Agent 2'].every((n) => panel(r, n)?.state === 'working'))
  const [one, two] = r.knobs.agents.map((a) => a.id)
  await r.call('blue.machineInterrupt', one)
  await r.tool('interrupt_machine', { id: two })
  const ask = (await r.asks())[0]
  if (ask) await r.call('blue.answer', ask.id, true)
  await until(t, () => r.did('interrupt').length === 2)
  r.knobs.agents = r.knobs.agents.map((a) => ({ ...a, state: 'idle' }))
  // Two looks, five seconds apart.
  await until(t, () => { r.knobs.skew += 1000; return ends(r).length === 2 })
  assert.deepEqual(ends(r).map((x) => (x as string[])[1]), ['stopped', 'stopped'])
  await r.call('blue.phone', false)
}, { interrupts: true }))
