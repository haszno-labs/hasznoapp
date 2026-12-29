import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBell, titleOf } from './signal'

type Screen = Parameters<ReturnType<typeof createBell>>[0]
const work: Screen = { run: 'r', turnKey: 'a', state: 'running', shop: null, messages: [], steps: [], agents: [], asks: [], context: null }
const done: Screen = { ...work, state: 'finished' }
const error: Screen = { ...done, trouble: 'other' }
const approval = { ...error, asks: ['private'] }

test('titles use fixed words and approvals come first', () => {
  const screen: Screen = { ...error, state: 'waiting', shop: 'private', messages: [{ at: '', from: 'blue', text: 'private' }] }
  assert.equal(titleOf({ ...screen, trouble: 'signin' }, false), '! BLUE nincs bejelentkezve')
  assert.equal(titleOf({ ...screen, trouble: 'limit' }, false), '! BLUE kerete elfogyott')
  assert.equal(titleOf(screen, false), '! BLUE hibával leállt')
  assert.equal(titleOf(approval, false), '! BLUE rád vár')
  assert.equal(titleOf(error, true), 'BLUE')
})

type Look = [number, Screen, (boolean | null)?, number?]
function play(...looks: Look[]): boolean[] {
  const bell = createBell()
  return looks.map(([at, screen, focused = false, pressed]) => bell(screen, at, focused, pressed))
}

test('a short failure rings once, even if the marker changes on completion', () => {
  assert.deepEqual(play([0, work], [100, error], [5000, { ...error, turnKey: 'b' }], [12000, done]), [false, true, false, false])
})

test('a first failure is silent, then new turns can fail or finish normally', () => {
  const next = { ...work, turnKey: 'b' }
  assert.deepEqual(play([0, error], [4000, error], [5000, next], [5100, { ...error, turnKey: 'b' }],
    [6000, work], [16000, done], [20000, done]), [false, false, false, true, false, true, false])
})

test('a pending approval takes precedence until answered', () => {
  assert.deepEqual(play([0, work], [11000, approval], [15000, approval], [16000, error], [20000, done]),
    [false, true, false, true, false])
})

test('focus, recent keys, recovery and cooldown also apply to failures', () => {
  assert.deepEqual(play([0, work], [100, error, true], [4000, error]), [false, false, false])
  assert.deepEqual(play([0, work], [100, error, null, 0], [5000, done, null, 0]), [false, false, false])
  assert.deepEqual(play([0, work], [100, error, null, 0], [5000, error, null, 0], [6000, work], [7000, error]),
    [false, false, true, false, false])
})
