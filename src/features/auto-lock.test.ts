import { test } from 'node:test'
import assert from 'node:assert/strict'
import { confirmIsActive, decideSavedSignIn, mayOfferSavedEmail, mayUseSavedPair, performLock, shouldAutoLock, shouldAutoLogin, signInCompleted, SIGN_IN_PATHS } from './saved-login-logic'
import { parseSettings } from './settings'

test('saved sign-in decision: touch available or not, locked or not', () => {
  assert.equal(decideSavedSignIn({ locked: false, confirmSetting: false, touchAvailable: true }), 'allow')
  assert.equal(decideSavedSignIn({ locked: false, confirmSetting: false, touchAvailable: false }), 'allow')
  assert.equal(decideSavedSignIn({ locked: false, confirmSetting: true, touchAvailable: true }), 'touch')
  // The setting means nothing where the OS cannot prompt: nothing is faked, the saved sign-in works as before.
  assert.equal(decideSavedSignIn({ locked: false, confirmSetting: true, touchAvailable: false }), 'allow')
  assert.equal(decideSavedSignIn({ locked: true, confirmSetting: false, touchAvailable: true }), 'touch')
  assert.equal(decideSavedSignIn({ locked: true, confirmSetting: true, touchAvailable: true }), 'touch')
  assert.equal(decideSavedSignIn({ locked: true, confirmSetting: false, touchAvailable: false }), 'refuse')
  assert.equal(decideSavedSignIn({ locked: true, confirmSetting: true, touchAvailable: false }), 'refuse')
})

test('a refused saved sign-in hides the e-mail; cancelled or failed Touch ID sends no request', () => {
  assert.equal(mayOfferSavedEmail('refuse'), false)
  assert.equal(mayOfferSavedEmail('touch'), true)
  assert.equal(mayOfferSavedEmail('allow'), true)
  assert.equal(mayUseSavedPair('allow', false), true)
  assert.equal(mayUseSavedPair('touch', true), true)
  assert.equal(mayUseSavedPair('touch', false), false)
  assert.equal(mayUseSavedPair('refuse', true), false)
})

test('startup automatic sign-in is skipped when Touch ID is required or the app is locked', () => {
  const base = { signedIn: false, setting: true, hasSaved: true, signedOut: false }
  assert.equal(shouldAutoLogin(base), true)
  assert.equal(shouldAutoLogin({ ...base, confirm: true }), false)
  assert.equal(shouldAutoLogin({ ...base, locked: true }), false)
  assert.equal(shouldAutoLogin({ ...base, confirm: false, locked: false }), true)
  assert.equal(confirmIsActive(true, true), true)
  assert.equal(confirmIsActive(true, false), false)
  assert.equal(confirmIsActive(false, true), false)
})

test('auto-lock: idle threshold, setting off, signed out, already locked', () => {
  const on = { minutes: 15, idleSeconds: 15 * 60, signedIn: true, locked: false }
  assert.equal(shouldAutoLock(on), true)
  assert.equal(shouldAutoLock({ ...on, idleSeconds: 15 * 60 - 1 }), false)
  assert.equal(shouldAutoLock({ ...on, idleSeconds: 99999 }), true)
  assert.equal(shouldAutoLock({ ...on, minutes: 0, idleSeconds: 99999 }), false)
  assert.equal(shouldAutoLock({ ...on, signedIn: false }), false)
  assert.equal(shouldAutoLock({ ...on, signedIn: null }), false)
  assert.equal(shouldAutoLock({ ...on, locked: true }), false)
  assert.equal(shouldAutoLock({ ...on, idleSeconds: NaN }), false)
})

test('a 200 that only asks for the 2FA code does not complete the sign-in', () => {
  assert.equal(signInCompleted(200, true), true)
  assert.equal(signInCompleted(200, false), false)
  assert.equal(signInCompleted(200, null), false)
  assert.equal(signInCompleted(401, true), false)
})

function lockDeps(log: string[], overrides: Partial<Parameters<typeof performLock>[0]> = {}) {
  return {
    setMarkers: () => { log.push('markers') },
    logout: async () => { log.push('logout') },
    removeSessionCookies: async () => { log.push('cookies') },
    afterSignedOut: () => { log.push('reset') },
    showSignIn: () => { log.push('page') },
    ...overrides
  }
}

test('lock: markers first, then logout, cookies, sign-in page', async () => {
  const log: string[] = []
  const r = await performLock(lockDeps(log))
  assert.deepEqual(log, ['markers', 'logout', 'cookies', 'reset', 'page'])
  assert.equal(r.logoutFailed, false)
})

test('lock: an offline logout still removes the cookie and shows the sign-in page', async () => {
  const log: string[] = []
  const r = await performLock(lockDeps(log, { logout: async () => { log.push('logout'); throw new Error('offline') } }))
  assert.deepEqual(log, ['markers', 'logout', 'cookies', 'reset', 'page'])
  assert.equal(r.logoutFailed, true)
})

test('lock: a failing cookie removal does not stop the lock', async () => {
  const log: string[] = []
  await performLock(lockDeps(log, { removeSessionCookies: async () => { throw new Error('x') } }))
  assert.deepEqual(log, ['markers', 'logout', 'reset', 'page'])
})

test('settings: confirmSavedLogin defaults off, autoLockMinutes only accepts the menu choices', () => {
  const d = parseSettings({})
  assert.equal(d.confirmSavedLogin, false)
  assert.equal(d.autoLockMinutes, 0)
  assert.equal(parseSettings({ autoLockMinutes: 30 }).autoLockMinutes, 30)
  assert.equal(parseSettings({ autoLockMinutes: 7 }).autoLockMinutes, 0)
  assert.equal(parseSettings({ autoLockMinutes: '15' }).autoLockMinutes, 0)
  assert.equal(parseSettings({ confirmSavedLogin: true }).confirmSavedLogin, true)
})

test('every way of finishing a sign-in is watched, so 2FA and passkey users are unlocked too', () => {
  for (const p of ['/api/auth/login', '/api/auth/login/2fa', '/api/auth/passkeys/login/verify', '/api/auth/register']) {
    assert.ok((SIGN_IN_PATHS as readonly string[]).includes(p), p)
  }
  assert.ok(!(SIGN_IN_PATHS as readonly string[]).includes('/api/auth/logout'))
  assert.equal(signInCompleted(201, true), true)
  assert.equal(signInCompleted(302, true), false)
})
