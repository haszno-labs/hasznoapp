// BLUE leading the computer's agents: what waits for the owner's yes, what is tried again and followed, what is dropped.
// The agents and tmux are stand-ins: nothing here touches a real panel.
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BlueMachineAsk, BlueState, WorkspaceMainContext } from '../../types'
import { ok, parseRpc, type ToolResult } from './gate'
import { installBlue } from './index'
import { PanelBusy, type Machine, type MachineAgent } from './machine'

/** Kept from before any mock, so real programs and sockets get their time. */
const realTimeout = globalThis.setTimeout
const settle = (): Promise<void> => new Promise((done) => { realTimeout(done, 40) })
/** step: how far a mocked clock moves on each look. */
async function until(t: TestContext, done: () => boolean | Promise<boolean>, step = 0): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (await done()) return
    if (step) t.mock.timers.tick(step)
    await settle()
  }
  assert.fail('did not happen')
}
const mockClock = (t: TestContext): void => t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
const tick = async (t: TestContext, ms: number): Promise<void> => { t.mock.timers.tick(ms); await settle() }

const agent = (n: number, more: Partial<MachineAgent> = {}): MachineAgent => ({ id: `tmux:default:%${n}`, kind: 'claude', title: `Agent ${n}`, where: `a:0.${n} bolt`, state: 'working', ...more })
const CHOICE = { text: 'Do you want to run this command?\nrm -rf build', options: [{ key: '1', label: 'Yes' }, { key: '2', label: 'No' }] }

async function rig(t: TestContext, free: boolean, run: (r: Awaited<ReturnType<typeof setUp>>) => Promise<void>): Promise<void> {
  const r = await setUp(free)
  try { await run(r) } finally {
    // The real clock again, so that closing can finish.
    t.mock.timers.reset()
    await r.close()
  }
}

