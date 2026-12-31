import { assert, load, read, done } from '../../hidden.mjs'

const { fee, RATES } = await load('ship.mjs')
assert.deepEqual(RATES, { HU: 1490, AT: 2990, SK: 2490 })
assert.deepEqual(['HU', 'AT', 'SK', 'DE', 'toString', undefined].map((c) => fee(c)), [1490, 2990, 2490, 4990, 4990, 4990])
assert.ok(!/country\s*===/.test(read('ship.mjs')), 'maradt elágazás')
done()
