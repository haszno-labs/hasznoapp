// A yes on the phone to a start, a plan or a command: what its card is told when that fails at once, and what the chat says later.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { BlueApprovals } from '../../approvals'
import type { BlueMessage } from '../../types'
import { mockClock, rig, settle, skip, tick, until, type Rig } from './rig.test'
import { because, reasonOf, type Why } from './sent'

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const START = { kind: 'claude', folder: '/tmp/TITOK-mappa', name: 'Javító', task: 'Javítsd ki' }
const step = (name: string): object => ({ program: 'claude', folder: `/tmp/${name}`, name, task: `${name} dolga` })
const failed = (why?: Why): Error => { const err = new Error('TITOK-hiba: /home/x/TITOK-mappa'); return why ? because(why, err) : err }
const yes = (r: Rig, n: number, ask: string): void => void r.knobs.inbox.push({ id: uuid(n), kind: 'answer', text: 'yes', shop: null, ask })
const ack = (r: Rig, n: number): { ok: boolean; error?: string } | undefined => r.phone.acks.find((a) => a.id === uuid(n))
/** The app's own sentences about it, in the chat and as the phone reads them. */
const inChat = async (r: Rig): Promise<BlueMessage[]> => ((await r.state()).run?.messages ?? []).filter((m) => m.from === 'app' && /Nem sikerült|Nem biztos|nem indult el/.test(m.text))
const onPhone = (r: Rig): string[] => r.phone.state!.messages.filter((m) => m.from === 'Haszno app' && /Nem sikerült|Nem biztos|nem indult el/.test(m.text)).map((m) => m.text)
const outcome = async (r: Rig): Promise<string | null> => (await r.call<BlueApprovals>('blue.approvals')).list[0]!.outcome
/** With a mocked clock every look moves it on. */
async function link(t: TestContext, r: Rig, ms = 0): Promise<void> {
  await r.call('blue.machinePhone', true)
  await r.call('blue.phone', true)
  await until(t, async () => (await r.state()).run?.phone === true && !(await r.state()).starting, ms)
}
async function asked(t: TestContext, r: Rig, name: string, args: Record<string, unknown>, ms = 0): Promise<string> {
  const said = await r.tool(name, args)
  assert.equal(said.isError, undefined, said.content[0]?.text)
  const [ask] = await r.asks()
  await until(t, () => r.phone.state?.asks.some((a) => a.id === ask!.id) === true, ms)
  return ask!.id
}

for (const why of ['folder', 'tmux', 'program', 'asks', 'many', 'room', null] as const) {
  test(`a start that fails at once is a failed answer on its card (${why ?? 'not known'})`, { skip }, (t) => rig(t, false, async (r) => {
    await link(t, r)
    const id = await asked(t, r, 'start_machine', START)
    r.knobs.unopened = failed(why ?? undefined)
    yes(r, 11, id)
    await until(t, () => !!ack(r, 11))
    const { ok, error } = ack(r, 11)!
    assert.equal(ok, false)
    assert.doesNotMatch(error!, /TITOK|\/home/)
    if (why) assert.equal(error, reasonOf(failed(why), 'act'))
    else assert.match(error!, /^Nem sikerült: .*Nézd meg a gépnél\.$/)
    // The computer shows the same reason; the chat does not say it a second time.
    await until(t, () => r.notices.includes('BLUE: az ügynök nem indult el'))
    const notice = r.noticed[r.notices.indexOf('BLUE: az ügynök nem indult el')]!
    assert.equal(notice, `Új ügynök indítása: Javító${why ? `. ${error}` : ''}`)
    assert.deepEqual([await outcome(r), (await inChat(r)).length, (await r.asks()).length, r.did('open').length], ['failed', 0, 0, 1])
  }))
}

test('no memory for one more agent is said on the card too', { skip }, (t) => rig(t, false, async (r) => {
  await link(t, r)
  const id = await asked(t, r, 'start_machine', START)
  r.knobs.free = 1
  yes(r, 11, id)
  await until(t, () => !!ack(r, 11))
  assert.deepEqual([ack(r, 11)!.ok, ack(r, 11)!.error, r.did('open').length], [false, reasonOf(failed('room'), 'act'), 0])
}))

