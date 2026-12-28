import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bluePage, clip, frameChange, placement } from './frame'

test('only the app’s BLUE page, including translated paths', () => {
  const origin = 'https://haszno.com'
  for (const path of ['/app/blue', '/hu/app/blue/', '/sk/app/blue?x=1#chat']) assert.ok(bluePage(origin + path, origin))
  for (const url of ['about:blank', 'bad', 'https://example.org/app/blue', origin + '/app/blue/team', origin + '/app/blueish']) assert.equal(bluePage(url, origin), false)
})

test('placement clips both edges in DIP before checking the minimum size', () => {
  const box = { x: -10, y: 20, width: 250, height: 200 }
  assert.deepEqual(placement(box, 2, 600, 360), { x: 0, y: 40, width: 480, height: 320 })
  assert.equal(placement(box, 2, 479, 360), null)
  assert.equal(placement(box, 2, 600, 359), null)
  for (const raw of [null, {}, { ...box, x: NaN }, { ...box, width: Infinity }, { ...box, y: -500 }]) assert.equal(placement(raw, 2, 600, 360), null)
  assert.deepEqual(clip({ x: 3, y: -2, width: 10, height: 8 }, 1.5, 15, 20), { x: 5, y: 0, width: 10, height: 9 })
})

test('only an explicit detach remembers a separate window', () => {
  assert.deepEqual(frameChange('detach'), { where: 'window', remember: true })
  assert.deepEqual(frameChange('fallback'), { where: 'window', remember: false })
  for (const action of ['attach', 'close'] as const) assert.deepEqual(frameChange(action), { where: 'inside', remember: true })
})
