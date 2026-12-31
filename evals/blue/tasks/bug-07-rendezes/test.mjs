import { assert, load, done } from '../../hidden.mjs'

const { top } = await load('top.mjs')
const input = [9, 100, 25]
assert.deepEqual(top(input, 2), [100, 25])
assert.deepEqual(input, [9, 100, 25])
done()
