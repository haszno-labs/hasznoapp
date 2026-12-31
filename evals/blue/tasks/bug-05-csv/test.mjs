import { assert, load, done } from '../../hidden.mjs'

const { parseLine } = await load('csv.mjs')
assert.deepEqual(parseLine('a,"b,c",d'), ['a', 'b,c', 'd'])
assert.deepEqual(parseLine('a,,b'), ['a', '', 'b'])
assert.deepEqual(parseLine('"x,y"'), ['x,y'])
done()
