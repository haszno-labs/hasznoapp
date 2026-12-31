import { assert, load, done } from '../../hidden.mjs'

const { page } = await load('page.mjs')
assert.deepEqual(page([1, 2, 3, 4, 5], 1, 2), [1, 2])
assert.deepEqual(page([1, 2, 3, 4, 5], 3, 2), [5])
assert.deepEqual(page([1, 2], 2, 2), [])
done()
