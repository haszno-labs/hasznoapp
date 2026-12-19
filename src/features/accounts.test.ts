import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { adoptAgentToken, createAccounts, createAccountStore, readAccount, type Account, type SessionCookie } from './accounts-logic'

const keyring = (available = true, backend = 'gnome_libsecret') => ({
  isEncryptionAvailable: () => available,
  encryptString: (v: string) => Buffer.from(Buffer.from(v).toString('base64')),
  decryptString: (b: Buffer) => Buffer.from(b.toString(), 'base64').toString(),
  getSelectedStorageBackend: () => backend,
})
const dir = () => mkdtempSync(path.join(tmpdir(), 'haszno-accounts-'))
const A: Account = { id: 1, email: 'a@example.com', shopName: 'A bolt' }
const B: Account = { id: 2, email: 'b@example.com', shopName: 'B bolt' }
const cookie = (c: string, expires: number | undefined = 4e9): SessionCookie => ({ value: c.repeat(40), ...(expires ? { expires } : {}) })

/** A pretend server: which session value belongs to whom. */
function setup(opts: { page?: boolean; allowed?: boolean } = {}) {
  const folder = dir()
  const store = createAccountStore(path.join(folder, 'accounts.enc'), keyring(), 'linux')
  const sessions = new Map<string, Account>([[cookie('a').value, A], [cookie('b').value, B]])
  const s = { jar: cookie('a') as SessionCookie | null, online: true, failCaches: false, shown: [] as string[], changes: [] as (number | null)[], revoked: [] as string[], cleared: 0 }
  const accounts = createAccounts({
    store,
    me: async () => (!s.online ? null : s.jar ? sessions.get(s.jar.value) ?? false : false),
    getCookie: async () => s.jar,
    setCookie: async (c) => { s.jar = c },
    removeCookie: async () => { s.jar = null },
    leavePage: async () => opts.page ?? true,
    clearCaches: async () => { if (s.failCaches) throw new Error('disk'); s.cleared++ },
    revoke: async (c) => { s.revoked.push(c.value) },
    allowed: async () => opts.allowed ?? true,
    show: (p) => { s.shown.push(p) },
    changed: (a) => { s.changes.push(a?.id ?? null) },
  })
  return { accounts, store, sessions, s, folder }
}

async function withBoth(opts = {}) {
  const t = setup(opts)
  await t.accounts.sync()
  assert.equal(await t.accounts.addAnother(), 'ok')
  t.s.jar = cookie('b')
  await t.accounts.sync()
  return t
}

test('adding an account keeps the first one, and switching goes back and forth without signing in', async () => {
  const { accounts, s } = await withBoth()
  assert.deepEqual(accounts.list().map((a) => a.id), [2, 1])
  assert.equal(await accounts.switchTo(1), 'ok')
  assert.equal(s.jar?.value, cookie('a').value)
  assert.equal(await accounts.switchTo(2), 'ok')
  assert.equal(s.jar?.value, cookie('b').value)
  assert.deepEqual(s.shown, ['sign-in', 'app', 'app'])
  assert.deepEqual(s.changes, [1, null, 2, 1, 2])
  assert.equal(s.cleared, 3)
  assert.equal(s.revoked.length, 0)
})

test('an ended session opens the sign-in page and leaves the list; the other account stays', async () => {
  const { accounts, sessions, s } = await withBoth()
  sessions.delete(cookie('a').value)
  assert.equal(await accounts.switchTo(1), 'sign-in')
  assert.equal(s.jar, null)
  assert.deepEqual(accounts.list().map((a) => a.id), [2])
})

test('offline, refused or unsaved page: the current account stays signed in', async () => {
  const t = await withBoth()
  t.s.online = false
  assert.equal(await t.accounts.switchTo(1), 'offline')
  assert.equal(t.s.jar?.value, cookie('b').value)

  for (const [opts, want] of [[{ allowed: false }, 'refused'], [{ page: false }, 'unsaved']] as const) {
    const u = setup(opts)
    await u.accounts.sync()
    u.store.put({ ...B, cookie: cookie('b') })
    assert.equal(await u.accounts.switchTo(2), want)
    assert.equal(u.s.jar?.value, cookie('a').value)
    assert.equal(u.accounts.active()?.id, 1)
  }
})

test('the connection drops after the swap: the previous session is put back', async () => {
  const t = await withBoth()
  let calls = 0
  const d = t.s
  const accounts = createAccounts({
    store: t.store, me: async () => (++calls === 1 ? B : null), getCookie: async () => d.jar, setCookie: async (c) => { d.jar = c }, removeCookie: async () => { d.jar = null },
    leavePage: async () => true, clearCaches: async () => undefined, revoke: async () => undefined, allowed: async () => true, show: (p) => { d.shown.push(p) }, changed: () => undefined,
  })
  assert.equal(await accounts.switchTo(1), 'offline')
  assert.equal(d.jar?.value, cookie('b').value)
  assert.equal(d.shown.at(-1), 'back')
})

