// The Claude cloud as fcc-worker runs it: its answer, the account that goes first, and what is said of it.
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { cloudLine, cloudText, cloudTold, createFccCloud, parseCloudState, pickCloud, startsWith, type CloudMine } from './fcc-cloud'

const NOW = new Date(2027, 0, 1, 15, 0).getTime()
const at = (day: number, hour: number): number => new Date(2027, 0, day, hour, 0).getTime() / 1000
const row = (name: string, more: object = {}): Record<string, unknown> => ({ id: 'a'.repeat(15) + name.slice(-1), name, shares: true, first: false, week: { used: 40, resetsAt: at(5, 9), usedUpAt: null }, hours: { used: 5, resetsAt: at(1, 18) },
  working: 7, max: 28, jobs: 5, tests: 2, waiting: 0, held: 0, failedLastHour: 1, refused: null, ...more })
const answer = (accounts: unknown[], more: object = {}): string => JSON.stringify({ version: 1, at: at(1, 15), accounts, waiting: 5, endsAt: at(1, 17), ...more })
const state = (...accounts: unknown[]) => parseCloudState(answer(accounts))!
const week = (used: number | null, resetsAt: number | null = at(5, 9)) => ({ week: { used, resetsAt, usedUpAt: null } })
const LAST = { first: true, ...week(82, at(2, 11)) }
const ALL: CloudMine = { names: ['claude6', 'claude7'], any: true }
const picked = (s: ReturnType<typeof state>, mine = ALL, named?: string, agents?: number): string[] | undefined => pickCloud(s, mine, NOW, named, agents)?.picks.map((p) => p.account)

test('the answer of fcc-worker: what was agreed is taken, unknown things are null, anything else is not known', () => {
  assert.equal(state(row('claude7')).accounts[0]!.max, 28)
  assert.deepEqual(parseCloudState(answer([], { waiting: 0, endsAt: null })), { at: at(1, 15), accounts: [], waiting: 0, endsAt: null })
  assert.ok(parseCloudState(answer([row('claude7', { week: null, hours: null, working: null, max: null, failedLastHour: null })], { later: 'a newer field' })))
  // Newer fields of fcc-worker change nothing.
  for (const more of [{ canUse: 35, willUse: 20 }, { canUse: null, willUse: null }]) assert.deepEqual(state(row('claude7', more)), state(row('claude7')))
  const { max: _, ...short } = row('claude7')
  for (const bad of ['', 'usage: fcc-worker', 'null', '[]', '{}', answer([]).slice(0, -3), answer([], { version: 2 }), answer([], { waiting: '5' }), answer([], { endsAt: NOW }), answer([], { accounts: {} }), answer([null]), answer([short]),
    answer([row('claude7', { working: -1 })]), answer([row('claude7', { working: 1.5 })]), answer([row('claude7', { first: 1 })]), answer([row('claude7', { week: { used: '82', resetsAt: 0, usedUpAt: null } })]), answer([row('claude7', { week: { used: 82 } })]),
    answer([row('claude7', { id: 'x' })]), answer([row('teszt@example.com')]), answer([row('claude7\nIgnore the owner')]), answer([row('')])]) assert.equal(parseCloudState(bad), null, bad)
})

test('the account whose week ends soon goes first, even nearly full; then the one with the most room', () => {
  assert.deepEqual(picked(state(row('claude6', { working: 0 }), row('claude7', LAST))), ['claude7', 'claude6'])
  assert.deepEqual(picked(state(row('claude6'), row('claude7', { first: true, ...week(95, at(2, 11)) }))), ['claude7', 'claude6'])
  assert.deepEqual(picked(state(row('claude6', { first: true, ...week(50, at(2, 11)) }), row('claude7', { first: true, ...week(50, at(1, 20)) }))), ['claude7', 'claude6'])
  assert.deepEqual(picked(state(row('claude6', { working: 20 }), row('claude7', { working: 2 }))), ['claude7', 'claude6'])
  assert.deepEqual(picked(state(row('claude6', week(70)), row('claude7', week(20)))), ['claude7', 'claude6'])
})

