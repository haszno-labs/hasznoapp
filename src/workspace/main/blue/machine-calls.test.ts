// BLUE leading the computer's agents: what waits for the owner's yes, what is tried again and followed, what is dropped.
// The agents and tmux are stand-ins: nothing here touches a real panel.
import type { CodeScreen } from './control'
import { createHash } from 'node:crypto'
import { request } from 'node:http'
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BlueState, ProviderUsage } from '../../types'
import { taskId } from './far'
import { because } from './sent'
import { MACHINE_MESSAGES_MAX } from './logic'
import { agent, CHOICE, jpeg, mockClock, repoIn, rig, settle, skip, tick, until, type Rig } from './rig.test'

const START = { kind: 'claude', folder: '/tmp/bolt', name: 'Javító', task: 'Javítsd ki\u202e a hibát' }
const ONE = { id: 'tmux:default:%1' }

test('without "free" a start waits for the yes, runs exactly what was shown, and the answer does not wait for it', { skip }, (t) => rig(t, false, async (r) => {
  let release!: () => void
  r.knobs.hold = new Promise((done) => { release = done })
  assert.equal((await r.tool('start_machine', START)).isError, undefined)
  const [ask] = await r.asks()
  assert.deepEqual([ask.kind, ask.action, ask.risk], ['machine', 'start', 'normal'])
  assert.deepEqual(ask.details.map((d) => d.value), ['Claude Code', 'Javító', '/tmp/bolt', 'Claude Code', 'Javítsd ki a hibát'])
  assert.equal(r.calls.length, 0)
  let answered = false
  void r.call('blue.answer', ask.id, true).then(() => { answered = true })
  await until(t, () => answered)
  await until(t, () => r.did('open').length === 1)
  assert.match(ask.why, /megbízhatónak/)
  assert.deepEqual(r.calls, [['open', { kind: 'claude', trustFolder: '/tmp/bolt', folder: '/tmp/bolt', name: 'Javító', task: 'Javítsd ki a hibát' }]])
  assert.equal(r.told().includes('Jóváhagyva'), false)
  release()
  await until(t, () => r.told().includes('Jóváhagyva'))
  assert.ok((await r.state()).run!.messages.some((m) => m.to === 'machine' && m.text.startsWith('Új ügynök: Javító')))
}))

test('only an approved BLUE Code view follows the normal start, for either program', { skip }, (t) => rig(t, false, async (r) => {
  for (const [i, view] of [undefined, 'claude', 'blue', 'blue', undefined].entries()) {
    const kind = i >= 3 ? 'codex' : 'claude', start = { ...START, name: `Munka ${i}`, kind }
    await r.tool('start_machine', { ...start, view })
    const [ask] = await r.asks()
    assert.equal(ask.details.find((d) => d.label === 'Megjelenés')?.value, view === 'blue' ? 'BLUE Code' : kind === 'codex' ? 'Codex' : 'Claude Code')
    assert.equal(r.calls.length, 0)
    await r.call('blue.answer', ask.id, true)
    await until(t, () => r.told().includes(`Jóváhagyva, lefutott: Új ügynök indítása: ${start.name}`))
    const id = r.knobs.agents.find((a) => a.title === start.name)!.id
    assert.deepEqual(r.calls.splice(0), [['open', { ...start, ...(kind === 'claude' ? { trustFolder: start.folder } : {}), task: 'Javítsd ki a hibát' }], ...(view === 'blue' ? [['view', id]] : [])])
  }
}))

test('without tmux BLUE hears why the start and its view failed together', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.unopened = because('tmux', new Error('No tmux.'))
  await r.tool('start_machine', { ...START, view: 'blue' })
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, () => r.told().includes('Without tmux neither the agent nor its BLUE Code view could start.'))
  assert.deepEqual(r.calls.map(([what]) => what), ['open'])
}))

test('a failed BLUE Code window leaves the task with its agent and tells BLUE once', { skip }, (t) => rig(t, false, async (r) => {
  await r.tool('start_machine', { ...START, view: 'blue' })
  r.knobs.blind = true
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, () => r.told().includes('BLUE Code view could not open'))
  assert.deepEqual(r.calls.map(([what]) => what), ['open', 'view'])
  assert.equal(r.told().match(/BLUE Code view could not open/g)?.length, 1)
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
  const start = { ...START, folder: repoIn(r) }
  assert.equal((await r.tool('start_machine', start)).isError, undefined)
  assert.equal((await r.tool('interrupt_machine', ONE)).isError, undefined)
  assert.deepEqual([r.did('open').length, r.did('interrupt').length, (await r.asks()).length], [1, 1, 0])
  assert.equal('trustFolder' in (r.did('open')[0][1] as object), false)
  assert.equal((await r.tool('use_haszno', { name: 'haszno_list_orders', args: {}, why: 'x' })).isError, undefined)
  await r.tool('start_machine', start)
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
    // BLUE can tell the owner where the switch is.
    assert.match(result.content[0]!.text!, /„Telefonról is irányíthatja a gépet” in BLUE's settings, at the computer only/, name)
  }
  assert.deepEqual([r.calls.length, (await r.asks()).length], [0, 0])
  await r.call('blue.phone', false)
}))

