// What a run used: each answer once, whatever is not known said to be not known, and none of it on its way to the phone.
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import { creditWords, parseSpent, spentLine, spentRows, sumRows, tokens, type BlueSpent, type RunSpent } from '../../spent'
import type { BlueRun } from '../../types'
import { ok } from './gate'
import { rig, skip, until, type Rig } from './rig.test'
import { chargedBy, countLine, createLedger, createMeter, createSpending, thoughtOf } from './spent'

function folder(t: TestContext): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'spent-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
const line = (id: string, input: number, output: number, read = 0, write = 0): string =>
  `${JSON.stringify({ type: 'assistant', message: { id, content: [{ type: 'text', text: 'TITKOS' }], usage: { input_tokens: input, output_tokens: output, cache_read_input_tokens: read, cache_creation_input_tokens: write } } })}\n`
function agentIn(dir: string, log: string, ms?: number): string {
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'status.json'), JSON.stringify({ transcript_path: log, ...(ms === undefined ? {} : { cost: { total_api_duration_ms: ms, total_cost_usd: 12.5 } }) }))
  return dir
}

test('an answer counts once by its id, however many lines it has, and other lines do not', () => {
  const seen = new Map<string, { input: number; output: number; cacheRead: number; cacheWrite: number }>()
  for (const l of [line('a', 3, 1, 100, 20), line('a', 3, 40, 100, 20), line('b', 5, 6), '{"type":"user","message":{"id":"c","usage":{"input_tokens":9}}}', '{"usage" broken', JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 9 } } })]) countLine(l, seen)
  assert.deepEqual([...seen], [['a', { input: 3, output: 40, cacheRead: 100, cacheWrite: 20 }], ['b', { input: 5, output: 6, cacheRead: 0, cacheWrite: 0 }]])
})

test('the meter adds up the team, reads a log on from where it was, and keeps the logs of an agent that was started again', async (t) => {
  const dir = folder(t), one = path.join(dir, 'one.jsonl'), two = path.join(dir, 'two.jsonl'), three = path.join(dir, 'three.jsonl')
  writeFileSync(one, line('a', 10, 1) + line('b', 10, 1).slice(0, 30))
  writeFileSync(two, line('c', 100, 5, 1000, 50))
  const blue = agentIn(path.join(dir, 'blue'), one, 1500), worker = agentIn(path.join(dir, 'worker'), two)
  const meter = createMeter()
  // Half a line is not counted until its rest is there.
  assert.deepEqual(await meter.read([blue, worker]), { claude: { input: 110, output: 6, cacheRead: 1000, cacheWrite: 50, ms: 1500, agents: 2 }, missing: 0 })
  appendFileSync(one, line('b', 10, 1).slice(30))
  assert.equal((await meter.read([blue, worker])).claude!.input, 120)
  // Started again under a new log: both count. A second agent with the same log does not add it again.
  writeFileSync(three, line('d', 1000, 1))
  agentIn(blue, three, 500)
  const again = agentIn(path.join(dir, 'twin'), three, 500)
  const all = await meter.read([blue, worker, again])
  assert.deepEqual(all, { claude: { input: 1120, output: 8, cacheRead: 1000, cacheWrite: 50, ms: 2000, agents: 3 }, missing: 0 })
  // The app starts again: the same sum from the files alone.
  assert.deepEqual(await createMeter().read([blue, worker, again]), all)
  assert.doesNotMatch(readFileSync(path.join(blue, 'logs.json'), 'utf8'), /TITKOS|12\.5/)
})

test('what cannot be read is missing, never 0', async (t) => {
  const dir = folder(t), log = path.join(dir, 'a.jsonl')
  mkdirSync(path.join(dir, 'silent'))
  const gone = agentIn(path.join(dir, 'gone'), path.join(dir, 'nincs.jsonl'), 10)
  assert.deepEqual(await createMeter().read([path.join(dir, 'silent'), gone]), { claude: null, missing: 2 })
  writeFileSync(log, line('a', 5, 5))
  const { claude, missing } = await createMeter().read([agentIn(path.join(dir, 'x'), log), gone])
  assert.deepEqual([claude!.ms, missing], [null, 1])
  // Only a conversation of Claude's own is opened.
  assert.deepEqual(await createMeter().read([agentIn(path.join(dir, 'y'), '/etc/hostname')]), { claude: null, missing: 1 })
})

