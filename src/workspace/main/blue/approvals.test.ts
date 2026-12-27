// The log behind "Mire mondtál igent?": written before anything happens, bounded, without secrets, and out of BLUE's reach.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import { fits, type BlueApproval, type BlueApprovals, type Card } from '../../approvals'
import { bounded, createApprovals, kept, LOG_BYTES, LOG_DAYS, LOG_FREE_MAX, LOG_MAX, parseLog } from './approvals'
import { writeJson } from './memory'
import { agent, repoIn, rig, settle, skip, until, type Rig } from './rig.test'

const A = 'a'.repeat(32), B = 'b'.repeat(32)
const CARD: Card = { title: 'Kérés', why: 'Mert kell.', details: [{ label: 'Üzenet', value: 'szia' }], after: 'Ha igent mondasz, elküldi.' }
function setUp(t: TestContext) {
  const dir = mkdtempSync(path.join(tmpdir(), 'approvals-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const s = { account: A as string | null, at: Date.parse('2026-12-01T10:00:00Z'), broken: false, troubles: 0 }
  const make = () => createApprovals({ dir, account: () => s.account, now: () => s.at, log: () => undefined, trouble: () => { s.troubles++ }, write: (...a) => { if (s.broken) throw new Error('ENOSPC'); writeJson(...a) } })
  const file = (account = A): string => path.join(dir, `approvals-${account}.json`)
  return { dir, s, make, file, saved: (account = A) => (JSON.parse(readFileSync(file(account), 'utf8')) as { list: BlueApproval[] }).list }
}
const short = (l: readonly BlueApproval[]) => l.map((e) => [e.title, e.answer, e.from, e.outcome])

test('each step is on the disk before the next one, and a crash leaves its trace', (t) => {
  const { make, saved, file } = setUp(t)
  const log = make()
  log.asked('1', 'run', CARD)
  assert.deepEqual(short(saved()), [['Kérés', 'waiting', null, null]])
  log.answered('1', 'yes', 'phone')
  assert.deepEqual(short(saved()), [['Kérés', 'yes', 'phone', 'started']])
  log.asked('2', 'run', { ...CARD, title: 'Vár' })
  const free = log.free({ run: 'run', card: { ...CARD, title: 'Magától' }, from: 'switch' })
  assert.equal(typeof free, 'string')
  log.free({ ask: '3', run: 'run', card: { ...CARD, title: 'Sorban' }, from: 'rule' })
  log.outcome('3', 'later')
  // Windows has no such mode (it says 0o666 of any file); there the owner's own folder keeps others out.
  if (process.platform !== 'win32') assert.equal(statSync(file()).mode & 0o777, 0o600)
  // The app dies here. The next one says what is not known, and does not call it done.
  assert.deepEqual(short(make().view(A).list), [['Sorban', 'free', 'rule', 'dropped'], ['Magától', 'free', 'switch', 'unknown'], ['Vár', 'gone', null, null], ['Kérés', 'yes', 'phone', 'unknown']])
  // In the old one a second answer changes nothing.
  log.outcome('1', 'done')
  log.answered('1', 'no', 'computer')
  assert.deepEqual(short(log.view(A).list).at(-1), ['Kérés', 'yes', 'phone', 'done'])
})

test('a yes that failed and is asked again gets a second line; taking a run back marks its drafts only', (t) => {
  const log = setUp(t).make()
  log.asked('1', 'r1', CARD, true)
  log.answered('1', 'yes', 'computer')
  log.again('1')
  assert.deepEqual(short(log.view(A).list), [['Kérés', 'waiting', null, null], ['Kérés', 'yes', 'computer', 'failed']])
  log.answered('1', 'yes', 'computer')
  log.outcome('1', 'done')
  log.asked('2', 'r1', { ...CARD, title: 'Rendelés' })
  log.answered('2', 'yes', 'computer')
  log.outcome('2', 'done')
  const save = { run: 'r1', card: { ...CARD, title: 'Mentés' }, from: 'schedule', draft: true, counted: true } as const
  for (let i = 0; i < 3; i++) log.outcome(log.free(save)!, 'done')
  assert.equal(log.view(A).list[0]!.times, 3)
  log.undone(A, 'r1')
  assert.deepEqual(log.view(A).list.map((e) => e.outcome), ['undone', 'done', 'undone', 'failed'])
  // One of the alike that fails stands by itself.
  const other = { ...save, run: 'r2' }
  log.outcome(log.free(other)!, 'done')
  log.outcome(log.free(other)!, 'failed')
  assert.deepEqual(log.view(A).list.slice(0, 2).map((e) => [e.outcome, e.times]), [['failed', undefined], ['done', undefined]])
})

test('a write that fails: the owner\'s yes goes on and is told once, nothing goes free, and it is written as soon as it can be', (t) => {
  const { s, make, saved } = setUp(t)
  const log = make()
  s.broken = true
  log.asked('1', null, CARD)
  log.answered('1', 'yes', 'computer')
  assert.equal(log.free({ run: null, card: CARD, from: 'switch' }), null)
  assert.deepEqual([s.troubles, log.view(A).trouble, log.view(A).list.length], [1, true, 1])
  assert.throws(() => log.clear(A), /nem sikerült törölni/)
  s.broken = false
  assert.deepEqual([log.view(A).trouble, short(saved())], [false, [['Kérés', 'yes', 'computer', 'started']]])
})

test('bounded by age, number and size; what is still open stays', () => {
  const now = Date.parse('2026-12-20T10:00:00Z')
  const e = (n: number, more: Partial<BlueApproval> = {}): BlueApproval => ({ id: String(n), at: new Date(now - (10_000 - n) * 1000).toISOString(), run: null, ...CARD, answer: 'yes', answeredAt: null, from: 'computer', outcome: 'done', ...more })
  const old = new Date(now - (LOG_DAYS + 1) * 86_400_000).toISOString()
  assert.deepEqual(bounded([e(1, { at: old }), e(2, { at: old, answer: 'waiting', outcome: null }), e(3)], now).map((x) => x.id), ['2', '3'])
  const free = Array.from({ length: 1000 }, (_, i) => e(i + 1000, { answer: 'free' })), asked = Array.from({ length: 1000 }, (_, i) => e(i))
  const kept1 = bounded([...asked, ...free], now)
  assert.deepEqual([kept1.length, kept1.filter((x) => x.answer === 'free').length, kept1.at(-1)!.id], [LOG_MAX, LOG_FREE_MAX, '1999'])
  const big = Array.from({ length: 400 }, (_, i) => e(i, { why: 'x'.repeat(39_000) }))
  assert.ok(Buffer.byteLength(JSON.stringify(bounded(big, now))) < LOG_BYTES)
  assert.deepEqual([fits(e(1), 'yes'), fits(e(1, { answer: 'expired' }), 'none'), fits(e(1, { answer: 'free' }), 'yes'), fits(e(1, { answer: 'no' }), 'all')], [true, true, false, true])
})

test('keys and passwords are hidden, a very long card is cut and says so', () => {
  const secret = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789'
  const c = kept({ title: 'x', why: `Kulcs: ${secret}`, details: [{ label: 'password', value: 'macska123' }, { label: 'Parancs', value: `curl -H "Authorization: Bearer ${secret}"` }], after: '' })
  assert.doesNotMatch(JSON.stringify(c), /abcdefghijkl|macska123/)
  const long = kept({ ...CARD, details: [{ label: 'a', value: 'x'.repeat(100_000) }, { label: 'b', value: 'y' }] })
  assert.ok(JSON.stringify(long).length < 41_000)
  assert.match(JSON.stringify(long), /levágva.*nem fért a naplóba/)
})

test('accounts are apart, an answer goes to the account it was asked in, clearing leaves the other and what is open; a broken file is kept aside', (t) => {
  const { s, make, file, dir } = setUp(t)
  const log = make()
  log.asked('1', null, CARD)
  s.account = B
  log.asked('2', null, { ...CARD, title: 'Másik' })
  log.answered('1', 'yes', 'computer')
  log.outcome('1', 'done')
  log.asked('3', null, CARD)
  log.answered('3', 'no', 'computer')
  assert.deepEqual([short(log.view(A).list), log.view(B).list.length, log.view(null).list.length], [[['Kérés', 'yes', 'computer', 'done']], 2, 0])
  log.clear(B)
  assert.deepEqual([short(log.view(B).list), log.view(A).list.length], [[['Másik', 'waiting', null, null]], 1])
  writeFileSync(file(), '{"version":1,"li')
  assert.deepEqual(make().view(A).list, [])
  assert.ok(existsSync(`${file()}.old`))
  assert.equal(parseLog({ version: 1, list: [{ id: 'x', at: 'rossz' }, null, { id: 'y', at: '2026-12-01T10:00:00Z', answer: 'talán' }] })!.length, 0)
  assert.ok(readdirSync(dir).every((n) => n.startsWith('approvals-')))
})

// ── In the app ──────────────────────────────────────────────────────────────

const view = async (r: Rig): Promise<BlueApproval[]> => (await r.call<BlueApprovals>('blue.approvals')).list
const file = (r: Rig): string => path.join(r.box, 'blue', readdirSync(path.join(r.box, 'blue')).find((n) => /^approvals-.*\.json$/.test(n))!)
const onDisk = (r: Rig): BlueApproval[] => (JSON.parse(readFileSync(file(r), 'utf8')) as { list: BlueApproval[] }).list.reverse()
const ONE = { id: agent(1).id }

test('in the app: the yes is on the disk before the program starts, a no starts nothing, and both can be jumped to', { skip }, (t) => rig(t, false, async (r) => {
  const start = { kind: 'claude', folder: repoIn(r), name: 'Javító', task: 'Javítsd ki' }
  let release!: () => void
  r.knobs.hold = new Promise((done) => { release = done })
  await r.tool('start_machine', start)
  assert.deepEqual(short(onDisk(r)), [['Új ügynök indítása: Javító', 'waiting', null, null]])
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, () => r.did('open').length === 1)
  // It is on its way: what a crash would leave behind.
  assert.deepEqual(short(onDisk(r)), [['Új ügynök indítása: Javító', 'yes', 'computer', 'started']])
  release()
  await until(t, () => onDisk(r)[0]!.outcome === 'done')
  assert.match(onDisk(r)[0]!.after, /új ügynököt indít/)
  assert.ok(onDisk(r)[0]!.details.some((d) => d.value === 'Javítsd ki'))
  await r.tool('interrupt_machine', ONE)
  await r.call('blue.answer', (await r.asks())[0]!.id, false)
  assert.deepEqual([short(await view(r))[0], r.did('interrupt').length], [['Agent 1 leállítása', 'no', 'computer', null].map((x, i) => i ? x : onDisk(r)[0]!.title), 0])
  assert.equal((await view(r))[0]!.run, (await r.state()).run!.id)
}))

test('in the app: what a switch lets go is written first, and where that fails it is asked', { skip }, (t) => rig(t, true, async (r) => {
  await r.tool('interrupt_machine', ONE)
  const [e] = await view(r)
  assert.deepEqual([e!.answer, e!.from, e!.outcome, e!.after, r.did('interrupt').length], ['free', 'switch', 'done', '', 1])
  // A folder in the way of the file: nothing can be written there any more, whoever runs the test.
  const at = file(r)
  rmSync(at)
  mkdirSync(at)
  writeFileSync(path.join(at, 'x'), '')
  await r.tool('interrupt_machine', ONE)
  assert.deepEqual([r.did('interrupt').length, (await r.asks()).length], [1, 1])
  assert.ok(r.notices.includes('BLUE naplója nem írható'))
  assert.equal((await r.call<BlueApprovals>('blue.approvals')).trouble, true)
  // The owner's own yes still counts.
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, () => r.did('interrupt').length === 2)
}))