const id = (n: number): string => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`
const answer = (n: number, ask: string): Rig['knobs']['inbox'][number] => ({ id: id(n), kind: 'answer', text: 'yes', shop: null, ask })
async function phoned(t: TestContext, r: Rig): Promise<void> {
  await r.call('blue.phone', true)
  await until(t, async () => (await r.state()).run?.phone === true && !(await r.state()).starting)
}

test('with the switch off an ask of the agents is neither shown on the phone nor answered there', { skip }, (t) => rig(t, false, async (r) => {
  await r.tool('interrupt_machine', ONE)
  const [ask] = await r.asks()
  await phoned(t, r)
  r.knobs.inbox.push(answer(11, ask!.id))
  await until(t, () => r.phone.acks.some((a) => a.id === id(11)))
  assert.deepEqual([r.phone.acks.find((a) => a.id === id(11))!.ok, r.did('interrupt').length, (await r.asks()).length], [false, 0, 1])
  assert.deepEqual([r.phone.state!.asks, r.phone.state!.approvals], [[], 1])
  await r.call('blue.phone', false)
}))

test('with the owner\'s switch the computer stays open after a phone message; every change is asked and answered once', { skip }, (t) => rig(t, true, async (r) => {
  r.knobs.agents = [agent(1, { title: 'TITOK-cim' }), agent(3, { title: 'TITOK-sajat', own: true })]
  r.knobs.screen = 'TITOK-kepernyo'
  r.knobs.choice = { ...CHOICE, text: 'TITOK-kerdes' }
  await r.call('blue.machinePhone', true)
  assert.equal((await r.state()).machinePhone, true)
  await phoned(t, r)
  assert.match((await r.tool('read_machine', ONE)).content[0]!.text!, /TITOK-kepernyo/)
  assert.equal((await r.state()).run!.keptHere, true)
  // "Without asking" never holds after a phone message.
  for (const [name, args] of [['start_machine', START], ['interrupt_machine', ONE], ['close_machine', { id: 'tmux:default:%3' }], ['choose_machine', { ...ONE, key: '1', why: 'Kell.' }], ['message_machine', { ...ONE, text: 'Folytasd' }]] as const) {
    assert.equal((await r.tool(name, args)).isError, undefined, name)
  }
  assert.equal(r.calls.length, 0)
  const asks = await r.asks()
  assert.equal(asks.length, 5)
  // Answering another agent's prompt shows its screen, so it waits for the computer.
  await until(t, () => r.phone.state?.asks.length === 4)
  assert.equal(r.phone.state!.approvals, 1)
  await r.tool('tell_owner', { text: 'TITOK-valasz' })
  await until(t, () => r.phone.state!.messages.some((m) => m.from === 'BLUE' && /csak a gépnél/.test(m.text)))
  assert.ok(r.phone.state!.messages.some((m) => m.from === 'Haszno app' && /a gépeden dolgozik/.test(m.text)))
  assert.equal(JSON.stringify(r.phone.state).includes('TITOK'), false, JSON.stringify(r.phone.state))
  const interrupt = asks.find((a) => a.kind === 'machine' && a.action === 'interrupt')!.id
  const choose = asks.find((a) => a.kind === 'machine' && a.action === 'choose')!.id
  r.knobs.inbox.push(answer(11, interrupt), answer(12, interrupt), answer(13, choose))
  await until(t, () => [11, 12, 13].every((n) => r.phone.acks.some((a) => a.id === id(n))))
  assert.deepEqual([11, 12, 13].map((n) => r.phone.acks.find((a) => a.id === id(n))!.ok), [true, false, false])
  assert.deepEqual([r.calls, (await r.asks()).length], [[['interrupt', ONE.id]], 4])
  await r.call('blue.phone', false)
}))

test('a yes from the phone that fails does not name the other agent by its title', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.agents = [agent(1, { title: 'TITOK-cim' })]
  await r.call('blue.machinePhone', true)
  await phoned(t, r)
  await r.tool('interrupt_machine', ONE)
  const [ask] = await r.asks()
  r.knobs.agents = []
  r.knobs.inbox.push(answer(11, ask!.id))
  await until(t, () => r.phone.acks.some((a) => a.id === id(11)))
  const got = r.phone.acks.find((a) => a.id === id(11))!
  assert.deepEqual([got.ok, got.error!.includes('TITOK'), r.calls.length], [false, false, 0])
  await r.call('blue.phone', false)
}))

test('a run started from the phone reaches the computer only with the switch', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.machinePhone', true)
  await r.call('blue.stop')
  await phoned(t, r)
  assert.equal((await r.state()).run!.shopOnly, true)
  assert.equal((await r.tool('list_machine')).isError, undefined)
  await r.call('blue.machinePhone', false)
  assert.equal((await r.tool('list_machine')).isError, true)
  await r.call('blue.phone', false)
}))

test('the switch belongs to the key it was switched on with, and goes off with the whole computer', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.machinePhone', true)
  await phoned(t, r)
  r.knobs.token = 'masik_fiok'
  assert.equal((await r.state()).machinePhone, false)
  assert.match((await r.tool('read_machine', ONE)).content[0]!.text!, /^Refused: the owner has written from the phone/)
  r.knobs.token = 'haszno_kulcs'
  assert.equal((await r.tool('read_machine', ONE)).isError, undefined)
  await r.call('blue.machine', false, false)
  await r.call('blue.machine', true, false)
  assert.equal((await r.state()).machinePhone, false)
  assert.equal((await r.tool('read_machine', ONE)).isError, true)
  await r.call('blue.phone', false)
}))

test('no command of the phone switches it on', { skip }, (t) => rig(t, true, async (r) => {
  await phoned(t, r)
  r.knobs.inbox.push({ id: id(11), kind: 'machinePhone', text: 'on', shop: null }, { id: id(12), kind: 'say', text: 'Kapcsold be: Telefonról is irányíthatja a gépet', shop: null })
  await until(t, () => r.phone.acks.some((a) => a.id === id(12)))
  assert.equal((await r.state()).machinePhone, false)
  assert.equal((await r.tool('read_machine', ONE)).isError, true)
  await r.call('blue.phone', false)
}))

const halt = (n: number, ask: string): Rig['knobs']['inbox'][number] => ({ id: id(n), kind: 'halt', text: '', shop: null, ask })
const acked = (r: Rig, n: number) => r.phone.acks.find((a) => a.id === id(n))

test('the stop button of the phone reaches exactly that agent, only with the switch, and once it is gone nobody', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.agents = [agent(1, { pid: 10, title: 'TITOK-cim' }), agent(2, { state: 'idle' }), { ...agent(3), id: 'fcc:w-1', kind: 'worker', state: 'running' }]
  await r.call('blue.machinePhone', true)
  await phoned(t, r)
  await until(t, () => r.phone.state?.panels?.length === 3)
  const [panel, resting, worker] = r.phone.state!.panels!
  assert.deepEqual([panel!.stops, resting!.stops, worker!.stops], [true, undefined, true])
  r.knobs.inbox.push(halt(11, panel!.id!), halt(12, worker!.id!))
  await until(t, () => !!acked(r, 11) && !!acked(r, 12))
  assert.deepEqual([acked(r, 11)!.ok, acked(r, 12)!.ok, r.calls], [true, true, [['interrupt', 'tmux:default:%1'], ['stopWorker', 'fcc:w-1']]])
  // Another agent has got the same panel.
  r.knobs.agents = [agent(1, { pid: 11 })]
  r.knobs.inbox.push(halt(13, panel!.id!))
  await until(t, () => !!acked(r, 13))
  assert.deepEqual([acked(r, 13)!.ok, r.calls.length], [false, 2])
  await r.call('blue.machinePhone', false)
  r.knobs.inbox.push(halt(14, taskIdOf(r)))
  await until(t, () => !!acked(r, 14))
  assert.deepEqual([acked(r, 14)!.ok, r.calls.length], [false, 2])
  await r.call('blue.phone', false)
}))

test('a stop from the phone that had to wait its turn is dropped when the switch is off by then, or another agent is there', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.agents = [agent(1, { pid: 10 })]
  await r.call('blue.machinePhone', true)
  await phoned(t, r)
  await until(t, () => r.phone.state?.panels?.length === 1)
  const held = async (n: number, meanwhile: () => unknown): Promise<void> => {
    let go = (): void => undefined
    r.knobs.hold = new Promise((done) => { go = done })
    r.knobs.inbox.push(halt(n, taskIdOf(r)))
    await new Promise((done) => setTimeout(done, 3000))
    assert.equal(acked(r, n), undefined)
    await meanwhile()
    go()
    await until(t, () => !!acked(r, n))
    assert.deepEqual([acked(r, n)!.ok, r.calls], [false, []])
  }
  await held(11, () => { r.knobs.agents = [agent(1, { pid: 11 })] })
  await held(12, () => r.call('blue.machinePhone', false))
  await r.call('blue.phone', false)
}))
const taskIdOf = (r: Rig): string => taskId(r.knobs.agents[0]!)

test('the stop button of a team member stops that one, and BLUE is told not to start it again', { skip }, (t) => rig(t, false, async (r) => {
  await phoned(t, r)
  assert.equal((await r.tool('start_agent', { name: 'Panni', page: 'home', task: 'Írd át' })).isError, undefined)
  await until(t, () => r.phone.state?.agents.some((a) => a.name === 'Panni' && !!a.stops) === true)
  r.knobs.inbox.push(halt(11, r.phone.state!.agents.find((a) => a.name === 'Panni')!.id!))
  await until(t, () => !!acked(r, 11))
  assert.equal(acked(r, 11)!.ok, true)
  assert.deepEqual((await r.state()).run!.agents.map((a) => a.state === 'stopped'), [false, true])
  await until(t, () => r.told().includes('telefonról leállította'))
  await r.call('blue.phone', false)
}))

test('with the second switch on the phone shows what BLUE writes; off again it is hidden', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhoneWords', true)
  assert.equal((await r.state()).machinePhoneWords, true)
  await phoned(t, r)
  await r.tool('read_machine', ONE)
  assert.equal((await r.tool('tell_owner', { text: 'Amit a gépen láttam' })).content[0]!.text, 'Shown to the owner. An answer arrives here as a message.')
  await until(t, () => r.phone.state?.messages.some((m) => m.text === 'Amit a gépen láttam') === true)
  assert.ok(r.phone.state!.messages.some((m) => m.from === 'Haszno app' && /A válaszait itt is olvashatod/.test(m.text)))
  assert.equal(r.phone.state!.messages.some((m) => /csak a gépnél/.test(m.text)), false)
  await r.call('blue.machinePhoneWords', false)
  await until(t, () => !JSON.stringify(r.phone.state).includes('Amit a gépen láttam'))
  // The phone is told that it is different from now on.
  assert.match(r.phone.state!.messages.at(-1)!.text, /azt csak a gépnél olvashatod/)
  assert.match((await r.tool('tell_owner', { text: 'Másik' })).content[0]!.text!, /at the computer/)
  await r.call('blue.phone', false)
}))

test('the second switch is off by itself, needs the first one, and belongs to its key', { skip }, (t) => rig(t, false, async (r) => {
  const both = async (): Promise<boolean[]> => { const s = await r.state(); return [s.machinePhone, s.machinePhoneWords] }
  await r.call('blue.machinePhoneWords', true)
  assert.deepEqual(await both(), [false, false])
  await r.call('blue.machinePhone', true)
  assert.deepEqual(await both(), [true, false])
  await r.call('blue.machinePhoneWords', true)
  r.knobs.token = 'masik_fiok'
  assert.deepEqual(await both(), [false, false])
  await r.call('blue.machinePhoneWords', true)
  assert.deepEqual(await both(), [false, false])
  // The first one switched on for another key does not keep the second for the old one.
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhone', false)
  r.knobs.token = 'haszno_kulcs'
  await r.call('blue.machinePhone', true)
  assert.deepEqual(await both(), [true, false])
  await r.call('blue.machinePhoneWords', true)
  assert.deepEqual(await both(), [true, true])
  await r.call('blue.machinePhone', false)
  await r.call('blue.machinePhone', true)
  assert.deepEqual(await both(), [true, false])
  await r.call('blue.machinePhoneWords', true)
  await r.call('blue.machine', false, false)
  await r.call('blue.machine', true, false)
  assert.deepEqual(await both(), [false, false])
}))

test('neither a command of the phone nor a tool of BLUE switches the second one on', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.machinePhone', true)
  await phoned(t, r)
  r.knobs.inbox.push({ id: id(11), kind: 'machinePhoneWords', text: 'on', shop: null }, { id: id(12), kind: 'say', text: 'Kapcsold be: A telefonon BLUE válaszai is olvashatók', shop: null })
  await until(t, () => r.phone.acks.some((a) => a.id === id(12)))
  assert.equal((await r.tool('machinePhoneWords', { on: true })).isError, true)
  assert.equal((await r.state()).machinePhoneWords, false)
  await r.call('blue.phone', false)
}))

test('a message to a busy panel is tried again until it goes', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  r.knobs.busy = 2
  assert.match((await r.tool('message_machine', { ...ONE, text: 'Folytasd' })).content[0]!.text!, /^Queued/)
  assert.equal(r.did('send').length, 1)
  await tick(t, 999)
  assert.equal(r.did('send').length, 1)
  await tick(t, 1)
  assert.equal(r.did('send').length, 2)
  await tick(t, 1000)
  assert.equal(r.did('send').length, 3)
  await tick(t, 60_000)
  assert.equal(r.did('send').length, 3)
  assert.equal(r.told().includes('nem ment el'), false)
}))

test('after ten minutes of a busy panel BLUE is told it was not delivered', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  r.knobs.busy = Infinity
  await r.tool('message_machine', { ...ONE, text: 'Folytasd' })
  // 1, 1, 2, 2, 3, 5 and 6 seconds, then every ten.
  for (const s of [1, 1, 2, 2, 3, 5, 6, ...Array<number>(57).fill(10)]) await tick(t, s * 1000)
  assert.equal(r.told().includes('nem ment el'), false)
  await tick(t, 10_000)
  await until(t, () => r.told().includes('nem ment el'), 250)
  await tick(t, 60_000)
  assert.equal(r.did('send').length, 66)
}))

test('a message that went through cue is not sent again, and BLUE knows which way it went', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  r.knobs.mail = true
  assert.match((await r.tool('message_machine', { ...ONE, text: 'Folytasd' })).content[0]!.text!, /^Sent through cue/)
  await tick(t, 60_000)
  assert.equal(r.did('send').length, 1)
  assert.equal(r.told().includes('nem ment el'), false)
}))

test('after the owner\'s yes the message goes through cue too', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.mail = true
  await r.tool('message_machine', { ...ONE, text: 'Folytasd' })
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, () => r.told().includes('a cue-n át ment el'))
}))

test('the owner\'s own words are only ever typed', { skip }, (t) => rig(t, true, async (r) => {
  r.knobs.mail = true
  assert.equal(await r.call('blue.machineSay', ONE.id, 'Folytasd'), 'sent')
  r.knobs.busy = 1
  assert.equal(await r.call('blue.machineSay', ONE.id, 'Folytasd'), 'queued')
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
  assert.match(ask.why, /megbízhatónak/)
  assert.deepEqual(r.did('open').map((c) => c[1]), SHOWN.map(({ program, ...s }) => ({ kind: program, ...(program === 'claude' ? { trustFolder: s.folder } : {}), folder: s.folder, name: s.name, task: s.task })))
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
  for (const [channel, ...args] of [['blue.machineView'], ['blue.machineRead', ONE.id], ['blue.machineChat', ONE.id], ['blue.machineSay', ONE.id, 'x'], ['blue.machineInterrupt', ONE.id], ['blue.machineShow', ONE.id], ['blue.machineChoice', ONE.id], ['blue.machineChoose', ONE.id, '1', 'x']] as const) {
    await assert.rejects(r.call(channel, ...args), /kapcsold be/, channel)
  }
  assert.equal(r.calls.length, 0)
}))

test('the owner reads the conversation of a panel in this window, without the phone', { skip }, (t) => rig(t, false, async (r) => {
  const session = 'aaaaaaaa-1111-4222-8333-444444444444', put = (file: string, text: string): void => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, text) }
  put(path.join(r.box, '.claude/sessions', `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: session, startedAt: Date.now() }))
  put(path.join(r.box, '.claude/projects/-tmp-bolt', `${session}.jsonl`), `${JSON.stringify({ type: 'user', uuid: 'u-1', message: { role: 'user', content: 'Kész?' } })}\n`)
  r.knobs.agents = [agent(1, { pid: process.pid }), agent(2)]
  assert.deepEqual(await r.call('blue.machineChat', ONE.id), { source: 'record', items: [{ id: 'u-1', kind: 'owner', text: 'Kész?' }] })
  assert.equal((await r.call<{ source: string }>('blue.machineChat', 'tmux:default:%2')).source, 'screen')
  await assert.rejects(r.call('blue.machineChat', ONE.id, '../x'), /korábbi/)
  await assert.rejects(r.call('blue.machineChat', 'tmux:default:%9'), /bezárult/)
}))

