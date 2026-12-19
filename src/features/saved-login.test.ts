import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as nodeFs from 'node:fs'
import * as path from 'node:path'
import { createSavedLoginStore, isSavedLogin, isSignInPage, parseLoginBody, isTrustedSignInSender, createLoginCapture, ARM_MS, shouldAutoLogin, classifySignIn, createSignedOutMarker, upgradeTreatsAsSignedOut, type SafeStorage } from './saved-login-logic'

const APP = 'https://haszno.com/app'

function fakeStorage(backend = 'gnome_libsecret', available = true): SafeStorage {
  return {
    isEncryptionAvailable: () => available,
    getSelectedStorageBackend: () => backend,
    encryptString: (v) => Buffer.from(`enc:${Buffer.from(v).toString('base64')}`),
    decryptString: (b) => Buffer.from(b.toString().replace(/^enc:/, ''), 'base64').toString()
  }
}
const file = () => path.join(mkdtempSync(path.join(tmpdir(), 'saved-login-')), 'saved-login.enc')

test('only the app\'s own sign-in page may use the saved sign-in', () => {
  assert.equal(isSignInPage('https://haszno.com/belepes', APP), true)
  assert.equal(isSignInPage('https://haszno.com/belepes?next=%2Fapp%2Frendelesek', APP), true)
  assert.equal(isSignInPage('https://haszno.com/en/belepes/', APP), true)
  assert.equal(isSignInPage('https://haszno.com/app', APP), false)
  assert.equal(isSignInPage('https://haszno.com/regisztracio', APP), false)
  assert.equal(isSignInPage('https://haszno.com/shop/belepes-trukk/x', APP), false)
  assert.equal(isSignInPage('https://haszno.com/app/x/belepes', APP), false)
  assert.equal(isSignInPage('https://haszno.com/belepes/x/belepes', APP), false)
  assert.equal(isSignInPage('https://evil.example/belepes', APP), false)
  assert.equal(isSignInPage('http://haszno.com/belepes', APP), false)
  assert.equal(isSignInPage('not a url', APP), false)
})

test('validates the stored shape', () => {
  assert.equal(isSavedLogin({ email: 'a@b.hu', password: 'x' }), true)
  assert.equal(isSavedLogin({ email: '', password: 'x' }), false)
  assert.equal(isSavedLogin({ email: 'a@b.hu', password: 'x'.repeat(201) }), false)
  assert.equal(isSavedLogin(null), false)
})

test('stores the sign-in encrypted, reads it back and forgets it', () => {
  const f = file()
  const store = createSavedLoginStore(f, fakeStorage(), 'linux')
  assert.equal(store.get(), null)
  assert.equal(store.set({ email: 'anna@pelda.hu', password: 'titok-jelszo' }), true)
  assert.ok(!readFileSync(f, 'utf8').includes('titok-jelszo'))
  if (process.platform !== 'win32') assert.equal(statSync(f).mode & 0o777, 0o600)
  assert.deepEqual(store.get(), { email: 'anna@pelda.hu', password: 'titok-jelszo' })
  store.clear()
  assert.equal(existsSync(f), false)
  assert.equal(store.get(), null)
})

test('never stores or returns a password without a real keyring', () => {
  const bad: SafeStorage[] = [fakeStorage('basic_text'), fakeStorage('unknown'), fakeStorage('gnome_libsecret', false), { ...fakeStorage(), getSelectedStorageBackend: undefined }]
  for (const s of bad) {
    const f = file()
    const store = createSavedLoginStore(f, s, 'linux')
    assert.equal(store.set({ email: 'anna@pelda.hu', password: 'titok' }), false)
    assert.equal(existsSync(f), false)
    // A file written while the keyring worked is not decrypted once it degrades.
    createSavedLoginStore(f, fakeStorage(), 'linux').set({ email: 'anna@pelda.hu', password: 'titok' })
    assert.equal(store.get(), null)
  }
  // Other systems use their own keychain (no basic_text fallback there).
  assert.equal(createSavedLoginStore(file(), { ...fakeStorage(), getSelectedStorageBackend: undefined }, 'darwin').set({ email: 'a@b.hu', password: 'x' }), true)
})

test('reads e-mail and password only from a well-formed sign-in body', () => {
  const part = (v: unknown) => [{ bytes: Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)) }]
  assert.deepEqual(parseLoginBody(part({ email: ' anna@pelda.hu ', password: 'titok' })), { email: 'anna@pelda.hu', password: 'titok' })
  assert.equal(parseLoginBody(part({ email: 'anna@pelda.hu' })), null)
  assert.equal(parseLoginBody(part({ email: 1, password: 'x' })), null)
  assert.equal(parseLoginBody(part('not json')), null)
  assert.equal(parseLoginBody(part({ email: 'a@b.hu', password: 'x'.repeat(5000) })), null)
  assert.equal(parseLoginBody(undefined), null)
  assert.equal(parseLoginBody([]), null)
})

test('answers only the main window\'s top frame on the sign-in page', () => {
  const wc = {}
  const top = { url: 'https://haszno.com/belepes' }
  assert.equal(isTrustedSignInSender({ sender: wc, senderFrame: top, mainFrame: top }, wc, APP), true)
  assert.equal(isTrustedSignInSender({ sender: wc, senderFrame: { url: top.url }, mainFrame: top }, wc, APP), false, 'subframe')
  assert.equal(isTrustedSignInSender({ sender: {}, senderFrame: top, mainFrame: top }, wc, APP), false, 'other webContents')
  assert.equal(isTrustedSignInSender({ sender: wc, senderFrame: top, mainFrame: top }, null, APP), false, 'no window')
  assert.equal(isTrustedSignInSender({ sender: wc, senderFrame: null, mainFrame: top }, wc, APP), false, 'no frame')
  const app = { url: 'https://haszno.com/app' }
  assert.equal(isTrustedSignInSender({ sender: wc, senderFrame: app, mainFrame: app }, wc, APP), false, 'not the sign-in page')
})