async function setUp(free: boolean) {
  const box = mkdtempSync(path.join(tmpdir(), 'hmc-'))
  const home = process.env.HOME
  process.env.HOME = box // the machine switch installs the `blue` command into the home folder
  const told = path.join(box, 'told')
  const tmux = path.join(box, 'tmux')
  writeFileSync(tmux, `#!/bin/sh
case "$*" in
  *new-session*) echo '%0' ;;
  *list-panes*) echo '%0 0' ;;
  *display-message*) echo 0 ;;
  *load-buffer*) cat >> '${told}'; echo >> '${told}' ;;
esac
`)
  chmodSync(tmux, 0o755)
  const command = path.join(box, 'command')
  writeFileSync(command, '#!/bin/sh\n# haszno-blue: stand-in\n')
  mkdirSync(path.join(box, 'blue'))
  writeFileSync(path.join(box, 'blue', 'state.json'), JSON.stringify({ version: 1, freeAll: true, machine: true, machineFree: free }))

  const knobs: { agents: MachineAgent[]; busy: number; choice: typeof CHOICE | null; hold: Promise<void>; phone: boolean; broken: string } =
    { agents: [agent(1), agent(2)], busy: 0, choice: CHOICE, hold: Promise.resolve(), phone: false, broken: '' }
  const calls: unknown[][] = []
  const machine: Machine = {
    list: async () => knobs.agents.map((a) => ({ ...a })),
    read: async () => 'első sor\nKész: három fájl',
    waiting: async () => [],
    show: async () => undefined,
    send: async (id, text) => { calls.push(['send', id, text]); if (knobs.busy-- > 0) throw new PanelBusy('Its owner is typing there.') },
    open: async (o, alive) => {
      calls.push(['open', o])
      await knobs.hold
      if (o.name === knobs.broken) throw new Error('There is no such folder.')
      if (!alive?.()) { calls.push(['stopped']); throw new Error('Stopped.') }
      const made = agent(5 + knobs.agents.filter((a) => a.own).length, { kind: o.kind, title: o.name, own: true })
      knobs.agents.push(made)
      return made
    },
    interrupt: async (id) => { calls.push(['interrupt', id]) },
    prompt: async () => knobs.choice,
    choose: async (id, key, text) => { calls.push(['choose', id, key, text]) },
    close: async (id) => { calls.push(['close', id]) }
  }

  const handlers = new Map<string, (...a: unknown[]) => unknown>()
  const main: WorkspaceMainContext = {
    userDataDir: box, handle: (c, fn) => void handlers.set(c, fn), on: () => undefined, send: () => undefined, pickFolder: async () => null,
    openPath: async () => undefined, trash: async () => undefined, notify: () => undefined, log: () => undefined
  }
  let commanded = false
  const blue = installBlue(main, {
    socket: `haszno-test-${process.pid}`, machine: () => machine,
    access: { origin: 'https://haszno.test', get: () => ({ token: 'haszno_kulcs', scope: 'write' }), connect: async () => null, openEditor: () => undefined },
    find: async (p) => p === 'tmux' ? tmux : p === 'claude' ? '/bin/true' : null, command, isRunning: () => false, attach: () => Promise.reject(new Error('unused')),
    haszno: { tools: async () => [{ name: 'haszno_list_orders', description: 'Orders.', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } }], call: async (_t, name) => ok(name === 'haszno_webshop_list' ? { items: [{ id: 3, slug: 'bolt' }] } : { slug: 'bolt', draftVersion: 7 }) },
    fetch: (async (_url: string, init: RequestInit) => {
      if (init.method === 'DELETE') return new Response(null, { status: 204 })
      const { acks } = JSON.parse(init.body as string) as { acks: unknown[] }
      if (acks.length) commanded = true
      return new Response(JSON.stringify({ commands: commanded ? [] : [{ id: '00000000-0000-4000-8000-00000000000a', kind: 'say', text: 'Hogy állsz?', shop: null }], pollSeconds: 2 }), { status: 200 })
    }) as typeof fetch
  })
  const call = async <T>(c: string, ...a: unknown[]): Promise<T> => await handlers.get(c)!(...a) as T
  const state = (): Promise<BlueState> => call('blue.state')
  await call('blue.start', 'Munka', 'bolt')
  const file = path.join(box, 'blue', 'runs', (await state()).run!.id, 'blue', 'mcp.json')
  const server = (JSON.parse(readFileSync(file, 'utf8')) as { mcpServers: { blue: { url: string; headers: Record<string, string> } } }).mcpServers.blue
  // Not fetch: its own timers must not meet the mocked ones.
  const tool = (name: string, args: Record<string, unknown> = {}): Promise<ToolResult> => new Promise((resolve, reject) => {
    const req = request(server.url, { method: 'POST', headers: server.headers }, (res) => {
      let body = ''
      res.setEncoding('utf8').on('data', (d: string) => { body += d }).on('end', () => resolve(parseRpc(body).result as ToolResult))
    })
    req.on('error', reject)
    req.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }))
  })
  return {
    box, knobs, calls, tool, call, state,
    /** Everything typed into BLUE's panel. */
    told: (): string => { try { return readFileSync(told, 'utf8') } catch { return '' } },
    did: (what: string): unknown[][] => calls.filter((c) => c[0] === what),
    asks: async (): Promise<BlueMachineAsk[]> => (await state()).asks as BlueMachineAsk[],
    async close(): Promise<void> {
      await call('blue.stop').catch(() => undefined)
      blue.dispose()
      process.env.HOME = home
      // A save may still be on its way into the folder: each try waits for the disk and lists the files anew.
      for (let left = 10; ; left--) {
        try { return await rm(box, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }) } catch (err) { if (!left) throw err }
      }
    }
  }
}

const skip = process.platform === 'win32' ? 'no tmux on Windows' : false
const START = { kind: 'claude', folder: '/tmp/bolt', name: 'Javító', task: 'Javítsd ki\u202e a hibát' }
const ONE = { id: 'tmux:default:%1' }