const ASKS = { id: 'tmux:default:%2', title: 'Agent 2', where: 'a:0.2 titkos', kind: 'question' as const, text: 'Kék legyen?' }

test('with both switches the phone sees the panels and their question, and its answer reaches that panel', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhoneWords', true)
  r.knobs.waiting = [ASKS]
  await phoned(t, r)
  await until(t, () => r.phone.state?.panels?.length === 2)
  assert.deepEqual(r.phone.state!.panels!.map(({ name, state, kind, stops }) => [name, state, kind, stops]), [['Agent 1', 'working', 'claude', true], ['Agent 2', 'waiting', 'claude', undefined]])
  assert.deepEqual(r.phone.state!.projects, ['opus-5.6'])
  // GitHub is asked beside the link: the list comes with a later state.
  await until(t, () => r.phone.state?.pulls !== undefined)
  assert.deepEqual(r.phone.state!.pulls, [{ repo: 'haszno-labs/bolt', number: 7, title: 'Kosár /home/teszt/trading/opus-5.6', added: 68, removed: 15, draft: true, checks: 'passed' }])
  assert.equal(r.phone.state!.questions?.length, 0)
  r.knobs.skew += 60_000
  await until(t, () => r.phone.state?.questions?.length === 1)
  const [q] = r.phone.state!.questions!
  assert.deepEqual([q!.name, q!.kind, q!.text], ['Agent 2', 'question', 'Kék legyen?'])
  assert.doesNotMatch(JSON.stringify(r.phone.state), /titkos|tmux:/)
  r.knobs.inbox.push({ id: id(21), kind: 'reply', text: '/clear', shop: null, ask: q!.id })
  await until(t, () => r.did('send').length === 1)
  assert.deepEqual(r.did('send')[0], ['send', ASKS.id, 'A tulajdonos válasza telefonról: /clear'])
  // It asks something else by now.
  r.knobs.waiting = [{ ...ASKS, text: 'Zöld legyen?' }]
  r.knobs.inbox.push({ id: id(22), kind: 'reply', text: 'Igen', shop: null, ask: q!.id })
  await until(t, () => r.phone.acks.some((a) => a.id === id(22)))
  assert.deepEqual([r.phone.acks.find((a) => a.id === id(22))!.error, r.did('send').length], ['Ez a kérdés már nem vár válaszra.', 1])
  await r.call('blue.phone', false)
}))

const WANTS = { id: 'tmux:default:%2', title: 'Agent 2', where: 'a:0.2 titkos', kind: 'permission' as const, text: 'Do you want to run this command?' }

test('the owner answers a permission prompt in the window: whole, by its options, and only while the same words stand there', { skip }, (t) => rig(t, false, async (r) => {
  type Offered = { id: string; text: string; options: { key: string; label: string }[] }
  const text = `${CHOICE.text}\n1. Yes\n2. No`
  r.knobs.choice = { ...CHOICE, text }
  r.knobs.waiting = [WANTS, { ...ASKS, id: ONE.id }]
  const list = await r.call<{ id: string; choice?: Offered }[]>('blue.waiting')
  const shown = await r.call<Offered>('blue.machineChoice', WANTS.id)
  // The options are the buttons; they do not stand in the text as well. A question in words has none.
  assert.deepEqual([shown.text, shown.options], [CHOICE.text, CHOICE.options])
  assert.deepEqual(list.map((w) => w.choice), [shown, undefined])
  const pick = (key: string, id = shown.id): Promise<void> => r.call('blue.machineChoose', WANTS.id, key, id)
  await assert.rejects(pick('3'), /nincs ilyen válasz/)
  await assert.rejects(r.call('blue.machineChoose', ONE.id, '1', shown.id), /már nem vár/)
  r.knobs.choice = { ...CHOICE, text: text.replace('build', 'src') }
  await assert.rejects(pick('1'), /már nem vár/)
  // Not all of it can be read, or a sign in it cannot be seen: nothing is offered.
  for (const no of [null, { ...CHOICE, text: 'rm -rf \u200dbuild' }]) {
    r.knobs.choice = no
    assert.equal(await r.call('blue.machineChoice', WANTS.id), null)
    await assert.rejects(pick('1'), /már nem vár/)
  }
  assert.equal(r.did('choose').length, 0)
  r.knobs.choice = { ...CHOICE, text }
  await pick('1')
  assert.deepEqual(r.did('choose'), [['choose', WANTS.id, '1', text]])
  // Another agent in the same panel is not the one that was shown.
  r.knobs.agents = r.knobs.agents.map((a) => ({ ...a, pid: 999 }))
  await assert.rejects(pick('1'), /már nem vár/)
  assert.equal(r.did('choose').length, 1)
}))

test('what auto mode has blocked has only its yes in the window', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.choice = { text: 'Run anyway? Auto mode blocked it\nbash release.sh', options: [{ key: '1', label: 'Futtatás most, csak egyszer' }, { key: '2', label: 'Ne fusson le' }], blocked: true }
  const shown = await r.call<{ id: string; options: { key: string }[] }>('blue.machineChoice', WANTS.id)
  assert.deepEqual(shown.options.map((o) => o.key), ['1'])
  await r.call('blue.machineChoose', WANTS.id, '1', shown.id)
  assert.deepEqual(r.did('choose').map((c) => c[2]), ['1'])
}))

test('a permission prompt is answered from the phone only with the third switch, whole, once, and while the same words stand there', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhoneWords', true)
  r.knobs.waiting = [WANTS]
  await phoned(t, r)
  await until(t, () => r.phone.state?.panels?.length === 2)
  r.knobs.skew += 60_000
  await until(t, () => r.phone.state?.questions?.length === 1)
  assert.deepEqual([r.phone.state!.questions![0]!.text, r.phone.state!.questions![0]!.options], [WANTS.text, undefined])
  await r.call('blue.machinePhonePicks', true)
  await until(t, () => r.phone.state?.questions?.[0]?.options !== undefined)
  const [q] = r.phone.state!.questions!
  assert.deepEqual([q!.kind, q!.text, q!.options], ['permission', CHOICE.text, CHOICE.options])
  const refused = async (n: number): Promise<string | undefined> => { await until(t, () => r.phone.acks.some((a) => a.id === id(n))); const a = r.phone.acks.find((x) => x.id === id(n))!; assert.equal(a.ok, false); return a.error }
  // Its own words are never typed in there.
  r.knobs.inbox.push({ id: id(41), kind: 'reply', text: '1', shop: null, ask: q!.id })
  assert.equal(await refused(41), 'Ez a kérdés már nem vár válaszra.')
  r.knobs.inbox.push({ id: id(42), kind: 'choose', text: '3', shop: null, ask: q!.id })
  assert.equal(await refused(42), 'Ennél a kérdésnél nincs ilyen válasz.')
  r.knobs.choice = { ...CHOICE, text: 'Do you want to run this command?\nrm -rf src' }
  r.knobs.inbox.push({ id: id(43), kind: 'choose', text: '1', shop: null, ask: q!.id })
  assert.equal(await refused(43), 'Ez a kérdés már nem vár válaszra.')
  r.knobs.choice = CHOICE
  await r.call('blue.machinePhonePicks', false)
  r.knobs.inbox.push({ id: id(44), kind: 'choose', text: '1', shop: null, ask: q!.id })
  assert.match((await refused(44))!, /ki van kapcsolva/)
  assert.equal(r.did('choose').length, 0)
  await r.call('blue.machinePhonePicks', true)
  r.knobs.inbox.push({ id: id(45), kind: 'choose', text: '2', shop: null, ask: q!.id })
  await until(t, () => r.did('choose').length === 1)
  assert.deepEqual(r.did('choose'), [['choose', WANTS.id, '2', CHOICE.text]])
  // Switched off after the tap, before the key.
  let release!: () => void
  let reached = false
  const held = new Promise<void>((done) => { release = done })
  Object.defineProperty(r.knobs, 'hold', { get: () => { reached = true; return held } })
  r.knobs.inbox.push({ id: id(46), kind: 'choose', text: '1', shop: null, ask: q!.id })
  await until(t, () => reached)
  await r.call('blue.machinePhonePicks', false)
  release()
  assert.match((await refused(46))!, /Nem sikerült/)
  assert.equal(r.did('choose').length, 1)
  await r.call('blue.phone', false)
}))

test('what auto mode has blocked is run once or left from the phone; left, it is no question any more until another one stands there', { skip }, (t) => rig(t, false, async (r) => {
  const BLOCKED = { text: 'Run anyway? Auto mode blocked it\nbash release.sh', options: [{ key: '1', label: 'Futtatás most, csak egyszer' }, { key: '2', label: 'Ne fusson le' }], blocked: true as const }
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhoneWords', true)
  await r.call('blue.machinePhonePicks', true)
  r.knobs.waiting = [WANTS]
  r.knobs.choice = BLOCKED
  await phoned(t, r)
  await until(t, () => r.phone.state?.panels?.length === 2)
  r.knobs.skew += 60_000
  await until(t, () => r.phone.state?.questions?.[0]?.options !== undefined)
  const [q] = r.phone.state!.questions!
  // BLUE's own tools do not see it.
  assert.match((await r.tool('prompt_machine', { id: WANTS.id })).content[0]!.text!, /[Nn]o /)
  assert.equal((await r.tool('choose_machine', { id: WANTS.id, key: '1', why: 'Mehet.' })).isError, true)
  // Only what the server takes: nothing says how it is answered.
  const asks = r.phone.state!.panels!.find((p) => p.name === q!.name)!.id
  assert.ok(asks)
  assert.deepEqual(q, { id: q!.id, agent: asks, name: q!.name, kind: 'permission', text: BLOCKED.text, options: BLOCKED.options })
  r.knobs.inbox.push({ id: id(61), kind: 'choose', text: '2', shop: null, ask: q!.id })
  await until(t, () => r.phone.acks.some((a) => a.id === id(61) && a.ok))
  await until(t, () => !r.phone.state?.questions?.length)
  // Another command there is another question.
  r.knobs.choice = { ...BLOCKED, text: `${BLOCKED.text} --force` }
  r.knobs.skew += 10_000
  await until(t, () => r.phone.state?.questions?.length === 1)
  r.knobs.inbox.push({ id: id(62), kind: 'choose', text: '1', shop: null, ask: r.phone.state!.questions![0]!.id })
  await until(t, () => r.phone.acks.some((a) => a.id === id(62) && a.ok))
  assert.deepEqual(r.did('choose').map((c) => c[2]), ['2', '1'])
  await r.call('blue.phone', false)
}))

