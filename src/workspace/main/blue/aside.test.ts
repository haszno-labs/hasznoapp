import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAside, HEAD, LONG, PART } from './aside'
import { ok, refused } from './gate'

const LIST = JSON.stringify(Array.from({ length: 900 }, (_, i) => ({ id: 1000 + i, name: i === 700 ? 'Piros bögre' : `Termék ${i}`, stock: i })))
const text = (r: { content: { text?: string }[] }): string => r.content[0]!.text!

test('a long answer is kept aside, and found again by words or part by part', () => {
  const aside = createAside()
  assert.ok(LIST.length > LONG)
  const head = text(aside.fit('haszno_list', ok(LIST)))
  assert.ok(head.length < HEAD + 700)
  assert.equal(head.includes('Piros'), false)
  const id = /kept as "(r\d+)"/.exec(head)![1]!
  const found = text(aside.look({ id, words: 'piros bögrét' }))
  assert.match(found, /"id":1700,"name":"Piros bögre"/)
  assert.ok(found.length < PART + 200)
  const parts = Math.ceil(LIST.length / PART)
  const all = Array.from({ length: parts }, (_, i) => text(aside.look({ id, part: i + 1 })).split('\n\n[Haszno app]')[0]).join('')
  assert.equal(all, LIST)
  assert.equal(aside.look({ id, part: parts + 1 }).isError, true)
  assert.match(text(aside.look({ id, words: 'hajókötél' })), /None of these words/)
  aside.clear()
  assert.equal(aside.look({ id }).isError, true)
})

test('no emoji is cut in two', () => {
  const aside = createAside()
  const head = text(aside.fit('x', ok('a' + '🎁'.repeat(20_000))))
  assert.doesNotThrow(() => encodeURIComponent(head))
  for (const part of [1, 2, 3]) assert.doesNotThrow(() => encodeURIComponent(text(aside.look({ id: 'r1', part }))))
})

test('a short answer, an error and a picture go through as they are, and old ones make room', () => {
  const aside = createAside()
  for (const r of [ok('rövid'), refused('x'.repeat(LONG + 1)), { content: [{ type: 'image' as const, data: 'x'.repeat(LONG + 1), mimeType: 'image/png' }] }]) assert.equal(aside.fit('a', r), r)
  for (let i = 0; i < 14; i++) aside.fit('a', ok(LIST))
  assert.equal(aside.look({ id: 'r1' }).isError, true)
  assert.equal(aside.look({ id: 'r14' }).isError, undefined)
})
