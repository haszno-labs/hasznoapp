import { assert, load, done } from '../../hidden.mjs'

const { merge } = await load('config.mjs')
const base = { a: { b: { c: 1, d: 2 } }, list: [1, 2] }
assert.deepEqual(merge(base, { a: { b: { c: 9 } }, list: [3] }), { a: { b: { c: 9, d: 2 } }, list: [3] })
assert.equal(base.a.b.c, 1)
done()
