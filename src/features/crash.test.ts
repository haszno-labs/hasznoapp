import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  appendCapped,
  createCrashTracker,
  errorPageHtml,
  isCrashReason,
  pathOnly,
  sanitizeReport,
  usageBatchOf,
} from './crash-logic'

test('backoff 1s, 5s, 30s then give up', () => {
  let t = 0
  const tr = createCrashTracker(() => t)
  assert.deepEqual(tr.record(), { action: 'reload', delayMs: 1000, attempt: 1 })
  t += 1000
  assert.deepEqual(tr.record(), { action: 'reload', delayMs: 5000, attempt: 2 })
  t += 5000
  assert.deepEqual(tr.record(), { action: 'reload', delayMs: 30000, attempt: 3 })
  t += 30000
  assert.equal(tr.record().action, 'give-up')
})

test('old crashes fall out of the 5 min window', () => {
  let t = 0
  const tr = createCrashTracker(() => t)
  tr.record()
  tr.record()
  tr.record()
  t += 5 * 60_000 + 1
  assert.deepEqual(tr.record(), { action: 'reload', delayMs: 1000, attempt: 1 })
  assert.equal(tr.count(), 1)
})

test('reset clears history', () => {
  const tr = createCrashTracker(() => 0)
  tr.record()
  tr.record()
  tr.reset()
  assert.equal(tr.count(), 0)
  assert.equal(tr.record().action, 'reload')
})

test('clean-exit is not a crash', () => {
  assert.equal(isCrashReason('clean-exit'), false)
  assert.equal(isCrashReason('crashed'), true)
  assert.equal(isCrashReason('oom'), true)
})

test('pathOnly strips query, hash, credentials and non-http urls', () => {
  assert.equal(pathOnly('https://u:p@haszno.com/app/orders?token=abc#x'), 'https://haszno.com/app/orders')
  assert.equal(pathOnly('data:text/html,hi'), '')
  assert.equal(pathOnly('nonsense'), '')
  assert.ok(pathOnly('https://haszno.com/' + 'a'.repeat(500)).length <= 200)
})

test('sanitizeReport caps and normalises', () => {
  const r = sanitizeReport(
    { version: 'v'.repeat(100), platform: 'linux', reason: 'crashed', exitCode: 11.7, url: 'https://haszno.com/app?x=1', at: 0 },
    () => 5,
  )
  assert.equal(r.version.length, 40)
  assert.equal(r.exitCode, 11)
  assert.equal(r.url, 'https://haszno.com/app')
  assert.equal(r.at, '1970-01-01T00:00:00.000Z')
  assert.equal(r.source, 'desktop')
  assert.equal(sanitizeReport({ version: '1', platform: 'x', reason: 'r', url: '' }, () => 0).exitCode, null)
})

test('usageBatchOf builds a /api/usage error event', () => {
  const b = usageBatchOf(sanitizeReport({ version: '0.2.0', platform: 'linux', reason: 'crashed', exitCode: 5, url: 'https://haszno.com/app/x?q=1', at: 0 }))
  assert.equal(b.events[0].kind, 'error')
  assert.equal(b.events[0].name, 'js')
  assert.equal(b.events[0].path, '/app/x')
  assert.match(b.events[0].detail, /crashed, kód 5/)
  assert.ok(b.events[0].detail.length <= 160)
})

test('appendCapped keeps the newest 200 lines', () => {
  let s = ''
  for (let i = 0; i < 250; i++) s = appendCapped(s, `{"i":${i}}`)
  const lines = s.trim().split('\n')
  assert.equal(lines.length, 200)
  assert.equal(lines[0], '{"i":50}')
  assert.equal(lines[199], '{"i":249}')
})

test('errorPageHtml is Hungarian and escapes the url', () => {
  const h = errorPageHtml('https://haszno.com/app"><script>')
  assert.match(h, /Újratöltés/)
  assert.ok(!h.includes('"><script>'))
})
