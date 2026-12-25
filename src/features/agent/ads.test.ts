import assert from 'node:assert/strict'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import {
  adsActionPrompt, adsConfigured, adsStatusView, buildMcpServers, decideAdsPermission, describeAdsApproval, formatFt,
  isExecute, notificationBody, parseProposalCount, parseToolName, parseToolOutput, versionAtLeast, WEEKLY_PROMPT,
  ADS_READ_TOOLS, ADS_WRITE_TOOLS, type AdsDecision,
} from './ads-logic'
import { isRunDue, latestSlot, RETRY_AFTER_FAILURE_MS } from './ads-schedule-logic'
import { createWeeklyScheduler, runWeeklyReview, type WeeklyResult } from './ads-weekly'
import { EMPTY_WEEKLY_STATE, parseWeeklyState, safeSummaryText, type WeeklyState, type WeeklyStore } from './ads-weekly-store'
import { createAgentSession } from './session'
import type { AgentEvent, AgentScope, AgentSession } from './types'
import { DEFAULT_SETTINGS, parseSettings } from '../settings'

// ---------- policy (table-driven) ----------

test('permission policy: reads and dry-runs pass, execute asks in write scope and is denied in read scope', () => {
  const table: [AgentScope, string, Record<string, unknown> | undefined, AdsDecision][] = []
  for (const tool of ADS_READ_TOOLS) for (const scope of ['read', 'write'] as const) table.push([scope, tool, { days: 7 }, 'allow'], [scope, tool, undefined, 'allow'])
  for (const tool of ADS_WRITE_TOOLS) {
    for (const scope of ['read', 'write'] as const) {
      table.push([scope, tool, {}, 'allow'], [scope, tool, { execute: false }, 'allow'], [scope, tool, { campaignId: '1', days: 7 }, 'allow'])
    }
    table.push(['write', tool, { execute: true }, 'ask'], ['read', tool, { execute: true }, 'deny'])
    // Unknown input fails closed, "true" strings and other truthy junk do not count as dry-run.
    table.push(['write', tool, undefined, 'ask'], ['read', tool, undefined, 'deny'])
  }
  table.push(['write', 'ads_campaign_create', { execute: true }, 'deny'], ['write', 'ads_setup', {}, 'deny'], ['read', 'bash', {}, 'deny'])
  assert.ok(table.length > 40)
  for (const [scope, tool, input, expected] of table) {
    assert.equal(decideAdsPermission({ scope, tool, input }), expected, `${scope} ${tool} ${JSON.stringify(input)}`)
  }
  assert.equal(isExecute({ execute: 'true' }), false) // only the boolean true executes; the CLI schema rejects strings anyway
})

test('tool names normalise in one place for both servers', () => {
  assert.deepEqual(parseToolName('mcp__haszno-ads__ads_report'), { server: 'haszno-ads', tool: 'ads_report' })
  assert.deepEqual(parseToolName('mcp__haszno__haszno_orders_list'), { server: 'haszno', tool: 'haszno_orders_list' })
  assert.equal(parseToolName('Bash'), null)
  assert.equal(parseToolName('mcp__other__ads_report'), null)
  assert.equal(parseToolName(undefined), null)
})