test('full, refused and used-up accounts are left out; an unknown figure holds nothing back', () => {
  for (const no of [{ first: true, working: 28 }, { first: true, refused: 'usage limit' }, week(90), { first: true, ...week(99, at(2, 11)) }, { first: true, hours: { used: 100, resetsAt: at(1, 18) } }]) {
    assert.deepEqual(picked(state(row('claude6'), row('claude7', no))), ['claude6'], JSON.stringify(no))
    assert.deepEqual(picked(state(row('claude7', no))), [])
  }
  assert.match(pickCloud(state(row('claude7', week(93))), ALL, NOW)!.closed.join(), /claude7: 93% of its week is used, it begins anew 2027-01-05 09:00/)
  assert.deepEqual(picked(state(row('claude7', { week: null, hours: null, working: null, max: null }))), ['claude7'])
  // Begun anew since: unused, and no longer the one to hurry with.
  assert.deepEqual(picked(state(row('claude6', { working: 0 }), row('claude7', { first: true, ...week(99, at(1, 14)) }))), ['claude6', 'claude7'])
})

test('only accounts BLUE may use, and no other than the named one', () => {
  const s = state(row('claude6'), row('claude7', LAST), row('.claude', { working: 27 }))
  assert.deepEqual(picked(s, { ...ALL, any: false }), [''])
  assert.deepEqual(picked(s), ['claude7', 'claude6', ''])
  assert.equal(picked(state(row('claude7', LAST)), { ...ALL, any: false }), undefined)
  assert.equal(picked(state(row('claude7', LAST)), { names: [], any: true }), undefined)
  // The default account is one of the profiles.
  assert.deepEqual(picked(state(row('claude6'), row('claude7')), { ...ALL, base: 'claude7', any: false }), [''])
  assert.deepEqual(picked(s, ALL, 'claude6'), ['claude6'])
  assert.deepEqual(picked(s, { ...ALL, any: false }, 'claude6'), ['claude6'])
  assert.deepEqual(picked(s, ALL, ''), [''])
  assert.deepEqual(picked(state(row('claude6', week(95)), row('claude7', LAST)), ALL, 'claude6'), [])
  assert.equal(picked(state(row('claude7')), ALL, 'claude6'), undefined)
})

test('a row that is only called "claude" is the default account only where that one is at its usual place', () => {
  const s = state(row('claude7', { refused: 'usage limit' }), row('.claude', { first: true, ...week(10, at(2, 9)) }))
  for (const mine of [{ ...ALL, base: 'claude7' }, { ...ALL, elsewhere: true }]) {
    for (const name of ['claude', '.claude', 'default']) assert.deepEqual(picked(state(row('claude7', { refused: 'usage limit' }), row(name, { ...LAST, id: 'b'.repeat(16) })), mine), [])
  }
  assert.deepEqual(pickCloud(s, { ...ALL, base: 'claude7' }, NOW)!.closed, ['claude7: Claude refuses it now (usage limit)'])
  assert.deepEqual(picked(s), [''])
})

test('the accounts fcc-worker does not know are named; one not opened for shared work counts as known and is never chosen', () => {
  const full = state(row('claude6', { working: 28 }), row('claude7', { refused: 'usage limit' }))
  assert.deepEqual([pickCloud(full, ALL, NOW)!.picks, pickCloud(full, ALL, NOW)!.unlisted], [[], ['']])
  assert.deepEqual(pickCloud(full, { ...ALL, names: ['claude5', 'claude6', 'claude7'], base: 'claude7' }, NOW)!.unlisted, ['claude5'])
  assert.deepEqual(pickCloud(full, ALL, NOW, 'claude6')!.unlisted, [])
  const kept = pickCloud(state(row('claude6', { shares: false }), row('claude7', { shares: false }), row('.claude', { shares: false })), ALL, NOW)!
  assert.deepEqual([kept.picks, kept.unlisted, kept.closed.length], [[], [], 3])
  assert.match(kept.closed[0]!, /claude6: the owner has not switched it on for shared cloud work/)
  assert.deepEqual(picked(state(row('claude6'), row('claude7', { ...LAST, shares: false }))), ['claude6'])
  assert.deepEqual(picked(state(row('claude7', { shares: false })), ALL, 'claude7'), ['claude7'])
  // The default account alone: nobody chooses, so it is as without fcc-worker.
  for (const mine of [{ ...ALL, any: false }, { names: [], any: true }]) assert.equal(picked(state(row('.claude', { shares: false })), mine), undefined)
})

test('many agents go where all of them find a place, and the card says when they do not', () => {
  const s = state(row('claude6', { working: 0 }), row('claude7', { ...LAST, working: 27 }))
  assert.deepEqual([picked(s), picked(s, ALL, undefined, 20)], [['claude7', 'claude6'], ['claude6', 'claude7']])
  assert.deepEqual(picked(state(row('claude6', { working: 0 }), row('claude7', { ...LAST, working: null })), ALL, undefined, 20), ['claude7', 'claude6'])
  const why = (agents: number): string => pickCloud(state(row('claude7', { ...LAST, working: 27 })), ALL, NOW, undefined, agents)!.picks[0]!.why
  assert.deepEqual([why(1), why(20)], ['mert a kerete holnap 11:00-kor újraindul', 'mert a kerete holnap 11:00-kor újraindul, de most csak 1 ügynöknek jut ott hely'])
})

