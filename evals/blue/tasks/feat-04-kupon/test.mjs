import { assert, load, done } from '../../hidden.mjs'

const { finalPrice } = await load('price.mjs')
assert.equal(finalPrice(2000, 'TIZ'), 1800)
assert.equal(finalPrice(2000, 'FIX500'), 1500)
assert.equal(finalPrice(300, 'FIX500'), 0)
assert.equal(finalPrice(2000, 'MAS'), 2000)
assert.equal(finalPrice(2000), 2000)
done()
