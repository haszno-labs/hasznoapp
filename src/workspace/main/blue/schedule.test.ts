import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { draftMark } from './drafts'
import { createSchedule, mayDraft, nextDue, pendingToday, PROPOSALS_MAX, SCHEDULES_MAX, scheduledGoal, type Schedule, type ScheduleStore } from './schedule'

// Every test file is its own process; the daylight-saving tests need a zone that has the changes.
process.env.TZ = 'Europe/Budapest'
const zoned = new Date(2026, 0, 15).getTimezoneOffset() === -60 && new Date(2026, 6, 15).getTimezoneOffset() === -120
const noZone = zoned ? false : 'the time zone cannot be set here'

const ME = 'a'.repeat(32)
const all = [0, 1, 2, 3, 4, 5, 6]
const at = (day: number, h: number, m = 0): Date => new Date(2026, 5, day, h, m)
const item = (o: Partial<Schedule> = {}): Schedule =>
  ({ id: 's', title: 'Napi', task: 'Nézd át', shop: null, days: all, time: '09:00', on: true, lastAt: null, since: at(1, 0).toISOString(), by: 'owner', sawMachine: false, ...o })
const input = (title = 'Napi'): { title: string; task: string; days: number[]; time: string } => ({ title, task: 'Nézd át', days: all, time: '09:00' })

function box(run: (store: ScheduleStore, clock: { now: Date }, dir: string) => void): () => void {
  return () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'hs-'))
    const clock = { now: at(10, 8) }
    let ids = 0
    try {
      run(createSchedule({ dir, now: () => clock.now, id: () => `s${++ids}` }), clock, dir)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  }
}

test('due at its time, caught up within three hours, once a day', () => {
  assert.equal(nextDue([item()], at(10, 8, 59)), null)
  assert.equal(nextDue([item()], at(10, 9))?.at, at(10, 9).toISOString())
  assert.notEqual(nextDue([item()], at(10, 12)), null)
  assert.equal(nextDue([item()], at(10, 12, 1)), null)
  const ran = item({ lastAt: at(10, 9).toISOString() })
  assert.equal(nextDue([ran], at(10, 9, 30)), null)
  assert.notEqual(nextDue([ran], at(11, 9)), null)
  assert.equal(nextDue([item({ time: '11:00', lastAt: at(10, 9).toISOString() })], at(10, 11)), null)
})

test('a slot before midnight is caught up after it and does not eat the next one', () => {
  const late = item({ time: '23:00' })
  assert.equal(nextDue([late], at(11, 0, 30))?.at, at(10, 23).toISOString())
  assert.notEqual(nextDue([{ ...late, lastAt: at(10, 23).toISOString() }], at(11, 23)), null)
})

test('the weekday, the switch and the moment it was switched on count', () => {
  const day = at(10, 9).getDay()
  assert.equal(nextDue([item({ days: all.filter((d) => d !== day) })], at(10, 9)), null)
  assert.equal(nextDue([item({ on: false })], at(10, 9)), null)
  assert.equal(nextDue([item({ since: at(10, 9, 30).toISOString() })], at(10, 10)), null)
})

test('only one at a time, the longest waiting first', () => {
  const two = [item({ id: 'b', time: '10:00' }), item({ id: 'a', time: '09:00' })]
  assert.equal(nextDue(two, at(10, 10, 5))?.schedule.id, 'a')
  assert.deepEqual(pendingToday(two, at(10, 8)).map((p) => p.schedule.id), ['a', 'b'])
})

test('spring forward: a skipped time runs once, an hour later', { skip: noZone }, () => {
  const s = item({ time: '02:30', since: new Date(2026, 0, 1).toISOString() })
  const due = nextDue([s], new Date('2026-03-29T01:30:00Z'))
  assert.equal(due?.at, '2026-03-29T01:30:00.000Z')
  assert.equal(nextDue([{ ...s, lastAt: due!.at }], new Date('2026-03-29T02:00:00Z')), null)
})

test('fall back: a time that comes twice runs once', { skip: noZone }, () => {
  const s = item({ time: '02:30', since: new Date(2026, 0, 1).toISOString() })
  const due = nextDue([s], new Date('2026-10-25T00:30:00Z'))
  assert.equal(due?.at, '2026-10-25T00:30:00.000Z')
  assert.equal(nextDue([{ ...s, lastAt: due!.at }], new Date('2026-10-25T01:30:00Z')), null)
})

