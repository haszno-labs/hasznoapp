import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { installSessionKeep, lastSessionEnd, type CookieStore } from './session-keep'

function setup() {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'haszno-keep-'))
  let change: Parameters<CookieStore['on']>[1] = () => undefined
  let flushes = 0
  installSessionKeep({
    cookies: { on: (_e, l) => { change = l }, flushStore: async () => { flushes += 1 } },
    host: 'haszno.com',
    userData,
    currentPath: () => '/app',
    now: () => new Date('2026-12-19T14:21:00Z')
  })
  return {
    userData,
    emit: (name: string, cause: string, removed: boolean, domain = 'haszno.com') => change({}, { name, domain }, cause, removed),
    flushes: () => flushes
  }
}

test('a new session cookie is written to disk at once', () => {
  const s = setup()
  s.emit('haszno_session', 'explicit', false)
  assert.equal(s.flushes(), 1)
  assert.equal(lastSessionEnd(s.userData), null)
})

test('the end of a session is noted with its cause and page, and flushed', () => {
  const s = setup()
  s.emit('haszno_session', 'expired-overwrite', true)
  assert.equal(s.flushes(), 1)
  assert.equal(lastSessionEnd(s.userData), '2026-12-19T14:21:00.000Z expired-overwrite /app')
})

test('a renewal, other cookies and other hosts are not an end of the session', () => {
  const s = setup()
  s.emit('haszno_session', 'overwrite', true)
  s.emit('haszno_lang', 'explicit', true)
  s.emit('haszno_session', 'explicit', true, 'bolt.webshop.haszno.com')
  assert.equal(s.flushes(), 0)
  assert.equal(lastSessionEnd(s.userData), null)
})

test('only the last 20 ends are kept', () => {
  const s = setup()
  for (let i = 0; i < 25; i++) s.emit('haszno_session', 'explicit', true)
  assert.equal(fs.readFileSync(path.join(s.userData, 'session-ends.log'), 'utf8').trim().split('\n').length, 20)
})
