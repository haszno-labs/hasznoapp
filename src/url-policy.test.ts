import test from 'node:test'
import assert from 'node:assert/strict'
import { isInternalUrl, isSafeExternalUrl, isPermissionAllowed } from './url-policy'

const BASE = 'https://haszno.com/app'

test('same origin is internal', () => {
  assert.equal(isInternalUrl('https://haszno.com/app/x?y=1', BASE), true)
  assert.equal(isInternalUrl('https://haszno.com/login', BASE), true)
})

test('other origins are external', () => {
  assert.equal(isInternalUrl('https://example.com/', BASE), false)
  assert.equal(isInternalUrl('https://sub.haszno.com/', BASE), false)
  assert.equal(isInternalUrl('https://haszno.com.evil.com/', BASE), false)
  assert.equal(isInternalUrl('http://haszno.com/app', BASE), false)
})

test('javascript: and file: are denied everywhere', () => {
  assert.equal(isInternalUrl('javascript:alert(1)', BASE), false)
  assert.equal(isInternalUrl('file:///etc/passwd', BASE), false)
  assert.equal(isSafeExternalUrl('javascript:alert(1)'), false)
  assert.equal(isSafeExternalUrl('file:///etc/passwd'), false)
  assert.equal(isSafeExternalUrl('data:text/html,hi'), false)
  assert.equal(isSafeExternalUrl('not a url'), false)
})

test('http/https/mailto may open externally', () => {
  assert.equal(isSafeExternalUrl('https://example.com'), true)
  assert.equal(isSafeExternalUrl('http://example.com'), true)
  assert.equal(isSafeExternalUrl('mailto:a@b.hu'), true)
})

test('http://localhost allowed for dev, same origin only', () => {
  const dev = 'http://localhost:3000/app'
  assert.equal(isInternalUrl('http://localhost:3000/x', dev), true)
  assert.equal(isInternalUrl('http://localhost:4000/x', dev), false)
  assert.equal(isInternalUrl('http://example.com/', 'http://example.com/'), false)
})

test('permissions allowlist', () => {
  assert.equal(isPermissionAllowed('notifications'), true)
  assert.equal(isPermissionAllowed('clipboard-sanitized-write'), true)
  assert.equal(isPermissionAllowed('media'), false)
  assert.equal(isPermissionAllowed('geolocation'), false)
})
