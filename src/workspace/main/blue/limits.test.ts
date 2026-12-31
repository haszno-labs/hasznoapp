import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ProviderUsage, UsageProvider } from '../../types'
import { createLimits, newestUsage, parseMeminfo, parseVmStat, planLeft, RESERVE_BYTES, RUNNING_MAX, type LimitsDeps } from './limits'

const NOW = new Date('2026-06-10T10:00:00Z')
const use = (provider: UsageProvider, usedPct: number | null, resetsAt: string | null = null, state: ProviderUsage['state'] = 'ok'): ProviderUsage =>
  ({ provider, state, plan: null, measuredAt: null, windows: usedPct === null ? [] : [{ label: '5 óra', usedPct, resetsAt }] })
const limits = (o: Partial<LimitsDeps> = {}): ReturnType<typeof createLimits> =>
  createLimits({ usage: () => [], running: () => 0, hasWorker: () => false, freeMemory: () => 64 * 1024 ** 3, now: () => NOW, ...o })

test('of what BLUE\'s own Claude and the terminals say about the plan the later one holds', () => {
  const at = (minute: number | null, usedPct: number | null = 10): ProviderUsage => ({ ...use('claude', usedPct), measuredAt: minute === null ? null : new Date(NOW.getTime() + minute * 60_000).toISOString() })
  const [old, late, unsaid, empty] = [at(1), at(2), at(null), at(3, null)]
  for (const [a, b, that] of [[old, late, late], [late, old, late], [old, unsaid, old], [unsaid, old, old], [old, empty, old], [empty, old, old], [null, old, old], [old, undefined, old], [null, undefined, undefined]] as const) assert.equal(newestUsage(a, b), that)
})

test('memory is read from meminfo and vm_stat', () => {
  assert.equal(parseMeminfo('MemTotal: 100 kB\nMemAvailable:    2048 kB\n'), 2048 * 1024)
  assert.equal(parseMeminfo('MemTotal: 100 kB\n'), null)
  assert.equal(parseVmStat('Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free:  10.\nPages active:  99.\nPages inactive:  20.\nPages speculative:  5.\n'), 35 * 16384)
  assert.equal(parseVmStat('nothing'), null)
})

test('2 GB admits one worker, 4 GB permits parallel work, including pending starts', async () => {
  const low = limits({ freeMemory: () => RESERVE_BYTES })
  assert.equal((await low.mayStart('claude')).ok, true)
  assert.equal((await low.mayStart('worker', 1)).ok, false)
  assert.equal((await limits({ freeMemory: () => RESERVE_BYTES - 1 }).mayStart('claude')).ok, false)
  let free = 4 * 1024 ** 3 - 1
  const busy = limits({ running: () => 1, freeMemory: () => free })
  assert.match((await busy.mayStart('worker')).reason, /egyszerre csak egy/)
  // The way out to the cloud goes by this mark.
  assert.equal((await busy.mayStart('worker')).memory, true)
  assert.equal((await busy.mayStart('claude', 0, true)).ok, true)
  free++
  assert.equal((await busy.mayStart('worker', 1)).ok, true)
  assert.equal((await busy.mayStart('worker', 3)).ok, false)
})

test('too many running agents', async () => {
  assert.equal((await limits({ running: () => RUNNING_MAX - 1 }).mayStart('codex')).ok, true)
  assert.equal((await limits({ running: () => RUNNING_MAX }).mayStart('codex')).ok, false)
})

test('a used up plan blocks its own program only, until it resets', async () => {
  const l = limits({ usage: () => [use('claude', 100, '2026-06-10T12:00:00Z'), use('codex', 10)] })
  assert.equal((await l.mayStart('claude')).ok, false)
  assert.equal((await l.mayStart('codex')).ok, true)
  assert.equal((await l.mayStart('worker')).ok, true)
  assert.equal((await limits({ usage: () => [use('claude', 100, '2026-06-10T09:00:00Z')] }).mayStart('claude')).ok, true)
  assert.equal(planLeft(use('claude', null), NOW), null)
})

test('unknown figures never block', async () => {
  const broken = (): never => { throw new Error('no') }
  assert.equal((await limits({ usage: broken, running: broken, freeMemory: () => null }).mayStart('claude')).ok, true)
  assert.equal((await limits({ freeMemory: broken, usage: () => [use('claude', null, null, 'unavailable')] }).mayStart('claude')).ok, true)
})

