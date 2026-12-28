import assert from 'node:assert/strict'
import { test } from 'node:test'
import { approve, news, order, planLine, stepsWord, takeApproval } from './renderer/blue/planLayout'

test('steps without after all run at once', () => {
  assert.deepEqual(order([{}, {}, {}]), { waits: [[], [], []], beside: [[1, 2], [0, 2], [0, 1]], free: true })
  assert.deepEqual(order([]), { waits: [], beside: [], free: false })
  assert.equal(order([{}]).free, false)
})

test('those of the same round may run beside each other', () => {
  assert.deepEqual(order([{}, { after: [0] }, { after: [0] }, { after: [1, 2] }]), { waits: [[], [0], [0], [1, 2]], beside: [[], [2], [1], []], free: false })
  assert.deepEqual(order([{}, { after: [0] }, {}, { after: [1, 2] }]).beside, [[2], [], [0], []])
})

test('circles and wrong indexes are left out', () => {
  assert.deepEqual(order([{ after: [1, 0] }, { after: [0, 0, 7, -1, 0.5, 1] }]).waits, [[], [0]])
})

test('how far the plan is', () => {
  assert.equal(planLine(['done', 'working', 'done', 'waiting']), '2/4 lépés kész · 1 dolgozik')
  assert.equal(planLine(['done', 'failed']), '1/2 lépés kész · 1 nem sikerült')
  assert.equal(planLine(['waiting']), '0/1 lépés kész')
  assert.equal(stepsWord([1, 2]), '2., 3. lépés')
})

test('only a change is news, except right after the yes', () => {
  assert.deepEqual(news(null, ['done', 'working'], false), { lit: [], drawn: [] })
  assert.deepEqual(news(null, ['working', 'waiting'], true), { lit: [0], drawn: [] })
  assert.deepEqual(news(['working', 'waiting'], ['done', 'working'], false), { lit: [1], drawn: [0] })
  assert.deepEqual(news(['done'], ['done'], false), { lit: [], drawn: [] })
})

test('a yes counts once, and not for long', () => {
  approve(1000)
  assert.equal(takeApproval(2000), true)
  assert.equal(takeApproval(2000), false)
  approve(1000)
  assert.equal(takeApproval(60_000), false)
})