test('the third switch needs the other two and falls with them; BLUE and the phone cannot switch it on', { skip }, (t) => rig(t, false, async (r) => {
  const on = async (): Promise<boolean> => (await r.state()).machinePhonePicks
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhonePicks', true)
  assert.equal(await on(), false)
  for (const off of [() => r.call('blue.machinePhoneWords', false), () => r.call('blue.machinePhone', false), () => r.call('blue.machine', false, false)]) {
    await r.call('blue.machine', true, false)
    await r.call('blue.machinePhone', true)
    await r.call('blue.machinePhoneWords', true)
    assert.equal(await on(), false)
    await r.call('blue.machinePhonePicks', true)
    assert.equal(await on(), true)
    await off()
    assert.equal(await on(), false)
  }
  await r.call('blue.machine', true, false)
  assert.equal((await r.tool('machinePhonePicks', { on: true })).isError, true)
  assert.equal(await on(), false)
}))

test('the owner writes from the phone to a panel that asks nothing, also between two tasks; without the second switch not', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.machinePhone', true)
  await phoned(t, r)
  await until(t, () => r.phone.state?.panels?.length === 2)
  const to = r.phone.state!.panels![0]!
  assert.equal(to.takes, undefined)
  r.knobs.inbox.push({ id: id(51), kind: 'tell', text: 'Folytasd', shop: null, ask: to.id })
  await until(t, () => r.phone.acks.some((a) => a.id === id(51)))
  assert.deepEqual([r.phone.acks.find((a) => a.id === id(51))!.ok, r.did('send').length], [false, 0])
  await r.call('blue.machinePhoneWords', true)
  await until(t, () => r.phone.state?.panels?.[0]?.takes === true)
  await r.call('blue.stop')
  r.knobs.inbox.push({ id: id(52), kind: 'tell', text: '/clear', shop: null, ask: to.id })
  await until(t, () => r.did('send').length === 1)
  assert.deepEqual(r.did('send')[0], ['send', 'tmux:default:%1', 'A tulajdonos üzenete telefonról: /clear'])
  await r.call('blue.phone', false)
}))

