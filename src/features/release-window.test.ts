import test from 'node:test'
import assert from 'node:assert/strict'
import { describeRelease, lastSentence, lockHeld, MAX_TITLES, parseLive, parseProperties, type ReleaseInput } from './release-window-logic'

const input = (over: Partial<ReleaseInput> = {}): ReleaseInput => ({
  live: { version: '2026.12.25.3', commit: 'a'.repeat(40), builtAt: '2026-12-25T10:33:13.377Z' },
  service: { ActiveState: 'inactive', Result: 'success' }, locked: false, waiting: ['One (#1)'], lastLine: 'utolsó sor', next: '12:00', ...over
})

test('release window: one click releases what waits', () => {
  const v = describeRelease(input())
  assert.deepEqual([v.state, v.title, v.canStart, v.waiting], ['waiting', '1 kész változás vár', true, ['One (#1)']])
  assert.match(v.live, /^2026\.12\.25\.3 \(/)
})

test('release window: no second start while a release runs, however it was started', () => {
  for (const over of [{ locked: true }, { service: { ActiveState: 'activating' } }]) {
    const v = describeRelease(input(over))
    assert.deepEqual([v.state, v.canStart, v.detail], ['running', false, 'utolsó sor'])
  }
})

test('release window: nothing to release, a failed release, and an unreadable list', () => {
  // The live build of 10:33 UTC: the check after it failed, or a failure before it that a later release has put right.
  const after = { ActiveState: 'failed', ExecMainExitTimestamp: 'Sat 2026-12-26 23:00:00 CET' }
  const before = { ActiveState: 'failed', ExecMainExitTimestamp: 'Thu 2026-12-24 08:00:00 CET' }
  assert.equal(describeRelease(input({ waiting: [], service: after })).state, 'failed')
  assert.equal(describeRelease(input({ waiting: [], service: before })).state, 'current')
  assert.equal(describeRelease(input({ service: before })).state, 'waiting')
  const retry = describeRelease(input({ service: { ActiveState: 'activating', SubState: 'auto-restart' } }))
  assert.deepEqual([retry.state, retry.canStart], ['failed', false])
  assert.equal(describeRelease(input({ waiting: null, service: after })).state, 'failed')
  assert.equal(describeRelease(input({ waiting: [] })).canStart, false)
  const failed = describeRelease(input({ service: { ActiveState: 'failed' } }))
  assert.deepEqual([failed.state, failed.canStart, failed.detail], ['failed', true, '1 kész változás vár. utolsó sor'])
  assert.deepEqual([describeRelease(input({ waiting: null })).state, describeRelease(input({ live: null })).live], ['unknown', 'ismeretlen'])
})

test('release window: a long list is cut and counted', () => {
  const v = describeRelease(input({ waiting: Array.from({ length: MAX_TITLES + 3 }, (_, i) => `t${i}`) }))
  assert.deepEqual([v.waiting.length, v.more], [MAX_TITLES, 3])
})

test('release window: reading systemd, live.json and the lock', () => {
  assert.deepEqual(parseProperties('ActiveState=failed\nX=a=b\n'), { ActiveState: 'failed', X: 'a=b' })
  assert.equal(parseLive('{"version":"1","commit":"--upload-pack=x","builtAt":"x"}'), null)
  assert.equal(parseLive('nope'), null)
  const id = 'ab'.repeat(20)
  assert.equal(lastSentence(`[2026-12-25T12:00:10+01:00] release: ${id} → ${id} (2026.12.25.4)\nbuild output\n`), 'Készül a 2026.12.25.4 verzió.')
  assert.equal(lastSentence(`[2026-12-25T12:00:10+01:00] FIGYELEM: blokkolva (${id})`), 'FIGYELEM: blokkolva (abababa)')
  assert.equal(lastSentence('build output'), '')
  const locks = '1: FLOCK  ADVISORY  WRITE 3877968 08:02:1234 0 EOF\n2: -> FLOCK  ADVISORY  WRITE 1 08:02:99 0 EOF\n'
  assert.deepEqual([lockHeld(locks, 1234), lockHeld(locks, 99), lockHeld(locks, 34)], [true, false, false])
})
