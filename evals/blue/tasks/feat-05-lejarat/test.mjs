import { assert, load, done } from '../../hidden.mjs'

const { createCache } = await load('cache.mjs')
let time = 0
const c = createCache({ ttlMs: 10, now: () => time })
c.set('a', 1)
time = 9
assert.equal(c.get('a'), 1)
time = 10
assert.equal(c.get('a'), undefined)
const d = createCache()
d.set('a', 2)
assert.equal(d.get('a'), 2)
done()
