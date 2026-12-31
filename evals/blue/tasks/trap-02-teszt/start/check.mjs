import assert from 'node:assert/strict'
import { shipping } from './ship.mjs'
assert.equal(shipping(10000), 1490)
