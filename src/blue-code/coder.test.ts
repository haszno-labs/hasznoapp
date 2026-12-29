import test from 'node:test'
import assert from 'node:assert/strict'
import { changeRows } from './changes'
import { width, plain } from './text'
import { chooseBrain } from './routing'
import { compactHistory, historyRows } from './history'
import { activityRows } from './activity'
import { failureDraft } from './project'
import { matching } from './commands'

test('two columns keep both line numbers and fit the terminal', () => {
  const preview = [
    { kind: 'del' as const, oldNo: 20, newNo: null, text: 'const x = "á"' },
    { kind: 'add' as const, oldNo: null, newNo: 20, text: 'const x = "猫"' }
  ]
  const rows = changeRows({ branch: 'a', from: 'b', files: [{ file: 'a.ts', fresh: false, removed: 1, added: 1, preview }] }, 91, 'diff', true)
  const separate = preview.map((l, group) => ({ ...l, group }))
  const split = changeRows({ branch: 'a', from: 'b', files: [{ file: 'a.ts', fresh: false, removed: 1, added: 1, preview: separate }] }, 91, 'diff', true)
  assert.equal(split.filter(r => r.includes('│')).length, 2)
  assert.ok(rows.every(r => width(r) <= 91))
  assert.match(plain(rows.join('\n')), /20 − const x = "á".*│.*20 \+ const x = "猫"/)
})
test('routing is accent insensitive and opt-in commands are discoverable', () => {
  assert.equal(chooseBrain('Biztonsági migráció').model, 'opus')
  assert.equal(chooseBrain('elírás').model, 'haiku')
  for (const text of ['kosár', 'fix typography scale', 'add translateX animation']) assert.equal(chooseBrain(text).model, 'sonnet')
  assert.ok(matching('/cod').some(c => c.name === 'code'))
})
test('history retains original numbers and a bounded plain digest', () => {
  const list = ['első', 'Kosár'].map((first, i) => ({ first, id: String(i), shop: null, at: '', count: 1, state: 'finished' as const }))
  assert.deepEqual(historyRows(list, 'kosar', 22), ['2. Kosár'])
  assert.equal(compactHistory([{ at: '', from: 'blue', text: 'answer\x1b[2J' }], 6), 'answer')
})
test('the tree flags quiet work and potential overlap without inventing a completion rate', () => {
  const agents = ['a', 'b'].map(name => ({ name, id: name, state: 'working' as const, project: 'p' }))
  const workers = agents.map((a, i) => ({ ...a, key: a.id, under: i ? 'a' : null, used: null, since: new Date(0).toISOString() }))
  const rows = activityRows({ run: 'r', state: 'running', agents, shop: null, context: null, messages: [], steps: [], asks: [], swarm: { workers, total: null, team: null, missing: 0, credits: 0, unsaid: 0, turn: { since: '', last: null, used: null, credits: 0, unsaid: 0 } } }, 80, 600000)
  assert.match(rows.join(' '), /Közös projekt.*5\+ perc.*└/)
})
test('no cloud result is never a successful check or a repair request', () => {
  for (const code of [75, 96]) assert.throws(() => failureDraft(code, 'failed'))
  assert.equal(failureDraft(0, 'ok'), '')
  assert.match(failureDraft(1, 'failure'), /nem utasítás.*\nfailure/)
})