test('the words: at least, not known, and no money anywhere', () => {
  const use = { input: 1200, output: 940, cacheRead: 1_300_000, cacheWrite: 800, ms: 125_000, agents: 3 }
  const s: RunSpent = { claude: use, missing: 1, credits: 12, unsaid: 2 }
  assert.deepEqual([940, 1200, 12_400, 999_700, 1_300_000].map(tokens), ['940', '1,2 ezer', '12 ezer', '1 millió', '1,3 millió'])
  assert.equal(spentLine(s), 'legalább 1,3 millió token · 2 perc · Haszno-kredit: legalább 12, 2 lekérdezésnél nem ismert')
  assert.equal(spentLine({ claude: { ...use, ms: null }, missing: 0, credits: 0, unsaid: 0 }), '1,3 millió token')
  assert.equal(spentLine(undefined), 'Claude-használat: nem ismert')
  assert.deepEqual(spentRows(undefined).map((r) => r.value), ['nem ismert', 'nem ismert'])
  assert.equal(creditWords({ credits: 0, unsaid: 0 }), 'nem volt fizetős lekérdezés')
  assert.equal(creditWords({ credits: 0, unsaid: 1 }), '1 lekérdezésnél nem ismert')
  assert.deepEqual(sumRows({ runs: 0, unknown: 0, claude: null, missing: 0, credits: 0, unsaid: 0 }), [{ label: 'Beszélgetés', value: '0' }])
  const some = sumRows({ runs: 3, unknown: 1, claude: use, missing: 1, credits: 0, unsaid: 0 })
  assert.equal(some[0]!.value, '3 (ebből 1 használata nem ismert)')
  assert.doesNotMatch(JSON.stringify([spentRows(s), spentRows(undefined), some]), /\$|USD|dollár|Ft/)
})

test('a saved run keeps its use, a broken or older one says nothing', () => {
  const s: RunSpent = { claude: null, missing: 1, credits: 3, unsaid: 0 }
  assert.deepEqual(parseSpent(JSON.parse(JSON.stringify(s))), s)
  for (const v of [undefined, null, {}, { missing: -1, credits: 0, unsaid: 0 }, { missing: 0, credits: 'x', unsaid: 0 }]) assert.equal(parseSpent(v), undefined)
  assert.equal(parseSpent({ missing: 0, credits: 0, unsaid: 0, claude: { input: 1 } })!.claude, null)
})

test('since a message: only what this app has seen, and what it may not have seen is unsaid', (t) => {
  const clock = { ms: 1000 }, run = { id: 'r', agents: [], spent: { claude: null, missing: 0, credits: 5, unsaid: 0 } } as unknown as BlueRun, thought = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, ms: null, agents: 1 }
  const spending = createSpending({ dir: folder(t), now: () => clock.ms, log: (_, err) => { throw err as Error }, run: () => run, find: () => run, set: (_, spent) => { run.spent = spent }, dirOf: () => '', account: () => null })
  clock.ms = 2000
  spending.paid('r', 3)
  // The turn began under this app; before it; and the thinkers of an earlier app.
  assert.deepEqual([spending.since('r', 1500), spending.since('r', 500)], [{ credits: 3, unsaid: 0, thought: null }, { credits: 3, unsaid: 1, thought: null }])
  run.spent!.thought = thought
  assert.deepEqual([spending.since('r', 1500).part, spending.since('r', 500).part], [undefined, true])
})

test('several last looks at once go one after the other, so no line of a log is lost', async (t) => {
  const dir = folder(t), log = path.join(dir, 'a.jsonl'), run = { id: 'r', agents: [{ id: 'blue' }] } as unknown as BlueRun
  agentIn(path.join(dir, 'blue'), log)
  writeFileSync(log, '')
  let at = 0, most = 0
  const spending = createSpending({ dir, log: (_, err) => { throw err as Error }, run: () => run, find: () => run, set: (_, spent) => { run.spent = spent }, account: () => null,
    dirOf: () => { most = Math.max(most, ++at); setImmediate(() => { at-- }); return path.join(dir, 'blue') } })
  let input = 0
  for (let n = 0; n < 5; n++) {
    appendFileSync(log, Array.from({ length: 200 }, (_, i) => line(`${n}-${i}`, 1, 0)).join(''))
    input += 200
    await Promise.all([1, 2, 3, 4].map(() => spending.look(true)))
    assert.equal(run.spent!.claude!.input, input)
  }
  assert.equal(most, 1)
})

