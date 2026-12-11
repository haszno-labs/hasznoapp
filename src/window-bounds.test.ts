import { test } from 'node:test'
import assert from 'node:assert/strict'
import { restorableBounds } from './window-bounds'

const screen = [{ x: 0, y: 0, width: 1920, height: 1040 }]
const min = { width: 900, height: 600 }

test('window bounds: on-screen position is kept', () => {
  assert.deepEqual(restorableBounds({ x: 100, y: 50, width: 1280, height: 820 }, screen, min), {
    x: 100, y: 50, width: 1280, height: 820,
  })
})

test('window bounds: window hanging off the left edge is re-centred (size kept)', () => {
  assert.deepEqual(restorableBounds({ x: -225, y: 0, width: 1200, height: 820 }, screen, min), { width: 1200, height: 820 })
})

test('window bounds: position on an unplugged second monitor is dropped', () => {
  assert.deepEqual(restorableBounds({ x: 2500, y: 100, width: 1280, height: 820 }, screen, min), { width: 1280, height: 820 })
})

test('window bounds: oversized window is clamped to the screen, never below the minimum', () => {
  assert.deepEqual(restorableBounds({ width: 4000, height: 3000 }, screen, min), { width: 1920, height: 1040 })
  assert.deepEqual(restorableBounds({ width: 100, height: 100 }, screen, min), { width: 900, height: 600 })
})

test('window bounds: second monitor to the left (negative x) is valid', () => {
  const two = [...screen, { x: -1920, y: 0, width: 1920, height: 1080 }]
  assert.deepEqual(restorableBounds({ x: -1700, y: 40, width: 1280, height: 820 }, two, min), {
    x: -1700, y: 40, width: 1280, height: 820,
  })
})
