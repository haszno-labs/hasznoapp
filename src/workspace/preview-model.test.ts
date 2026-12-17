import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findLocalUrls, normalizeLocalUrl, pickMessage } from './renderer/preview/model'

test('finds dev servers in terminal output', () => {
  assert.deepEqual(findLocalUrls('  Local:   \x1b[36mhttp://localhost:\x1b[1m5173\x1b[22m/\x1b[39m\r\nsee http://0.0.0.0:3000.'), ['http://localhost:3000/', 'http://localhost:5173/'])
  assert.deepEqual(findLocalUrls('http://127.0.0.1:8080/a?b=1), http://[::1]:4000 http://127.0.0.1:8080/a?b=1'), ['http://127.0.0.1:8080/a?b=1', 'http://[::1]:4000/'])
  assert.deepEqual(findLocalUrls('http://localhost.example.com http://localhost@example.com https://haszno.com http://192.168.0.2:5173'), [])
})

test('accepts only this computer', () => {
  assert.equal(normalizeLocalUrl('5173'), 'http://localhost:5173/')
  assert.equal(normalizeLocalUrl(' localhost:5173/x '), 'http://localhost:5173/x')
  for (const bad of ['', 'haszno.com', 'file:///etc/passwd', 'javascript:alert(1)', 'http://a:b@localhost/', 'http://localhost.hu', '99999']) assert.equal(normalizeLocalUrl(bad), null, bad)
})

test('the message stays on one line and free of control codes', () => {
  const m = pickMessage({ url: 'http://localhost/', selector: 'main > a', tag: 'a', text: 'Kosár\n\x1b[201~\r"rm -rf"' + 'x'.repeat(300) }, 'legyen\nzöld')
  assert.equal(/[\x00-\x1f\x7f]/.test(m), false)
  assert.ok(m.startsWith(`Módosítsd az oldalon ezt az elemet: legyen zöld. Elem: a, CSS: main > a, felirata: "Kosár [201~ 'rm -rf'x`))
})