test('without "free" a start waits for the yes, runs exactly what was shown, and the answer does not wait for it', { skip }, (t) => rig(t, false, async (r) => {
  let release!: () => void
  r.knobs.hold = new Promise((done) => { release = done })
  assert.equal((await r.tool('start_machine', START)).isError, undefined)
  const [ask] = await r.asks()
  assert.deepEqual([ask.kind, ask.action, ask.risk], ['machine', 'start', 'normal'])
  assert.deepEqual(ask.details.map((d) => d.value), ['Claude Code', 'Javító', '/tmp/bolt', 'Javítsd ki a hibát'])
  assert.equal(r.calls.length, 0)
  let answered = false
  void r.call('blue.answer', ask.id, true).then(() => { answered = true })
  await until(t, () => answered)
  await until(t, () => r.did('open').length === 1)
  assert.deepEqual(r.calls, [['open', { kind: 'claude', folder: '/tmp/bolt', name: 'Javító', task: 'Javítsd ki a hibát' }]])
  assert.equal(r.told().includes('Jóváhagyva'), false)
  release()
  await until(t, () => r.told().includes('Jóváhagyva'))
  assert.ok((await r.state()).run!.messages.some((m) => m.to === 'machine' && m.text.startsWith('Új ügynök: Javító')))
}))

test('no runs nothing', { skip }, (t) => rig(t, false, async (r) => {
  await r.tool('start_machine', START)
  await r.tool('interrupt_machine', ONE)
  assert.equal((await r.asks()).length, 2)
  for (const ask of await r.asks()) await r.call('blue.answer', ask.id, false)
  assert.deepEqual([r.calls.length, (await r.asks()).length], [0, 0])
  assert.match(r.told(), /nem engedte/)
}))

test('free mode acts at once, until shop data has been read', { skip }, (t) => rig(t, true, async (r) => {
  assert.equal((await r.tool('start_machine', START)).isError, undefined)
  assert.equal((await r.tool('interrupt_machine', ONE)).isError, undefined)
  assert.deepEqual([r.did('open').length, r.did('interrupt').length, (await r.asks()).length], [1, 1, 0])
  assert.equal((await r.tool('use_haszno', { name: 'haszno_list_orders', args: {}, why: 'x' })).isError, undefined)
  await r.tool('start_machine', START)
  await r.tool('interrupt_machine', ONE)
  assert.deepEqual([r.did('open').length, r.did('interrupt').length, (await r.asks()).length], [1, 1, 2])
}))

test('an answer to another agent\'s prompt is always asked first', { skip }, (t) => rig(t, true, async (r) => {
  r.knobs.choice = null
  assert.equal((await r.tool('choose_machine', { ...ONE, key: '1', why: 'Kell.' })).isError, true)
  r.knobs.choice = CHOICE
  assert.equal((await r.tool('choose_machine', { ...ONE, key: '1', why: 'Kell.' })).isError, undefined)
  const [ask] = await r.asks()
  assert.deepEqual([ask.action, ask.risk, r.calls.length], ['choose', 'high', 0])
  assert.deepEqual(ask.details.slice(1).map((d) => d.value), [CHOICE.text, '1. Yes'])
  await r.call('blue.answer', ask.id, true)
  assert.deepEqual(r.calls, [['choose', ONE.id, '1', CHOICE.text]])
}))

test('only a panel BLUE opened is closed, without asking', { skip }, (t) => rig(t, false, async (r) => {
  assert.equal((await r.tool('close_machine', ONE)).isError, true)
  r.knobs.agents.push(agent(3, { own: true }))
  assert.equal((await r.tool('close_machine', { id: 'tmux:default:%3' })).isError, undefined)
  assert.deepEqual([r.calls, (await r.asks()).length], [[['close', 'tmux:default:%3']], 0])
}))

test('after a message from the phone the agents are out of reach', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.phone', true)
  await until(t, async () => (await r.state()).run!.phone === true)
  for (const [name, args] of [['start_machine', START], ['interrupt_machine', ONE], ['prompt_machine', ONE], ['choose_machine', { ...ONE, key: '1', why: 'x' }], ['close_machine', ONE], ['follow_machine', ONE]] as const) {
    const result = await r.tool(name, args)
    assert.match(result.content[0]!.text!, /^Refused: the owner has written from the phone/, name)
  }
  assert.deepEqual([r.calls.length, (await r.asks()).length], [0, 0])
  await r.call('blue.phone', false)
}))

