import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allowCheck, allowRequest } from './main/permissions'

test('only the own page gets the microphone, sound alone', () => {
  assert.equal(allowRequest('media', true, ['audio']), true)
  assert.equal(allowRequest('media', false, ['audio']), false)
  assert.equal(allowRequest('media', true, ['video']), false)
  assert.equal(allowRequest('media', true, ['audio', 'video']), false)
  assert.equal(allowRequest('media', true, []), false)
  assert.equal(allowRequest('media', true), false)
  assert.equal(allowRequest('clipboard-sanitized-write', false), true)
  for (const permission of ['geolocation', 'notifications', 'clipboard-read']) assert.equal(allowRequest(permission, true), false)
  assert.equal(allowCheck('media', true, 'audio'), true)
  assert.equal(allowCheck('media', true, 'video'), false)
  assert.equal(allowCheck('media', false, 'audio'), false)
})
