import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BlueAgentState, BlueRun } from './types'
import { BODY_PATHS, clothesOf, WORN_PATHS } from './renderer/blue/buddies'
import { currentStand, endedStand, memberStand } from './renderer/blue/stands'

const at = '2026-12-28T08:00:00.000Z', now = Date.parse(at) + 3_600_000
const run = (o: Partial<BlueRun> = {}, blue: BlueAgentState = 'idle'): BlueRun => ({
  id: 'r', goal: 'Árak', createdAt: at, state: 'finished', shop: null, summary: null, messages: [], agents: [{ id: 'blue', name: 'BLUE', page: null, state: blue, pane: null }], survey: false, shopOnly: false, sawMachine: false, draft: null, ...o
})
const drafted: Partial<BlueRun> = { drafts: true, messages: [{ at, from: 'blue', to: 'blue', kind: 'save', text: 'home' }] }

test('a pill only for what the owner has to do or what went wrong', () => {
  assert.deepEqual((['working', 'waiting', 'done', 'blocked', 'idle', 'stopped'] as const).map((s) => [memberStand(s).sign, memberStand(s).tone]),
    [['working', undefined], ['question', 'wait'], ['done', undefined], ['question', 'bad'], ['idle', undefined], ['stopped', undefined]])
})
test('an ended conversation is quiet, unless its draft still waits for a look', () => {
  assert.deepEqual(endedStand(run(), now), { sign: 'done', word: 'Kész' })
  assert.deepEqual(endedStand(run({ state: 'stopped' }), now), { sign: 'stopped', word: 'Leállítva' })
  assert.equal(endedStand(run(drafted), now).word, 'Nézd át')
  assert.deepEqual([endedStand(run({ ...drafted, state: 'stopped' }), now)].map((s) => [s.word, s.tone]), [['Félbemaradt', 'bad']])
  assert.equal(endedStand(run(drafted), now + 24 * 3_600_000).tone, undefined)
})
test('the open one stands as BLUE does', () => {
  const open = run({ state: 'running' })
  assert.equal(currentStand(open, 'waiting').tone, 'wait')
  assert.equal(currentStand(open, 'thinking').sign, 'working')
  assert.equal(currentStand(open, 'rest').word, 'Várakozik')
  assert.equal(currentStand(run({ state: 'running' }, 'blocked'), 'rest').tone, 'bad')
  assert.equal(currentStand(run(), 'done').sign, 'done')
  // Its panel died; that somebody of the team still works does not hide it.
  for (const mood of ['rest', 'working'] as const) assert.deepEqual([currentStand(run({ state: 'running' }, 'stopped'), mood)].map((s) => [s.word, s.tone]), [['Leállt', 'bad']])
  const starting = run({ state: 'running', agents: [] })
  assert.equal(currentStand(starting, 'thinking').word, 'Dolgozik')
  assert.equal(currentStand(starting, 'rest').word, 'Leállt')
})
test('everybody has clothes of their own, and keeps them when others come', () => {
  const names = ['Akció oldal', 'Főoldal', 'Bögrék oldal', 'Főoldal', 'a', 'b', 'c', 'd', 'e', 'f', 'g']
  const all = clothesOf(names)
  assert.equal(new Set(all).size, WORN_PATHS.length)
  assert.deepEqual(clothesOf(names.slice(0, 3)), all.slice(0, 3))
  assert.equal(clothesOf([...names, 'h']).length, 12)
  // Every pixel has a colour.
  assert.ok([...BODY_PATHS, ...WORN_PATHS.flat()].every((p) => p.fill && p.d))
})
