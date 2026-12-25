import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BlueWorkflow, BlueWorkflowAgent } from './types'
import { flowLine, lasted, phaseState } from './renderer/blue/workflowModel'

const phase = (...states: BlueWorkflowAgent['state'][]): BlueWorkflow['phases'][number] => ({ title: 'F', agents: states.map((state, i) => ({ name: `A${i}`, state, free: true, write: false })) })
const flow = (state: BlueWorkflow['state'], ...phases: BlueWorkflow['phases']): BlueWorkflow => ({ id: 'x', title: 'T', state, startedAt: '2026-12-25T10:00:00.000Z', endedAt: null, phases })

test('how a phase stands', () => {
  assert.deepEqual([phase('waiting', 'waiting'), phase('working', 'done'), phase('done', 'waiting'), phase('done', 'failed'), phase('failed', 'stopped'), phase('skipped', 'skipped')].map((p) => phaseState(p, 'running')), ['waiting', 'working', 'working', 'done', 'failed', 'waiting'])
})
test('the phase in which the stop fell is neither done nor failed', () => {
  assert.deepEqual([phase('done', 'done'), phase('done', 'stopped'), phase('failed', 'stopped'), phase('done', 'failed')].map((p) => phaseState(p, 'stopped')), ['done', 'waiting', 'waiting', 'done'])
  // One that was stopped alone does not hold the others up.
  assert.equal(phaseState(phase('done', 'stopped'), 'running'), 'done')
})
test('the line under the title', () => {
  assert.equal(flowLine(flow('running', phase('done', 'done'), phase('working', 'waiting'))), '2/2. fázis · 2/4 ügynök kész')
  assert.equal(flowLine(flow('running', phase('done', 'working'))), '1/2 ügynök kész')
  assert.equal(flowLine(flow('stopped', phase('done', 'stopped'), phase('skipped'))), 'Leállítva · 1/3 ügynök kész')
  assert.equal(flowLine(flow('failed', phase('failed'))), 'Nem sikerült · 0/1 ügynök kész')
})
test('how long it took', () => {
  const at = (s: number): string => new Date(Date.parse('2026-12-25T10:00:00.000Z') + s * 1000).toISOString()
  assert.deepEqual([0, 59, 134, 3900].map((s) => lasted(at(0), at(s))), ['0 mp', '59 mp', '2 p 14 mp', '1 ó 5 p'])
  assert.equal(lasted(at(5), at(0)), '0 mp')
})