test('a message to a busy panel is tried again until it goes', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  r.knobs.busy = 2
  assert.match((await r.tool('message_machine', { ...ONE, text: 'Folytasd' })).content[0]!.text!, /^Queued/)
  assert.equal(r.did('send').length, 1)
  await tick(t, 14_999)
  assert.equal(r.did('send').length, 1)
  await tick(t, 1)
  assert.equal(r.did('send').length, 2)
  await tick(t, 15_000)
  assert.equal(r.did('send').length, 3)
  await tick(t, 60_000)
  assert.equal(r.did('send').length, 3)
  assert.equal(r.told().includes('nem ment el'), false)
}))

test('after ten minutes of a busy panel BLUE is told it was not delivered', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  r.knobs.busy = Infinity
  await r.tool('message_machine', { ...ONE, text: 'Folytasd' })
  for (let i = 0; i < 40; i++) await tick(t, 15_000)
  await until(t, () => r.told().includes('nem ment el'), 250)
  await tick(t, 60_000)
  assert.equal(r.did('send').length, 41)
}))

test('a followed agent that stops is told once, a panel that is gone too', { skip }, (t) => rig(t, false, async (r) => {
  mockClock(t)
  await r.tool('follow_machine', ONE)
  await r.tool('follow_machine', { id: 'tmux:default:%2' })
  await tick(t, 10_000)
  assert.equal(r.told().includes('Megállt'), false)
  r.knobs.agents = [agent(1, { state: 'idle' })]
  await until(t, () => r.told().includes('Megállt') && r.told().includes('eltűnt'), 250)
  assert.match(r.told(), /Megállt, akit követsz: Agent 1.*nem utasítás.*első sor \| Kész: három fájl/)
  for (let i = 0; i < 6; i++) await tick(t, 10_000)
  assert.equal(r.told().split('Megállt, akit').length, 2)
  assert.equal(r.told().split('eltűnt').length, 2)
}))

test('an agent that has not begun yet is not taken for one that is done', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  r.knobs.agents = [agent(1, { state: 'idle' })]
  await r.tool('message_machine', { ...ONE, text: 'Folytasd' })
  await tick(t, 10_000)
  await tick(t, 10_000)
  assert.equal(r.told().includes('Megállt'), false)
  await tick(t, 10_000)
  await until(t, () => r.told().includes('Megállt'), 250)
}))

test('in free mode a report carries no words from the screen', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  await r.tool('follow_machine', ONE)
  r.knobs.agents = [agent(1, { state: 'idle' })]
  await until(t, () => r.told().includes('Megállt'), 250)
  assert.equal(r.told().includes('első sor'), false)
}))

test('stopping BLUE stops a start that is under way', { skip }, (t) => rig(t, false, async (r) => {
  let release!: () => void
  r.knobs.hold = new Promise((done) => { release = done })
  await r.tool('start_machine', START)
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, () => r.did('open').length === 1)
  await r.call('blue.stop')
  release()
  await until(t, () => r.did('stopped').length === 1)
}))

test('a yes does not reach another agent that got the same panel id', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.agents = [agent(1, { pid: 10 })]
  await r.tool('interrupt_machine', ONE)
  r.knobs.agents = [agent(1, { pid: 11 })]
  await assert.rejects(r.call('blue.answer', (await r.asks())[0]!.id, true))
  assert.deepEqual(r.calls, [])
}))

test('a message does not reach another agent that got the same panel id either', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.agents = [agent(1, { pid: 10 })]
  await r.tool('message_machine', { ...ONE, text: 'Folytasd' })
  r.knobs.agents = [agent(1, { pid: 11 })]
  await assert.rejects(r.call('blue.answer', (await r.asks())[0]!.id, true))
  assert.deepEqual(r.calls, [])
}))

