import assert from 'node:assert/strict'
import { test } from 'node:test'
import { approve, layout, news, takeApproval } from './renderer/blue/planLayout'

const keys = (steps: { after?: number[] }[]) => layout(steps).columns.map((c) => c.map((x) => x.key))

test('steps without after stand in one column, in their order', () => {
  assert.deepEqual(keys([{}, {}, {}]), [['s0', 's1', 's2']])
  assert.deepEqual(keys([]), [])
})

test('a step stands after the last one it waits for', () => {
  assert.deepEqual(keys([{}, { after: [0] }, {}, { after: [1, 2] }]), [['s0', 's2'], ['s1', 'p2-3-1'], ['s3']])
  assert.deepEqual(layout([{}, { after: [0] }, {}, { after: [1, 2] }]).links, [['s0', 's1'], ['s1', 's3'], ['s2', 'p2-3-1', 's3']])
})

test('circles and wrong indexes are left out', () => {
  const l = layout([{ after: [1, 0] }, { after: [0, 0, 7, -1, 0.5, 1] }])
  assert.deepEqual(l.waits, [[], [0]])
  assert.deepEqual(l.links, [['s0', 's1']])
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
