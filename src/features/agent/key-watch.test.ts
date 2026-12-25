import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { createHaszno } from '../../workspace/main/blue/gate'
import { createPhone } from '../../workspace/main/blue/phone'
import { adoptAgentToken } from '../accounts-logic'
import { createKeyWatch } from './key-watch'
import { createTokenStore } from './token-store'
import type { PairResult } from './types'

const origin = 'https://haszno.example'
const SYNC = origin + '/api/blue/device/sync'
const key = (token: string): PairResult => ({ token, scope: 'write', expiresAt: null, shopName: null })
const storage = {
  isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'gnome_libsecret',
  encryptString: (v: string) => Buffer.from(Buffer.from(v).toString('base64')), decryptString: (b: Buffer) => Buffer.from(b.toString(), 'base64').toString()
}
/** Every other 401 of Haszno, and every one of a server that does not name its reason yet. */
const plain = (): Response => Response.json({ error: 'Nincs bejelentkezve', code: 'unauthenticated' }, { status: 401 })
const said = (code: string) => (): Response => Response.json({ error: 'x', code }, { status: 401 })
const revoked = said('key_revoked')
const me = (id = 7, shopId = 3) => (): Response => Response.json({ id, shopId })
const nameOf = (token: string): string => createHash('sha256').update(token).digest('hex').slice(0, 32)
const MINUTE = 60_000
const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await new Promise<void>((r) => setImmediate(r)) }