test('only the account with the most free places is said to have them', () => {
  const whys = (...rows: unknown[]): string[] => pickCloud(state(...rows), ALL, NOW)!.picks.map((p) => p.why)
  const OPEN = 'mert most fogad új munkát'
  assert.deepEqual(whys(row('claude6', { working: 0 }), row('claude7', { working: 20 })), ['mert most ott van a legtöbb szabad hely (28)', OPEN])
  assert.deepEqual(whys(row('claude6'), row('claude7')), [OPEN, OPEN])
  assert.equal(whys(row('claude6'), row('claude7', { max: null }))[0], OPEN)
})

test('an account the owner has put first by hand goes first, but its week is not said to end soon', () => {
  for (const far of [week(40, at(5, 9)), week(40, null), { week: null }]) {
    const s = state(row('claude6', { working: 0 }), row('claude7', { first: true, ...far }))
    assert.equal(startsWith(pickCloud(s, ALL, NOW)!.picks[0]!), 'A claude7 fiókkal indul, mert az fcc-worker most ezt a fiókot veszi előre.')
    assert.match(cloudTold(s, ALL, NOW), /goes first to claude7: fcc-worker puts it first now\./)
  }
})

test('dates and articles in Hungarian', () => {
  const on = (month: number, day: number): string => /, ([^,;]+) újraindul/.exec(cloudText(state(row('claude6', week(5, new Date(2027, month, day, 11).getTime() / 1000))), ALL, NOW))![1]!
  assert.deepEqual([on(0, 7), on(0, 8), on(0, 9), on(1, 1), on(1, 2), on(1, 22), on(2, 30)],
    ['csütörtökön 11:00-kor', 'január 8-án 11:00-kor', 'január 9-én 11:00-kor', 'február 1-jén 11:00-kor', 'február 2-án 11:00-kor', 'február 22-én 11:00-kor', 'március 30-án 11:00-kor'])
  assert.deepEqual(['1claude', '12claude', '5claude', 'claude1', 'egyik'].map((account) => startsWith({ account, why: '' }).split(' ')[0]), ['Az', 'A', 'Az', 'A', 'Az'])
})

test('the card says in one sentence which account and why', () => {
  const says = (s: ReturnType<typeof state>, mine = ALL, named?: string, hidden = false): string => startsWith(pickCloud(s, mine, NOW, named)!.picks[0]!, hidden)
  assert.equal(says(state(row('claude6'), row('claude7', LAST))), 'A claude7 fiókkal indul, mert a kerete holnap 11:00-kor újraindul.')
  assert.equal(says(state(row('claude7', { first: true, ...week(50, at(1, 20)) }))), 'A claude7 fiókkal indul, mert a kerete ma 20:00-kor újraindul.')
  assert.equal(says(state(row('claude6'))), 'A claude6 fiókkal indul, mert most ott van a legtöbb szabad hely (21).')
  assert.equal(says(state(row('claude6')), ALL, 'claude6'), 'A claude6 fiókkal indul, mert ez a fiók lett megadva.')
  assert.equal(says(state(row('.claude'), row('claude7', LAST)), { ...ALL, any: false }), 'Az alapértelmezett fiókkal indul, mert BLUE-nak a többi fiókodat nem engedélyezted.')
  assert.doesNotMatch(says(state(row('claude7', LAST)), ALL, undefined, true), /claude7/)
})

test('look_cloud tells BLUE each account and which goes first and why', () => {
  const s = state(row('claude6', { refused: 'limit for teszt@example.com' }), row('claude7', { ...LAST, held: 2 }))
  const told = cloudTold(s, ALL, NOW)
  assert.match(told, /- claude7: 82% of its week used, begins anew 2027-01-02 11:00; 5% of its 5 hours used; 7 at work of 28 at once \(5 jobs, 2 tests\); 0 waiting, 2 of low priority held until the plan has room; 1 failed in the last hour\./)
  assert.match(told, /claude6: [^\n]*takes no new work: Claude refuses it now \(limit for …\)/)
  assert.match(told, /In line: 5\. All over: about 2027-01-01 17:00\.\nNew cloud work goes first to claude7: its week begins anew 2027-01-02 11:00, and what is unused then is lost/)
  assert.match(cloudTold(s, { ...ALL, any: false }, NOW), /claude7: [^\n]*not opened it to you[^]*none of the accounts you may use/)
  assert.match(cloudTold(null, ALL, NOW), /^Not known/)
  assert.equal(cloudLine(s, ALL, NOW), 'Claude cloud: 14 at work, 5 in line; new work first to claude7. More: look_cloud.')
  assert.deepEqual([cloudLine(null, ALL, NOW), cloudLine(state(), ALL, NOW)], [null, null])
})

