import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { pulledOut } from './renderer/shell/frame'

test('the workspace comes out only when the strip is let go well outside the page', () => {
  const out = (x: number, y: number): boolean => pulledOut(x, y, 900, 700)
  assert.equal(out(450, 10), false)
  // Just over an edge is a slip of the hand.
  assert.equal(out(450, -24), false)
  assert.equal(out(-24, 10), false)
  assert.equal(out(924, 724), false)
  assert.equal(out(450, -25), true)
  assert.equal(out(-25, 10), true)
  assert.equal(out(925, 10), true)
  assert.equal(out(450, 725), true)
})
