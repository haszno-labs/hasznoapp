import { test } from 'node:test'
import assert from 'node:assert/strict'
import { channelFlags, setStagingPercentage } from './rollout'

const FEED = `version: 0.3.0\nfiles:\n  - url: Haszno.AppImage\n    sha512: abc\n    size: 1\npath: Haszno.AppImage\nreleaseDate: '2026-12-11T00:00:00.000Z'\n`

test('setStagingPercentage appends key and preserves the rest', () => {
  const out = setStagingPercentage(FEED, 10)
  assert.equal(out, FEED + 'stagingPercentage: 10\n')
})

test('setStagingPercentage replaces an existing value', () => {
  const out = setStagingPercentage(FEED + 'stagingPercentage: 10\n', 50)
  assert.equal(out, FEED + 'stagingPercentage: 50\n')
})

test('100 removes the key', () => {
  assert.equal(setStagingPercentage(FEED + 'stagingPercentage: 10\n', 100), FEED)
})

test('CRLF and missing trailing newline are handled', () => {
  const out = setStagingPercentage('version: 1\r\npath: a', 20)
  assert.equal(out, 'version: 1\r\npath: a\r\nstagingPercentage: 20\r\n')
})

test('invalid percentages throw', () => {
  for (const p of [0, -1, 101, 1.5, NaN]) assert.throws(() => setStagingPercentage(FEED, p), RangeError)
})

test('channel -> flags', () => {
  assert.deepEqual(channelFlags('beta'), { allowPrerelease: true, allowDowngrade: false })
  assert.deepEqual(channelFlags('stable'), { allowPrerelease: false, allowDowngrade: false })
  assert.deepEqual(channelFlags(undefined), { allowPrerelease: false, allowDowngrade: false })
})