test('a slow start is acked in a few seconds; its failure is told once in the chat, and the same yes never opens twice', { skip }, (t) => rig(t, false, async (r) => {
  mockClock(t)
  await link(t, r, 250)
  const id = await asked(t, r, 'start_machine', START, 250)
  let fail!: (err: Error) => void
  r.knobs.hold = new Promise((_done, no) => { fail = no })
  yes(r, 11, id)
  await until(t, () => r.did('open').length === 1, 50)
  assert.equal(ack(r, 11), undefined)
  let waited = 0
  while (!ack(r, 11) && waited < 20_000) { await tick(t, 250); waited += 250 }
  // Two seconds between two syncs come on top of it.
  assert.ok(waited <= 8000, `${waited} ms`)
  assert.equal(ack(r, 11)!.ok, true)
  assert.equal(await outcome(r), 'started')
  // The ack got lost: Haszno gives the same command again.
  yes(r, 11, id)
  const acks = r.phone.acks.length
  await until(t, () => r.phone.acks.length > acks, 250)
  fail(failed('program'))
  await until(t, async () => (await inChat(r)).length > 0, 50)
  await until(t, () => onPhone(r).length > 0, 250)
  for (let i = 0; i < 20; i++) await tick(t, 1000)
  const [told, ...more] = await inChat(r)
  assert.deepEqual([more.length, onPhone(r), await outcome(r), r.did('open').length], [0, [told!.text], 'failed', 1])
  assert.ok(told!.text.startsWith('Nem sikerült: ') && told!.text.endsWith(reasonOf(failed('program'), 'act')!))
  assert.doesNotMatch(told!.text, /TITOK/)
  // Another yes to the ask that is gone starts nothing either.
  yes(r, 12, id)
  await until(t, () => !!ack(r, 12), 250)
  assert.deepEqual([ack(r, 12)!.ok, r.did('open').length], [false, 1])
}))

test('a stop from the phone does not wait for the start before it, and a stopped start is no failure', { skip }, (t) => rig(t, false, async (r) => {
  mockClock(t)
  await link(t, r, 250)
  const id = await asked(t, r, 'start_machine', START, 250)
  let release!: () => void
  r.knobs.hold = new Promise((done) => { release = done })
  yes(r, 11, id)
  await until(t, () => r.did('open').length === 1, 50)
  r.knobs.inbox.push({ id: uuid(12), kind: 'stop', text: '', shop: null })
  // Less than the start's own time after the sync that brings it.
  let waited = 0
  while ((await r.state()).run?.state === 'running' && waited < 20_000) { await tick(t, 100); waited += 100 }
  assert.ok(waited <= 2500, `${waited} ms`)
  release()
  await until(t, () => r.did('stopped').length === 1, 50)
  await settle()
  assert.deepEqual([(await inChat(r)).length, onPhone(r).length, await outcome(r)], [0, 0, 'failed'])
}))

test('a plan of which no step could start is a failed answer; one missing step is told in the chat by its number', { skip }, (t) => rig(t, false, async (r) => {
  await link(t, r)
  const plan = { title: 'Nagy cél', steps: [step('Egyes'), step('TITOK-lepes')] }
  r.knobs.unopened = failed('many')
  yes(r, 11, await asked(t, r, 'propose_plan', plan))
  await until(t, () => !!ack(r, 11))
  assert.deepEqual([ack(r, 11)!.ok, ack(r, 11)!.error, await outcome(r), (await inChat(r)).length], [false, reasonOf(failed('many'), 'act'), 'failed', 0])
  Object.assign(r.knobs, { unopened: undefined, broken: 'TITOK-lepes' })
  yes(r, 12, await asked(t, r, 'propose_plan', plan))
  await until(t, () => !!ack(r, 12))
  assert.equal(ack(r, 12)!.ok, true)
  await until(t, () => onPhone(r).length > 0)
  assert.deepEqual([(await inChat(r)).map((m) => m.text), await outcome(r)], [['A terv 2. lépése nem indult el. Nézd meg a gépnél.'], 'done'])
}))

test('a command that cannot run is a failed answer, and so is one that is no longer allowed when the yes comes', { skip }, (t) => rig(t, false, async (r) => {
  const run = { command: 'git status', folder: '~', why: 'Kell.' }
  await r.call('blue.machineTerminal', true)
  await link(t, r)
  r.knobs.unopened = failed('many')
  yes(r, 11, await asked(t, r, 'run_command', run))
  await until(t, () => !!ack(r, 11))
  assert.deepEqual([ack(r, 11)!.ok, ack(r, 11)!.error, await outcome(r)], [false, reasonOf(failed('many'), 'act'), 'failed'])
  r.knobs.unopened = undefined
  const id = await asked(t, r, 'run_command', run)
  await r.call('blue.machineTerminal', false)
  yes(r, 12, id)
  await until(t, () => !!ack(r, 12))
  assert.deepEqual([ack(r, 12)!.ok, ack(r, 12)!.error, r.did('command').length], [false, 'Ez a kérés már nem érvényes.', 0])
}))
