import assert from 'node:assert/strict'
import test from 'node:test'
import { createReporter, type ReportEvent } from './report'

test('reports names in batches, and never a name Haszno would refuse', async () => {
  const sent: ReportEvent[][] = []
  const reporter = createReporter(async (events) => { sent.push(events) })
  reporter.note({ kind: 'refused', target: 'start_agent', who: 'blue' })
  reporter.note({ kind: 'refused', target: 'Not a tool name!', who: 'blue' })
  reporter.note({ kind: 'run', target: 'finished', who: 'owner' })
  for (let i = 0; i < 60; i++) reporter.note({ kind: 'failed', target: 'haszno_webshop_publish', who: 'worker' })
  await reporter.flush()
  assert.deepEqual(sent.map((batch) => batch.length), [20, 20, 20, 2])
  assert.deepEqual(sent[0]![0], { kind: 'refused', target: 'start_agent', who: 'blue' })
  assert.ok(sent.flat().every((event) => /^[a-z][a-z0-9_]*$/.test(event.target)))
  await reporter.flush()
  assert.equal(sent.length, 4)
})

test('a report that cannot be sent is dropped, without an error for the work', async () => {
  let tries = 0
  const reporter = createReporter(async () => { tries++; throw new Error('offline') })
  reporter.note({ kind: 'run', target: 'stopped', who: 'phone' })
  await reporter.flush()
  await reporter.flush()
  assert.equal(tries, 1)
})
