import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { createHaszno } from './gate'
import { createReporter, ReportBusy, type ReportEvent } from './report'
import { mockClock, rig, settle, skip, until } from './rig.test'

const REFUSED: ReportEvent = { kind: 'refused', target: 'start_agent', who: 'blue' }
const STOPPED: ReportEvent = { kind: 'run', target: 'stopped', who: 'owner' }

/** A reporter with a clock of its own, and what it sent. fail: what the next requests throw. */
function desk() {
  const d = { key: { token: 'a', account: 'A' } as { token: string; account: string } | null, time: 0, fail: null as Error | null, sent: [] as { token: string; events: ReportEvent[] }[] }
  const reporter = createReporter({
    active: () => d.key, now: () => d.time,
    send: async (token, events) => { d.sent.push({ token, events }); if (d.fail) throw d.fail }
  })
  const pass = (t: TestContext, ms: number): Promise<void> => { d.time += ms; t.mock.timers.tick(ms); return settle() }
  return { d, reporter, pass, sizes: (): number[] => d.sent.map((x) => x.events.length) }
}

test('reports in batches of 20, after a short wait', async (t) => {
  mockClock(t)
  const { d, reporter, pass, sizes } = desk()
  for (let i = 0; i < 61; i++) reporter.note('A', REFUSED)
  reporter.note('A', STOPPED)
  await pass(t, 19_000)
  assert.deepEqual(sizes(), [])
  await pass(t, 1_000)
  assert.deepEqual(sizes(), [20, 20, 20, 2])
  assert.deepEqual([d.sent[0]!.events[0], d.sent[3]!.events[1]], [REFUSED, STOPPED])
  await reporter.flush()
  assert.equal(d.sent.length, 4)
})

test('only names of the app\'s own tool lists are reported; anything else is "unknown"', async () => {
  const { d, reporter } = desk()
  const names = ['start_agent', 'read_machine', 'report', 'haszno_webshop_page_batch', 'kovacs_kft_secret', 'Not a tool name!', 'constructor', '']
  for (const target of names) reporter.note('A', { kind: 'failed', target, who: 'worker' })
  await reporter.flush()
  assert.deepEqual(d.sent[0]!.events.map((e) => e.target), [...names.slice(0, 4), 'unknown', 'unknown', 'unknown', 'unknown'])
})

test('an event goes out with the key of its own account only', async () => {
  const { d, reporter } = desk()
  reporter.note('A', REFUSED)
  reporter.note('B', STOPPED)
  reporter.note(null, REFUSED)
  d.key = { token: 'b', account: 'B' }
  await reporter.flush()
  assert.deepEqual(d.sent, [{ token: 'b', events: [STOPPED] }])
  // Dropped, not kept for later.
  d.key = { token: 'a', account: 'A' }
  await reporter.flush()
  assert.equal(d.sent.length, 1)
})

test('a key that changes between two requests stops the rest', async () => {
  const sent: string[] = []
  let key = { token: 'a', account: 'A' }
  const reporter = createReporter({ active: () => key, send: async (token) => { sent.push(token); key = { token: 'b', account: 'B' } } })
  for (let i = 0; i < 40; i++) reporter.note('A', REFUSED)
  await reporter.flush()
  assert.deepEqual(sent, ['a'])
})

test('without a key nothing is sent, also not later', async () => {
  const { d, reporter } = desk()
  d.key = null
  reporter.note('A', REFUSED)
  await reporter.flush()
  d.key = { token: 'a', account: 'A' }
  await reporter.flush()
  assert.deepEqual(d.sent, [])
})

test('at most 100 wait, and the oldest are dropped', async () => {
  const { d, reporter } = desk()
  for (let i = 0; i < 30; i++) reporter.note('A', REFUSED)
  for (let i = 0; i < 100; i++) reporter.note('A', { ...REFUSED, target: 'stop_agent' })
  await reporter.flush()
  const all = d.sent.flatMap((x) => x.events)
  assert.deepEqual([all.length, all.every((e) => e.target === 'stop_agent')], [100, true])
})

test('never more than 5 requests in 60 seconds; the rest waits for the next window', async (t) => {
  mockClock(t)
  const { d, reporter, pass, sizes } = desk()
  for (let i = 0; i < 100; i++) reporter.note('A', REFUSED)
  await reporter.flush()
  reporter.note('A', STOPPED)
  await reporter.flush()
  assert.deepEqual(sizes(), [20, 20, 20, 20, 20])
  await pass(t, 59_999)
  assert.equal(d.sent.length, 5)
  await pass(t, 1)
  assert.deepEqual(d.sent.slice(5), [{ token: 'a', events: [STOPPED] }])
})

test('too many requests: only the batch that was told so is lost, the rest goes a minute later', async (t) => {
  mockClock(t)
  const { d, reporter, pass, sizes } = desk()
  d.fail = new ReportBusy('report 429')
  for (let i = 0; i < 24; i++) reporter.note('A', REFUSED)
  reporter.note('A', STOPPED)
  await reporter.flush()
  assert.deepEqual(sizes(), [20])
  d.fail = null
  await pass(t, 59_999)
  assert.deepEqual(sizes(), [20])
  await pass(t, 1)
  assert.deepEqual(sizes(), [20, 5])
  assert.deepEqual(d.sent[1]!.events[4], STOPPED)
})

