import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BlueMachineRow } from './types'
import { orderOf, waitingNews } from './renderer/blue/fleet'

const row = (id: string, state: string): BlueMachineRow => ({ id, kind: 'claude', title: id, where: id, state, own: false, followed: false, repo: null, branch: null, changed: 0 })

test('the order changes only when a place does', () => {
  const rows = [row('a', 'working'), row('b', 'done')]
  assert.equal(orderOf(rows), orderOf([row('a', 'running'), row('b', 'idle')]))
  assert.notEqual(orderOf(rows), orderOf([row('a', 'question'), row('b', 'done')]))
  assert.notEqual(orderOf(rows), orderOf([row('a', 'working')]))
})

test('only an agent that newly waits is news', () => {
  const first = waitingNews(null, [row('a', 'question'), row('b', 'working')])
  assert.deepEqual(first.news, [])
  const next = waitingNews(first.waiting, [row('a', 'permission'), row('b', 'question')])
  assert.deepEqual(next.news, ['b'])
  assert.deepEqual(waitingNews(next.waiting, [row('a', 'question'), row('b', 'question')]).news, [])
})
