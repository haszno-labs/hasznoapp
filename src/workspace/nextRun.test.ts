import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { nextRun, nextRunText } from './renderer/blue/nextRun'

// 28 December 2026 is a Monday.
const at = (day: number, h: number, m = 0): Date => new Date(2026, 11, day, h, m)
const task = (o: Partial<Parameters<typeof nextRun>[0]> = {}): Parameters<typeof nextRun>[0] => ({ on: true, days: [1, 2, 3, 4, 5], time: '08:30', lastAt: null, ...o })
const words = (o: Partial<Parameters<typeof nextRun>[0]>, now: Date): string | null => { const next = nextRun(task(o), now); return next && nextRunText(next, now) }

test('the next run is told in words, by the calendar', () => {
  assert.equal(words({}, at(28, 7)), 'Ma 8:30')
  assert.equal(words({}, at(28, 10, 24)), 'Holnap 8:30')
  assert.equal(words({ time: '00:05' }, at(28, 23, 59)), 'Holnap 0:05')
  assert.equal(words({ days: [5], time: '14:00' }, at(28, 10)), 'Pénteken 14:00')
  assert.equal(words({ days: [0] }, at(28, 10)), 'Vasárnap 8:30')
  // Seven days away it is the same day's name again.
  assert.equal(words({ days: [1], time: '07:30' }, at(28, 10)), 'Jövő hétfőn 7:30')
})

test('it does not run twice on one day, and not at all while it is off', () => {
  // It ran this morning, then its time was moved to the evening.
  assert.equal(words({ time: '20:00', lastAt: at(28, 8, 30).toISOString() }, at(28, 10)), 'Holnap 20:00')
  assert.equal(nextRun(task({ on: false }), at(28, 7)), null)
  assert.equal(nextRun(task({ days: [] }), at(28, 7)), null)
  assert.equal(nextRun(task({ time: '' }), at(28, 7)), null)
})
