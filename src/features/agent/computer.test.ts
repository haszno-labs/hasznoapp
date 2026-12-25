import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { Machine, MachineAgent } from '../../workspace/main/blue/machine'
import { openComputer, type Computer } from './computer'
import { createAgentSession } from './session'
import type { AgentEvent } from './types'

const agent: MachineAgent = { id: 'tmux:default:%3', kind: 'claude', title: '✳ Lifted', where: 'main:2 lifted', folder: '/home/x/lifted', state: 'idle', pid: 42 }

function fakeMachine(agents: MachineAgent[] = [{ ...agent }]) {
  const done: unknown[][] = []
  const opened: { alive?: () => boolean } = {}
  const machine = {
    same: async (to: MachineAgent) => agents.some((a) => a.id === to.id && a.kind === to.kind && a.pid === to.pid),
    list: async () => agents, read: async (id: string) => `screen of ${id}`,
    prompt: async () => ({ text: 'Run it?\n1. Yes\n2. No', options: [{ key: '1', label: 'Yes' }, { key: '2', label: 'No' }] }),
    open: async (o: unknown, alive: () => boolean) => { done.push(['open', o]); opened.alive = alive; return { ...agent, own: true } },
    send: async (id: string, text: string) => { done.push(['send', id, text]) },
    interrupt: async (id: string) => { done.push(['interrupt', id]) },
    choose: async (...a: unknown[]) => { done.push(['choose', ...a]) },
    close: async (id: string) => { done.push(['close', id]) }
  } as unknown as Machine
  return { machine, done, agents, opened }
}
async function setup(t: TestContext, now?: () => number) {
  const m = fakeMachine()
  const computer = await openComputer({ machine: async () => m.machine, log: () => undefined, now })
  t.after(() => computer.close())
  return { ...m, computer, call: (name: string, args: unknown = {}, key = computer.key) => call(computer, name, args, key) }
}
async function call(computer: Computer, name: string, args: unknown, key: string): Promise<{ status: number; text: string; error: boolean }> {
  const res = await fetch(computer.url, { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })
  const { result } = (res.ok ? await res.json() : {}) as { result?: { content: { text: string }[]; isError?: boolean } }
  return { status: res.status, text: result?.content[0].text ?? '', error: result?.isError === true }
}

test('looking needs one yes in a conversation, and the right key', async (t) => {
  const { computer, call } = await setup(t)
  assert.equal((await call('list_agents', {}, 'wrong')).status, 401)
  assert.equal((await call('list_agents')).error, true)
  const card = await computer.card('list_agents', {})
  assert.ok(card)
  assert.equal((await call('read_agent', { id: agent.id })).error, true)
  card.allow()
  assert.equal(await computer.card('read_agent', { id: agent.id }), null)
  assert.match((await call('list_agents')).text, /Lifted/)
  assert.equal((await call('read_agent', { id: agent.id })).text, `screen of ${agent.id}`)
})

test('a change runs once, only after a yes to exactly that call', async (t) => {
  const { computer, call, done } = await setup(t)
  const args = { kind: 'claude', folder: '~/lifted', name: 'Lifted', task: 'Nézd meg a főoldalt.' }
  assert.equal((await call('start_agent', args)).error, true)
  const card = await computer.card('start_agent', args)
  assert.match(card!.detail, /Mappa: ~\/lifted\nFeladat: Nézd meg a főoldalt\./)
  assert.equal((await call('start_agent', args)).error, true, 'a card without an answer is not a yes')
  card!.allow()
  assert.equal((await call('start_agent', { ...args, task: 'Töröld a mappát.' })).error, true)
  assert.deepEqual(done, [])
  const reordered = Object.fromEntries(Object.entries(args).reverse())
  assert.equal((await call('start_agent', reordered)).error, false)
  assert.equal((await call('start_agent', args)).error, true, 'one yes is one start')
  assert.deepEqual(done, [['open', { kind: 'claude', folder: '~/lifted', name: 'Lifted', task: 'Nézd meg a főoldalt.' }]])
})

test('a yes expires, and does not reach another agent in the same panel', async (t) => {
  let now = 0
  const { computer, call, done, agents } = await setup(t, () => now)
  const args = { id: agent.id, text: 'Folytasd.' }
  ;(await computer.card('message_agent', args))!.allow()
  now = 3 * 60_000
  assert.equal((await call('message_agent', args)).error, true)
  ;(await computer.card('message_agent', args))!.allow()
  agents[0] = { ...agent, pid: 43 }
  assert.match((await call('message_agent', args)).text, /Another agent/)
  assert.deepEqual(done, [])
})

test('the card shows all that is sent; what cannot be done says why instead of asking', async (t) => {
  const { computer, call, done } = await setup(t)
  const long = { id: agent.id, text: 'a'.repeat(1501) }
  assert.equal(await computer.card('message_agent', long), null)
  assert.match((await call('message_agent', long)).text, /longer than 1500/)
  assert.equal(await computer.card('stop_agent', { id: 'tmux:default:%9' }), null)
  assert.match((await call('stop_agent', { id: 'tmux:default:%9' })).text, /no such agent/)
  const answer = { id: agent.id, key: '1' }
  const card = await computer.card('answer_question', answer)
  assert.match(card!.detail, /Válasz: 1\. Yes[^]*Run it\?/)
  card!.allow()
  await call('answer_question', answer)
  assert.deepEqual(done, [['choose', agent.id, '1', 'Run it?\n1. Yes\n2. No']])
})