test('advice', async () => {
  const usage = (): ProviderUsage[] => [use('claude', 80), use('codex', 20)]
  assert.equal((await limits({ usage, hasWorker: () => true }).advice('mechanical')).program, 'worker')
  assert.equal((await limits({ usage }).advice('mechanical')).program, 'codex')
  assert.equal((await limits({ usage, hasWorker: () => true }).advice('hard')).program, 'codex')
  assert.equal((await limits().advice('hard')).program, 'claude')
  assert.equal((await limits({ usage: () => [use('claude', 10), use('codex', null)] }).advice('hard')).program, 'claude')
  assert.equal((await limits({ usage: () => [use('claude', 90), use('codex', null)] }).advice('hard')).program, 'codex')
  assert.equal((await limits({ usage: () => [use('claude', 90), use('codex', null, null, 'not-installed')] }).advice('hard')).program, 'claude')
  assert.match((await limits({ usage: () => [use('claude', 100), use('codex', 100)] }).advice('hard')).told, /used up/)
})

test('each Claude account has a plan of its own', async () => {
  const accounts = async () => [{ name: 'claude4', usage: use('claude', 30) }, { name: 'claude5', usage: use('claude', 100) }, { name: 'claude6' }]
  const full = limits({ usage: () => [use('claude', 100), use('codex', 90)], accounts })
  const no = await full.mayStart('claude')
  assert.equal(no.ok, false)
  assert.match(no.elsewhere!, /"claude4" has 70% left/)
  for (const [account, may] of [['claude4', true], ['claude5', false], ['claude6', true]] as const) assert.equal((await full.mayStart('claude', 0, false, account)).ok, may)
  assert.match((await limits({ usage: () => [use('claude', 10)], accounts: async () => [{ name: 'claude5', usage: use('claude', 100) }] }).mayStart('claude', 0, false, 'claude5')).elsewhere!, /default/)
  const best = await full.advice('hard')
  assert.deepEqual([best.program, best.account], ['claude', 'claude4'])
  // While the default one has enough, no other is proposed.
  assert.equal((await limits({ usage: () => [use('claude', 60)], accounts }).advice('hard')).account, undefined)
})

test('what Haszno knows of the default account helps a proposal and never holds an agent back', async () => {
  const l = limits({ usage: () => [use('claude', null, null, 'unavailable')], reported: async () => use('claude', 100), accounts: async () => [{ name: 'claude4', usage: use('claude', 30) }] })
  assert.equal((await l.advice('hard')).account, 'claude4')
  assert.equal((await l.mayStart('claude')).ok, true)
  assert.equal((await limits({ usage: () => [use('claude', 100)] }).mayStart('claude')).plan, true)
  assert.equal((await limits({ freeMemory: () => 0 }).mayStart('claude')).plan, undefined)
  // Not even in words, when nothing better is known.
  const alone = await limits({ usage: () => [use('claude', null, null, 'unavailable'), use('codex', null, null, 'not-installed')], reported: async () => use('claude', 100) }).advice('hard')
  assert.match(alone.told, /You can try claude/)
  const nearly = await limits({ usage: () => [use('claude', null, null, 'unavailable'), use('codex', 98)], reported: async () => use('claude', 100) }).advice('hard')
  assert.equal(nearly.program, 'claude')
  assert.match(nearly.told, /You can try claude/)
})

test('the account for a new agent: unknown is not taken for free, and one that is used up gives way to the one with the most left', async () => {
  const pick = async (own: number | null, others: Record<string, number | null>, named?: string): Promise<[string, boolean]> => {
    const p = await limits({ usage: () => [use('claude', own)], accounts: async () => Object.entries(others).map(([name, used]) => ({ name, usage: use('claude', used) })) }).pick(named)
    return [p.account, p.why !== undefined]
  }
  assert.deepEqual(await pick(79, { a: 0 }), ['', false])
  assert.deepEqual(await pick(85, { a: 50, b: 20, c: null }), ['b', true])
  // Nowhere more is left, or nobody knows.
  assert.deepEqual(await pick(85, { a: 90 }), ['', false])
  assert.deepEqual(await pick(100, { c: null }), ['', false])
  // An unknown default one: a known one with room goes first, one without does not.
  assert.deepEqual([await pick(null, { a: 50 }), await pick(null, { a: 95 })], [['a', true], ['', false]])
  assert.deepEqual([await pick(0, { a: 90, c: null }, 'a'), await pick(0, { c: null }, 'c'), await pick(60, { a: 100, b: 10 }, 'a'), await pick(5, { a: 100 }, 'a')], [['a', false], ['c', false], ['b', true], ['', true]])
})