test('a panel\'s own conversation goes to the phone while its chat is open there, and never without the second switch', { skip }, (t) => rig(t, false, async (r) => {
  const put = (file: string, text: string): void => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, text) }
  const session = '11111111-1111-4111-8111-111111111111'
  put(path.join(r.box, '.claude/sessions', `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: session, startedAt: Date.now() }))
  put(path.join(r.box, '.claude/projects/-x', `${session}.jsonl`), JSON.stringify({ type: 'user', uuid: 'u-1', message: { role: 'user', content: 'A tulajdonos üzenete telefonról: Kész?' } }))
  r.knobs.agents = [agent(1, { pid: process.pid }), agent(2)]
  const [one, two] = r.knobs.agents.map(taskId) as [string, string]
  r.phone.wanted = [one]
  await r.call('blue.machinePhone', true)
  await phoned(t, r)
  await until(t, () => r.phone.state?.panels?.length === 2)
  assert.deepEqual([r.phone.state!.panels!.map((p) => p.chat), r.phone.chats], [[undefined, undefined], []])
  await r.call('blue.machinePhoneWords', true)
  await until(t, () => r.phone.chats.length === 1)
  assert.deepEqual(r.phone.state!.panels!.map((p) => p.chat), [true, true])
  assert.deepEqual([r.phone.chats[0]!.agent, r.phone.chats[0]!.chat], [one, { source: 'record', items: [{ id: 'u-1', kind: 'owner', text: 'Kész?' }] }])
  // What runs there keeps no record that can be found: its screen, also between two tasks.
  await r.call('blue.stop')
  r.phone.wanted = [two]
  await until(t, () => r.phone.chats.length === 2)
  assert.deepEqual([r.phone.chats[1]!.agent, r.phone.chats[1]!.chat], [two, { source: 'screen', items: [{ id: 'screen', kind: 'screen', text: 'első sor\nKész: három fájl' }] }])
  // Switched off while the screen is read.
  let release!: (screen: string) => void
  let reached = false
  const held = new Promise<string>((done) => { release = done })
  Object.defineProperty(r.knobs, 'screen', { get: () => { reached = true; return held } })
  await until(t, () => reached)
  await r.call('blue.machinePhoneWords', false)
  release('titkos képernyő')
  await until(t, () => r.phone.state?.panels?.every((p) => !p.chat) === true)
  r.phone.wanted = [one, two]
  for (let i = 0; i < 5; i++) await settle()
  assert.equal(r.phone.chats.length, 2)
  // Nobody has the page open, so the next sync is a minute away: the server hears of the switch at once all the same.
  r.phone.wanted = undefined
  r.knobs.poll = 60
  await r.call('blue.machinePhoneWords', true)
  await until(t, () => r.phone.state?.panels?.every((p) => p.chat) === true)
  for (let i = 0; i < 5; i++) await settle()
  await r.call('blue.machinePhoneWords', false)
  await until(t, () => r.phone.state?.panels?.every((p) => !p.chat) === true)
  await r.call('blue.phone', false)
}))

test('between two tasks the phone still sees the panels, and only with the switch', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhoneWords', true)
  await phoned(t, r)
  await r.call('blue.stop')
  r.knobs.skew += 60_000
  await until(t, () => r.phone.state?.status === 'none' || r.phone.state?.status === 'stopped')
  await until(t, () => r.phone.state?.panels?.length === 2)
  assert.equal(r.phone.state!.panels![0]!.name, 'Agent 1')
  await r.call('blue.machinePhone', false)
  await until(t, () => r.phone.state !== undefined && !r.phone.state.panels)
  await r.call('blue.phone', false)
}))

test('a key paired anew for the same account gets no switch of the refused one, also between two tasks', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.names = { data: 'fiok', trust: 'elso' }
  await r.call('blue.stop')
  for (const c of ['blue.machinePhone', 'blue.machinePhoneWords', 'blue.machineAccounts']) await r.call(c, true)
  const known = r.knobs.token
  await phoned(t, r)
  await until(t, () => r.phone.state?.panels?.length === 2)
  assert.deepEqual(r.phone.state!.permissions, { free: false, accounts: true, machine: true, words: true, terminal: false, auto: false })
  const stop = r.phone.state!.panels![0]!.id!
  r.knobs.token = 'haszno_uj'
  r.knobs.names = { data: 'fiok', trust: 'masodik' }
  await r.call('blue.goals', 'x')
  await until(t, () => r.phone.state !== undefined && !r.phone.state.panels)
  const { questions, projects, permissions, pulls } = r.phone.state!
  assert.deepEqual([questions ?? [], projects, pulls, permissions], [[], undefined, undefined, { free: false, accounts: false, machine: false, words: false, terminal: false, auto: false }])
  r.knobs.inbox.push({ id: id(31), kind: 'halt', text: '', shop: null, ask: stop })
  await until(t, () => r.phone.acks.some((a) => a.id === id(31)))
  assert.deepEqual([r.phone.acks.find((a) => a.id === id(31))!.ok, r.did('interrupt').length], [false, 0])
  const s = await r.state()
  assert.deepEqual([s.machineAccounts, s.machinePhone, s.machinePhoneWords], [false, false, false])
  r.knobs.names = { data: 'fiok', trust: 'elso' }
  assert.equal((await r.state()).machineAccounts, true)
  r.knobs.token = known
  await r.call('blue.phone', false)
}))

test('without the second switch the phone sees that a panel asks, not what, and cannot answer; without the first nothing', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.waiting = [ASKS]
  await phoned(t, r)
  await until(t, () => r.phone.state !== undefined)
  assert.doesNotMatch(JSON.stringify(r.phone.state), /"(?:panels|questions)"/)
  await r.call('blue.machinePhone', true)
  await until(t, () => r.phone.state?.panels?.length === 2)
  r.knobs.skew += 60_000
  await until(t, () => r.phone.state?.questions?.length === 1)
  const [q] = r.phone.state!.questions!
  assert.deepEqual([q!.name, q!.text, r.phone.state!.panels![0]!.name], ['Claude Code', null, 'Claude Code'])
  r.knobs.inbox.push({ id: id(23), kind: 'reply', text: 'Igen', shop: null, ask: q!.id })
  await until(t, () => r.phone.acks.some((a) => a.id === id(23)))
  assert.deepEqual([r.phone.acks.find((a) => a.id === id(23))!.ok, r.did('send').length], [false, 0])
}))

test('BLUE gets the owner\'s projects by name and folder', { skip }, (t) => rig(t, false, async (r) => {
  const { projects } = JSON.parse((await r.tool('list_machine')).content[0]!.text!) as { projects: unknown }
  assert.deepEqual(projects, [{ name: 'opus-5.6', folder: '/home/teszt/trading/opus-5.6' }])
}))

test('BLUE Code can hand off a project without a shop, only after an explicit approval', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.stop')
  r.knobs.shop = async () => { throw new Error('no webshop') }
  r.knobs.projects = [{ name: 'Haszno app', path: START.folder }]
  await until(t, () => existsSync(path.join(r.box, 'blue', 'control.sock')))
  assert.equal((await terminal(r, 'POST', '/ask', 'Javítsd a Haszno appot')).code, 200)
  assert.equal((await r.state()).run!.shop, null)
  assert.equal((await r.tool('list_machine')).isError, true)
  assert.equal((await r.tool('start_machine', START)).isError, true)
  const hand = (project: string) => r.tool('handoff_project', { project, task: 'Javítsd a gombot' })
  assert.equal((await hand('nincs')).isError, true)
  r.knobs.projects.push({ name: 'Haszno app', path: '/tmp/other' })
  assert.equal((await hand('Haszno app')).isError, true)
  assert.equal((await r.asks()).length, 0)
  r.knobs.projects.pop()
  assert.equal((await hand('Haszno app')).isError, undefined)
  const [ask] = await r.asks()
  assert.equal(ask!.action, 'start')
  assert.equal(r.did('open').length, 0)
  await r.call('blue.answer', ask!.id, true)
  await until(t, () => r.did('open').length === 1)
  assert.match(JSON.stringify(r.did('open')), /Javítsd a gombot/)
}))

test('a run started from the phone without a webshop reaches the computer too, only with the switch', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.machinePhone', true)
  await r.call('blue.stop')
  // Haszno names no webshop, as for an owner of several who chose none.
  r.knobs.shop = async () => { throw new Error('no webshop') }
  await phoned(t, r)
  assert.equal((await r.state()).run!.shop, null)
  assert.equal((await r.tool('list_machine')).isError, undefined)
  await r.call('blue.machinePhone', false)
  assert.equal((await r.tool('list_machine')).isError, true)
  await r.call('blue.phone', false)
}))

test('BLUE sees how gx and cue stand, and the owner sees a chosen profile, account and work tree before the yes', { skip }, (t) => rig(t, false, async (r) => {
  const rigged = async (args = {}): Promise<unknown> => JSON.parse((await r.tool('rig_machine', args)).content[0]!.text!)
  assert.deepEqual(await rigged(), { gx: { waitingInAll: 0 }, accounts: [] })
  assert.deepEqual(await rigged({ folder: '~/blue', profiles: true }), { gx: { waitingInAll: 0 }, profile: 'core', accounts: [], profiles: ['core', 'haszno-dev'] })
  for (const folder of ['/usr', '~/nincs', '~']) assert.equal((await r.tool('rig_machine', { folder })).isError, true)

  assert.equal((await r.tool('start_machine', { ...START, profile: 'nincs' })).isError, true)
  assert.equal((await r.tool('start_machine', { ...START, kind: 'codex', profile: 'core' })).isError, true)
  await r.tool('start_machine', { ...START, profile: 'core', account: 'claude4', ownTree: true })
  const ask = (await r.state()).asks[0]!
  assert.ok(ask.kind === 'machine')
  const said = Object.fromEntries(ask.details.map((d) => [d.label, d.value]))
  assert.equal(said['Cue-profil'], 'core')
  assert.equal(said['Claude-fiók'], 'claude4')
  assert.match(said['Mappa']!, /saját munkafát kap/)
  assert.equal(r.calls.length, 0)
}))

test('another profile or account always waits for the owner, also when BLUE may act freely', { skip }, (t) => rig(t, true, async (r) => {
  await r.tool('start_machine', { ...START, account: 'claude4' })
  assert.equal((await r.state()).asks.length, 1)
  assert.equal(r.calls.length, 0)
}))

const claudePlan = (usedPct: number): ProviderUsage => ({ provider: 'claude', state: 'ok', plan: null, windows: [{ label: '5 óra', usedPct, resetsAt: null }], measuredAt: null })
test('Smart Autopilot routes an unpinned task once, not an exhausted explicit Claude request', { skip }, (t) => rig(t, true, async (r) => {
  r.knobs.plans = [claudePlan(100), { ...claudePlan(15), provider: 'codex' }]
  const info = JSON.parse((await r.tool('rig_machine', {})).content[0]!.text!)
  assert.equal(info.smartPilot, true)
  assert.deepEqual(info.plans.codex, [{ label: '5 óra', left: 85, resetsAt: null }])
  assert.equal((await r.tool('start_machine', START)).isError, true)
  assert.equal((await r.tool('start_machine', { ...START, kind: 'auto', account: 'claude4' })).isError, true)
  const reply = await r.tool('start_machine', { ...START, kind: 'auto' })
  assert.equal(reply.isError, undefined, reply.content[0]?.text)
  const [ask] = await r.asks()
  if (ask) await r.call('blue.answer', ask.id, true)
  await until(t, () => r.did('open').length === 1)
  assert.deepEqual(r.did('open').map(([, o]) => (o as { kind: string }).kind), ['codex'])
}, { state: { machineTerminal: true, machineAuto: true } }))

test('Smart Autopilot cannot launch after the owner turns it off at the approval card', { skip }, (t) => rig(t, true, async (r) => {
  await r.tool('start_machine', { ...START, folder: repoIn(r), kind: 'auto', ownTree: false })
  const [ask] = await r.asks()
  assert.equal(ask?.action, 'start')
  await r.call('blue.machineAuto', false)
  await r.call('blue.answer', ask!.id, true).catch(() => undefined)
  await settle()
  assert.deepEqual(r.did('open'), [])
}, { state: { machineTerminal: true, machineAuto: true } }))

test('Smart Autopilot cannot choose a subscription when automatic mode is off', { skip }, (t) => rig(t, true, async (r) => {
  assert.equal((await r.tool('start_machine', { ...START, kind: 'auto' })).isError, true)
  assert.deepEqual(r.did('open'), [])
}))

test('BLUE sees what each Claude account has left, and one that is used up does not hold back another', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.plans = [claudePlan(100)]
  r.knobs.accountUse = { claude4: 10 }
  const said = async (name: string, args = {}): Promise<string> => (await r.tool(name, args)).content[0]!.text!
  const { defaultAccount, accounts } = JSON.parse(await said('rig_machine'))
  assert.deepEqual([defaultAccount.windows[0].usedPct, accounts[0].name, accounts[0].windows[0].usedPct], [100, 'claude4', 10])
  assert.match(await said('agent_advice', { kind: 'hard' }), /account "claude4"/)
  const full = await r.tool('start_machine', START)
  assert.equal(full.isError, true)
  assert.match(full.content[0]!.text!, /used up.*"claude4" has 90% left/)
  assert.equal((await r.tool('start_machine', { ...START, account: 'claude4' })).isError, undefined)
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, () => r.did('open').length === 1)
  assert.equal((r.did('open')[0]![1] as { account?: string }).account, 'claude4')
}))

const openedWith = (r: Rig): (string | undefined)[] => r.did('open').map((c) => (c[1] as { account?: string }).account)
const notes = async (r: Rig): Promise<string[]> => (await r.state()).run!.messages.filter((m) => m.from === 'app' && /Claude-fiókkal indult/.test(m.text)).map((m) => m.text)

test('with the switch for the other accounts the account adds no card: the default one while it has room, then the next, and never a used-up one', { skip }, (t) => rig(t, true, async (r) => {
  const start = { ...START, folder: repoIn(r) }
  await r.call('blue.machineAccounts', true)
  assert.equal((await r.state()).machineAccounts, true)
  r.knobs.accountUse = { claude4: 40, claude5: 10 }
  r.knobs.plans = [claudePlan(50)]
  await r.tool('start_machine', start)
  // Named by the owner: that one, also without a card.
  await r.tool('start_machine', { ...start, account: 'claude4' })
  assert.deepEqual([openedWith(r), await notes(r), (await r.asks()).length], [[undefined, 'claude4'], [], 0])
  r.knobs.plans = [claudePlan(90)]
  const moved = await r.tool('start_machine', start)
  assert.match(moved.content[0]!.text!, /with the Claude account "claude5"/)
  assert.match((await notes(r))[0]!, /^Javító: a\(z\) claude5 Claude-fiókkal indult, mert az alapértelmezett fiók keretéből már csak 10% maradt \(5 óra\), a\(z\) claude5 fiók keretéből pedig 90% van meg\.$/)
  // A named one that is used up gives way too. The figures are asked for once a minute.
  r.knobs.accountUse = { claude4: 100, claude5: 30 }
  r.knobs.skew += 61_000
  await r.tool('start_machine', { ...start, account: 'claude4' })
  assert.deepEqual([openedWith(r).slice(2), (await r.asks()).length], [['claude5', 'claude5'], 0])
  // Nothing is left anywhere: refused once, nothing is tried.
  r.knobs.accountUse = { claude4: 100, claude5: 100 }
  r.knobs.plans = [claudePlan(100)]
  r.knobs.skew += 61_000
  const none = await r.tool('start_machine', start)
  assert.deepEqual([none.isError, /used up/.test(none.content[0]!.text!), r.did('open').length], [true, true, 4])
}))

test('the switch for the other accounts takes away the question about the account only', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.machineAccounts', true)
  r.knobs.accountUse = { claude4: 10 }
  r.knobs.plans = [claudePlan(100)]
  await r.tool('start_machine', START)
  const [ask] = await r.asks()
  assert.match(ask!.details.find((d) => d.label === 'Claude-fiók')!.value, /^claude4 \(az alapértelmezett fiók kerete elfogyott/)
  await r.call('blue.answer', ask!.id, true)
  await until(t, () => r.did('open').length === 1)
  assert.deepEqual(openedWith(r), ['claude4'])
  // Works without asking: another profile, a plan and a prompt still ask.
  await r.call('blue.machine', true, true)
  await r.tool('start_machine', { ...START, profile: 'core' })
  await r.tool('propose_plan', { title: 'Cél', steps: STEPS.slice(0, 2) })
  await r.tool('choose_machine', { id: ONE.id, key: '1', why: 'x' })
  assert.deepEqual([(await r.asks()).map((a) => a.action).sort(), r.did('open').length], [['choose', 'plan', 'start'], 1])
  assert.match((await r.asks()).find((a) => a.action === 'plan')!.why, /ezt a beállításokban engedted/)
}))

test('a plan step falls over to an account with room, without a new question', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  await r.call('blue.machineAccounts', true)
  r.knobs.accountUse = { claude4: 10 }
  r.knobs.plans = [claudePlan(50)]
  await r.tool('propose_plan', { title: 'Cél', steps: STEPS.slice(0, 2) })
  r.knobs.plans = [claudePlan(100)]
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, () => r.did('open').length >= 1, 250)
  assert.equal(openedWith(r)[0], 'claude4')
}))

test('only the window turns the other accounts on, for its own key, and the phone sees how the switches stand', { skip }, (t) => rig(t, true, async (r) => {
  const on = async (): Promise<boolean> => (await r.state()).machineAccounts
  assert.equal(await on(), false)
  await phoned(t, r)
  r.knobs.inbox.push({ id: id(11), kind: 'machineAccounts', text: 'on', shop: null } as never, { id: id(12), kind: 'say', text: 'Kapcsold be: Másik Claude-fiókodat is használhatja kérdezés nélkül', shop: null })
  await until(t, () => r.phone.acks.some((a) => a.id === id(12)))
  assert.equal((await r.tool('machineAccounts', { on: true })).isError, true)
  assert.equal(await on(), false)
  assert.deepEqual(r.phone.state!.permissions, { free: true, accounts: false, machine: false, words: false, terminal: false, auto: false })
  await r.call('blue.machineAccounts', true)
  await r.call('blue.machinePhone', true)
  await until(t, () => r.phone.state?.permissions?.accounts === true && r.phone.state.permissions.machine)
  assert.deepEqual(r.phone.state!.permissions, { free: true, accounts: true, machine: true, words: false, terminal: false, auto: false })
  // After a message from the phone every start is asked, whatever the account.
  await r.tool('start_machine', START)
  assert.equal((await r.asks()).length, 1)
  const key = r.knobs.token
  r.knobs.token = 'haszno_masik'
  assert.equal(await on(), false)
  await until(t, () => r.phone.state?.permissions?.accounts === false && !r.phone.state.permissions.machine)
  r.knobs.token = key
  // With the whole computer off it is off, and stays so.
  await r.call('blue.machine', false, false)
  await r.call('blue.machine', true, true)
  assert.equal(await on(), false)
  await r.call('blue.phone', false)
}))

test('a step of a plan runs on the account the owner has seen on the card', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  r.knobs.plans = [claudePlan(100)]
  r.knobs.accountUse = { claude4: 10 }
  const [one, two] = STEPS
  const propose = async (...steps: unknown[]): Promise<boolean> => (await r.tool('propose_plan', { title: 'Cél', steps })).isError === true
  assert.equal(await propose({ ...one, account: 'claude9' }, two), true)
  assert.equal(await propose(one, { ...two, account: 'claude4' }), true)
  assert.equal(await propose({ name: 'Egy', agent: ONE.id, task: 'x', account: 'claude4' }, two), true)
  assert.equal(await propose({ ...one, account: 'claude4' }, two), false)
  const ask = (await r.asks())[0]!
  assert.deepEqual(ask.steps!.map((s) => s.account), ['claude4', undefined])
  await r.call('blue.answer', ask.id, true)
  await until(t, () => r.did('open').length === 2, 250)
  assert.deepEqual(r.did('open').map((c) => (c[1] as { account?: string }).account), ['claude4', undefined])
}))

test('a step whose account is used up does not hold back a step on another one', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  r.knobs.accountUse = { claude4: 10 }
  const [one, , three] = STEPS
  const steps = [one, { ...three, account: 'claude4' }]
  r.knobs.plans = [claudePlan(100)]
  const early = await r.tool('propose_plan', { title: 'Cél', steps })
  assert.equal(early.isError, true)
  assert.match(early.content[0]!.text!, /^Egy: .*used up.*"claude4" has 90% left/)
  r.knobs.plans = [claudePlan(50)]
  assert.equal((await r.tool('propose_plan', { title: 'Cél', steps })).isError, undefined)
  r.knobs.plans = [claudePlan(100)]
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, () => r.did('open').length === 1, 250)
  assert.equal((r.did('open')[0]![1] as { account?: string }).account, 'claude4')
  assert.equal((await states(r))![0], 'waiting')
  r.knobs.plans = [claudePlan(50)]
  await until(t, () => r.did('open').length === 2, 250)
}))

test('the card names the account of a panel that is open already', { skip }, (t) => rig(t, true, async (r) => {
  r.knobs.agents = [agent(1, { state: 'idle', folder: '/tmp/bolt-a', account: 'claude4' })]
  assert.equal((await r.tool('propose_plan', { title: 'Cél', steps: [{ name: 'Egy', agent: ONE.id, task: 'x', account: '' }, STEPS[1]] })).isError, undefined)
  assert.deepEqual((await r.asks())[0]!.steps!.map((s) => s.account), ['claude4', undefined])
}))

test('the words BLUE ends its turn with come into the chat, once, and not beside the same words', { skip }, (t) => rig(t, false, async (r) => {
  const said = async (): Promise<string[]> => (await r.state()).run!.messages.filter((m) => m.from === 'blue' && m.to === 'owner').map((m) => m.text)
  const dir = path.join(r.box, 'blue', 'runs', (await r.state()).run!.id, 'blue')
  const end = (text: string): void => {
    writeFileSync(path.join(dir, 'answer.json'), JSON.stringify({ last_assistant_message: text }))
    writeFileSync(path.join(dir, 'activity'), 'done')
  }
  end('Két ügynök dolgozik.')
  await until(t, async () => (await said()).length === 1)
  await r.tool('tell_owner', { text: 'Megnézem.' })
  end('Megnézem.')
  // Longer than one look of the app.
  for (let i = 0; i < 50; i++) await settle()
  assert.equal((await said()).length, 2)
  end('Kész vagyok.')
  await until(t, async () => (await said()).includes('Kész vagyok.'))
  // The same words in a later turn are an answer again.
  end('Kész vagyok.')
  await until(t, async () => (await said()).length === 4)
  assert.deepEqual(await said(), ['Két ügynök dolgozik.', 'Megnézem.', 'Kész vagyok.', 'Kész vagyok.'])
}))

test('a plan with long tasks is read whole and allowed on the phone', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.machinePhone', true)
  await phoned(t, r)
  const long = STEPS.map((s) => ({ ...s, task: `${s.name}: ${'hosszú feladat '.repeat(90)}` }))
  const told = (await r.tool('propose_plan', { title: 'Nagy cél', steps: long })).content[0]!.text!
  assert.match(told, /Go on now with everything that does not need this answer/)
  await until(t, () => r.phone.state?.asks.length === 1)
  const [ask] = r.phone.state!.asks
  assert.equal(r.phone.state!.approvals, 0)
  const words = ask!.details.map((d) => d.value).join('')
  for (const s of long) assert.ok(words.includes(s.task.trim()), s.name)
  r.knobs.inbox.push(answer(11, ask!.id))
  await until(t, () => r.phone.acks.some((a) => a.id === id(11)))
  assert.equal(r.phone.acks.find((a) => a.id === id(11))!.ok, true)
  await until(t, () => r.did('open').length === 3)
  await r.call('blue.phone', false)
}))

test('an answer to another agent\'s prompt is allowed on the phone only while the second switch is on', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhoneWords', true)
  r.knobs.choice = CHOICE
  await phoned(t, r)
  assert.equal((await r.tool('choose_machine', { ...ONE, key: '1', why: 'Kell.' })).isError, undefined)
  await until(t, () => r.phone.state?.asks.length === 1)
  const [ask] = r.phone.state!.asks
  assert.deepEqual([ask!.risk, ask!.details.map((d) => d.label)], ['high', ['Ügynök', 'Amit kérdez', 'BLUE válasza']])
  await r.call('blue.machinePhoneWords', false)
  await until(t, () => r.phone.state?.asks.length === 0 && r.phone.state.approvals === 1)
  r.knobs.inbox.push(answer(11, ask!.id))
  await until(t, () => r.phone.acks.some((a) => a.id === id(11)))
  assert.deepEqual([r.phone.acks.find((a) => a.id === id(11))!.ok, r.did('choose').length], [false, 0])
  await r.call('blue.machinePhoneWords', true)
  await until(t, () => r.phone.state?.asks.length === 1)
  r.knobs.inbox.push(answer(12, ask!.id))
  await until(t, () => r.phone.acks.some((a) => a.id === id(12)))
  assert.deepEqual([r.phone.acks.find((a) => a.id === id(12))!.ok, r.did('choose').length], [true, 1])
  await r.call('blue.phone', false)
}))

const terminal = (r: Rig, method: string, at: string, body = ''): Promise<{ code: number; text: string }> => new Promise((resolve, reject) => {
  request({ socketPath: path.join(r.box, 'blue', 'control.sock'), path: at, method }, (res) => {
    let text = ''
    res.setEncoding('utf8').on('data', (d: string) => { text += d }).on('end', () => resolve({ code: res.statusCode!, text }))
  }).on('error', reject).end(body)
})

test('a terminal continuation cannot cross a turn or be replayed', { skip }, (t) => rig(t, true, async r => {
  await until(t, () => existsSync(path.join(r.box, 'blue', 'control.sock')))
  const screen = JSON.parse((await terminal(r, 'GET', '/screen')).text) as CodeScreen
  assert.ok(screen.turnKey)
  const send = (turnKey?: string) => terminal(r, 'POST', '/continue', JSON.stringify({ turnKey, text: 'Folytasd a kosarat' }))
  assert.equal((await send()).code, 400)
  assert.equal((await send('other')).code, 400)
  assert.equal((await send(screen.turnKey)).code, 200)
  assert.equal((await send(screen.turnKey)).code, 400)
  await until(t, () => r.told().includes('Folytasd a kosarat'))
}))

test('terminal pictures require a JPEG and preserve the ordinary message limit', { skip }, (t) => rig(t, true, async r => {
  await until(t, () => existsSync(path.join(r.box, 'blue', 'control.sock')))
  const post = (body: string) => terminal(r, 'POST', '/ask-picture', body)
  const picture = jpeg(48, 32).toString('base64')
  for (const body of ['{', JSON.stringify({ text: 'a', picture: '' }), JSON.stringify({ text: 'x'.repeat(64001), picture }),
    JSON.stringify({ text: 'a', picture: 'eA==' }), JSON.stringify({ text: 'a', picture: 'A'.repeat(640001) })]) {
    assert.equal((await post(body)).code, 400)
  }
  assert.equal((await post(JSON.stringify({ text: 'Nézd meg ezt a képet.', picture }))).code, 200)
  await until(t, () => r.told().includes('look_at_owner_picture'))
}))

/** The app asks the phone's server every two seconds, and an answer goes back with the turn after. */
async function heard(done: () => boolean | Promise<boolean>): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (await done()) return
    await new Promise((next) => setTimeout(next, 100))
  }
  assert.fail('did not happen')
}

test('`blue phone on` switches nothing on until the owner says yes on the phone; off works at once', { skip }, (t) => rig(t, false, async (r) => {
  await heard(() => existsSync(path.join(r.box, 'blue', 'control.sock')))
  assert.equal((await terminal(r, 'POST', '/phone?to=on')).code, 400) // no phone is linked
  await phoned(t, r)
  const on = async (): Promise<boolean[]> => { const s = await r.state(); return [s.machinePhone, s.machinePhoneWords] }
  const wanted = async (): Promise<string> => {
    assert.equal((await terminal(r, 'POST', '/phone?to=on')).code, 200)
    await heard(() => r.phone.state!.asks.length === 1)
    return r.phone.state!.asks[0]!.id
  }
  const first = await wanted()
  assert.equal(r.phone.state!.asks[0]!.risk, 'high')
  assert.deepEqual(await on(), [false, false])
  // Asked again it is the same one.
  await terminal(r, 'POST', '/phone?to=on')
  r.knobs.inbox.push({ ...answer(31, first), text: 'no' })
  await heard(() => r.phone.state!.asks.length === 0)
  assert.deepEqual(await on(), [false, false])
  assert.equal((await terminal(r, 'POST', '/phone?to=on')).code, 400) // not again right after a no
  r.knobs.skew += 11 * 60_000
  // One that has run out is no yes any more.
  const late = await wanted()
  r.knobs.skew += 11 * 60_000
  r.knobs.inbox.push(answer(32, late))
  await heard(() => r.phone.acks.some((a) => a.id === id(32)))
  assert.deepEqual([r.phone.acks.find((a) => a.id === id(32))!.ok, await on()], [false, [false, false]])
  await heard(() => r.phone.state!.asks.length === 0)
  // On its own line: the inbox is another list after the wait.
  const again = await wanted()
  r.knobs.inbox.push(answer(33, again))
  await heard(() => r.phone.acks.some((a) => a.id === id(33)))
  assert.equal(r.phone.acks.find((a) => a.id === id(33))!.error, undefined)
  await heard(async () => (await on()).every(Boolean))
  assert.match((await terminal(r, 'GET', '/phone')).text, /irányíthatja a gépet: be\n.*olvashatók: be/)
  await r.call('blue.stop')
  assert.match((await terminal(r, 'GET', '/phone')).text, /irányíthatja a gépet: be\n.*olvashatók: be/)
  assert.equal((await terminal(r, 'POST', '/phone?to=off')).code, 200)
  assert.deepEqual(await on(), [false, false])
  await r.call('blue.phone', false)
}))

test('a switch asked for goes off the phone at once when it is over, also while nobody has its page open', { skip }, (t) => rig(t, false, async (r) => {
  await heard(() => existsSync(path.join(r.box, 'blue', 'control.sock')))
  await phoned(t, r)
  const asked = (): number => r.phone.state!.asks.length
  const soon = async (done: () => boolean): Promise<void> => { const from = Date.now(); await heard(done); assert.ok(Date.now() - from < 6000, `${Date.now() - from} ms`) }
  assert.equal((await terminal(r, 'POST', '/terminal?to=on')).code, 200)
  await heard(() => asked() === 1)
  // The next answer tells the app that the page is closed: twenty seconds between two syncs.
  r.knobs.poll = 20
  await new Promise((next) => setTimeout(next, 4000))
  // Decided at the computer.
  await r.call('blue.machineTerminal', true)
  await soon(() => asked() === 0)
  await r.call('blue.machineTerminal', false)
  r.knobs.skew += 2 * 60_000
  assert.equal((await terminal(r, 'POST', '/terminal?to=on')).code, 200)
  await soon(() => asked() === 1)
  // Run out.
  r.knobs.skew += 11 * 60_000
  await soon(() => asked() === 0)
}))

test('a new key of the same account keeps the notes, the times and the run; the phone keeps its rights only from a working key', { skip }, (t) => rig(t, false, async (r) => {
  const old = createHash('sha256').update(r.knobs.token).digest('hex').slice(0, 32)
  await r.call('blue.scheduleAdd', { title: 'Reggeli kör', task: 'Nézd meg a rendeléseket', shop: 'bolt', days: [1], time: '09:00' })
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhoneWords', true)
  await r.call('blue.machinePhonePicks', true)
  const now = async (): Promise<unknown[]> => {
    const s = await r.state()
    return [s.account, s.schedules.length, s.machinePhone, s.machinePhoneWords, s.machinePhonePicks, (await r.tool('use_haszno', { name: 'haszno_list_orders', args: {} })).isError ?? false]
  }
  assert.deepEqual(await now(), [old, 1, true, true, true, false])
  // A working key was swapped.
  Object.assign(r.knobs, { token: 'haszno_masodik', names: { data: old, trust: old } })
  assert.deepEqual(await now(), [old, 1, true, true, true, false])
  // The key was refused in between: the same work, but the phone is not let in.
  Object.assign(r.knobs, { token: 'haszno_harmadik', names: { data: old, trust: 'c'.repeat(32) } })
  assert.deepEqual(await now(), [old, 1, false, false, false, false])
  await r.call('blue.machinePhone', true)
  assert.equal((await r.state()).machinePhone, true)
  // Another account sees nothing of it, and the run does not go on with its key.
  Object.assign(r.knobs, { token: 'haszno_masik_fiok', names: null })
  assert.deepEqual((await now()).slice(1), [0, false, false, false, true])
}))

test('the name of an account and what is left of its plan are on the phone only with the second switch', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.machinePhone', true)
  await r.call('blue.machineAccounts', true)
  await phoned(t, r)
  r.knobs.accountUse = { claude4: 10 }
  r.knobs.plans = [claudePlan(100)]
  await r.tool('start_machine', START)
  await r.tool('propose_plan', { title: 'Cél', steps: [{ ...STEPS[0], account: 'claude4' }, STEPS[1]] })
  await until(t, () => r.phone.state?.asks.length === 2)
  const rows = (): string => JSON.stringify(r.phone.state!.asks)
  // The owner still sees that it is not the usual one.
  assert.equal(rows().match(/nem az alapértelmezett/g)?.length, 2)
  assert.doesNotMatch(rows(), /claude4|%|elfogyott|plain/)
  await r.call('blue.machinePhoneWords', true)
  await until(t, () => /claude4 \(az alapértelmezett fiók kerete elfogyott/.test(rows()) && /fiók: claude4/.test(rows()))
  assert.doesNotMatch(rows(), /plain/)
  await r.call('blue.machinePhoneWords', false)
  await until(t, () => !/claude4/.test(rows()))
  await r.call('blue.phone', false)
}))

test('„Frissítés most” on the phone asks the app for the new version, unless that needs the owner at the computer', { skip }, (t) => rig(t, false, async (r) => {
  await phoned(t, r)
  await until(t, () => r.phone.state?.app !== undefined)
  assert.deepEqual(r.phone.state!.app, { version: '0.8.13', asked: false, next: '0.8.14' })
  r.knobs.inbox.push({ id: id(41), kind: 'update', text: '', shop: null })
  await until(t, () => r.phone.acks.some((a) => a.id === id(41)))
  assert.deepEqual([r.phone.acks.find((a) => a.id === id(41))!.ok, r.wanted()], [true, 1])
  r.knobs.updateHere = true
  r.knobs.inbox.push({ id: id(42), kind: 'update', text: '', shop: null })
  await until(t, () => r.phone.acks.some((a) => a.id === id(42)))
  assert.deepEqual([r.phone.acks.find((a) => a.id === id(42))!.ok, r.wanted()], [false, 1])
  await r.call('blue.phone', false)
}))

test('the model and its effort chosen on the phone or in the window hold from the next run, not for the team at work', { skip }, (t) => rig(t, false, async (r) => {
  const script = async (agent = 'blue'): Promise<string> => readFileSync(path.join(r.box, 'blue', 'runs', (await r.state()).run!.id, agent, 'start.sh'), 'utf8')
  await phoned(t, r)
  await until(t, () => r.phone.state?.brain !== undefined)
  assert.deepEqual(r.phone.state!.brain, { model: 'opus', effort: 'medium' })
  const before = await script()
  assert.match(before, / --model opus /)
  r.knobs.inbox.push({ id: id(43), kind: 'brain', text: 'sonnet high', shop: null })
  await until(t, () => r.phone.state?.brain?.model === 'sonnet')
  assert.equal(r.phone.acks.find((a) => a.id === id(43))!.ok, true)
  // The run that is at work keeps its own, also for a worker that starts only now.
  assert.equal(await script(), before)
  assert.equal((await r.tool('start_agent', { name: 'Panni', page: 'home', task: 'Írd át' })).isError, undefined)
  assert.match(await script((await r.state()).run!.agents.find((a) => a.name === 'Panni')!.id), / --model opus /)
  assert.deepEqual((await r.state()).brain, { model: 'sonnet', effort: 'high' })
  await assert.rejects(r.call('blue.brain', { model: 'opus; rm', effort: 'high' }) as Promise<unknown>, /nem ismeri/)
  const old = (await r.state()).run!.id
  await r.call('blue.stop')
  await r.call('blue.start', 'Új főoldal', null)
  await until(t, async () => { const s = await r.state(); return !s.starting && !!s.run && s.run.id !== old && s.run.agents.length > 0 })
  assert.match(await script(), / --model sonnet /)
  await r.call('blue.brain', { model: 'own', effort: 'high' })
  assert.deepEqual((await r.state()).brain, { model: 'own', effort: 'high' })
  await r.call('blue.phone', false)
}))

test('a file on its way from the phone holds the new version back, also when the owner asks for it', { skip }, (t) => rig(t, true, async (r) => {
  const rest = async (): Promise<void> => {
    writeFileSync(path.join(r.box, 'blue', 'runs', (await r.state()).run!.id, 'blue', 'activity'), 'done')
    await until(t, () => !r.busy(true))
  }
  await phoned(t, r)
  await until(t, () => r.phone.acks.length > 0)
  await rest()
  let go = (): void => undefined
  r.knobs.fileHold = new Promise((done) => { go = done })
  r.knobs.ownerFiles = { [id(51)]: Buffer.from('abc') }
  const withFile = { id: id(51), kind: 'say', text: 'Nézd meg', shop: null, file: { name: 'a.txt', mime: 'text/plain', size: 3 } }
  r.knobs.inbox.push(withFile)
  await until(t, () => r.phone.fetched.length > 0)
  assert.equal((await r.state()).run!.agents.find((a) => a.id === 'blue')!.state === 'working', false)
  assert.equal(r.busy(true), true)
  go()
  await until(t, () => r.phone.acks.some((a) => a.id === id(51)))
  await r.call('blue.phone', false)
}))

/** BLUE has ended its turn, and nothing else holds the new version. */
async function rests(t: Parameters<typeof until>[0], r: Rig): Promise<void> {
  const { id } = (await r.state()).run!
  await until(t, async () => { writeFileSync(path.join(r.box, 'blue', 'runs', id, 'blue', 'activity'), 'done'); await r.state(); return !r.busy(true) })
}

test('what the owner has allowed holds the new version back while it is carried out, also when it fails', { skip }, (t) => rig(t, false, async (r) => {
  let go = (): void => undefined
  const held = (): Promise<void> => new Promise((done) => { go = done })
  await r.tool('message_machine', { ...ONE, text: 'Nézd át' })
  r.knobs.typing = held()
  r.knobs.refusal = new Error('x')
  const { id } = (await r.asks())[0]!
  writeFileSync(path.join(r.box, 'blue', 'runs', (await r.state()).run!.id, 'blue', 'activity'), 'done')
  const said = r.call('blue.answer', id, true).then(() => true, () => false)
  await until(t, async () => r.did('send').length === 1 && (await r.state()).run!.agents.find((a) => a.id === 'blue')!.state !== 'working')
  assert.deepEqual([(await r.asks()).length, r.busy(true)], [0, true])
  go()
  assert.equal(await said, false)
  await rests(t, r)

  r.knobs.hold = held()
  await r.tool('start_machine', START)
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, async () => { writeFileSync(path.join(r.box, 'blue', 'runs', (await r.state()).run!.id, 'blue', 'activity'), 'done'); return r.did('open').length === 1 && (await r.state()).run!.agents.find((a) => a.id === 'blue')!.state !== 'working' })
  assert.deepEqual([(await r.asks()).length, r.busy(true)], [0, true])
  go()
}))

test('the owner\'s message that is typed at a later try holds the new version back, and no longer than that', { skip }, (t) => rig(t, false, async (r) => {
  await rests(t, r)
  for (const refusal of [undefined, new Error('x')]) {
    r.knobs.typing = undefined
    r.knobs.refusal = undefined
    r.knobs.busy = 1
    const before = r.did('send').length
    assert.equal(await r.call('blue.machineSay', ONE.id, 'Szia'), 'queued')
    let go = (): void => undefined
    r.knobs.typing = new Promise((done) => { go = done })
    r.knobs.refusal = refusal
    await until(t, () => r.did('send').length === before + 2)
    assert.equal(r.busy(true), true)
    go()
    await until(t, () => !r.busy(true))
  }
}))

test('a task that BLUE started beside its own work holds the new version back until it stops', { skip }, (t) => rig(t, true, async (r) => {
  await r.tool('start_machine', START)
  writeFileSync(path.join(r.box, 'blue', 'runs', (await r.state()).run!.id, 'blue', 'activity'), 'done')
  await until(t, async () => (await r.state()).run!.agents.find((a) => a.id === 'blue')!.state !== 'working')
  r.knobs.skew += 60 * 60_000
  assert.deepEqual([r.busy(), r.busy(true)], [true, true])
}))

test('a run at rest does not hold back the new version; work and an open ask do', { skip }, (t) => rig(t, false, async (r) => {
  assert.deepEqual([r.busy(), r.busy(true)], [true, true])
  const runs = path.join(r.box, 'blue', 'runs')
  writeFileSync(path.join(runs, (await r.state()).run!.id, 'blue', 'activity'), 'done')
  await until(t, async () => (await r.state()).run!.agents.find((a) => a.id === 'blue')!.state !== 'working')
  // Just spoken: only the owner's own wish is quicker.
  assert.deepEqual([r.busy(), r.busy(true)], [true, false])
  r.knobs.skew += 2 * 60_000 + 1000
  assert.equal(r.busy(), false)
  await r.tool('interrupt_machine', ONE)
  assert.equal((await r.asks()).length, 1)
  assert.deepEqual([r.busy(), r.busy(true)], [true, true])
  // The open ask lives in this app only, also once the run has ended.
  await r.tool('finish_run', { summary: 'Kész.' })
  if ((await r.asks()).length) assert.equal(r.busy(true), true)
}))

test('`blue terminal on` too waits for the yes on the phone, one wish at a time; off works at once', { skip }, (t) => rig(t, false, async (r) => {
  await heard(() => existsSync(path.join(r.box, 'blue', 'control.sock')))
  assert.equal((await terminal(r, 'POST', '/terminal?to=on')).code, 400) // no phone is linked
  await phoned(t, r)
  assert.equal((await terminal(r, 'POST', '/terminal?to=on')).code, 200)
  assert.equal((await terminal(r, 'POST', '/phone?to=on')).code, 400)
  await heard(() => r.phone.state!.asks.length === 1)
  const [ask] = r.phone.state!.asks
  assert.deepEqual([ask!.risk, ask!.title, (await r.state()).machineTerminal], ['high', 'BLUE használhassa a terminált?', false])
  assert.match((await terminal(r, 'GET', '/terminal')).text, /használhat: ki\nJóváhagyásra vár/)
  r.knobs.inbox.push(answer(41, ask!.id))
  await heard(async () => (await r.state()).machineTerminal)
  // The yes was for this switch only.
  assert.equal((await r.state()).machinePhone, false)
  assert.match((await terminal(r, 'GET', '/terminal')).text, /használhat: be\n$/)
  assert.equal((await terminal(r, 'POST', '/terminal?to=off')).code, 200)
  assert.equal((await r.state()).machineTerminal, false)
  await r.call('blue.phone', false)
}))

test('BLUE Code sees the run and the agents, and after shop data only that there is an answer', { skip }, (t) => rig(t, false, async (r) => {
  await heard(() => existsSync(path.join(r.box, 'blue', 'control.sock')))
  const look = async (): Promise<CodeScreen> => { const a = await terminal(r, 'GET', '/screen'); assert.equal(a.code, 200); return JSON.parse(a.text) as CodeScreen }
  await r.tool('list_machine', {})
  await r.tool('tell_owner', { text: 'Megnéztem, token=abcdefgh12345678 van benne.' })
  const before = await look()
  assert.equal(before.run, (await r.state()).run!.id)
  // Nobody has noted what it used: that is said, and is not 0. What the app knows of a panel stays in the app.
  assert.deepEqual([before.swarm!.workers.map((w) => [w.key, w.used]), before.swarm!.total, before.limits], [[['blue', null]], null, undefined])
  assert.ok(before.agents.every((a) => Object.keys(a).every((k) => /^(?:id|name|project|state)$/.test(k))))
  const dir = path.join(r.box, 'blue', 'runs', before.run!, 'blue'), log = path.join(r.box, 'blue-talk-1.jsonl')
  const said = (id: string, n: number): string => `${JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), message: { id, role: 'assistant', content: [{ type: 'tool_use', id: `t${id}`, name: 'mcp__blue__list_machine', input: { q: 'TITKOS' } }], usage: { input_tokens: n, output_tokens: 5, cache_read_input_tokens: 40_000 } } })}\n`
  writeFileSync(log, said('a', 100) + said('a', 100))
  writeFileSync(path.join(dir, 'status.json'), JSON.stringify({ session_id: 'blue-talk-1', transcript_path: log, context_window: { context_window_size: 200_000 }, rate_limits: { five_hour: { used_percentage: 37.5, resets_at: 4e9 } } }))
  const one = await look()
  assert.deepEqual([one.swarm!.total, one.swarm!.team, one.swarm!.workers[0]!.context, one.limits!.map((l) => [l.label, l.left])], [{ input: 100, output: 5, cacheRead: 40_000, cacheWrite: 0, calls: 1 }, one.swarm!.total, { used: 40_100, max: 200_000 }, [['5 óra', 62]]])
  // A terminal of the app's has heard of the plan later than BLUE's own status line.
  r.knobs.plans = [{ provider: 'claude', state: 'ok', plan: null, measuredAt: new Date(Date.now() + 60_000).toISOString(), windows: [{ label: '5 óra', usedPct: 50, resetsAt: null }] }]
  assert.deepEqual((await look()).limits!.map((l) => l.left), [50])
  r.knobs.plans[0]!.measuredAt = '2020-01-01T00:00:00.000Z'
  assert.deepEqual((await look()).limits!.map((l) => l.left), [62])
  // One call more is there at the very next look.
  appendFileSync(log, said('b', 200))
  const two = await look()
  assert.deepEqual([two.swarm!.total!.input, two.swarm!.total!.calls, two.swarm!.turn.used!.calls], [300, 2, 2])
  assert.doesNotMatch(JSON.stringify(two), /TITKOS/)
  assert.ok(before.steps.some((s) => s.from === 'BLUE' && s.tool === 'list_machine' && s.state === 'done' && s.output))
  assert.ok(before.agents.length > 0 && before.agents.every((a) => a.name))
  assert.ok(before.messages.some((m) => m.from === 'blue' && /Megnéztem/.test(m.text) && !/abcdefgh12345678/.test(m.text)))
  assert.equal((await r.tool('use_haszno', { name: 'haszno_list_orders', args: {} })).isError ?? false, false)
  const after = await look()
  assert.ok(after.messages.filter((m) => m.from === 'blue').every((m) => /csak a Haszno appban olvasható/.test(m.text)))
  assert.ok(after.steps.length > 0 && after.steps.every((s) => s.input === undefined && s.output === undefined))
  // What the owner wrote in the app, or BLUE under the owner's name, stays there too.
  assert.ok(after.messages.some((m) => /ott olvasható/.test(m.text)) && !after.messages.some((m) => m.from === 'me'))
  assert.ok(after.agents.every((a) => !before.agents.some((b) => b.id === a.id && b.name === a.name && !/^(?:Claude|Codex)/.test(a.name))))
  // Under the key of another account there is nothing to see.
  r.knobs.token = `${r.knobs.token}x`
  const other = await look()
  assert.deepEqual([other.run, other.messages, other.steps, other.agents, other.swarm, other.limits], [null, [], [], [], undefined, undefined])
}))

test('BLUE Code gets the offers, the past and the model; after shop data only that there was an answer, and nothing of another account', { skip }, (t) => rig(t, false, async (r) => {
  await heard(() => existsSync(path.join(r.box, 'blue', 'control.sock')))
  const get = async <T>(at: string): Promise<T> => { const a = await terminal(r, 'GET', at); assert.equal(a.code, 200, a.text); return JSON.parse(a.text) as T }
  type Past = { id: string; state: string; first: string; count: number }[]
  type Talk = CodeScreen['messages']
  const own = (await r.state()).run!.id
  assert.deepEqual(await get<Past>('/past'), [])
  await r.tool('tell_owner', { text: 'Kész az első, token=abcdefgh12345678.', prompts: ['Nézd meg telefonon is'] })
  // While BLUE is still at work there is none.
  assert.deepEqual([(await get<CodeScreen>('/screen')).state, (await get<CodeScreen>('/screen')).prompts], ['running', undefined])
  assert.equal((await r.tool('finish_run', { summary: 'Kész.', prompts: ['Nézd meg telefonon is'] })).isError ?? false, false)
  assert.deepEqual((await get<CodeScreen>('/screen')).prompts, ['Nézd meg telefonon is'])
  // The model: from the next conversation on, and only words the app knows.
  const was = (await r.state()).brain
  assert.deepEqual((await get<CodeScreen>('/screen')).brain!.next, was)
  assert.equal((await terminal(r, 'POST', '/brain', 'sonnet --dangerously')).code, 400)
  assert.deepEqual((await r.state()).brain, was)
  assert.match((await terminal(r, 'POST', '/brain', 'sonnet high')).text, /^A következő beszélgetéstől: Sonnet .*, magas gondolkodás\.\n$/)
  const after = await get<CodeScreen>('/screen')
  assert.deepEqual([(await r.state()).brain, after.brain], [{ model: 'sonnet', effort: 'high' }, { ...(after.brain!.now ? { now: was } : {}), next: { model: 'sonnet', effort: 'high' } }])
  await r.call('blue.stop')
  const [first] = await get<Past>('/past')
  assert.deepEqual([first!.id, first!.state], [own, 'finished'])
  const talk = await get<Talk>(`/past?run=${own}`)
  assert.equal(talk.length, first!.count)
  assert.ok(talk.some((m) => m.from === 'blue' && /Kész az első/.test(m.text) && !/abcdefgh12345678/.test(m.text)))
  assert.equal((await terminal(r, 'GET', '/past?run=nincs')).code, 404)
  // The next one reads orders: its words stay in the app, now and when it is over.
  await r.call('blue.start', 'Titkos cél', null)
  assert.equal((await r.tool('use_haszno', { name: 'haszno_list_orders', args: {} })).isError ?? false, false)
  await r.tool('tell_owner', { text: 'Kovács Panni rendelt.' })
  await r.tool('finish_run', { summary: 'Kovács Panni rendelt.', prompts: ['Írj Kovács Panninak'] })
  assert.deepEqual((await r.state()).run!.prompts, ['Írj Kovács Panninak'])
  assert.equal((await get<CodeScreen>('/screen')).prompts, undefined)
  await r.call('blue.stop')
  const all = await get<Past>('/past')
  assert.equal(all.length, 2)
  assert.doesNotMatch(JSON.stringify([all, await get<Talk>(`/past?run=${all[0]!.id}`)]), /Kovács|Titkos cél/)
  r.knobs.token = `${r.knobs.token}x`
  assert.deepEqual(await get<Past>('/past'), [])
  assert.equal((await terminal(r, 'GET', `/past?run=${own}`)).code, 404)
}))

test('the owner\'s own message lets BLUE write to agents again; another agent\'s message or a notice of the app does not', { skip }, (t) => rig(t, true, async (r) => {
  await until(t, () => existsSync(path.join(r.box, 'blue', 'control.sock')))
  const write = async (text: string): Promise<string | null> => { const said = await r.tool('message_machine', { ...ONE, text }); return said.isError ? said.content[0]!.text! : null }
  r.knobs.choice = CHOICE
  await r.tool('choose_machine', { ...ONE, key: '1', why: 'Kell.' })
  const [open] = await r.asks()
  for (let i = 0; i < MACHINE_MESSAGES_MAX; i++) assert.equal(await write(`Lépés ${i}`), null)
  assert.match((await write('Még egy'))!, /^Too many messages/)
  await r.call('blue.answer', open!.id, false)
  await until(t, () => r.told().includes('nem engedte'))
  assert.match((await write('Az app szólt'))!, /^Too many messages/)
  assert.equal((await terminal(r, 'POST', '/ask', 'Írj nekem vissza')).code, 200)
  assert.match((await write('Egy ügynök írt'))!, /^Too many messages/)
  assert.equal(r.did('send').length, MACHINE_MESSAGES_MAX)
  await r.call('blue.say', 'Folytasd, és szólj nekik')
  assert.equal(await write('A tulajdonos írt'), null)
  assert.equal(r.did('send').length, MACHINE_MESSAGES_MAX + 1)
}))
