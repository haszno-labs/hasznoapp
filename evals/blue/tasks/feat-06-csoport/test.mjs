import { assert, load, done } from '../../hidden.mjs'

const { groupBy, unique } = await load('list.mjs')
const a = { t: 'x', n: 1 }, b = { t: 'y', n: 2 }, c = { t: 'x', n: 3 }
assert.deepEqual(groupBy([a, b, c], 't'), { x: [a, c], y: [b] })
assert.deepEqual(groupBy([], 't'), {})
assert.deepEqual(unique([1, 1, 2]), [1, 2])
done()