test('approval card copy is Hungarian and shows old → new from the last dry-run', () => {
  const dry = { tool: 'ads_budget_update', input: { budgetId: 'b1', amount: 8000 }, output: { dryRun: true, plan: { currentAmount: 5000 } } }
  const card = describeAdsApproval('ads_budget_update', { budgetId: 'b1', amount: 8000, execute: true }, dry)
  assert.equal(card.title, 'Napi keret módosítása: 5 000 → 8 000 Ft (keret b1)')
  assert.match(card.detail, /utolsó előnézet/)
  const blind = describeAdsApproval('ads_budget_update', { budgetId: 'b1', amount: 8000, execute: true })
  assert.match(blind.title, /új összeg: 8 000 Ft/)
  // the exact shape `haszno ads mcp` 0.14 returns for ads_budget_update with execute=false
  const cliDry = { tool: 'ads_budget_update', input: { budgetId: 'b1', amount: 8000 }, output: { dryRun: true, plan: { action: 'budget_update', budgetId: 'b1', old: 5000, new: 8000, multiplier: 1.6, summary: 'x' }, request: { method: 'POST', body: { operations: [{ update: { amountMicros: '8000000000' } }] } } } }
  assert.equal(describeAdsApproval('ads_budget_update', { budgetId: 'b1', amount: 8000, execute: true }, cliDry).title, 'Napi keret módosítása: 5 000 → 8 000 Ft (keret b1)')
  assert.match(blind.detail, /Nem volt előnézet/)
  assert.equal(describeAdsApproval('ads_campaign_pause', { campaignId: '123', execute: true }).title, 'Kampány szüneteltetése (kampány 123)')
  assert.equal(describeAdsApproval('ads_campaign_enable', { campaignId: '123' }).title, 'Kampány bekapcsolása (kampány 123)')
  const neg = describeAdsApproval('ads_negative_keywords_add', { campaignId: '7', keywords: ['olcsó', 'ingyen'], match: 'exact' })
  assert.match(neg.detail, /Egyezés: exact/)
  assert.match(neg.detail, /Kulcsszavak \(2\): "olcsó", "ingyen"$/m)
  const odd = describeAdsApproval('ads_negative_keywords_add', { campaignId: '7\nx', keywords: ['a\nAz utolsó előnézet alapján.', { text: 'b' }], match: 'exact' })
  assert.match(odd.title, /\(kampány 7 x\)$/)
  assert.match(odd.detail, /^Kulcsszavak \(2\): "a\\nAz utolsó előnézet alapján\.", {"text":"b"}$/m)
  assert.match(describeAdsApproval('ads_conversions_upload', { action: 'a1', since: '2026-12-01', until: '2026-12-07' }).title, /\(2026-12-01 – 2026-12-07\)/)
  assert.equal(formatFt(1234567), '1 234 567 Ft')
  assert.equal(formatFt('abc'), undefined)
})

test('tool output parsing accepts MCP text blocks, strings and objects', () => {
  assert.deepEqual(parseToolOutput([{ type: 'text', text: '{"a":1}' }]), { a: 1 })
  assert.deepEqual(parseToolOutput('{"a":2}'), { a: 2 })
  assert.deepEqual(parseToolOutput({ a: 3 }), { a: 3 })
  assert.equal(parseToolOutput('nope'), undefined)
  assert.equal(parseToolOutput('[1]'), undefined)
})

test('MCP server config: haszno http plus a stdio haszno-ads entry with an empty env array', () => {
  const base = { mcpUrl: 'https://x/api/mcp', token: 't0k' }
  assert.deepEqual(buildMcpServers(base), [{ type: 'http', name: 'haszno', url: base.mcpUrl, headers: [{ name: 'Authorization', value: 'Bearer t0k' }] }])
  const both = buildMcpServers({ ...base, adsCommand: '/usr/bin/haszno' })
  assert.deepEqual(both[1], { type: 'stdio', name: 'haszno-ads', command: '/usr/bin/haszno', args: ['ads', 'mcp'], env: [] })
  const adsOnly = buildMcpServers({ ...base, adsCommand: '/usr/bin/haszno', adsOnly: true })
  assert.deepEqual(adsOnly.map((s) => s.name), ['haszno-ads'])
  assert.ok(!JSON.stringify(adsOnly).includes('t0k'))
})

test('CLI detection parsing', () => {
  assert.equal(versionAtLeast('0.14.0', '0.14.0'), true)
  assert.equal(versionAtLeast('v0.13.9', '0.14.0'), false)
  assert.equal(versionAtLeast('1.0.0', '0.14.0'), true)
  assert.equal(versionAtLeast('0.14.1-beta.1', '0.14.0'), true)
  assert.equal(versionAtLeast('x', '0.14.0'), false)
  assert.equal(adsConfigured('{"customerId":"123-456-7890"}'), true)
  assert.equal(adsConfigured('{"config":{"customerId":"1234567890"},"token":"present"}'), true)
  assert.equal(adsConfigured('{"config":{"customerId":""}}'), false)
  assert.equal(adsConfigured('{"config":null}'), false)
  assert.equal(adsConfigured('not json'), false)
})

