import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { AGENT_PANEL_HTML, escapeAgentHtml, renderAgentMarkdown } from './panel-html'
import { exchangePairCode, isPairingPage, pairFromSession, parsePairLink, createPkce, pairingPageUrl } from './pairing'
import { createTokenStore } from './token-store'
import type { PairResult } from './types'

const code = 'AHJKMNPZ29'
const link = `haszno://pair?code=${code}`
const origin = 'https://haszno.example'
const token: PairResult = { token: 'test-secret', scope: 'write', expiresAt: null, shopName: 'Próbabolt' }

const VERIFIER = 'v'.repeat(43)

test('pairing page matcher requires the trusted route and the expected challenge state', () => {
  const setup = origin + '/app/asztali-app'
  const { challenge } = createPkce()
  const approval = pairingPageUrl(setup, challenge)
  assert.equal(isPairingPage(setup, setup, null), true)
  assert.equal(isPairingPage(approval, setup, null), false)
  assert.equal(isPairingPage(approval, setup, challenge), true)
  assert.equal(isPairingPage(approval, setup, 'other-challenge'), false)
  assert.equal(isPairingPage(approval + '&challenge=' + challenge, setup, challenge), false)
  for (const url of ['', origin + '/app', setup + '-other', setup.replace('https:', 'http:'),
    setup.replace('https://', 'https://name@'), setup.replace('haszno.example', 'elsewhere.example')]) {
    assert.equal(isPairingPage(url, setup), false)
  }
})

test('parsePairLink only accepts the exact scheme, host, parameter and code alphabet', () => {
  assert.equal(parsePairLink(link), code)
  for (const invalid of [
    '', `https://pair?code=${code}`, `haszno://agent?code=${code}`, `haszno://pair/?code=${code}`,
    `haszno://user@pair?code=${code}`, `haszno://pair:40?code=${code}`, `haszno://pair?CODE=${code}`,
    `haszno://pair?code=${code.toLowerCase()}`, 'haszno://pair?code=IO01AHJKMN', `haszno://pair?code=%41${code.slice(1)}`,
    `haszno://pair?code=${code.slice(1)}`, `${link}A`, `${link}&code=${code}`, `${link}&x=1`, `${link}#x`,
    ` ${link}`, `${link}\n`
  ]) assert.equal(parsePairLink(invalid), null, JSON.stringify(invalid))
})

test('exchange posts the code and normalized device, then validates the credential', async () => {
  const fetchImpl: typeof fetch = async (input, init) => {
    assert.equal(input, `${origin}/api/auth/desktop-pair/exchange`)
    assert.equal(init?.method, 'POST')
    assert.deepEqual(init.headers, { 'Content-Type': 'application/json' })
    assert.equal(init.redirect, 'error')
    assert.deepEqual(JSON.parse(String(init.body)), { code, verifier: VERIFIER, device: 'h'.repeat(60) })
    return Response.json(token)
  }
  assert.deepEqual(await exchangePairCode(origin, code, VERIFIER, `  ${'h'.repeat(62)}  `, fetchImpl), token)
  await assert.rejects(exchangePairCode(origin, code, VERIFIER, 'host', async () => Response.json({ ...token, scope: 'admin' })), /Nem sikerült párosítani/)
})

test('exchange maps invalid, expired, network and server errors to Hungarian messages', async () => {
  const response = (status: number, error: string): typeof fetch => async () => Response.json({ error }, { status })
  await assert.rejects(exchangePairCode(origin, code, VERIFIER, 'host', response(400, 'pair_invalid')), /párosítási kód érvénytelen/)
  await assert.rejects(exchangePairCode(origin, code, VERIFIER, 'host', response(410, 'pair_expired')), /párosítási kód lejárt/)
  await assert.rejects(exchangePairCode(origin, code, VERIFIER, 'host', response(500, 'internal')), /Nem sikerült párosítani/)
  await assert.rejects(exchangePairCode(origin, code, VERIFIER, 'host', async () => { throw new Error('offline') }), /Nem sikerült elérni/)
})

