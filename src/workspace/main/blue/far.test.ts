import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BlueWaiting } from '../../types'
import { createStanding, farOf, questionId, STANDS_MS } from './far'
import type { MachineAgent } from './machine'

const agent = (n: number, more: Partial<MachineAgent> = {}): MachineAgent => ({ id: `tmux:default:%${n}`, kind: 'claude', title: `✳ Ablak ${n}`, where: `a:0.${n} titkos-mappa`, folder: '/home/x/titkos-mappa', state: 'idle', ...more })
const asks = (n: number, more: Partial<BlueWaiting> = {}): BlueWaiting => ({ id: `tmux:default:%${n}`, title: `Ablak ${n}`, where: `a:0.${n} titkos-mappa`, kind: 'question', text: 'Kék legyen?', ...more })

test('a panel goes out as a name and a state; folder, place and panel id stay', () => {
  const agents = [agent(1, { state: 'working' }), agent(2), agent(3, { state: 'permission' }), agent(4, { kind: 'worker', state: 'running', title: 'fordítás' }), agent(5, { kind: 'worker', state: 'done' })]
  const far = farOf(agents, [asks(2)], [asks(2)], true)
  assert.deepEqual(far.panels, [{ name: 'Ablak 1', state: 'working' }, { name: 'Ablak 2', state: 'waiting' }, { name: 'Ablak 3', state: 'waiting' }, { name: 'fordítás', state: 'working' }])
  assert.deepEqual(far.questions, [{ id: questionId(asks(2)), name: 'Ablak 2', kind: 'question', text: 'Kék legyen?' }])
  assert.doesNotMatch(JSON.stringify(far), /titkos|tmux|%\d/)
})

test('without the second switch neither names nor words go out', () => {
  const far = farOf([agent(1, { state: 'working' })], [asks(1)], [asks(1)], false)
  assert.deepEqual([far.panels[0].name, far.questions[0].name, far.questions[0].text], ['Claude Code', 'Claude Code', null])
})

test('with too many panels those at rest give way', () => {
  const far = farOf([...Array.from({ length: 40 }, (_, i) => agent(i)), agent(99, { state: 'working' })], [], [], true)
  assert.equal(far.panels.length, 38)
  assert.equal(far.panels[0].name, 'Ablak 99')
})

test('a question calls the owner after it has stood a minute; other words are another question', () => {
  let now = 0
  const standing = createStanding(() => now)
  assert.deepEqual(standing([asks(1)]), [])
  now = STANDS_MS
  assert.deepEqual(standing([asks(1), asks(2)]), [asks(1)])
  now += 1
  assert.deepEqual(standing([asks(1, { text: 'Zöld legyen?' })]), [])
  assert.match(questionId(asks(1)), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.notEqual(questionId(asks(1)), questionId(asks(2)))
})
