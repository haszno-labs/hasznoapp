import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findDeepLink, toHttpsUrl } from './deeplinks-logic'

const O = 'https://haszno.com'

test('deep link resolution for cold start scenarios', () => {
  // Test that toHttpsUrl correctly resolves deep link URLs
  // This is what consumeFirstDeepLink uses internally
  assert.equal(toHttpsUrl('haszno://app/rendelesek/123', O), 'https://haszno.com/app/rendelesek/123')
  assert.equal(toHttpsUrl('haszno://app/rendelesek/123?status=uj', O), 'https://haszno.com/app/rendelesek/123?status=uj')
  assert.equal(toHttpsUrl('haszno://shop/hirdetes/456', O), 'https://haszno.com/shop/hirdetes/456')
  assert.equal(toHttpsUrl('haszno://app/x?a=1&b=2', O), 'https://haszno.com/app/x?a=1&b=2')
})

test('maps allow-listed paths with query', () => {
  assert.equal(toHttpsUrl('haszno://app/rendelesek?status=uj', O), 'https://haszno.com/app/rendelesek?status=uj')
  assert.equal(toHttpsUrl('haszno://app', O), 'https://haszno.com/app')
  assert.equal(toHttpsUrl('haszno://app/', O), 'https://haszno.com/app')
  assert.equal(toHttpsUrl('haszno://shop/kereses?q=bogre', O), 'https://haszno.com/shop/kereses?q=bogre')
  assert.equal(toHttpsUrl('HASZNO://app/termekek#x', O), 'https://haszno.com/app/termekek')
})

test('rejects paths outside the allow-list', () => {
  for (const u of ['haszno://admin/x', 'haszno://evil.com', 'haszno://evil.com/app', 'haszno://', 'haszno://apple', 'haszno://appx/a', 'haszno://belepes'])
    assert.equal(toHttpsUrl(u, O), null, u)
})

test('rejects traversal, double slash, encoded tricks, other schemes', () => {
  for (const u of [
    'haszno://app/../admin', 'haszno://app/%2e%2e/admin', 'haszno://app/%2E%2E/x', 'haszno://app//evil.com', 'haszno:////evil.com/app',
    'haszno://app/a%2fb', 'haszno://app\\x', 'haszno://app@evil.com/x', 'haszno://app/a b', 'haszno://app/%0d%0a',
    'https://haszno.com/app', 'javascript:alert(1)', 'file:///etc/passwd', 'haszno:app/x', '', 'haszno://app?x=\n1',
  ])
    assert.equal(toHttpsUrl(u, O), null, JSON.stringify(u))
})

test('uses the given origin (dev)', () => {
  assert.equal(toHttpsUrl('haszno://app/x', 'http://localhost:5173'), 'http://localhost:5173/app/x')
  assert.equal(toHttpsUrl('haszno://app/x', 'nonsense'), null)
})

test('findDeepLink picks the haszno:// arg', () => {
  assert.equal(findDeepLink(['/usr/bin/haszno', '--no-sandbox', 'haszno://app/x']), 'haszno://app/x')
  assert.equal(findDeepLink(['/usr/bin/haszno']), null)
})
