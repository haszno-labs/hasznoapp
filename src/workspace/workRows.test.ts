import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BlueWork, BlueWorkPull } from './types'
import { arrange, branchOf, countOf, filesOf, leftOver, linesOf, nameOf, pullUrl, pullWords, quietOf, startedAt, uncommittedOf } from './renderer/blue/workRows'

const work = (id: string, state: BlueWork['state'], more: Partial<BlueWork> = {}): BlueWork =>
  ({ id, name: id, repo: 'bolt', branch: `blue/${id}`, path: `/w/${id}`, madeAt: null, state, agent: null, looked: true, added: 0, removed: 0, files: 0, uncommitted: 0, pull: null, ...more })
const pull = (more: Partial<BlueWorkPull> = {}): BlueWorkPull => ({ repo: 'pelda/bolt', number: 91, state: 'open', checks: 'passed', ...more })
const ids = (works: BlueWork[]): string => works.map((w) => w.id).join('')

test('what waits stands first, then working, idle and closed, the newest first in each', () => {
  const works = [
    work('a', 'closed', { madeAt: '2026-12-25T10:00:00Z' }), work('b', 'idle'), work('c', 'working', { madeAt: '2026-12-23T10:00:00Z' }),
    work('d', 'working', { madeAt: '2026-12-24T10:00:00+02:00' }), work('e', 'waiting'), work('f', 'closed'), work('g', 'working', { madeAt: 'rossz' })
  ]
  assert.equal(ids(arrange(works, null)), 'edcgbaf')
  assert.equal(ids(works), 'abcdefg')
})

test('while a row is open nobody changes place, and what is new goes to the end', () => {
  const held = ['a', 'b', 'c']
  assert.equal(ids(arrange([work('c', 'waiting'), work('b', 'working'), work('a', 'closed')], held)), 'abc')
  assert.equal(ids(arrange([work('y', 'closed'), work('x', 'waiting'), work('c', 'waiting'), work('a', 'closed')], held)), 'acxy')
})

test('a pull request in words', () => {
  assert.equal(pullWords(pull({ state: 'draft', checks: 'no-checks' })), '#91 · vázlat')
  assert.equal(pullWords(pull({ checks: 'failed' })), '#91 · nyitva · hibás ellenőrzés')
  assert.equal(pullWords(pull({ checks: 'pending' })), '#91 · nyitva · az ellenőrzések még futnak')
  // What the checks said does not matter any more.
  assert.equal(pullWords(pull({ state: 'merged', checks: 'failed' })), '#91 · beolvasztva')
  assert.equal(pullWords(pull({ state: 'closed' })), '#91 · lezárva')
})

test('only a pull request on GitHub gets an address', () => {
  assert.equal(pullUrl(pull()), 'https://github.com/pelda/bolt/pull/91')
  assert.equal(pullUrl(pull({ repo: 'pelda/bolt.js_2' })), 'https://github.com/pelda/bolt.js_2/pull/91')
  for (const repo of ['', 'bolt', 'pelda/..', 'pelda/.', '../bolt', 'pelda/bolt/x', 'pelda/bolt?x', 'pelda/bolt#x', '@rossz.example/bolt', 'pelda/ bolt', 'pelda/bolt\n']) assert.equal(pullUrl(pull({ repo })), null, repo)
  for (const number of [0, -1, 1.5, NaN, Infinity]) assert.equal(pullUrl(pull({ number })), null, String(number))
})

test('"none yet" only once git has said so', () => {
  assert.equal(quietOf(work('a', 'idle')), 'még nincs')
  assert.equal(quietOf(work('a', 'idle', { looked: false })), 'még nem látszik')
  assert.equal(quietOf(work('a', 'idle', { uncommitted: 3 })), '3 fájl nincs commitolva')
})

test('what is written while a task goes out stays in the field', () => {
  assert.equal(leftOver('Folytasd', 'Folytasd'), '')
  assert.equal(leftOver('Folytasd, és a kosarat is', 'Folytasd'), 'Folytasd, és a kosarat is')
})

test('lines and files the Hungarian way, with a real minus sign', () => {
  assert.equal(linesOf(work('a', 'idle')), null)
  assert.deepEqual(linesOf(work('a', 'idle', { added: 260, removed: 67 })), { added: '+260', removed: '\u221267', spoken: '260 új sor, 67 törölt sor' })
  assert.deepEqual(linesOf(work('a', 'idle', { added: 0, removed: 12600 })), { added: '+0', removed: '\u221212\u00a0600', spoken: '0 új sor, 12\u00a0600 törölt sor' })
  assert.equal(uncommittedOf(work('a', 'idle')), '')
  assert.equal(uncommittedOf(work('a', 'idle', { uncommitted: 3 })), '3 fájl nincs commitolva')
  assert.equal(filesOf(work('a', 'idle', { files: 12 })), '12 fájl')
})

test('names, places and the number at work', () => {
  assert.equal(nameOf(work('a', 'idle', { name: '  ' })), 'Névtelen munkamenet')
  assert.equal(branchOf(work('a', 'idle')), 'bolt · blue/a')
  assert.equal(branchOf(work('a', 'idle', { branch: '' })), 'bolt')
  assert.equal(countOf([work('a', 'working'), work('b', 'waiting'), work('c', 'working')], 'working'), 2)
})

test('when it was started, in local time', () => {
  const now = new Date(2026, 11, 25, 14, 0)
  assert.match(startedAt(new Date(2026, 11, 25, 9, 5).toISOString(), now), /^Ma, 0?9:05$/)
  assert.match(startedAt(new Date(2026, 11, 24, 21, 30).toISOString(), now), /^Tegnap, 21:30$/)
  assert.match(startedAt(new Date(2026, 11, 22, 8, 0).toISOString(), now), /^december 22\., kedd, 0?8:00$/)
  assert.equal(startedAt(null, now), '')
  assert.equal(startedAt('rossz', now), '')
})