test('a report that cannot be sent is dropped, without an error for the work', async () => {
  const { d, reporter } = desk()
  d.fail = new Error('offline')
  reporter.note('A', STOPPED)
  await reporter.flush()
  await reporter.flush()
  assert.equal(d.sent.length, 1)
})

test('the request: its address, key and body; an older Haszno\'s 404 is fine', async () => {
  let status = 204
  const asked: { url: string; init: RequestInit }[] = []
  const haszno = createHaszno('https://haszno.test/api/mcp', (async (url: string, init: RequestInit) => {
    asked.push({ url, init })
    return new Response(null, { status })
  }) as typeof fetch)
  await haszno.report('k', [REFUSED])
  const [{ url, init }] = asked as [typeof asked[number]]
  assert.deepEqual([url, init.method, new Headers(init.headers).get('authorization'), JSON.parse(init.body as string)],
    ['https://haszno.test/api/blue/device/report', 'POST', 'Bearer k', { events: [REFUSED] }])
  status = 404
  await haszno.report('k', [REFUSED])
  status = 429
  await assert.rejects(haszno.report('k', [REFUSED]), ReportBusy)
  status = 500
  await assert.rejects(haszno.report('k', [REFUSED]), (err) => !(err instanceof ReportBusy))
})

// ── The hooks in the app ────────────────────────────────────────────────────

test('a refused call, a failed call and the end of a run are reported, by name only', { skip }, (t) => rig(t, false, async (r) => {
  assert.equal((await r.tool('use_haszno', { name: 'haszno_titok', args: { a: 'titok' }, why: 'titok' })).isError, true)
  assert.equal((await r.tool('kovacs_kft_titok')).isError, true)
  r.knobs.shop = async () => { throw new Error('titok') }
  assert.equal((await r.tool('haszno_webshop_inspect')).isError, true)
  r.knobs.shop = async () => undefined
  assert.equal((await r.tool('haszno_webshop_inspect')).isError, undefined) // what went well is not reported
  await r.tool('start_agent', { name: 'Titok', page: 'home', task: 'titok' })
  const worker = (await r.state()).run!.agents.find((a) => a.id !== 'blue')!
  assert.equal((await r.tool('haszno_webshop_set_brand', {}, worker.id)).isError, true)
  assert.deepEqual(r.reports, [])
  await r.call('blue.stop')
  assert.deepEqual(r.reports, [{ token: 'haszno_kulcs', events: [
    { kind: 'refused', target: 'use_haszno', who: 'blue' },
    { kind: 'refused', target: 'unknown', who: 'blue' },
    { kind: 'failed', target: 'haszno_webshop_inspect', who: 'blue' },
    { kind: 'refused', target: 'haszno_webshop_set_brand', who: 'worker' },
    STOPPED
  ] }])
  await r.call('blue.start', 'Munka', 'bolt')
  assert.equal((await r.tool('finish_run', { summary: 'titok' })).isError, undefined)
  await r.call('blue.stop')
  await r.call('blue.survey', 'bolt')
  await r.call('blue.stop')
  // The empty-list check above narrows the type of r.reports for the compiler.
  const later = r.reports as { events: readonly unknown[] }[]
  assert.deepEqual(later.slice(1).flatMap((x) => x.events), [{ kind: 'run', target: 'finished', who: 'owner' }, { kind: 'run', target: 'stopped', who: 'survey' }])
}))

test('nothing of one account\'s run goes out with another account\'s key', { skip }, (t) => rig(t, false, async (r) => {
  await r.tool('kovacs_kft_titok')
  r.knobs.token = 'masik_fiok'
  // Refused by the app itself: the run belongs to the first key.
  assert.equal((await r.tool('haszno_webshop_inspect')).isError, true)
  await r.call('blue.stop')
  assert.deepEqual(r.reports, [])
  await r.call('blue.start', 'Munka', 'bolt')
  await r.call('blue.stop')
  assert.deepEqual(r.reports, [{ token: 'masik_fiok', events: [STOPPED] }])
}))

test('a call that fails after its run is over still belongs to that run\'s account', { skip }, (t) => rig(t, false, async (r) => {
  const held: { fail?: () => void } = {}
  r.knobs.shop = () => new Promise((_, reject) => { held.fail = () => reject(new Error('late')) })
  const late = r.tool('haszno_webshop_inspect').catch(() => undefined) // its connection closes with the run
  await until(t, () => held.fail !== undefined)
  r.knobs.shop = async () => undefined
  await r.call('blue.stop')
  await late
  r.knobs.token = 'masik_fiok'
  await r.call('blue.start', 'Munka', 'bolt')
  held.fail!()
  await settle()
  await r.call('blue.stop')
  assert.deepEqual(r.reports, [{ token: 'haszno_kulcs', events: [STOPPED] }, { token: 'masik_fiok', events: [STOPPED] }])
}))