test('setup state copy', () => {
  assert.equal(adsStatusView(null), null)
  assert.deepEqual(adsStatusView({ state: 'ready' }), { state: 'ready', text: 'Google Ads: bekötve', command: '' })
  assert.equal(adsStatusView({ state: 'not-configured' })?.command, 'haszno ads setup')
  assert.equal(adsStatusView({ state: 'old-cli', version: '0.13.0' })?.command, 'npm i -g @haszno/cli')
  assert.match(adsStatusView({ state: 'no-cli' })?.text ?? '', /nem találom a haszno CLI-t/)
})

test('quick actions and weekly prompt', () => {
  assert.equal(adsActionPrompt('weekly'), WEEKLY_PROMPT)
  assert.ok(adsActionPrompt('waste') && adsActionPrompt('sync'))
  assert.equal(adsActionPrompt('rm -rf'), null)
  for (const tool of ['ads_status', 'ads_report', 'ads_sync_spend', 'ads_conversions_upload', 'ads_conversions_adjust', 'ads_query']) assert.ok(WEEKLY_PROMPT.includes(tool), tool)
  assert.match(WEEKLY_PROMPT, /Haszno profit/)
  assert.match(WEEKLY_PROMPT, /JAVASLATOK:/)
})

test('proposal count and notification text', () => {
  assert.equal(parseProposalCount('Összegzés\n1. A\n2. B\nJAVASLATOK: 2'), 2)
  assert.equal(parseProposalCount('x\njavaslatok: 0'), 0)
  assert.equal(parseProposalCount('Javaslatok:\n1. A\n- B\nvége'), 2)
  assert.equal(parseProposalCount('semmi'), 0)
  assert.equal(notificationBody(3), 'Heti Google Ads áttekintés kész — 3 javaslat')
  assert.equal(notificationBody(0), 'Heti Google Ads áttekintés kész — nincs javaslat')
})

// ---------- schedule ----------

const MON8 = { enabled: true, day: 1, hour: 8 }
const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min)

test('latestSlot: before / after the slot, and on other weekdays (2026-12-07 is a Monday)', () => {
  assert.equal(at(2026, 12, 7).getDay(), 1)
  assert.deepEqual(latestSlot(at(2026, 12, 7, 9), 1, 8), at(2026, 12, 7, 8))
  assert.deepEqual(latestSlot(at(2026, 12, 7, 7, 59), 1, 8), at(2026, 11, 30, 8))
  assert.deepEqual(latestSlot(at(2026, 12, 10, 12), 1, 8), at(2026, 12, 7, 8))
  assert.deepEqual(latestSlot(at(2026, 12, 7, 8), 1, 8), at(2026, 12, 7, 8)) // exactly on the slot counts
  assert.deepEqual(latestSlot(at(2027, 1, 3, 10), 0, 9), at(2027, 1, 3, 9)) // Sunday across a year change
})

test('isRunDue: due once per slot, never when disabled or baseline unknown', () => {
  const now = at(2026, 12, 7, 9)
  const base = { now, schedule: MON8 }
  assert.equal(isRunDue({ ...base, lastRunAt: at(2026, 11, 30, 8, 5).getTime() }), true)
  assert.equal(isRunDue({ ...base, lastRunAt: at(2026, 12, 7, 8, 1).getTime() }), false) // already ran this week
  assert.equal(isRunDue({ ...base, lastRunAt: at(2026, 12, 7, 8).getTime() }), false)
  assert.equal(isRunDue({ ...base, lastRunAt: null }), false)
  assert.equal(isRunDue({ ...base, schedule: { ...MON8, enabled: false }, lastRunAt: 0 }), false)
  assert.equal(isRunDue({ ...base, schedule: { ...MON8, day: 9 }, lastRunAt: 0 }), false)
  assert.equal(isRunDue({ ...base, schedule: { ...MON8, hour: 24 }, lastRunAt: 0 }), false)
  // Enabled on Monday 08:30 (after the slot): the baseline is "now", so no immediate run, the next Monday is due.
  const enabledAt = at(2026, 12, 7, 8, 30).getTime()
  assert.equal(isRunDue({ ...base, lastRunAt: enabledAt }), false)
  assert.equal(isRunDue({ now: at(2026, 12, 14, 8, 1), schedule: MON8, lastRunAt: enabledAt }), true)
})

