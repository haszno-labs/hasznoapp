import { assert, load, done } from '../../hidden.mjs'

const { formatFt } = await load('money.mjs')
assert.equal(formatFt(1234567), '1 234 567 Ft')
assert.equal(formatFt(0), '0 Ft')
assert.equal(formatFt(-1000), '-1 000 Ft')
done()