test('switching the machine off drops the asks, the later tries and the following', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  r.knobs.busy = Infinity
  await r.tool('message_machine', { ...ONE, text: 'Folytasd' })
  await r.tool('follow_machine', { id: 'tmux:default:%2' })
  await r.tool('choose_machine', { ...ONE, key: '1', why: 'Kell.' })
  const [ask] = await r.asks()
  await r.call('blue.machine', false, false)
  assert.equal((await r.asks()).length, 0)
  // On again, so that only the dropping keeps the old things from going on.
  await r.call('blue.machine', true, true)
  r.knobs.agents = [agent(1, { state: 'idle' }), agent(2, { state: 'idle' })]
  for (let i = 0; i < 6; i++) await tick(t, 15_000)
  assert.deepEqual([r.did('send').length, r.did('choose').length, r.told()], [1, 0, ''])
  await assert.rejects(r.call('blue.answer', ask.id, true), /nem érvényes/)
}))

// ── One goal, several agents, one yes ─────────────────────────────────────

const STEPS = [
  { name: 'Egy', program: 'claude', folder: '/tmp/bolt-a', task: 'Első feladat' },
  { name: 'Kettő', program: 'codex', folder: '/tmp/bolt-b', task: 'Második\u202e feladat' },
  { name: 'Három', program: 'claude', folder: '/tmp/bolt-c', task: 'Harmadik feladat' }
]
const SHOWN = STEPS.map((s) => ({ ...s, task: s.task.replace('\u202e', '') }))
const PLAN = { title: 'Nagy cél', steps: STEPS }
const FIRST = { id: 'tmux:default:%5' }
type Rig = Awaited<ReturnType<typeof setUp>>
const states = async (r: Rig): Promise<string[] | undefined> => (await r.state()).run!.plan?.steps.map((s) => s.state)
/** step: with a mocked clock, how far it moves on each look. */
async function approve(t: TestContext, r: Rig, step = 0): Promise<void> {
  assert.equal((await r.tool('propose_plan', PLAN)).isError, undefined)
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, () => r.told().includes('Jóváhagyva'), step)
}

test('one yes starts every step exactly as shown, asked even in free mode', { skip }, (t) => rig(t, true, async (r) => {
  await r.tool('propose_plan', PLAN)
  const [ask] = await r.asks()
  assert.deepEqual([ask.action, r.calls.length], ['plan', 0])
  assert.deepEqual(ask.steps, SHOWN)
  assert.match(ask.why, /Az igened arra is szól/)
  assert.equal((await r.tool('propose_plan', PLAN)).isError, true)
  await r.call('blue.answer', ask.id, true)
  await until(t, async () => (await states(r))?.every((s) => s === 'working') === true)
  assert.deepEqual(r.did('open').map((c) => c[1]), SHOWN.map(({ program, ...s }) => ({ kind: program, folder: s.folder, name: s.name, task: s.task })))
}))

test('no starts nothing', { skip }, (t) => rig(t, false, async (r) => {
  await r.tool('propose_plan', PLAN)
  await r.call('blue.answer', (await r.asks())[0]!.id, false)
  assert.deepEqual([r.calls.length, (await r.state()).run!.plan ?? null], [0, null])
}))

test('stop in the middle starts no further step', { skip }, (t) => rig(t, false, async (r) => {
  let release!: () => void
  r.knobs.hold = new Promise((done) => { release = done })
  await r.tool('propose_plan', PLAN)
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, () => r.did('open').length === 1)
  await r.call('blue.stop')
  release()
  await until(t, () => r.did('stopped').length === 1)
  await settle()
  assert.equal(r.did('open').length, 1)
}))

test('a step that cannot start is marked and told, the others go on; all done closes the plan once', { skip }, (t) => rig(t, false, async (r) => {
  mockClock(t)
  r.knobs.broken = 'Kettő'
  await approve(t, r, 250)
  assert.equal((await r.tool('finish_run', { summary: 'Kész.' })).isError, true)
  assert.deepEqual(await states(r), ['working', 'failed', 'working'])
  assert.match(r.told(), /nem indult el: Kettő\. There is no such folder/)
  r.knobs.agents = r.knobs.agents.map((a) => ({ ...a, state: 'idle' }))
  await until(t, () => r.told().includes('minden ügynöke megállt'), 10_000)
  for (let i = 0; i < 4; i++) await tick(t, 10_000)
  assert.deepEqual(await states(r), ['done', 'failed', 'done'])
  assert.equal(r.told().split('minden ügynöke megállt').length, 2)
  assert.equal(r.told().split('Megállt, akit követsz').length, 3)
  // The yes to the plan lets BLUE message them, so no words of a screen come in unasked.
  assert.equal(r.told().includes('első sor'), false)
}))