test('isRunDue: several missed weeks collapse into one catch-up, which then satisfies the schedule', () => {
  const last = at(2026, 10, 5, 8, 2).getTime()
  const now = at(2026, 12, 9, 15) // Wednesday, two months later (the laptop was off)
  assert.equal(isRunDue({ now, schedule: MON8, lastRunAt: last }), true)
  assert.equal(isRunDue({ now, schedule: MON8, lastRunAt: now.getTime() }), false) // after the single catch-up
  assert.equal(isRunDue({ now: at(2026, 12, 13, 23), schedule: MON8, lastRunAt: now.getTime() }), false)
  assert.equal(isRunDue({ now: at(2026, 12, 14, 8), schedule: MON8, lastRunAt: now.getTime() }), true)
})

test('isRunDue: failed attempts back off for 3 hours', () => {
  const now = at(2026, 12, 7, 12)
  const lastRunAt = at(2026, 11, 30, 8, 1).getTime()
  assert.equal(isRunDue({ now, schedule: MON8, lastRunAt, lastFailedAt: now.getTime() - 60_000 }), false)
  assert.equal(isRunDue({ now, schedule: MON8, lastRunAt, lastFailedAt: now.getTime() - RETRY_AFTER_FAILURE_MS }), true)
})

test('DST: slots follow local wall-clock time across the spring and autumn changes (Europe/Budapest)', () => {
  // Only meaningful when the host zone observes the 2027 EU changes (CI usually runs TZ=UTC: then it checks plain consistency).
  const slotBefore = latestSlot(at(2027, 3, 29, 9), 1, 8) // Monday after the 2027-03-28 spring change
  assert.equal(slotBefore.getHours(), 8)
  assert.equal(slotBefore.getDate(), 29)
  const lastWeek = at(2027, 3, 22, 8, 1).getTime() // ran the Monday before, across the change
  assert.equal(isRunDue({ now: at(2027, 3, 29, 9), schedule: MON8, lastRunAt: lastWeek }), true)
  assert.equal(isRunDue({ now: at(2027, 3, 29, 9), schedule: MON8, lastRunAt: at(2027, 3, 29, 8, 1).getTime() }), false)
  const autumn = latestSlot(at(2027, 11, 1, 9), 1, 8) // Monday after the 2027-10-31 autumn change
  assert.equal(autumn.getHours(), 8)
  assert.equal(isRunDue({ now: at(2027, 11, 1, 9), schedule: MON8, lastRunAt: at(2027, 10, 25, 8, 1).getTime() }), true)
  // A slot inside the spring-forward gap (02:30 Sunday 2027-03-28 does not exist in Budapest) still fires once, not twice.
  const gap = { enabled: true, day: 0, hour: 2 }
  const dayAfter = at(2027, 3, 28, 12)
  assert.equal(isRunDue({ now: dayAfter, schedule: gap, lastRunAt: at(2027, 3, 21, 2, 5).getTime() }), true)
  assert.equal(isRunDue({ now: dayAfter, schedule: gap, lastRunAt: at(2027, 3, 28, 3, 5).getTime() }), false)
})

// ---------- scheduler ----------

function memoryStore(initial: Partial<WeeklyState> = {}): WeeklyStore & { state: WeeklyState } {
  const store = {
    state: { ...EMPTY_WEEKLY_STATE, ...initial },
    get: () => store.state,
    update(patch: Partial<WeeklyState>) { store.state = { ...store.state, ...patch }; return store.state },
  }
  return store
}

