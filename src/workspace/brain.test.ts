import assert from 'node:assert/strict'
import { test } from 'node:test'
import { brainFlags, brainOf, EFFORTS, MODELS, parseBrain, RECOMMENDED } from './brain'

test('Opus with medium effort is recommended', () => assert.deepEqual(RECOMMENDED, { model: 'opus', effort: 'medium' }))
test('only known words are taken', () => {
  for (const model of MODELS) for (const effort of EFFORTS) assert.deepEqual(brainOf(`${model} ${effort}`), { model, effort })
  for (const bad of ['', 'opus', 'opus  high', 'opus high x', 'opus; rm high', '--help high', 'opus ultracode', 'toString low']) assert.equal(brainOf(bad), null, bad)
  for (const bad of [null, undefined, 1, 'opus', [], { model: 'opus' }, { model: ['opus'], effort: 'low' }]) assert.equal(parseBrain(bad), null)
})
test('Claude Code is told only what its version knows', () => {
  const x = { model: 'opus', effort: 'xhigh' } as const
  assert.deepEqual(brainFlags(RECOMMENDED, '2.1.358 (Claude Code)'), ['--model', 'opus', '--effort', 'medium'])
  assert.deepEqual(brainFlags(x, '2.1.111'), ['--model', 'opus', '--effort', 'xhigh'])
  assert.deepEqual(brainFlags(x, '2.1.110'), ['--model', 'opus', '--effort', 'high'])
  assert.deepEqual(brainFlags(x, '2.1.71'), ['--model', 'opus'])
  assert.deepEqual(brainFlags(x, ''), ['--model', 'opus'])
  assert.deepEqual(brainFlags({ model: 'own', effort: 'max' }, '2.1.358'), [])
})