function tokenFile(t: { after(fn: () => void): void }): string {
  const dir = mkdtempSync(join(tmpdir(), 'haszno-token-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return join(dir, 'token')
}

const fakeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(value).reverse(),
  decryptString: (value: Buffer) => Buffer.from(value).reverse().toString()
}

test('token store writes private ciphertext, round-trips and clears', (t) => {
  const file = tokenFile(t)
  const store = createTokenStore(file, fakeStorage)
  assert.equal(store.get(), null)
  store.set(token)
  assert.equal(readFileSync(file).includes(token.token), false)
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.deepEqual(createTokenStore(file, fakeStorage).get(), token)
  store.clear()
  store.clear()
  assert.equal(existsSync(file), false)
  assert.equal(store.get(), null)
})

test('token store withholds the key while the app is locked or signed out, and gives it back afterwards', (t) => {
  let locked = false
  const store = createTokenStore(tokenFile(t), fakeStorage, () => locked)
  store.set(token)
  assert.deepEqual(store.get(), token)
  locked = true
  assert.equal(store.get(), null)
  locked = false
  assert.deepEqual(store.get(), token)
})

test('token store refuses unavailable encryption without writing and drops expired tokens', (t) => {
  const file = tokenFile(t)
  const unavailable = createTokenStore(file, { ...fakeStorage, isEncryptionAvailable: () => false })
  assert.throws(() => unavailable.set(token), /A rendszer kulcstartója nem érhető el/)
  assert.equal(existsSync(file), false)
  if (process.platform === 'linux') {
    const basic = createTokenStore(file, { ...fakeStorage, getSelectedStorageBackend: () => 'basic_text' })
    assert.throws(() => basic.set(token), /A rendszer kulcstartója nem érhető el/)
    assert.equal(existsSync(file), false)
  }
  const store = createTokenStore(file, fakeStorage)
  store.set({ ...token, expiresAt: new Date(Date.now() - 10_000).toISOString() })
  assert.equal(store.get(), null)
})

test('markdown escapes raw HTML, event attributes, and leaves javascript links as text', () => {
  assert.equal(escapeAgentHtml(`<&>"'`), '&lt;&amp;&gt;&quot;&#39;')
  const malicious = '**<script>alert(1)</script>**\r\n`<img src=x onerror="alert(1)">`\n' +
    '[Megnyitás](javascript:alert(1)) <a href="javascript:alert(1)">Kattints</a>'
  assert.equal(renderAgentMarkdown(malicious),
    '<strong>&lt;script&gt;alert(1)&lt;/script&gt;</strong><br><code>&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</code><br>' +
    '[Megnyitás](javascript:alert(1)) &lt;a href=&quot;javascript:alert(1)&quot;&gt;Kattints&lt;/a&gt;')
})

test('Google Ads command uses a named, icon-only copy button', () => {
  const copy = AGENT_PANEL_HTML.match(/<button\b[^>]*\bid="adsCopy"[^>]*>([\s\S]*?)<\/button>/)
  assert.ok(copy)
  assert.match(copy[0], /aria-label="Parancs másolása"/)
  assert.match(copy[1], /^\s*<svg\b[^>]*aria-hidden="true"[^>]*>[\s\S]*<\/svg>\s*$/)
})

test('panel CSP pins its only inline script and style', () => {
  for (const tag of ['script', 'style']) {
    const content = AGENT_PANEL_HTML.match(new RegExp(`<${tag}>([\\s\\S]+?)</${tag}>`))?.[1]
    assert.ok(content)
    const hash = createHash('sha256').update(content).digest('base64')
    assert.ok(AGENT_PANEL_HTML.includes(`${tag}-src 'sha256-${hash}'`))
  }
  assert.equal(AGENT_PANEL_HTML.includes('unsafe-inline'), false)
})

test('pkce: a fresh 43-char verifier per pairing, challenge = base64url(sha256(verifier)), page url carries only the challenge', async () => {
  const { createHash } = await import('node:crypto')
  const a = createPkce()
  const b = createPkce()
  assert.match(a.verifier, /^[A-Za-z0-9_-]{43}$/)
  assert.notEqual(a.verifier, b.verifier)
  assert.equal(a.challenge, createHash('sha256').update(a.verifier).digest('base64url'))
  const url = pairingPageUrl('https://haszno.com/app/asztali-app', a.challenge)
  assert.equal(url, 'https://haszno.com/app/asztali-app?challenge=' + a.challenge)
  assert.ok(!url.includes(a.verifier))
})

test('pairFromSession asks for a write key with the session, falls back to read-only, and redeems with its own verifier', async () => {
  let challenge = ''
  let owner = true
  let asked: string[] = []
  const start = (async (url: string, init: RequestInit) => {
    assert.equal(url, `${origin}/api/auth/desktop-pair/start`)
    const body = JSON.parse(String(init.body)) as { scope: string; challenge: string }
    asked.push(body.scope)
    if (body.scope === 'write' && !owner) return Response.json({}, { status: 403 })
    challenge = body.challenge
    return Response.json({ code }, { status: 201 })
  }) as unknown as typeof fetch
  const exchange: typeof fetch = async (_url, init) => {
    const { verifier } = JSON.parse(String(init?.body)) as { verifier: string }
    assert.equal(createHash('sha256').update(verifier).digest('base64url'), challenge)
    return Response.json({ ...token, scope: asked.at(-1) })
  }
  assert.equal((await pairFromSession(origin, 'host', start, undefined, exchange))?.scope, 'write')
  assert.deepEqual(asked, ['write'])
  owner = false
  asked = []
  assert.equal((await pairFromSession(origin, 'host', start, undefined, exchange))?.scope, 'read')
  assert.deepEqual(asked, ['write', 'read'])
  assert.equal(await pairFromSession(origin, 'host', start, ['write'], exchange), null)
  owner = true
  const never: typeof fetch = async () => { throw new Error('must not be called') }
  for (const status of [401, 403, 500]) {
    assert.equal(await pairFromSession(origin, 'host', async () => Response.json({}, { status }), undefined, never), null)
  }
  assert.equal(await pairFromSession(origin, 'host', start, ['read'], async () => Response.json({ ...token, scope: 'write' })), null)
})

test('the panel carries BLUE\'s logo as data, and its policy lets only that in', () => {
  assert.equal(AGENT_PANEL_HTML.match(/<img class="mark" src="data:image\/webp;base64,/g)?.length, 2)
  assert.ok(AGENT_PANEL_HTML.includes('img-src data:;'))
})