test('remembers only an announced sign-in from the window\'s top frame that the server accepted', () => {
  let now = 1000
  const calls: string[] = []
  const store = { set: (v: { email: string }) => { calls.push(`set:${v.email}`); return true }, clear: () => { calls.push('clear') } }
  const c = createLoginCapture(store, () => now)
  const body = (email: string) => [{ bytes: Buffer.from(JSON.stringify({ email, password: 'titok' })) }]
  c.before(1, true, 'POST', body('nem@jelzett.hu'))
  c.completed(1, 200)
  assert.deepEqual(calls, [], 'not armed')
  c.arm(true)
  c.before(2, false, 'POST', body('keret@tamado.hu'))
  c.completed(2, 200)
  c.before(3, true, 'GET', body('get@pelda.hu'))
  c.completed(3, 200)
  c.before(4, true, 'POST', body('rossz@pelda.hu'))
  c.completed(4, 401)
  c.before(5, true, 'POST', body('halozat@pelda.hu'))
  c.failed(5)
  assert.equal(c.pendingCount(), 0)
  assert.deepEqual(calls, [], 'subframe, GET, 401 and network errors store nothing')
  c.before(6, true, 'POST', body('anna@pelda.hu'))
  c.completed(6, 200)
  assert.deepEqual(calls, ['set:anna@pelda.hu'])
  c.before(7, true, 'POST', body('masodik@pelda.hu'))
  c.completed(7, 200)
  assert.deepEqual(calls, ['set:anna@pelda.hu'], 'disarmed after one success')
  c.arm(false)
  c.before(8, true, 'POST', body('anna@pelda.hu'))
  c.completed(8, 200)
  assert.deepEqual(calls, ['set:anna@pelda.hu', 'clear'], 'unticked box forgets')
  c.arm(true)
  now += ARM_MS + 1
  c.before(9, true, 'POST', body('kesei@pelda.hu'))
  c.completed(9, 200)
  assert.deepEqual(calls, ['set:anna@pelda.hu', 'clear'], 'arming expires')
})

test('auto-login only when signed out, the setting is not off and a login is saved', () => {
  assert.equal(shouldAutoLogin({ signedIn: false, setting: true, hasSaved: true, signedOut: false }), true)
  assert.equal(shouldAutoLogin({ signedIn: false, setting: undefined, hasSaved: true, signedOut: false }), true)
  assert.equal(shouldAutoLogin({ signedIn: false, setting: false, hasSaved: true, signedOut: false }), false)
  assert.equal(shouldAutoLogin({ signedIn: false, setting: true, hasSaved: false, signedOut: false }), false)
  assert.equal(shouldAutoLogin({ signedIn: true, setting: true, hasSaved: true, signedOut: false }), false)
  assert.equal(shouldAutoLogin({ signedIn: null, setting: true, hasSaved: true, signedOut: false }), false)
  // An explicit sign-out is never undone by the next start.
  assert.equal(shouldAutoLogin({ signedIn: false, setting: true, hasSaved: true, signedOut: true }), false)
})

test('classifySignIn: only a plain Me is ok; 401/403 rejects; a 2FA answer is not a success', () => {
  assert.equal(classifySignIn(200, { id: 7, email: 'a@b.hu' }), 'ok')
  assert.equal(classifySignIn(200, { id: 7, demo: true }), 'error')
  assert.equal(classifySignIn(200, { twoFactorRequired: true }), 'two-factor')
  assert.equal(classifySignIn(200, { id: 7, requires2fa: true }), 'two-factor')
  assert.equal(classifySignIn(200, {}), 'error')
  assert.equal(classifySignIn(200, null), 'error')
  assert.equal(classifySignIn(401, { error: 'x' }), 'rejected')
  assert.equal(classifySignIn(403, null), 'error')
  assert.equal(classifySignIn(500, null), 'error')
  assert.equal(classifySignIn(0, null), 'error')
})

test('signed-out marker: set, read and cleared on a real directory', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'haszno-marker-'))
  const m = createSignedOutMarker(path.join(dir, 'signed-out'), nodeFs)
  assert.equal(m.isSet(), false)
  m.set()
  assert.equal(m.isSet(), true)
  m.clear()
  assert.equal(m.isSet(), false)
  m.clear() // clearing twice is fine
  nodeFs.rmSync(dir, { recursive: true, force: true })
})

test('403 keeps the saved pair (proxy, firewall), only 401 deletes it', () => {
  assert.equal(classifySignIn(401, {}), 'rejected')
  assert.equal(classifySignIn(403, {}), 'error')
})

test('the first start after an update treats a signed-out saved pair as an explicit sign-out', () => {
  assert.equal(upgradeTreatsAsSignedOut({ firstRun: true, hasSaved: true, signedIn: false }), true)
  assert.equal(upgradeTreatsAsSignedOut({ firstRun: true, hasSaved: true, signedIn: true }), false)
  assert.equal(upgradeTreatsAsSignedOut({ firstRun: true, hasSaved: true, signedIn: null }), false)
  assert.equal(upgradeTreatsAsSignedOut({ firstRun: true, hasSaved: false, signedIn: false }), false)
  assert.equal(upgradeTreatsAsSignedOut({ firstRun: false, hasSaved: true, signedIn: false }), false)
})
