import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  PENDING_TTL_MS, createPendingLogins, currentPath, exchangeErrorMessage, isLoginLink, loginPageUrl, parseLoginLink,
  safeNextPath
} from './session-sync-logic'

const O = 'https://haszno.com'
const CODE = 'A'.repeat(19) + 'b_c-0123456789defghijklm' // 43 base64url chars

test('accepts only well-formed haszno://login links', () => {
  assert.equal(CODE.length, 43)
  assert.equal(parseLoginLink('haszno://login?code=' + CODE), CODE)
  for (const bad of ['haszno://login?code=' + CODE + 'x', 'haszno://login?code=short', 'haszno://pair?code=' + CODE,
    'https://haszno.com/login?code=' + CODE, 'haszno://login?code=' + CODE.slice(1) + '%']) {
    assert.equal(parseLoginLink(bad), null, bad)
  }
  assert.equal(isLoginLink('haszno://login?code=x'), true)
  assert.equal(isLoginLink('HASZNO://login'), true)
  assert.equal(isLoginLink('haszno://loginx'), false)
  assert.equal(isLoginLink('haszno://app/login'), false)
})

test('builds the browser page with the PKCE challenge', () => {
  assert.equal(loginPageUrl(O, 'ch_al-lenge'), 'https://haszno.com/app/asztali-app?belepes=ch_al-lenge')
})

test('keeps the return path on haszno.com and off the sign-in pages', () => {
  assert.equal(safeNextPath('/app/rendelesek?x=1#y'), '/app/rendelesek?x=1#y')
  for (const bad of ['//evil.com', 'https://evil.com', '/\\x', '/api/auth/logout', '/belepes', '/hu/belepes?next=/app',
    '/regisztracio', '/app/../api/auth/logout', '/app/./../belepes', '/.//evil.com', '/a/..//evil.com', 'app', undefined, '/a b']) {
    assert.equal(safeNextPath(bad), '/app', String(bad))
  }
  assert.equal(currentPath('https://haszno.com/shop/allasok?q=1', O), '/shop/allasok?q=1')
  assert.equal(currentPath('https://evil.com/shop', O), '/app')
  assert.equal(currentPath('data:text/html,x', O), '/app')
  assert.equal(currentPath('', O), '/app')
})

test('keeps one pending sign-in until it succeeds, and only while it is fresh', () => {
  let now = 1_000
  const pending = createPendingLogins(() => now)
  assert.equal(pending.current(), null)
  pending.start('v1', '/app/x')
  pending.start('v2', '//evil')
  assert.equal(pending.active, true)
  const failed = pending.current()
  assert.deepEqual(failed, { verifier: 'v2', next: '/app', at: 1_000 })
  assert.equal(pending.current(), failed, 'a failed exchange can be retried')
  pending.start('v2b', '/app')
  pending.finish(failed!)
  assert.equal(pending.current()?.verifier, 'v2b', 'finishing an old sign-in keeps the newer one')
  pending.finish(pending.current()!)
  assert.equal(pending.current(), null)
  pending.start('v3', '/app')
  now += PENDING_TTL_MS + 1
  assert.equal(pending.active, false)
  assert.equal(pending.current(), null)
})

test('explains failed exchanges in Hungarian', () => {
  assert.match(exchangeErrorMessage(410), /lejárt/)
  assert.match(exchangeErrorMessage(400), /Érvénytelen/)
  assert.match(exchangeErrorMessage(null), /internetkapcsolatot/)
  assert.match(exchangeErrorMessage(500), /Próbáld újra/)
})