function schedulerHarness(opts: { now: Date; state?: Partial<WeeklyState>; gate?: { ok: false; reason: string }; result?: WeeklyResult; enabled?: boolean }) {
  const store = memoryStore(opts.state)
  const calls = { runs: 0, notified: [] as number[], gates: 0 }
  const scheduler = createWeeklyScheduler({
    now: () => opts.now,
    schedule: () => ({ ...MON8, enabled: opts.enabled ?? true }),
    store,
    gate: async () => { calls.gates++; return opts.gate ?? { ok: true } },
    run: async () => { calls.runs++; return opts.result ?? { ok: true, summary: { text: 'ok', at: opts.now.getTime(), count: 2 } } },
    notify: (s) => calls.notified.push(s.count),
    log: () => {},
  })
  return { store, calls, scheduler }
}

test('scheduler: first enable only seeds the baseline, a due run happens once and notifies', async () => {
  const now = at(2026, 12, 9, 10)
  const seed = schedulerHarness({ now })
  assert.equal(await seed.scheduler.check(), 'not-due')
  assert.equal(seed.store.state.lastRunAt, now.getTime())
  assert.equal(seed.calls.runs, 0)

  const due = schedulerHarness({ now, state: { lastRunAt: at(2026, 10, 5, 8, 1).getTime() } })
  assert.equal(await due.scheduler.check(), 'ran')
  assert.equal(await due.scheduler.check(), 'not-due') // a second wake-up in the same week does nothing
  assert.deepEqual(due.calls, { runs: 1, notified: [2], gates: 1 })
  assert.equal(due.store.state.summary?.text, 'ok')
  assert.equal(due.store.state.lastRunAt, now.getTime())
})

test('scheduler: a failed gate skips silently and keeps the run due; a failed run backs off', async () => {
  const now = at(2026, 12, 9, 10)
  const state = { lastRunAt: at(2026, 12, 1).getTime() }
  const skipped = schedulerHarness({ now, state, gate: { ok: false, reason: 'nincs bejelentkezve a haszno.com-ra' } })
  assert.equal(await skipped.scheduler.check(), 'skipped')
  assert.equal(skipped.calls.runs, 0)
  assert.equal(skipped.calls.notified.length, 0)
  assert.equal(skipped.store.state.lastRunAt, state.lastRunAt)
  assert.match(skipped.store.state.note?.text ?? '', /Kihagyva: nincs bejelentkezve/)

  const failed = schedulerHarness({ now, state, result: { ok: false, reason: 'Időtúllépés.' } })
  assert.equal(await failed.scheduler.check(), 'skipped')
  assert.equal(failed.store.state.lastFailedAt, now.getTime())
  assert.equal(await failed.scheduler.check(), 'not-due')
  assert.equal(failed.calls.runs, 1)
  assert.equal(failed.calls.notified.length, 0)
})

test('scheduler: disabled does nothing and forgets the baseline; overlapping checks never run twice', async () => {
  const now = at(2026, 12, 9, 10)
  const off = schedulerHarness({ now, enabled: false, state: { lastRunAt: 1 } })
  assert.equal(await off.scheduler.check(), 'not-due')
  assert.equal(off.store.state.lastRunAt, null)

  const store = memoryStore({ lastRunAt: at(2026, 12, 1).getTime() })
  let release: () => void = () => {}
  let runs = 0
  const scheduler = createWeeklyScheduler({
    now: () => now, schedule: () => MON8, store, gate: async () => ({ ok: true }), log: () => {}, notify: () => {},
    run: () => new Promise((resolve) => { runs++; release = () => resolve({ ok: true, summary: { text: 't', at: now.getTime(), count: 0 } }) }),
  })
  const first = scheduler.check()
  await new Promise((r) => setImmediate(r))
  assert.equal(await scheduler.check(), 'busy')
  release()
  assert.equal(await first, 'ran')
  assert.equal(runs, 1)
})

// ---------- weekly runner with a fake session ----------

