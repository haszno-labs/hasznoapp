import { assert, load, done } from '../../hidden.mjs'

const { total } = await load('cart.mjs')
assert.equal(total([{ price: 100, qty: 3 }, { price: 50, qty: 1 }]), 350)
assert.equal(total([]), 0)
done()