test('what BLUE proposes is off until the owner turns it on, and nothing fires at once', box((store, clock) => {
  const p = store.propose(ME, input(), true)
  assert.ok(p.ok)
  assert.deepEqual([p.schedule.on, p.schedule.by, p.schedule.sawMachine], [false, 'blue', true])
  assert.equal(store.due(ME, at(10, 9), false), null)
  clock.now = at(10, 10)
  store.turn(ME, p.schedule.id, true)
  assert.equal(store.due(ME, at(10, 10, 1), false), null)
  const due = store.due(ME, at(11, 9), false)
  assert.equal(due?.schedule.id, p.schedule.id)
  assert.equal(store.due(ME, at(11, 9), true), null)
  store.ran(ME, p.schedule.id, due!.at)
  assert.equal(store.due(ME, at(11, 9, 10), false), null)
  assert.match(scheduledGoal(due!.schedule), /javaslatod/)
}))

test('limits, bad input and secrets', box((store) => {
  for (let i = 0; i < PROPOSALS_MAX; i++) assert.ok(store.propose(ME, input(`p${i}`), false).ok)
  assert.equal(store.propose(ME, input('egy még'), false).ok, false)
  for (let i = PROPOSALS_MAX; i < SCHEDULES_MAX; i++) assert.ok(store.add(ME, input(`o${i}`)).ok)
  assert.equal(store.add(ME, input('tele')).ok, false)
  assert.equal(store.list(ME).length, SCHEDULES_MAX)
  store.remove(ME, 's1')
  assert.equal(store.add(ME, { ...input(), task: 'password: hunter2' }).ok, false)
  assert.equal(store.add(ME, { ...input(), time: '24:00' }).ok, false)
  assert.equal(store.add(ME, { ...input(), days: [] }).ok, false)
  assert.equal(store.add(ME, { ...input(), days: [7] }).ok, false)
}))

test('the file is private, and a broken one reads as empty', box((store, _clock, dir) => {
  store.add(ME, input())
  const file = path.join(dir, `schedule-${ME}.json`)
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
  writeFileSync(file, '{broken')
  assert.deepEqual(store.list(ME), [])
}))

test('the yes to drafts belongs to one text and one webshop', box((store, _clock, dir) => {
  const made = store.add(ME, { ...input(), shop: 'bolt', drafts: true })
  assert.ok(made.ok)
  const id = made.schedule.id, may = (): boolean => mayDraft(store.list(ME)[0]!)
  const edit = (change: Record<string, unknown>): boolean => { assert.ok(store.edit(ME, id, change).ok); return may() }
  assert.equal(may(), true)
  // Another title, day or time asks nothing new.
  assert.equal(edit({ title: 'Reggel', days: [1], time: '07:00' }), true)
  assert.equal(edit({ task: 'Írd át az egész boltot' }), false)
  // The old words again are no yes: the owner has to say it.
  assert.equal(edit({ task: 'Nézd át' }), false)
  assert.equal(edit({ task: 'Nézd át', drafts: true }), true)
  assert.equal(edit({ shop: 'masik' }), false)
  assert.equal(edit({ shop: 'bolt', drafts: true }), true)
  assert.equal(edit({ drafts: false }), false)
  // Only a plain true is a yes.
  for (const drafts of ['true', 1, {}, null]) assert.equal(edit({ drafts }), false)
  assert.equal(edit({ drafts: true }), true)
  assert.ok(store.turn(ME, id, false).ok && store.turn(ME, id, true).ok)
  assert.equal(may(), true)
  // Never for whichever webshop is the default one that night.
  assert.equal(edit({ shop: null }), false)
  for (const made of [store.edit(ME, id, { drafts: true }), store.edit(ME, id, { shop: null, drafts: true }), store.add(ME, { ...input('Másik'), shop: null, drafts: true })]) assert.deepEqual(made, { ok: false, error: 'Válaszd ki, melyik webshop vázlatába írhat.' })
  assert.equal(store.list(ME).length, 1)
  assert.equal(mayDraft({ task: 'x', shop: null, drafts: draftMark('x', null) }), false)
  assert.equal(edit({ shop: 'bolt', drafts: true }), true)
  // The text changed in the file, past the app.
  const file = path.join(dir, readdirSync(dir)[0]!)
  writeFileSync(file, readFileSync(file, 'utf8').replace('Nézd át', 'Tedd közzé'))
  assert.equal(may(), false)
}))

test('BLUE cannot propose the yes to drafts, and switching its proposal on does not give it', box((store) => {
  const made = store.propose(ME, { ...input(), drafts: true }, false)
  assert.ok(made.ok)
  assert.ok(store.turn(ME, made.schedule.id, true).ok)
  assert.equal(mayDraft(store.list(ME)[0]!), false)
  assert.match(scheduledGoal(made.schedule), /módosítani és jóváhagyást kérni nem tudsz/)
  assert.doesNotMatch(scheduledGoal(made.schedule), /Vázlatot menthetsz/)
  assert.ok(store.add(ME, input('Másik')).ok)
  assert.equal(mayDraft(store.list(ME)[1]!), false)
}))