test('a step that fails mid-switch puts the previous session and page back', async () => {
  const t = await withBoth()
  t.s.failCaches = true
  assert.equal(await t.accounts.switchTo(1), 'offline')
  assert.equal(await t.accounts.addAnother(), 'offline')
  assert.equal(t.s.jar?.value, cookie('b').value)
  assert.deepEqual(t.s.shown.slice(-2), ['back', 'back'])
  t.s.failCaches = false
  assert.equal(await t.accounts.switchTo(1), 'ok')
})

test('with a full list the account being opened makes room for the one left behind', async () => {
  const t = await withBoth()
  for (const id of [3, 4, 5, 6]) assert.equal(t.store.put({ id, email: '', shopName: '', cookie: cookie('c') }), true)
  assert.equal(t.store.put({ ...B, cookie: cookie('b') }), false)
  assert.equal(await t.accounts.switchTo(1), 'ok')
  assert.equal(t.store.all().length, 5)
  assert.equal(await t.accounts.switchTo(2), 'ok')
})

test('signing out while a switch is under way still drops that account', async () => {
  const t = await withBoth()
  const going = t.accounts.switchTo(1)
  t.accounts.signedOut()
  assert.equal(await going, 'ok')
  assert.deepEqual(t.accounts.list().map((a) => a.id), [1])
})

test('removing ends the kept session; signing out drops only the signed-in account', async () => {
  const { accounts, s, store } = await withBoth()
  await accounts.remove(2)
  assert.equal(s.revoked.length, 0)
  await accounts.switchTo(1)
  accounts.signedOut()
  assert.deepEqual(accounts.list().map((a) => a.id), [2])
  await accounts.remove(2)
  assert.deepEqual(s.revoked, [cookie('b').value])
  assert.deepEqual(store.all(), [])
})

test('a removal the server did not confirm keeps the account, so it can be repeated', async () => {
  const t = setup()
  const accounts = createAccounts({
    store: t.store, me: async () => A, getCookie: async () => null, setCookie: async () => undefined, removeCookie: async () => undefined,
    leavePage: async () => true, clearCaches: async () => undefined, revoke: async () => { throw new Error('offline') }, allowed: async () => true, show: () => undefined, changed: () => undefined,
  })
  await accounts.sync()
  t.store.put({ ...B, cookie: { value: 'owner:abc+/=%', expires: 4e9 } })
  assert.equal(await accounts.remove(2), false)
  assert.deepEqual(accounts.list().map((a) => a.id), [1, 2])
})

test('the store: encrypted file only, no file for short sessions or without a keyring, five at most', () => {
  const file = path.join(dir(), 'accounts.enc')
  const store = createAccountStore(file, keyring(), 'linux')
  assert.equal(store.put({ ...A, cookie: cookie('a', 0) }), true)
  assert.equal(existsSync(file), false)
  store.put({ ...B, cookie: cookie('b') })
  assert.equal(readFileSync(file, 'utf8').includes('b@example.com'), false)
  assert.deepEqual(createAccountStore(file, keyring(), 'linux').all().map((a) => a.id), [2])
  assert.deepEqual(createAccountStore(file, keyring(true, 'basic_text'), 'linux').all(), [])
  assert.deepEqual(createAccountStore(file, keyring(), 'linux', () => 5e12).all(), [])
  for (let id = 3; id <= 5; id++) assert.equal(store.put({ ...A, id, cookie: cookie('c') }), true)
  assert.equal(store.put({ ...A, id: 6, cookie: cookie('c') }), false)
  assert.equal(store.put({ ...B, cookie: cookie('d') }), true)

  const weak = path.join(dir(), 'accounts.enc')
  createAccountStore(weak, keyring(false), 'linux').put({ ...A, cookie: cookie('a') })
  assert.equal(existsSync(weak), false)
})

test('who is signed in: only a real account counts, an error is unknown', () => {
  assert.deepEqual(readAccount(200, { ...A, other: 1 }), A)
  assert.equal(readAccount(200, { id: 1, demo: true }), false)
  assert.equal(readAccount(401, null), false)
  assert.equal(readAccount(500, null), null)
})

test('the agent key follows its own account', () => {
  const d = dir()
  const main = path.join(d, 'agent-token.enc')
  writeFileSync(main, 'key of somebody')
  adoptAgentToken(d, 1)
  assert.equal(existsSync(main), false, 'a key without a recorded owner is not given to anyone')
  writeFileSync(main, 'key of 1')
  adoptAgentToken(d, 1)
  assert.equal(readFileSync(main, 'utf8'), 'key of 1')
  adoptAgentToken(d, 2)
  assert.equal(existsSync(main), false)
  writeFileSync(main, 'key of 2')
  adoptAgentToken(d, 1)
  assert.equal(readFileSync(main, 'utf8'), 'key of 1')
  adoptAgentToken(d, 2)
  assert.equal(readFileSync(main, 'utf8'), 'key of 2')
})
