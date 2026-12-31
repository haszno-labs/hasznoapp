import { assert, load, read, done } from '../../hidden.mjs'

const { gross } = await load('vat.mjs')
const { lineTotal, shipping } = await load('invoice.mjs')
assert.equal(gross(999), 1269)
assert.equal(lineTotal(999, 3), 3807)
assert.equal(shipping(1000), 1270)
assert.ok(!read('invoice.mjs').includes('1.27'), 'az áfakulcs az invoice.mjs-ben maradt')
assert.ok(read('invoice.mjs').includes('vat.mjs'))
done()