test('in the app: a yes from the phone, a failure, and an ask taken back', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.machinePhone', true)
  await r.call('blue.phone', true)
  await until(t, async () => (await r.state()).run!.phone === true)
  await r.tool('interrupt_machine', ONE)
  await until(t, () => r.phone.state?.asks.length === 1)
  r.knobs.inbox.push({ id: '00000000-0000-4000-8000-000000000021', kind: 'answer', text: 'yes', shop: null, ask: r.phone.state!.asks[0]!.id })
  await until(t, async () => (await view(r))[0]!.outcome === 'done')
  assert.equal((await view(r))[0]!.from, 'phone')
  // (The diagnostics have outcomes of their own, without words.)
  assert.deepEqual(/.{0,40}(?:"approvals":[^0-9]|answeredAt|"outcome").{0,60}/.exec(JSON.stringify(r.phone.state))?.[0], undefined)
  assert.doesNotMatch(JSON.stringify(r.reports), /approvals|answeredAt|Agent 1/)
  await r.call('blue.phone', false)
  r.knobs.agents = r.knobs.agents.slice(0, 1)
  await r.tool('interrupt_machine', ONE)
  r.knobs.agents = []
  await r.call('blue.answer', (await r.asks())[0]!.id, true).catch(() => undefined)
  await until(t, async () => (await view(r))[0]!.outcome === 'failed')
  r.knobs.agents = [agent(1)]
  await r.tool('interrupt_machine', ONE)
  await r.call('blue.machine', false, false)
  await settle()
  assert.deepEqual((await view(r)).map((e) => [e.answer, e.outcome]), [['gone', null], ['yes', 'failed'], ['yes', 'done']])
}))

test('in the app: a change in Haszno is logged with its words, and none of BLUE\'s tools reads or clears the log', { skip }, (t) => rig(t, true, async (r) => {
  r.knobs.tools = [{ name: 'haszno_order_update', description: 'x', inputSchema: { type: 'object' }, annotations: { readOnlyHint: false } }]
  await r.tool('use_haszno', { name: 'haszno_order_update', args: { id: 5, note: 'csomagolva', apiKey: 'titok-ertek-1234567890' }, why: 'Kérted.' })
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  await until(t, async () => (await view(r))[0]?.outcome === 'done')
  const text = JSON.stringify(onDisk(r))
  assert.match(text, /csomagolva/)
  assert.doesNotMatch(text, /titok-ertek/)
  for (const name of ['blue.approvals', 'approvals', 'approvals_clear', 'level', 'spent']) assert.equal((await r.tool(name, {})).isError, true)
  await r.call('blue.approvalsClear')
  assert.deepEqual([await view(r), onDisk(r)], [[], []])
}))
