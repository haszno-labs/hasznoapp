import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BlueMessage, BlueRun } from './types'
import { dayLabel, timeline } from './renderer/blue/timelineDays'

// Local times, so that the days are the same in every time zone.
const at = (day: number, hour = 10): string => new Date(2026, 11, day, hour).toISOString()
const msg = (iso: string, from: string, to: string, text: string, kind: BlueMessage['kind'] = 'message'): BlueMessage => ({ at: iso, from, to, kind, text })
const run = (id: string, goal: string, day: number, messages: BlueMessage[], summary: string | null = null): BlueRun => ({
  id, goal, createdAt: at(day), state: 'finished', shop: null, summary, messages, agents: [{ id: 'a1', name: 'Kata', page: 'home', state: 'done', pane: null }], survey: false, shopOnly: false, sawMachine: false, draft: null
})
const now = new Date(2026, 11, 24, 18).getTime()
const old = run('old', 'Árak átnézése', 22, [msg(at(22, 11), 'blue', 'a1', 'Nézd meg a kávét.'), msg(at(23, 9), 'a1', 'home', 'home', 'save')], 'Két ár alacsony.')
const current = run('now', 'Karácsonyi főoldal', 24, [msg(at(24), 'owner', 'blue', 'Karácsonyi főoldal'), msg(at(24, 12), 'blue', 'owner', 'Kész a vázlat.')])

test('days go backwards, a conversation is on every day it had something', () => {
  const days = timeline(current, [old], '', now)
  assert.deepEqual(days.map((d) => [d.key, d.talks.map((t) => t.run.id)]), [['2026-12-24', ['now']], ['2026-12-23', ['old']], ['2026-12-22', ['old']]])
  assert.deepEqual(days.map((d) => d.label).slice(0, 2), ['Ma', 'Tegnap'])
  assert.deepEqual(days.map((d) => d.talks[0]!.last), [true, true, false])
  assert.equal(days[0]!.talks[0]!.current, true)
  // The request is the title, not an event of its own.
  assert.deepEqual(days[0]!.talks[0]!.events.map((e) => e.who), ['BLUE → Te'])
  assert.equal(days[1]!.talks[0]!.events[0]!.text, 'Vázlatot mentett: főoldal')
})
test('search ignores accents and case; a message hit keeps only the hits', () => {
  assert.deepEqual(timeline(current, [old], 'ARAK', now).flatMap((d) => d.talks.map((t) => t.events.length)), [1, 1])
  const hit = timeline(current, [old], 'kavet', now)
  assert.deepEqual(hit.map((d) => d.key), ['2026-12-22'])
  assert.equal(hit[0]!.talks[0]!.events.length, 1)
  assert.deepEqual(timeline(current, [old], 'nincs ilyen', now), [])
})
test('the label names the year only when it is another one', () => {
  assert.doesNotMatch(dayLabel(new Date(2026, 0, 5), new Date(now)), /2026/)
  assert.match(dayLabel(new Date(2025, 0, 5), new Date(now)), /2025/)
})