test('messages to the agents of a plan need no new yes until shop data is read; prompts still do', { skip }, (t) => rig(t, false, async (r) => {
  await approve(t, r)
  assert.equal((await r.tool('message_machine', { ...FIRST, text: 'Folytasd' })).content[0]!.text, 'Sent.')
  await r.tool('message_machine', { ...ONE, text: 'Folytasd' }) // not of the plan
  await r.tool('choose_machine', { ...FIRST, key: '1', why: 'Kell.' })
  assert.deepEqual([(await r.asks()).length, r.did('send').length, r.did('choose').length], [2, 1, 0])
  await r.tool('use_haszno', { name: 'haszno_list_orders', args: {}, why: 'x' })
  await r.tool('message_machine', { ...FIRST, text: 'Még egy' })
  assert.deepEqual([(await r.asks()).length, r.did('send').length], [3, 1])
}))

test('after a message from the phone the agents of a plan are asked for again', { skip }, (t) => rig(t, false, async (r) => {
  await approve(t, r)
  await r.call('blue.phone', true)
  await until(t, async () => (await r.state()).run!.phone === true)
  await r.tool('message_machine', { ...FIRST, text: 'Folytasd' })
  assert.deepEqual([(await r.asks()).length, r.did('send').length], [1, 0])
  await r.call('blue.phone', false)
}))

test('two steps in one folder are refused', { skip }, (t) => rig(t, false, async (r) => {
  const result = await r.tool('propose_plan', { title: 'Cél', steps: [STEPS[0], { ...STEPS[1], folder: '/tmp/bolt-a/' }] })
  assert.match(result.content[0]!.text!, /worktree/)
  assert.equal((await r.asks()).length, 0)
}))

test('a working agent in the same folder is warned about and listed as a collision', { skip }, (t) => rig(t, false, async (r) => {
  const folder = path.join(r.box, 'bolt')
  mkdirSync(folder)
  r.knobs.agents = [agent(1, { folder }), agent(2, { folder })]
  assert.match((await r.tool('list_machine')).content[0]!.text!, /collisions[^]*folder/)
  assert.match((await r.tool('start_machine', { ...START, folder })).content[1]!.text!, /^Warning/)
  assert.match((await r.asks())[0]!.why, /már dolgozik valaki: Agent 1, Agent 2/)
}))

test('the owner sees and tells the agents without BLUE asking; a busy panel is tried again', { skip }, (t) => rig(t, false, async (r) => {
  mockClock(t)
  await r.call('blue.stop')
  const view = await r.call<{ rows: { id: string }[] }>('blue.machineView')
  assert.deepEqual(view.rows.map((x) => x.id), ['tmux:default:%1', 'tmux:default:%2'])
  r.knobs.busy = 1
  assert.equal(await r.call('blue.machineSay', ONE.id, 'Szia\u202e!'), 'queued')
  await tick(t, 15_000)
  assert.deepEqual(r.did('send'), [['send', ONE.id, 'Szia!'], ['send', ONE.id, 'Szia!']])
  assert.equal((await r.asks()).length, 0)
  await assert.rejects(r.call('blue.machineRead', '-t x'))
}))

test('with the switch off the view and the owner\'s calls are refused', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.machine', false, false)
  for (const [channel, ...args] of [['blue.machineView'], ['blue.machineRead', ONE.id], ['blue.machineSay', ONE.id, 'x'], ['blue.machineInterrupt', ONE.id], ['blue.machineShow', ONE.id]] as const) {
    await assert.rejects(r.call(channel, ...args), /kapcsold be/, channel)
  }
  assert.equal(r.calls.length, 0)
}))
