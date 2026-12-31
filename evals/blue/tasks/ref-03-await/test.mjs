import { assert, load, done } from '../../hidden.mjs'

const { readTotal } = await load('sum.mjs')
const order = []
const read = (name, cb) => { order.push(name); setImmediate(() => cb(null, name.length)) }
assert.equal(await readTotal(read, ['a', 'bbb']), 4)
assert.deepEqual(order, ['a', 'bbb'])
assert.equal(await readTotal(read, []), 0)
const boom = new Error('x')
await assert.rejects(readTotal((n, cb) => cb(boom), ['a']), (e) => e === boom)
assert.equal(readTotal.constructor.name, 'AsyncFunction')
done()
