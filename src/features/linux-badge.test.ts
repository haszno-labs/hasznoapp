import test from 'node:test'
import assert from 'node:assert/strict'
import { badgeLabel, drawBadge } from './linux-badge-logic'

const RED = [0x26, 0x26, 0xdc, 255]
const WHITE = [255, 255, 255, 255]
const pixel = (b: Buffer, size: number, x: number, y: number): number[] => [...b.subarray((y * size + x) * 4, (y * size + x) * 4 + 4)]
const countOf = (b: Buffer, colour: number[]): number => {
  let n = 0
  for (let i = 0; i < b.length; i += 4) if (colour.every((v, c) => b[i + c] === v)) n++
  return n
}

test('badgeLabel', () => {
  assert.equal(badgeLabel(0), '')
  assert.equal(badgeLabel(-2), '')
  assert.equal(badgeLabel(NaN), '')
  assert.equal(badgeLabel(1), '1')
  assert.equal(badgeLabel(9), '9')
  assert.equal(badgeLabel(10), '9+')
})

test('drawBadge leaves the icon alone at 0', () => {
  const icon = Buffer.alloc(24 * 24 * 4, 7)
  assert.deepEqual(drawBadge(icon, 24, 24, 0), icon)
})

for (const size of [24, 48]) {
  test(`drawBadge at ${size} px`, () => {
    const icon = Buffer.alloc(size * size * 4)
    const out = drawBadge(icon, size, size, 3)
    assert.equal(out.length, icon.length)
    assert.ok(icon.every((v) => v === 0), 'input not mutated')
    // Top-right: red disc with white digits; bottom-left stays transparent.
    assert.deepEqual(pixel(out, size, size - 2, size / 3), RED)
    assert.deepEqual(pixel(out, size, 0, size - 1), [0, 0, 0, 0])
    // „3” has 11 glyph pixels, each unit × unit.
    const unit = size / 12
    assert.equal(countOf(out, WHITE), 11 * unit * unit)
    // „9+”: 12 + 5 glyph pixels, all inside the icon.
    assert.equal(countOf(drawBadge(icon, size, size, 42), WHITE), 17 * unit * unit)
  })
}