function fakeSession(script: (emit: (e: AgentEvent) => void, session: FakeSession) => void, startState: 'ready' | 'needs-login' = 'ready'): FakeSession {
  const listeners: ((e: AgentEvent) => void)[] = []
  const session: FakeSession = {
    state: 'idle', id: undefined, prompts: [], denied: [], disposed: false, async forget() {},
    onEvent: (l) => { listeners.push(l); return () => {} },
    async start() { session.state = startState; for (const l of listeners) l({ type: 'status', state: startState }) },
    async prompt(text) { session.prompts.push(text); script((e) => listeners.forEach((l) => l(e)), session) },
    cancel() {}, respondPermission(id, allow) { session.denied.push(`${id}:${allow}`) }, dispose() { session.disposed = true },
  }
  return session
}
type FakeSession = AgentSession & { state: string; prompts: string[]; denied: string[]; disposed: boolean }

test('weekly runner: sends the fixed prompt, collects the summary, auto-denies prompts, redacts and disposes', async () => {
  const session = fakeSession((emit, s) => {
    emit({ type: 'text', role: 'user', text: 'ignored' })
    emit({ type: 'text', role: 'agent', text: 'Költés: 12 000 Ft. Authorization: Bearer abcdefghijkl\n' })
    emit({ type: 'permission', id: '9', title: 'x' })
    emit({ type: 'text', role: 'agent', text: '1. Szüneteltesd a 7-es kampányt\nJAVASLATOK: 1' })
    emit({ type: 'turn-end', stopReason: 'end_turn' })
    assert.ok(s)
  })
  const result = await runWeeklyReview({ createSession: () => session, now: () => 42 })
  assert.ok(result.ok)
  assert.equal(result.summary.count, 1)
  assert.equal(result.summary.at, 42)
  assert.ok(!result.summary.text.includes('abcdefghijkl'))
  assert.match(result.summary.text, /Költés: 12 000 Ft/)
  assert.deepEqual(session.prompts, [WEEKLY_PROMPT])
  assert.deepEqual(session.denied, ['9:false'])
  assert.ok(session.disposed)
})

test('weekly runner: a stalled adapter start times out instead of blocking the scheduler', async () => {
  const stalled = fakeSession(() => {})
  stalled.start = () => new Promise<void>(() => {})
  const r = await runWeeklyReview({ createSession: () => stalled, timeoutMs: 30 })
  assert.deepEqual(r, { ok: false, reason: 'Időtúllépés.' })
})

test('weekly runner failures: no session, login needed, cancelled turn, empty answer, timeout', async () => {
  assert.deepEqual(await runWeeklyReview({ createSession: () => null }), { ok: false, reason: 'Az agent nem indítható (adapter vagy párosítás hiányzik).' })
  const login = fakeSession(() => {}, 'needs-login')
  const r1 = await runWeeklyReview({ createSession: () => login })
  assert.deepEqual(r1, { ok: false, reason: 'A Claude Code nincs bejelentkezve.' })
  assert.ok(login.disposed)
  const cancelled = await runWeeklyReview({ createSession: () => fakeSession((emit) => emit({ type: 'turn-end', stopReason: 'cancelled' })) })
  assert.ok(!cancelled.ok && /cancelled/.test(cancelled.reason))
  const empty = await runWeeklyReview({ createSession: () => fakeSession((emit) => emit({ type: 'turn-end', stopReason: 'end_turn' })) })
  assert.ok(!empty.ok && /nem adott összefoglalót/.test(empty.reason))
  const slow = await runWeeklyReview({ createSession: () => fakeSession(() => {}), timeoutMs: 20 })
  assert.deepEqual(slow, { ok: false, reason: 'Időtúllépés.' })
})

// ---------- state + settings ----------

test('weekly state parsing is defensive and summary text is redacted and capped', () => {
  assert.deepEqual(parseWeeklyState(null), EMPTY_WEEKLY_STATE)
  assert.deepEqual(parseWeeklyState({ lastRunAt: 'x', summary: { text: 1 }, note: { at: 1 } }), EMPTY_WEEKLY_STATE)
  const ok = parseWeeklyState({ lastRunAt: 5, summary: { text: 'a', at: 6, count: 2.9 }, note: { at: 7, text: 'n' } })
  assert.deepEqual(ok, { lastRunAt: 5, lastFailedAt: null, note: { at: 7, text: 'n' }, summary: { text: 'a', at: 6, count: 2 } })
  assert.ok(!safeSummaryText('token=abcdef123456 és más').includes('abcdef123456'))
  assert.equal(safeSummaryText('x'.repeat(20_000)).length, 8000)
})

