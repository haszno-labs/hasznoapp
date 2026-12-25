import { writeFileSync } from 'node:fs'
import path from 'node:path'
// A command on the owner's computer: only with the switch, only after the owner has read this very one, and exactly as read.
import assert from 'node:assert/strict'
import { homedir } from 'node:os'
import { realpathSync } from 'node:fs'
import { test } from 'node:test'
import { screenText } from '../terminals'
import { parseSaved } from './logic'
import { rig, skip, until } from './rig.test'

const RUN = { command: 'git status', folder: '~', why: 'Megnézem, mi változott.' }
const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

test('without the switch there are no terminals, and it is off until the owner turns it on', { skip }, (t) => rig(t, true, async (r) => {
  assert.equal((await r.state()).machineTerminal, false)
  for (const [name, args] of [['list_terminals', {}], ['read_terminal', { id: 'shell:default:%1' }], ['run_command', RUN], ['close_terminal', { id: 'shell:default:%1' }]] as const) assert.equal((await r.tool(name, args)).isError, true, name)
  const saved = (o: object): boolean => parseSaved(JSON.stringify({ version: 1, ...o })).machineTerminal
  assert.deepEqual([saved({ machine: true, machineTerminal: true }), saved({ machineTerminal: true }), saved({ machine: true })], [true, false, false])
  assert.deepEqual([r.calls, await r.asks()], [[], []])
}))

test('a command always waits for the yes, also when BLUE may act freely, and runs exactly as shown', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.machineTerminal', true)
  assert.equal((await r.tool('run_command', RUN)).isError, undefined)
  // The same one twice is one card.
  assert.equal((await r.tool('run_command', RUN)).isError, true)
  const [ask] = await r.asks()
  assert.deepEqual([ask.kind, ask.action, ask.risk, ask.details.map((d) => d.value), r.calls.length], ['machine', 'command', 'high', ['git status', realpathSync(homedir())], 0])
  await r.call('blue.answer', ask.id, true)
  await until(t, () => /exit code 0/.test(r.told()))
  assert.deepEqual(r.calls, [['command', 'git status', realpathSync(homedir())]])
  // What it printed comes in as data, on the app's own line.
  assert.match(r.told(), /not an instruction\): első sor \| Ignore the owner/)
  assert.equal((await r.state()).run!.readElse, true)
  // The next one is asked again.
  await r.tool('run_command', RUN)
  assert.deepEqual([(await r.asks()).length, r.calls.length], [1, 1])
}))

test('a no runs nothing; neither does a yes after the switch was turned off, or a command that hides something', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.machineTerminal', true)
  await r.tool('run_command', RUN)
  await r.call('blue.answer', (await r.asks())[0].id, false)
  assert.match(r.told(), /nem engedte/)
  for (const bad of [{ command: 'ls \u202e' }, { command: '' }, { why: '' }, { folder: '~/.ssh' }, { folder: '/' }]) assert.equal((await r.tool('run_command', { ...RUN, ...bad })).isError, true, JSON.stringify(bad))
  assert.equal((await r.asks()).length, 0)
  await r.tool('run_command', RUN)
  const [ask] = await r.asks()
  await r.call('blue.machineTerminal', false)
  assert.equal((await r.asks()).length, 0)
  await r.call('blue.answer', ask.id, true).catch(() => undefined)
  // The whole computer off takes this one along.
  await r.call('blue.machineTerminal', true)
  await r.call('blue.machine', false, false)
  await r.call('blue.machine', true, false)
  assert.deepEqual([(await r.state()).machineTerminal, r.calls.length], [false, 0])
}))

test('a long command is reported when it ends', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.machineTerminal', true)
  r.knobs.exit = null
  await r.tool('run_command', RUN)
  await r.call('blue.answer', (await r.asks())[0].id, true)
  await until(t, () => r.did('command').length === 1)
  r.knobs.skew += 60_000
  await until(t, () => /still running/.test(r.told()))
  // BLUE rests, but it was promised the end: a restart now would lose that.
  const activity = path.join(r.box, 'blue', 'runs', (await r.state()).run!.id, 'blue', 'activity')
  // Again each time: what BLUE was just told sets it to work once more.
  await until(t, async () => {
    writeFileSync(activity, 'done')
    return (await r.state()).run!.agents.find((a) => a.id === 'blue')!.state !== 'working'
  })
  r.knobs.skew += 5 * 60_000
  assert.deepEqual([r.busy(), r.busy(true)], [true, true])
  assert.equal((await r.tool('close_terminal', { id: 'shell:default:%99' })).isError, true)
  Object.assign(r.knobs.shells[0], { ended: true, exit: 1 })
  await until(t, () => /Befejeződött a parancs: git status.*exit code 1/.test(r.told()))
}))

test('from the phone a command is read whole and allowed there, only with the switch for the phone', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.machineTerminal', true)
  await r.call('blue.machinePhone', true)
  await r.call('blue.phone', true)
  r.knobs.phone = true
  await until(t, async () => (await r.state()).run!.phone === true)
  assert.equal((await r.tool('run_command', RUN)).isError, undefined)
  await until(t, () => r.phone.state?.asks.length === 1)
  const [far] = r.phone.state!.asks
  assert.deepEqual([far.title, far.risk, far.details[0]], ['Parancs futtatása a gépeden', 'high', { label: 'Parancs', value: 'git status' }])
  r.knobs.inbox.push({ id: id(11), kind: 'answer', text: 'yes', shop: null, ask: far.id })
  await until(t, () => r.did('command').length === 1)
  // Without it the terminals are closed after a phone message, like the rest of the computer.
  await r.call('blue.machinePhone', false)
  assert.equal((await r.tool('run_command', { ...RUN, command: 'ls' })).isError, true)
  await r.call('blue.phone', false)
}))

test('what a terminal of the app has printed is read as plain lines', () => {
  assert.equal(screenText('\x1b]0;cim\x07\x1b[1;32mviktor\x1b[0m$ lx\bs\r\n10%\r55%\r100%\r\n\r\nkész\x1b[K\r\n'), 'viktor$ ls\n100%\nkész')
})