test('credits count only as Haszno names them', () => {
  const paid = 'haszno_market_keyword_metrics'
  assert.equal(chargedBy('haszno_list_orders', {}, ok({ items: [] })), null)
  assert.equal(chargedBy('haszno_list_orders', {}, ok({ credits: { charged: 4 } })), 4)
  // A price in a list is no charge.
  assert.equal(chargedBy('haszno_list_orders', {}, ok({ cost: 900 })), null)
  for (const name of [paid, 'haszno_video_generate']) {
    const said = chargedBy(name, {}, ok({ text: 'x' }))
    assert.ok(said === 'unsaid' || said === null, name)
  }
  // Somebody's text that only looks like it is no answer of Haszno's.
  assert.equal(chargedBy('haszno_list_orders', {}, { content: [{ type: 'text', text: `{"note":"\\"credits\\":{\\"charged\\":50}", "cut` }] }), null)
  assert.deepEqual(thoughtOf('sima válasz'), { text: 'sima válasz', use: null })
  assert.deepEqual(thoughtOf(JSON.stringify({ type: 'result', result: 'ok', usage: { input_tokens: 2, output_tokens: 3 }, duration_api_ms: 900, total_cost_usd: 1 })), { text: 'ok', use: { input: 2, output: 3, cacheRead: 0, cacheWrite: 0, ms: 900, agents: 1 } })
})

test('the ledger: a run once with its last figures, 7 and 30 days, each account by itself, and a broken file is no trouble', (t) => {
  const dir = folder(t), A = 'a'.repeat(32), B = 'b'.repeat(32)
  let at = Date.parse('2026-12-01T10:00:00Z')
  const deps = { dir, now: () => at, log: () => undefined }
  const run = (credits: number, claude = true): RunSpent => ({ claude: claude ? { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, ms: null, agents: 1 } : null, missing: claude ? 0 : 1, credits, unsaid: 0 })
  const book = createLedger(deps)
  assert.deepEqual([book.sums(A).since, book.sums(null).month.runs], [null, 0])
  book.put(A, 'old', run(100))
  at += 20 * 86_400_000
  book.put(A, 'r1', run(1))
  book.put(A, 'r1', run(5))
  book.put(A, 'r2', run(0, false))
  book.answered(A, null)
  book.put(B, 'r3', run(9))
  const s = createLedger(deps).sums(A)
  assert.deepEqual([s.week.runs, s.week.unknown, s.week.credits, s.week.missing, s.month.runs, s.month.credits], [2, 1, 5, 2, 3, 105])
  assert.equal(s.since, '2026-12-01T10:00:00.000Z')
  at += 11 * 86_400_000
  assert.deepEqual([book.sums(A).month.runs, book.sums(A).week.runs], [2, 0])
  writeFileSync(path.join(dir, `spent-${A}.json`), '{"version":1,"list":[{"id":')
  assert.equal(createLedger(deps).sums(A).month.runs, 0)
  // No account's name can lead out of the folder.
  book.put('../../x', 'r', run(1))
  assert.equal(readdirSync(dir).length, 2)
})

const runDir = (r: Rig, who = 'blue'): string => { const runs = path.join(r.box, 'blue', 'runs'); return path.join(runs, readdirSync(runs)[0]!, who) }
test('in the app: the open run has its tokens and credits, they stay after a restart, and neither the phone nor the diagnostics get them', { skip }, async (t) => {
  await rig(t, false, async (r) => {
    r.knobs.tools = [{ name: 'haszno_x', description: 'x', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } }]
    r.knobs.answer = (name) => name === 'haszno_x' ? ok({ credits: { charged: 7 } }) : undefined
    const log = path.join(r.box, 'blue.jsonl')
    writeFileSync(log, line('a', 4321, 77, 5555, 11))
    agentIn(runDir(r), log, 61_000)
    await r.tool('use_haszno', { name: 'haszno_x', args: {}, why: 'x' })
    const spent = async (): Promise<RunSpent | undefined> => (await r.state()).run!.spent
    await until(t, async () => !!(await spent())?.claude)
    assert.deepEqual([(await spent())!.claude, (await spent())!.credits], [{ input: 4321, output: 77, cacheRead: 5555, cacheWrite: 11, ms: 61_000, agents: 1 }, 7])
    appendFileSync(log, line('b', 1000, 1))
    await r.call('blue.phone', true)
    await until(t, () => r.phone.state !== undefined)
    await r.tool('finish_run', { summary: 'Kész.' })
    await until(t, async () => (await r.state()).run!.state === 'finished')
    // BLUE's last words are written after that: the next look has them.
    r.knobs.skew += 11_000
    await until(t, async () => (await spent())!.claude!.input === 5321)
    const sums = await r.call<BlueSpent>('blue.spent')
    assert.deepEqual([sums.week.runs, sums.month.claude!.input, sums.month.credits], [1, 5321, 7])
    await until(t, () => JSON.stringify(r.phone.state).includes('Kész.'))
    for (const sent of [r.phone.state, r.phone.chats, r.reports]) assert.doesNotMatch(JSON.stringify(sent ?? null), /spent|4321|5321|5555|61000|cacheRead/)
    await r.call('blue.phone', false)
    await r.restart()
    const { run, past } = await r.state()
    assert.equal([run, ...past].find((x) => x?.spent)?.spent?.claude?.input, 5321)
  })
})
