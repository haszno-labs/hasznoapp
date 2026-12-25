import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BlueWaiting } from '../../types'
import { createStanding, farOf, projectOf, questionId, STANDS_MS } from './far'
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

test('what a panel works on goes out only with the second switch: the project by its name, the last line without keys', () => {
  const about = () => ({ project: 'Haszno', doing: 'Futtatom:\nTOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789' })
  const [panel] = farOf([agent(1, { state: 'working' })], [], [], true, about).panels
  assert.equal(panel!.project, 'Haszno')
  assert.match(panel!.doing!, /^Futtatom/)
  assert.doesNotMatch(panel!.doing!, /ghp_|\n/)
  assert.deepEqual(farOf([agent(1, { state: 'working' })], [], [], false, about).panels, [{ name: 'Claude Code', state: 'working' }])
})

test('no path goes out in the last line of a panel', () => {
  const line = (doing: string) => farOf([agent(1)], [], [], true, () => ({ doing })).panels[0]!.doing
  assert.equal(line('Read(/home/x/ugyfelek/lista.csv) és ~/p/b.ts'), 'Read(…/lista.csv) és …/b.ts')
  assert.equal(line('https://haszno.com/app/blue 3/4 kész'), 'https://haszno.com/app/blue 3/4 kész')
})

test('the project of a folder is the nearest known one, else the name of the folder; never the home folder', () => {
  const known = [{ name: 'Minden', path: '/home/x/p' }, { name: 'Haszno', path: '/home/x/p/haszno' }]
  assert.deepEqual(['/home/x/p/haszno/.worktrees/a', '/home/x/p/hasznoapp', '/home/x/egyeb', '/home/x', '/home/x/', '/', undefined].map((f) => projectOf(f, known, '/home/x')), ['Haszno', 'Minden', 'egyeb', undefined, undefined, undefined, undefined])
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
