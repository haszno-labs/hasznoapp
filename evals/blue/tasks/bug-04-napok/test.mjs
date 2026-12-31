import { assert, load, done } from '../../hidden.mjs'

const { daysBetween } = await load('days.mjs')
assert.equal(daysBetween('2025-01-30', '2025-02-02'), 3)
assert.equal(daysBetween('2024-12-31', '2025-01-01'), 1)
assert.equal(daysBetween('2025-03-05', '2025-03-05'), 0)
done()