type Answer = () => Response | Promise<Response>
function rig(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'haszno-key-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'agent-token.enc')
  const tokens = createTokenStore(file, storage)
  tokens.set(key('k1'))
  const r = { now: Date.now(), changes: 0, asked: [] as { url: string; token: string }[], route: plain as Answer, me: revoked as Answer, whose: {} as Record<string, Answer>, withdrawn: [] as string[], timers: [] as { at: number; fn: () => void }[] }
  const watching = (store: typeof tokens) => createKeyWatch({
    origin, tokens: store, now: () => r.now, changed: () => { r.changes++ },
    later: (fn, ms) => { if (ms <= 1000) setImmediate(fn); else r.timers.push({ at: r.now + ms, fn }) },
    fetch: (async (url: string, init: RequestInit) => {
      const token = new Headers(init.headers).get('authorization')!.slice(7)
      r.asked.push({ url, token })
      if (url.endsWith('/revoke-current')) { r.withdrawn.push(token); return Response.json({ ok: true }) }
      return url === origin + '/api/auth/me' ? (r.whose[token] ?? r.me)() : r.route()
    }) as typeof fetch
  })
  const watch = watching(tokens)
  const call = (token = 'k1', url = SYNC): Promise<Response> => watch.fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}` } })
  const pass = async (ms: number): Promise<void> => {
    r.now += ms
    const ready = r.timers.filter((x) => x.at <= r.now)
    r.timers = r.timers.filter((x) => x.at > r.now)
    for (const x of ready) x.fn()
    await settle()
  }
  /** The app starts anew: only the disk is left. */
  const restart = () => { const store = createTokenStore(file, storage); return { tokens: store, watch: watching(store) } }
  return Object.assign(r, { dir, file, tokens, watch, call, pass, restart, checks: () => r.asked.filter((a) => a.url.endsWith('/me')).length })
}

test('a withdrawn key is looked into once for many refusals, then forgotten, also over a restart', async (t) => {
  const r = rig(t)
  const answers = await Promise.all([r.call(), r.call(), r.call()])
  assert.deepEqual(answers.map((a) => a.status), [401, 401, 401])
  await settle()
  assert.deepEqual([r.checks(), r.changes, r.tokens.get(), r.watch.trouble()], [1, 1, null, 'revoked'])
  // A late answer about the forgotten key asks nothing more.
  await r.call()
  await settle()
  assert.deepEqual([r.checks(), r.changes], [1, 1])
  // The note is plain text without the key.
  assert.deepEqual(JSON.parse(readFileSync(r.file, 'utf8')), { refused: true, homes: [], lost: true })
  const again = r.restart()
  assert.deepEqual([again.watch.trouble(), await again.watch.mayPairAlone()], ['revoked', false])
  r.tokens.set(key('k2'))
  assert.deepEqual([r.tokens.get()?.token, r.tokens.status(), r.watch.trouble()], ['k2', 'key', null])
})

test('a 401 without a reason never drops the key, however often and late it comes', async (t) => {
  const r = rig(t)
  r.me = plain
  for (let i = 0; i < 4; i++) {
    await r.call()
    await settle()
    assert.deepEqual([r.tokens.get()?.token, r.watch.trouble()], ['k1', 'unsure'])
    await r.pass(3 * 24 * 60 * MINUTE)
  }
  // The clear word does.
  r.me = revoked
  assert.equal(await r.watch.check(), 'refused')
  assert.equal(r.tokens.get(), null)
})

test('any good answer after a restart takes an old doubt back, written once', async (t) => {
  const r = rig(t)
  const doubted = (): boolean => (JSON.parse(storage.decryptString(readFileSync(r.file))) as { doubt?: true }).doubt === true
  r.me = me()
  await r.watch.check()
  r.me = plain
  await r.watch.check()
  assert.equal(doubted(), true)
  const { watch } = r.restart()
  r.route = () => Response.json({})
  await watch.fetch(SYNC, { headers: { authorization: 'Bearer k1' } })
  await settle()
  assert.equal(doubted(), false)
  const disk = statSync(r.file).ino
  await watch.fetch(SYNC, { headers: { authorization: 'Bearer k1' } })
  await settle()
  assert.equal(statSync(r.file).ino, disk)
})

test('a stray 401 leaves nothing behind once Haszno takes the key', async (t) => {
  const r = rig(t)
  r.me = me()
  await r.call()
  await settle()
  assert.deepEqual([r.tokens.get()?.token, r.watch.trouble(), r.changes], ['k1', null, 0])
  // Unknown for now: the next success clears it.
  await r.pass(MINUTE)
  r.me = () => { throw new TypeError('fetch failed') }
  await r.call()
  await settle()
  assert.equal(r.watch.trouble(), 'unsure')
  r.route = () => Response.json({})
  await r.call()
  await settle()
  assert.equal(r.watch.trouble(), null)
})

test('only Haszno\'s own 401 about the key counts as a refusal', async (t) => {
  const others: [string, Answer][] = [
    ['403', () => Response.json({ error: 'x' }, { status: 403 })],
    ['407', () => new Response('', { status: 407 })],
    ['503', () => Response.json({ error: 'x' }, { status: 503 })],
    ['a page of a proxy', () => new Response('<html>', { status: 401, headers: { 'content-type': 'text/html' } })],
    ['a 401 without a body', () => new Response(null, { status: 401 })],
    ['a sign-in page', () => new Response('<html>', { headers: { 'content-type': 'text/html' } })],
    ['no network', () => { throw new TypeError('fetch failed') }]
  ]
  for (const [name, answer] of others) {
    const r = rig(t)
    r.me = answer
    await r.call()
    await settle()
    assert.deepEqual([r.tokens.get()?.token, r.watch.trouble(), r.checks()], ['k1', 'unsure', 1], name)
    await r.call()
    await settle()
    assert.equal(r.checks(), 1, `${name}: not asked again at once`)
    for (let i = 0; i < 3; i++) { await r.pass(20 * MINUTE); await r.call(); await settle() }
    assert.equal(r.tokens.get()?.token, 'k1', `${name}: never enough`)
  }
})

test('403, 5xx, another address and another key do not touch the key', async (t) => {
  const r = rig(t)
  for (const status of [403, 500, 503]) {
    r.route = () => new Response('<html>', { status })
    await r.call()
  }
  r.route = plain
  await r.call('k0')
  await r.call('k1', 'https://elsewhere.example/api/x')
  await settle()
  assert.deepEqual([r.checks(), r.changes, r.tokens.get()?.token, r.watch.trouble()], [0, 0, 'k1', null])
})

test('a key that was replaced while the old one was looked into stays', async (t) => {
  const r = rig(t)
  let answer!: (res: Response) => void
  r.me = () => new Promise<Response>((resolve) => { answer = resolve })
  await r.call()
  await settle()
  r.tokens.set(key('k2'))
  answer(revoked())
  await settle()
  assert.deepEqual([r.tokens.get()?.token, r.watch.trouble(), r.changes], ['k2', null, 0])
})

test('pair_again offers a new key and keeps the old one; the caller still reads the answer', async (t) => {
  const r = rig(t)
  r.route = () => Response.json({ error: 'Párosítsd újra.', code: 'pair_again' }, { status: 403 })
  const answers = await Promise.all([r.call(), r.call()])
  assert.equal((await answers[0].json() as { error: string }).error, 'Párosítsd újra.')
  await settle()
  assert.deepEqual([r.tokens.get()?.token, r.watch.trouble(), r.changes, r.checks()], ['k1', 'again', 1, 0])
  // It works elsewhere, and is still to be replaced.
  r.me = me()
  r.route = () => Response.json({})
  await r.call()
  await settle()
  assert.equal(r.watch.trouble(), 'again')
  r.tokens.set(key('k2'))
  assert.equal(r.watch.trouble(), null)
})

test('over its time is not withdrawn: by Haszno\'s word, or by its clock when the one here is behind', async (t) => {
  const soon = new Date(Date.now() + 5 * MINUTE)
  const behind: Answer = () => Response.json({ error: 'x' }, { status: 401, headers: { date: new Date(+soon + MINUTE).toUTCString() } })
  for (const answer of [said('key_expired'), behind]) {
    const r = rig(t)
    r.tokens.set({ ...key('k1'), expiresAt: soon.toISOString() })
    r.me = answer
    assert.equal(await r.watch.check(), 'expired')
    assert.deepEqual([r.tokens.get(), r.tokens.status(), r.watch.trouble(), r.changes], [null, 'expired', null, 1])
    assert.equal(await r.restart().watch.mayPairAlone(), true)
  }
})

test('a key that Haszno called expired works again after a good answer, with its own time', async (t) => {
  const r = rig(t)
  const expiresAt = new Date(Date.now() + 60 * MINUTE).toISOString()
  r.tokens.set({ ...key('k1'), expiresAt })
  r.me = said('key_expired')
  await r.watch.check()
  const after = r.restart()
  assert.deepEqual([after.tokens.get(), after.tokens.status()], [null, 'expired'])
  r.me = me()
  const changes = r.changes
  assert.equal(await after.watch.mayPairAlone(), false)
  assert.deepEqual([after.tokens.get()?.expiresAt, after.tokens.status(), r.changes], [expiresAt, 'key', changes + 1])
  assert.equal(r.restart().tokens.get()?.token, 'k1')
})

test('an expired key is renewed as ever, unless Haszno withdrew it or had refused it last', async (t) => {
  const past = { ...key('k1'), expiresAt: new Date(Date.now() - 1000).toISOString() }
  for (const [answer, alone] of [[plain, true], [said('key_expired'), true], [() => { throw new TypeError('offline') }, true], [revoked, false]] as [Answer, boolean][]) {
    const r = rig(t)
    r.tokens.set(past)
    r.me = answer
    assert.equal(await r.watch.mayPairAlone(), alone)
    assert.equal(r.watch.trouble(), alone ? null : 'revoked')
  }
  // Refused once without a reason, then its time ran out while the app was closed.
  const r = rig(t)
  r.tokens.set({ ...key('k1'), expiresAt: new Date(Date.now() + 40).toISOString() })
  r.tokens.doubt('k1')
  await new Promise((done) => setTimeout(done, 60))
  const later = r.restart()
  assert.deepEqual([later.watch.trouble(), await later.watch.mayPairAlone()], ['revoked', false])
})

test('a key file that cannot be read never lets the app connect by itself', async (t) => {
  const r = rig(t)
  const mute = (o: Partial<typeof storage>) => createTokenStore(r.file, { ...storage, ...o })
  for (const store of [mute({ isEncryptionAvailable: () => false }), mute({ decryptString: () => { throw new Error('keychain') } }), mute({ decryptString: () => '{}' })]) {
    const watch = createKeyWatch({ origin, tokens: store, changed: () => undefined, fetch: () => assert.fail('asked') })
    assert.deepEqual([store.get(), watch.trouble(), await watch.mayPairAlone()], [null, 'unreadable', false])
  }
  // The note about a refusal is read without the keychain.
  r.tokens.refuse('k1')
  assert.equal(mute({ isEncryptionAvailable: () => false }).status(), 'refused')
  rmSync(r.file)
  assert.equal(await r.restart().watch.mayPairAlone(), true)
})

test('a refused key that the disk cannot take note of is still not used', (t) => {
  const r = rig(t)
  assert.equal(r.tokens.refuse('other'), false)
  // The folder of the temporary file is gone, the key file is not: only the memory is left.
  const store = createTokenStore(r.file, { ...storage, encryptString: () => { throw new Error('keyring') } })
  store.doubt('k1')
  store.expire('k1')
  assert.deepEqual([store.get(), store.status()], [null, 'expired'])
})

test('while the app is locked nothing is said about the key, nothing is checked and nothing connects', async (t) => {
  const r = rig(t)
  let locked = true
  const store = createTokenStore(r.file, storage, () => locked)
  store.refuse('k1')
  const watch = createKeyWatch({ origin, tokens: store, changed: () => undefined, fetch: () => assert.fail('asked') })
  assert.deepEqual([await watch.check(), watch.trouble(), await watch.mayPairAlone()], ['unknown', null, false])
  locked = false
  assert.equal(watch.trouble(), 'revoked')
})

test('the same account and shop find what was filed under the old key; what the phone was allowed needs a working key', async (t) => {
  // Refused in between: BLUE's data stays, the phone has to be let in anew.
  const r = rig(t)
  const first = nameOf('k1')
  assert.deepEqual(r.tokens.names('k1'), { data: first, trust: first })
  r.whose = { k1: me(), k2: me(), k3: me(), k4: me(7, 9), k5: me(8), k6: me() }
  await r.watch.check()
  r.whose.k1 = revoked
  await r.watch.check()
  assert.equal(readFileSync(r.file, 'utf8').includes('k1'), false)
  const after = r.restart()
  assert.deepEqual(await after.watch.save(key('k2')), { kept: true })
  assert.deepEqual(after.tokens.names('k2'), { data: first, trust: nameOf('k2') })

  // From a working key to the next: both stay.
  assert.deepEqual(await after.watch.save(key('k3')), { kept: true })
  assert.deepEqual(r.restart().tokens.names('k3'), { data: first, trust: nameOf('k2') })

  // Another shop, or another account, gets nothing of it; and a working key does not give way to one.
  let last = 'k3'
  for (const [other, back] of [['k4', 'k6'], ['k5', 'k7']] as const) {
    r.whose.k7 = me()
    await assert.rejects(after.watch.save(key(other)), /másik Haszno-fiókhoz vagy bolthoz/)
    assert.equal(after.tokens.get()?.token, last)
    after.tokens.refuse(last)
    assert.ok(await after.watch.save(key(other)))
    assert.deepEqual(after.tokens.names(other), { data: nameOf(other), trust: nameOf(other) })
    // The first one still finds its own again.
    after.tokens.refuse(other)
    assert.ok(await after.watch.save(key(back)))
    assert.equal(after.tokens.names(back).data, first)
    last = back
  }
})

test('an ordinary renewal after the time ran out keeps BLUE\'s data too', async (t) => {
  const r = rig(t)
  r.whose = { k1: me(), k2: me() }
  await r.watch.check()
  r.whose.k1 = said('key_expired')
  await r.watch.check()
  const after = r.restart()
  assert.equal(await after.watch.mayPairAlone(), true)
  await after.watch.save(key('k2'))
  assert.deepEqual(after.tokens.names('k2'), { data: nameOf('k1'), trust: nameOf('k2') })
})

test('without knowing whose the new key is, nothing is replaced', async (t) => {
  const r = rig(t)
  r.whose = { k1: me(), k2: () => new Response('', { status: 503 }) }
  const before = async (): Promise<void> => { await r.watch.check() }
  await before()
  const disk = readFileSync(r.file)
  await assert.rejects(r.watch.save(key('k2')), /minden a régiben maradt/)
  assert.deepEqual([r.tokens.get()?.token, readFileSync(r.file).equals(disk), r.asked.filter((a) => a.token === 'k2' && a.url.endsWith('/me')).length], ['k1', true, 3])
  // The first pairing has nothing to lose.
  rmSync(r.file)
  assert.ok(await r.watch.save(key('k2')))
  // The account was switched while Haszno was asked.
  r.whose.k3 = me()
  assert.equal(await r.watch.save(key('k3'), () => false), false)
  assert.equal(r.tokens.get()?.token, 'k2')
})

test('whose key it is, is learnt from the first good answer, once', async (t) => {
  const r = rig(t)
  r.me = me()
  r.route = () => Response.json({})
  await r.call()
  await settle()
  await r.call()
  await settle()
  assert.deepEqual([r.tokens.who(), r.checks()], [{ user: 7, shop: 3 }, 1])
})

test('after a failed try it is asked again whose key it is, not at once', async (t) => {
  const r = rig(t)
  r.me = () => new Response('', { status: 503 })
  r.route = () => Response.json({})
  for (let i = 0; i < 3; i++) { await r.call(); await settle() }
  assert.deepEqual([r.tokens.who(), r.checks()], [null, 1])
  await r.pass(5 * MINUTE)
  r.me = me()
  await r.call()
  await settle()
  assert.deepEqual([r.tokens.who(), r.checks()], [{ user: 7, shop: 3 }, 2])
})

test('it is said when nobody knows whose the old key was', async (t) => {
  const r = rig(t)
  assert.equal(r.watch.keeps(), false)
  r.me = revoked
  await r.watch.check()
  const after = r.restart()
  assert.equal(after.watch.keeps(), false)
  r.whose.k2 = me()
  assert.deepEqual(await after.watch.save(key('k2')), { kept: false })
  assert.equal(after.watch.keeps(), true)
})

test('a key that is replaced or not used is withdrawn at Haszno', async (t) => {
  const r = rig(t)
  r.whose = { k1: me(), k2: me(), k3: me(8), k4: me() }
  await r.watch.save(key('k4'), () => false)
  await assert.rejects(async () => { await r.watch.save(key('k2')); await r.watch.save(key('k3')) })
  await settle()
  assert.deepEqual([r.withdrawn, r.tokens.get()?.token], [['k4', 'k3'], 'k2'])
  // What still ran with the old one had a minute.
  await r.pass(MINUTE)
  assert.deepEqual(r.withdrawn, ['k4', 'k3', 'k1'])
})

test('a file that cannot be read is copied before a new key takes its place', async (t) => {
  const r = rig(t)
  const old = Buffer.from('broken')
  writeFileSync(r.file, old)
  r.whose.k2 = me()
  assert.equal(r.watch.trouble(), 'unreadable')
  assert.deepEqual(await r.watch.save(key('k2')), { kept: false })
  const copies = readdirSync(r.dir).filter((n) => n.includes('.unreadable-'))
  assert.equal(copies.length, 1)
  assert.deepEqual([readFileSync(join(r.dir, copies[0]!)), r.tokens.get()?.token], [old, 'k2'])
})

test('the newest three copies of unreadable files are kept, and nothing else is touched', async (t) => {
  const r = rig(t)
  for (const n of ['5', '40', '300', 'mine']) writeFileSync(`${r.file}.unreadable-${n}`, n)
  writeFileSync(r.file, 'broken')
  r.whose.k2 = me()
  await r.watch.save(key('k2'))
  const left = readdirSync(r.dir).filter((n) => n.includes('.unreadable-')).map((n) => n.split('-').at(-1)!)
  assert.equal(left.length, 4)
  assert.ok(['40', '300', 'mine'].every((n) => left.includes(n)))
})

test('a key file that cannot be copied is moved aside, and is back when the new key cannot be saved', (t) => {
  const r = rig(t)
  rmSync(r.file)
  // A folder in its place can be neither read nor copied, also by root.
  mkdirSync(r.file)
  writeFileSync(join(r.file, 'x'), '')
  r.tokens.set(key('k2'))
  assert.equal(r.tokens.get()?.token, 'k2')
  assert.equal(readdirSync(r.dir).filter((n) => n.includes('.unreadable-')).length, 1)

  rmSync(r.file)
  mkdirSync(r.file)
  writeFileSync(join(r.file, 'x'), '')
  // Something that cannot be written: the file is as it was.
  const store = createTokenStore(r.file, { ...storage, encryptString: () => ({}) as Buffer })
  assert.throws(() => store.set(key('k3')), /Nem sikerült menteni/)
  assert.deepEqual([readdirSync(r.file), store.status()], [['x'], 'unreadable'])
})

test('Haszno\'s tools notice a refused key, and the phone link goes on with the new one by itself', async (t) => {
  const r = rig(t)
  await assert.rejects(createHaszno(origin + '/api/mcp', r.watch.fetch).tools('k1'), /nem fogadta el/)
  await settle()
  assert.equal(r.watch.trouble(), 'revoked')

  const p = rig(t)
  let timer: (() => void) | null = null
  const phone = createPhone({
    origin, name: 'gép', key: () => p.tokens.get()?.token ?? null, fetch: p.watch.fetch, now: () => p.now,
    later: (fn) => { timer = fn; return () => { timer = null } },
    view: async () => ({ status: 'none', shop: null, goal: null, summary: null, agents: [], messages: [], approvals: 0, asks: [] }) as never,
    shops: async () => [], picture: () => null, command: async () => undefined, explain: String,
    memory: { device: () => '00000000-0000-4000-8000-000000000001', find: () => undefined, answered: () => [], remember: () => true },
    changed: () => undefined, log: () => undefined
  })
  t.after(() => phone.dispose())
  const next = async (): Promise<void> => { timer?.(); await settle() }
  await phone.set(true)
  await next()
  assert.deepEqual([phone.status().link, p.tokens.get()], ['refused', null])
  await next()
  await next()
  assert.equal(phone.status().link, 'nokey')
  assert.equal(p.asked.length, 2, 'one sync and one check')
  p.tokens.set(key('k2'), { who: { user: 7, shop: 3 } })
  p.route = () => Response.json({ commands: [], pollSeconds: 3 })
  await next()
  assert.deepEqual([phone.status().link, p.asked.at(-1)!.token], ['connected', 'k2'])
})

test('switching to another account and back does not bring a refused key back', async (t) => {
  const r = rig(t)
  adoptAgentToken(r.dir, 1)
  r.tokens.set(key('k1'))
  await r.call()
  await settle()
  adoptAgentToken(r.dir, 2)
  assert.deepEqual([r.tokens.get(), r.watch.trouble()], [null, null], 'the note is not about the other account')
  r.tokens.set(key('k2'))
  adoptAgentToken(r.dir, 1)
  assert.deepEqual([r.tokens.get(), r.watch.trouble()], [null, 'revoked'])
  assert.equal(await r.restart().watch.mayPairAlone(), false)

  // The answer about the first account's key comes only after the switch.
  r.tokens.set(key('k3'))
  let answer!: (res: Response) => void
  r.me = () => new Promise<Response>((resolve) => { answer = resolve })
  await r.call('k3')
  await settle()
  adoptAgentToken(r.dir, 2)
  answer(revoked())
  await settle()
  assert.deepEqual([r.tokens.get()?.token, r.watch.trouble()], ['k2', null])
  adoptAgentToken(r.dir, 1)
  assert.deepEqual([r.tokens.get(), r.watch.trouble()], [null, 'revoked'])
})