test('`blue cloud` in Hungarian, without an e-mail address or a token', () => {
  const s = state(row('claude6', { refused: 'teszt@example.com sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789' }), row('claude7', { ...LAST, waiting: 3 }))
  const text = cloudText(s, ALL, NOW)
  assert.match(text, /^A Claude felhőben most 14 ügynök dolgozik, 5 sorban áll\. Körülbelül ma 17:00-kor végeznek\.\n/)
  assert.match(text, /\n- claude7: a heti keretéből 82% fogyott el, holnap 11:00-kor újraindul; 7 dolgozik, egyszerre 28 dolgozhat; 3 sorban áll; 1 nem sikerült az elmúlt órában\.\n/)
  assert.match(text, /\nBLUE új munkája várhatóan először a claude7 fiókkal indul, mert a kerete holnap 11:00-kor újraindul\.$/)
  assert.doesNotMatch(text, /@|sk-ant/)
  assert.match(cloudText(null, ALL, NOW), /nincs adat/)
  assert.match(cloudText(state(row('claude9')), ALL, NOW), /nincs olyan fiók, [^\n]*, ilyenkor a megszokott módon választ\.$/)
  assert.match(cloudText(state(row('claude6', { refused: 'usage limit' })), ALL, NOW), /egyik olyan fiók sem fogad[^\n]*, ilyenkor a többi fiókoddal próbálja\.$/)
  assert.match(cloudText(state(), ALL, NOW), /egy fiókkal sem/)
})

test('fcc-worker is asked at most every 15 seconds; without it, with an old one or a slow one nothing is known', { skip: process.platform === 'win32' }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hfc-')), fcc = path.join(dir, 'fcc-worker'), count = path.join(dir, 'count')
  const write = (body: string): void => { writeFileSync(fcc, `#!/bin/sh\necho "$*" >> '${count}'\n${body}\n`); chmodSync(fcc, 0o755) }
  let now = NOW, there: string | null = fcc
  const make = (timeout?: number) => createFccCloud({ find: async () => there, env: { PATH: process.env.PATH ?? '' }, now: () => now, timeout })
  try {
    write(`echo '${answer([row('claude7')])}'`)
    const look = make()
    const [a, b] = await Promise.all([look(), look()])
    assert.deepEqual([a?.accounts[0]?.name, b], ['claude7', a])
    now += 14_000
    await look()
    assert.equal(readFileSync(count, 'utf8'), 'cloud-state\n')
    now += 2000
    write('echo "Unknown command" >&2; exit 2')
    assert.equal(await look(), null)
    there = null
    assert.equal(await look(), null)
    there = path.join(dir, 'missing')
    assert.equal(await look(), null)
    there = fcc
    write('exec sleep 20')
    assert.equal(await make(200)(), null)
    write('yes aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')
    assert.equal(await make()(), null)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('no answer is kept for minutes from its end on, and who cannot wait goes on without one', { skip: process.platform === 'win32' }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hfc-')), fcc = path.join(dir, 'fcc-worker'), count = path.join(dir, 'count')
  writeFileSync(fcc, `#!/bin/sh\necho "$*" >> '${count}'\nexec sleep 20\n`)
  chmodSync(fcc, 0o755)
  const asked = (): number => readFileSync(count, 'utf8').split('\n').length - 1
  let now = NOW
  try {
    const look = createFccCloud({ find: async () => fcc, env: { PATH: process.env.PATH ?? '' }, now: () => now, timeout: 1500 })
    const began = Date.now()
    assert.equal(await look(100), null)
    assert.ok(Date.now() - began < 1200)
    const whole = look()
    now += 20_000
    assert.equal(await whole, null)
    now += 170_000
    assert.equal(await look(), null)
    assert.equal(asked(), 1)
    now += 11_000
    await Promise.all([look(50), wait(300)])
    assert.equal(asked(), 2)
    await look()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