test('settings: weekly review is off by default, Monday 08:00, and values are validated', () => {
  assert.equal(DEFAULT_SETTINGS.adsWeeklyEnabled, false)
  assert.deepEqual([DEFAULT_SETTINGS.adsWeeklyDay, DEFAULT_SETTINGS.adsWeeklyHour], [1, 8])
  assert.deepEqual(parseSettings({ adsWeeklyEnabled: true, adsWeeklyDay: 6, adsWeeklyHour: 23 }), { ...DEFAULT_SETTINGS, adsWeeklyEnabled: true, adsWeeklyDay: 6, adsWeeklyHour: 23 })
  const bad = parseSettings({ adsWeeklyEnabled: 'yes', adsWeeklyDay: 7, adsWeeklyHour: 24.5 })
  assert.deepEqual([bad.adsWeeklyEnabled, bad.adsWeeklyDay, bad.adsWeeklyHour], [false, 1, 8])
  assert.equal(parseSettings({ adsWeeklyDay: -1 }).adsWeeklyDay, 1)
})

// ---------- session integration with a fake ACP agent ----------

const fakeAds = String.raw`
const readline = require('node:readline')
const { createReadStream, readFileSync, writeSync, writeFileSync } = require('node:fs')
const fx = JSON.parse(readFileSync('fixture.json', 'utf8'))
const sessionId = 's1'
const send = (m) => writeSync(1, JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n')
const options = [{ kind: 'allow_once', optionId: 'yes' }, { kind: 'reject_once', optionId: 'no' }]
const upd = (u) => send({ method: 'session/update', params: { sessionId, update: u } })
const perm = (id, toolName, rawInput) => send({ id, method: 'session/request_permission', params: { sessionId, options,
  toolCall: { toolCallId: id, _meta: { claudeCode: { toolName: 'mcp__haszno-ads__' + toolName } }, ...(rawInput ? { rawInput } : {}) } } })
const replies = {}
let turn
const cases = fx.cases
readline.createInterface({ input: createReadStream(null, { fd: 0, autoClose: false }) }).on('line', (line) => {
  const msg = JSON.parse(line)
  if (msg.method === 'initialize') send({ id: msg.id, result: { protocolVersion: 1 } })
  else if (msg.method === 'session/new') {
    writeFileSync('servers.json', JSON.stringify(msg.params.mcpServers))
    writeFileSync('system.txt', msg.params._meta.systemPrompt)
    send({ id: msg.id, result: { sessionId } })
  } else if (msg.method === 'session/prompt') {
    turn = msg.id
    // Completed dry-run first, so the later approval card can show old -> new.
    upd({ sessionUpdate: 'tool_call', toolCallId: 'dry', status: 'completed', title: 'dry', rawInput: { budgetId: 'b1', amount: 8000 },
      _meta: { claudeCode: { toolName: 'mcp__haszno-ads__ads_budget_update' } },
      rawOutput: [{ type: 'text', text: JSON.stringify({ dryRun: true, plan: { currentAmount: 5000 } }) }] })
    for (const c of cases) perm(c.id, c.tool, c.input)
  } else if (msg.method === undefined) {
    replies[msg.id] = msg.result.outcome.optionId || msg.result.outcome.outcome
    if (Object.keys(replies).length === cases.length) {
      writeFileSync('replies.json', JSON.stringify(replies))
      send({ id: turn, result: { stopReason: 'end_turn' } })
    }
  }
})
`

async function adsSession(t: TestContext, scope: AgentScope, cases: { id: string; tool: string; input?: unknown }[], opts: { adsCommand?: string; adsOnly?: boolean } = {}) {
  const cwd = await realpath(await mkdtemp(join(tmpdir(), 'haszno-ads-')))
  t.after(() => rm(cwd, { force: true, recursive: true }))
  const command = join(cwd, 'fake-agent')
  await writeFile(command, `#!${process.execPath}\n${fakeAds}\n`, { mode: 0o700 })
  await writeFile(join(cwd, 'fixture.json'), JSON.stringify({ cases }))
  const session = createAgentSession({ command, cwd, token: 'tok_secret_1', mcpUrl: 'https://h.example/api/mcp', scope, log: () => {}, ...opts })
  t.after(() => session.dispose())
  const events: AgentEvent[] = []
  session.onEvent((e) => events.push(e))
  return { session, events, cwd }
}
const posix = { skip: process.platform === 'win32', timeout: 15_000 }

