import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CodeScreen } from '../workspace/main/blue/control'
import { matching, menuChoices } from './commands'
import { agentChoices, pickRows } from './pick-agent'
import { plain, width } from './text'

const agents: CodeScreen['agents'] = [
  { id: 'tmux:default:%4', name: 'Tesztek', project: 'munka', state: 'working' },
  { id: null, name: 'Panni', project: null, state: 'waiting' },
  { id: 'tmux:default:%5', name: 'Kosár', project: 'Áruház', state: 'idle' },
  { id: 'tmux:default:%6', name: 'Bolt', project: 'munka', state: 'waiting' }
]

test('waiting first, keeping screen numbers even without a panel or after filtering', () => {
  const numbers = (q: string) => agentChoices(agents, q).map(c => c.number)
  assert.deepEqual(numbers(''), [2, 4, 1, 3])
  assert.deepEqual(numbers(' MUNKA '), [4, 1])
  assert.deepEqual(numbers('kosar'), [3])
  assert.deepEqual(numbers('aruhaz'), [3])
  assert.deepEqual(numbers('nincs'), [])
  const rows = pickRows(agentChoices(agents, ''), 0, 60, 4).map(plain)
  assert.match(rows[0]!, /^▸ 2\. P Panni  ! rád vár/)
  assert.ok(rows[2]!.includes('1. T Tesztek  munka'))
})

test('the marked agent stays visible even in a single row', () => {
  const list = agentChoices(Array.from({ length: 40 }, (_, i) => ({ ...agents[i % 4]!, name: 'Á🚀界'.repeat(50) })), '')
  for (const columns of [29, 30, 60, 120]) for (const most of [1, 2, 12]) for (const at of [0, 19, 39]) {
    const rows = pickRows(list, at, columns, most)
    assert.equal(rows.length, most)
    assert.ok(rows.every(row => width(row) <= columns))
    assert.ok(rows.some(row => plain(row).startsWith(`▸ ${list[at]!.number}. `)))
  }
  assert.deepEqual(pickRows(list, 0, 30, 0), [])
  assert.match(plain(pickRows([], 0, 29, 1)[0]!), /Nincs találat/)
})

test('the live menu omits aliases while the full catalog still matches them', () => {
  const names = menuChoices('/').map(c => c.name)
  assert.deepEqual(names.slice(0, 4), ['claude', 'plan', 'agents', 'agent'])
  for (const alias of ['model', 'history']) {
    assert.ok(!names.includes(alias))
    assert.equal(matching('/' + alias)[0]?.name, alias)
  }
  assert.ok(names.includes('modell') && names.includes('korabbi'))
})
