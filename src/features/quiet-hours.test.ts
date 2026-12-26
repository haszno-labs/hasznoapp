import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isQuiet, isQuietChoice, quietEnded, quietLabel } from './quiet-hours'

// Local times: these hold in every time zone the tests run in.
const at = (day: number, h: number, m = 0, month = 11): Date => new Date(2026, month, day, h, m)

test('quiet hours go over midnight; the first minute counts, the last hour is over at its start', () => {
  assert.deepEqual([at(24, 21, 59), at(24, 22), at(24, 23, 59), at(25, 0), at(25, 6, 59), at(25, 7), at(25, 12)].map((t) => isQuiet('22-7', t)), [false, true, true, true, true, false, false])
  assert.deepEqual([at(24, 20), at(25, 7, 59), at(25, 8)].map((t) => isQuiet('20-8', t)), [true, true, false])
  assert.equal(isQuiet('off', at(24, 23)), false)
})

test('they end once, at the first look after them', () => {
  assert.equal(quietEnded('22-7', at(25, 6, 59), at(25, 7)), true)
  assert.equal(quietEnded('22-7', at(25, 7), at(25, 7, 1)), false)
  assert.equal(quietEnded('22-7', at(24, 23), at(25, 3)), false, 'still quiet')
  assert.equal(quietEnded('off', at(24, 23), at(25, 9)), false)
})

test('a computer that slept through them, or through several days, wakes after their end', () => {
  assert.equal(quietEnded('22-7', at(24, 21), at(25, 9)), true)
  assert.equal(quietEnded('22-7', at(20, 15), at(25, 9)), true)
  // Slept from morning till evening: no quiet hour in between.
  assert.equal(quietEnded('22-7', at(25, 9), at(25, 21)), false)
})

test('the clock change moves nothing: the hands decide', () => {
  // The nights of the last Sundays of March and October (Europe): one hour is missing, one comes twice.
  for (const [month, day] of [[2, 29], [9, 25]] as const) {
    assert.deepEqual([at(day - 1, 22, 0, month), at(day, 1, 30, month), at(day, 3, 30, month), at(day, 6, 59, month), at(day, 7, 0, month)].map((t) => isQuiet('22-7', t)), [true, true, true, true, false])
    assert.equal(quietEnded('22-7', at(day, 6, 59, month), at(day, 7, 0, month)), true)
    // Every minute of the night, as the timer meets them: it ends exactly once.
    let ends = 0, quiet = 0
    for (let t = at(day - 1, 21, 0, month).getTime(), end = at(day, 10, 0, month).getTime(); t < end; t += 60_000) {
      if (quietEnded('22-7', new Date(t), new Date(t + 60_000))) ends++
      if (isQuiet('22-7', new Date(t))) quiet++
    }
    const shift = at(day, 12, 0, month).getTimezoneOffset() - at(day - 1, 12, 0, month).getTimezoneOffset()
    assert.deepEqual([ends, quiet], [1, 9 * 60 + shift])
  }
})

test('labels, and only known choices', () => {
  assert.deepEqual([quietLabel('off'), quietLabel('22-7')], ['Ki', '22:00–7:00'])
  assert.deepEqual(['off', '20-8', '22-8', '1-2', 22, null].map(isQuietChoice), [true, true, true, false, false, false])
})