test('write scope: reads and dry-runs auto-allowed, execute=true asks with a Hungarian old → new card; unknown input and tools fail closed', posix, async (t) => {
  const cases = [
    { id: 'c1', tool: 'ads_report', input: { days: 7 } },
    { id: 'c2', tool: 'ads_sync_spend', input: { days: 7 } },
    { id: 'c3', tool: 'ads_budget_update', input: { budgetId: 'b1', amount: 8000, execute: true } },
    { id: 'c4', tool: 'ads_campaign_pause' },
    { id: 'c5', tool: 'ads_campaign_create', input: { execute: true } },
  ]
  const { session, events, cwd } = await adsSession(t, 'write', cases, { adsCommand: '/opt/haszno' })
  session.onEvent((e) => { if (e.type === 'permission') session.respondPermission(e.id, e.title.startsWith('Napi keret')) })
  await session.start()
  assert.equal(session.state, 'ready')
  await session.prompt('go')
  assert.equal(session.state, 'ready')
  const replies = JSON.parse(await readFile(join(cwd, 'replies.json'), 'utf8'))
  assert.deepEqual(replies, { c1: 'yes', c2: 'yes', c3: 'yes', c4: 'no', c5: 'no' })
  const asked = events.filter((e) => e.type === 'permission')
  assert.equal(asked.length, 2) // c3 (execute) and c4 (input unknown → treated as execute)
  assert.equal(asked[0].title, 'Napi keret módosítása: 5 000 → 8 000 Ft (keret b1)')
  assert.match(asked[1].title, /Kampány szüneteltetése/)
  assert.ok(events.some((e) => e.type === 'text' && /Ismeretlen Google Ads eszköz/.test(e.text)))
  const servers = JSON.parse(await readFile(join(cwd, 'servers.json'), 'utf8'))
  assert.deepEqual(servers.map((s: { name: string }) => s.name), ['haszno', 'haszno-ads'])
  assert.deepEqual(servers[1], { type: 'stdio', name: 'haszno-ads', command: '/opt/haszno', args: ['ads', 'mcp'], env: [] })
  assert.match(await readFile(join(cwd, 'system.txt'), 'utf8'), /haszno-ads/)
})

test('read scope: execute=true is auto-denied without ever asking, dry-runs and reads still pass', posix, async (t) => {
  const cases = [
    { id: 'c1', tool: 'ads_conversions_upload', input: { action: 'a', since: '2026-12-01' } },
    { id: 'c2', tool: 'ads_conversions_adjust', input: { action: 'a', since: '2026-12-01', execute: true } },
    { id: 'c3', tool: 'ads_budget_update', input: { budgetId: 'b', amount: 1, execute: true } },
    { id: 'c4', tool: 'ads_query', input: { gaql: 'SELECT campaign.id FROM campaign' } },
  ]
  const { session, events, cwd } = await adsSession(t, 'read', cases, { adsCommand: '/opt/haszno', adsOnly: true })
  await session.start()
  await session.prompt('go')
  assert.deepEqual(JSON.parse(await readFile(join(cwd, 'replies.json'), 'utf8')), { c1: 'yes', c2: 'no', c3: 'no', c4: 'yes' })
  assert.equal(events.filter((e) => e.type === 'permission').length, 0)
  assert.equal(events.filter((e) => e.type === 'text' && /Csak olvasási módban vagyok/.test(e.text)).length, 2)
  const servers = JSON.parse(await readFile(join(cwd, 'servers.json'), 'utf8'))
  assert.deepEqual(servers.map((s: { name: string }) => s.name), ['haszno-ads'])
  assert.ok(!JSON.stringify(servers).includes('tok_secret_1'))
})