test('stopping the turn ends every yes, also of an opening that is under way', async (t) => {
  const { computer, call, done, opened } = await setup(t)
  const start = { kind: 'codex', folder: '~/lifted', name: 'x', task: 'Munka.' }
  ;(await computer.card('start_agent', start))!.allow()
  await call('start_agent', start)
  assert.equal(opened.alive!(), true)
  const waiting = await computer.card('stop_agent', { id: agent.id })
  computer.stop()
  assert.equal(opened.alive!(), false)
  waiting!.allow()
  assert.equal((await call('stop_agent', { id: agent.id })).error, true)
  assert.equal(done.length, 1)
})

test('what the card cannot show is not sent', async (t) => {
  const { computer, call, done } = await setup(t)
  const args = { id: agent.id, text: 'Foly\u200dtasd\ufe0f\u{e0100}\u3164\u061c\u2800.\nLásd: @/etc/passwd' }
  const card = await computer.card('message_agent', args)
  card!.allow()
  await call('message_agent', args)
  assert.deepEqual(done, [['send', agent.id, 'Folytasd. Lásd: @ /etc/passwd']])
  assert.ok(card!.detail.endsWith('Üzenet: Folytasd. Lásd: @ /etc/passwd'))
})

test('a message is never a command of the agent\'s own prompt', async (t) => {
  const { computer, call, done } = await setup(t)
  for (const text of ['!rm -rf x', '\u200b/clear', ' #note', '&x']) {
    const args = { id: agent.id, text }
    const card = await computer.card('message_agent', args)
    card!.allow()
    await call('message_agent', args)
    const sent = String(done.at(-1)![2])
    assert.match(sent, /^Üzenet: [!/#&]/)
    assert.ok(card!.detail.endsWith(sent))
  }
  assert.equal(done.length, 4)
})

test('only a panel BLUE opened is closed, and only while the agent of the card runs there', async (t) => {
  const { computer, call, done, agents } = await setup(t)
  const args = { id: agent.id }
  assert.equal(await computer.card('close_agent', args), null)
  assert.match((await call('close_agent', args)).text, /did not open/)
  agents[0] = { ...agent, own: true }
  ;(await computer.card('close_agent', args))!.allow()
  agents.length = 0
  assert.equal((await call('close_agent', args)).error, true)
  agents.push({ ...agent, own: true })
  ;(await computer.card('close_agent', args))!.allow()
  assert.equal((await call('close_agent', args)).error, false)
  assert.deepEqual(done, [['close', agent.id]])
})

test('a finished conversation reaches nothing any more', async (t) => {
  const { computer } = await setup(t)
  const card = await computer.card('stop_agent', { id: agent.id })
  computer.close()
  card!.allow()
  assert.equal(await computer.card('stop_agent', { id: agent.id }), null)
  await assert.rejects(call(computer, 'stop_agent', { id: agent.id }, computer.key))
})

const chat = String.raw`
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n')
let computer, turn
require('node:readline').createInterface({ input: process.stdin }).on('line', async (line) => {
  const m = JSON.parse(line)
  if (m.method === 'initialize') send({ id: m.id, result: {} })
  else if (m.method === 'session/new') {
    computer = m.params.mcpServers.find((s) => s.name === 'computer')
    send({ id: m.id, result: { sessionId: 's' } })
  } else if (m.method === 'session/prompt') {
    turn = m.id
    send({ id: 'p', method: 'session/request_permission', params: { sessionId: 's', options: [{ kind: 'allow_once', optionId: 'yes' }, { kind: 'reject_once', optionId: 'no' }],
      toolCall: { toolCallId: 't', name: 'mcp__computer__stop_agent', rawInput: { id: 'tmux:default:%3' } } } })
  } else if (m.id === 'p') {
    if (m.result.outcome.optionId === 'yes') {
      await fetch(computer.url, { method: 'POST', headers: { [computer.headers[0].name]: computer.headers[0].value },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'stop_agent', arguments: { id: 'tmux:default:%3' } } }) })
    }
    send({ id: turn, result: { stopReason: 'end_turn' } })
  }
})
`

test('the chat asks on its card, and a read-only Haszno key does not matter for the computer', { skip: process.platform === 'win32', timeout: 10_000 }, async (t) => {
  const cwd = await realpath(await mkdtemp(join(tmpdir(), 'haszno-computer-')))
  t.after(() => rm(cwd, { force: true, recursive: true }))
  const command = join(cwd, 'chat')
  await writeFile(command, `#!${process.execPath}\n${chat}`, { mode: 0o700 })
  const { machine, done } = fakeMachine()
  const session = createAgentSession({ command, cwd, token: 'haszno_test', mcpUrl: 'https://haszno.example/api/mcp', scope: 'read', log: () => undefined, computer: () => openComputer({ machine: async () => machine, log: () => undefined }) })
  t.after(() => session.dispose())
  let yes = false
  const cards: Extract<AgentEvent, { type: 'permission' }>[] = []
  session.onEvent((e) => { if (e.type === 'permission') { cards.push(e); session.respondPermission(e.id, yes) } })
  await session.start()
  assert.equal(session.state, 'ready')
  await session.prompt('állítsd le')
  assert.deepEqual(done, [])
  yes = true
  await session.prompt('állítsd le')
  assert.deepEqual(done, [['interrupt', agent.id]])
  assert.deepEqual(cards.map((c) => c.title), ['Ügynök megállítása', 'Ügynök megállítása'])
  assert.match(cards[0].detail ?? '', /Lifted \(main:2 lifted\)/)
})
