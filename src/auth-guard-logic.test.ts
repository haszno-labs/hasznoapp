import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFirstPage, createPageSignInGuard, createSignInCache, desktopUserAgent, firstPageUrl, isAuthPage, isSignedInAnswer, needsSignIn, readSignInResponse, signInForCurrentPage, signInUrl } from './auth-guard-logic'

test('sign-in keeps the setup challenge through fragments and an empty initial URL, not a replaced route', () => {
  const origin = 'https://haszno.com'
  const setup = new URL(origin + '/app/asztali-app?challenge=original')
  const expected = signInUrl(origin, setup)
  assert.equal(signInForCurrentPage(origin, setup, ''), expected)
  assert.equal(signInForCurrentPage(origin, setup, setup.href + '#help'), expected)
  assert.equal(signInForCurrentPage(origin, setup, setup.href.replace('original', 'new')), null)
  assert.equal(signInForCurrentPage(origin, setup, origin + '/app'), null)
})

test('a late signed-out response cannot redirect a newer visit after sign-in', async () => {
  const origin = 'https://haszno.com'
  const setup = origin + '/app/asztali-app?challenge=original'
  const pending: Array<(value: boolean) => void> = []
  const freshChecks: boolean[] = []
  let resets = 0
  const guard = createPageSignInGuard(origin, (fresh) => {
    freshChecks.push(fresh)
    return new Promise((resolve) => pending.push(resolve))
  }, () => { resets++ })
  const old = guard(setup, () => setup)
  assert.equal(await guard(origin + '/belepes', () => origin + '/belepes'), null)
  const latest = guard(setup, () => setup)
  pending[1](true)
  pending[0](false)
  assert.deepEqual(await Promise.all([old, latest]), [null, null])
  assert.deepEqual(freshChecks, [true, true])
  assert.equal(resets, 1)
})

test('superseded checks cannot overwrite a newer auth result or repopulate the cache after reset', async () => {
  const waiting: Array<(value: boolean) => void> = []
  const cache = createSignInCache(() => new Promise((resolve) => waiting.push(resolve)))
  for (const latest of [true, false]) {
    const old = cache.check(0)
    const current = cache.check(0)
    const finishOld = waiting.shift()!
    waiting.shift()!(latest)
    await current
    finishOld(!latest)
    await Promise.all([old, current])
    assert.equal(await cache.check(30_000), latest)
  }
  const beforeReset = cache.check(0)
  cache.reset()
  waiting.shift()!(false)
  await beforeReset
  const afterReset = cache.check(30_000)
  assert.equal(waiting.length, 1)
  waiting.shift()!(true)
  assert.equal(await afterReset, true)
})

test('a failed refresh leaves an unexpired auth cache intact', async () => {
  const responses = [true, null]
  const cache = createSignInCache(async () => responses.shift() ?? null)
  assert.equal(await cache.check(0), true)
  assert.equal(await cache.check(0), null)
  assert.equal(await cache.check(30_000), true)
})

test('malformed account JSON clears a sign-in cache but an interrupted transfer does not', async () => {
  const interrupted = new Response(new ReadableStream({
    start(controller) { controller.error(new DOMException('interrupted', 'AbortError')) }
  }))
  const responses = [Response.json({ id: 1 }), interrupted, new Response('<html>')]
  const cache = createSignInCache(() => readSignInResponse(responses.shift()!))
  assert.equal(await cache.check(0), true)
  assert.equal(await cache.check(0), null)
  assert.equal(await cache.check(30_000), true)
  assert.equal(await cache.check(0), false)
  assert.equal(await cache.check(30_000), false)
})

test('a same-document navigation waits for a fresh account check instead of trusting an old cache hit', async () => {
  const origin = 'https://haszno.com'
  const setup = origin + '/app/asztali-app'
  const approval = setup + '?challenge=new'
  let finish!: (value: boolean) => void
  let calls = 0
  const cache = createSignInCache(async () => ++calls === 1 ? true : new Promise((resolve) => { finish = resolve }))
  assert.equal(await cache.check(0), true)
  const guard = createPageSignInGuard(origin, (fresh) => cache.check(fresh ? 0 : 30_000), cache.reset)
  const initial = guard(setup, () => approval)
  const duringLoad = guard(approval, () => approval)
  assert.equal(calls, 2)
  finish(false)
  assert.deepEqual(await Promise.all([initial, duringLoad]), [null, signInUrl(origin, new URL(approval))])
})

const O = 'https://haszno.com'

test('the app and the marketplace need an account; sign-in, sign-up and legal pages do not', () => {
  for (const p of ['/app', '/app/rendelesek', '/shop', '/shop/hirdetes/12', '/hu/app', '/en/app/x']) assert.equal(needsSignIn(p), true, p)
  // The public home page in every language stays reachable without an account.
  for (const p of ['/', '/hu', '/hu/', '/en', '/sk']) assert.equal(needsSignIn(p), false, p)
  for (const p of ['/belepes', '/hu/belepes', '/hu/regisztracio']) assert.equal(isAuthPage(p), true, p)
  for (const p of ['/belepes', '/regisztracio', '/elfelejtett-jelszo', '/aszf', '/adatkezeles', '/application']) assert.equal(needsSignIn(p), false, p)
})

test('sign-in url keeps an internal destination only', () => {
  assert.equal(signInUrl(O, new URL(O + '/app/rendelesek?status=uj')), O + '/belepes?next=%2Fapp%2Frendelesek%3Fstatus%3Duj')
  assert.equal(signInUrl(O, new URL(O + '/')), O + '/belepes')
  assert.equal(signInUrl(O, new URL('https://evil.example/app/x')), O + '/belepes')
  assert.equal(signInUrl(O, null), O + '/belepes')
})

test('deep link cold start signed out lands on sign-in with next pointing to deep link', () => {
  // Simulates cold start: user receives haszno://app/rendelesek/123?status=uj
  // while signed out, should redirect to sign-in with next= target
  const deepLink = new URL('https://haszno.com/app/rendelesek/123?status=uj')
  const result = signInUrl(O, deepLink)
  assert.equal(result, O + '/belepes?next=%2Fapp%2Frendelesek%2F123%3Fstatus%3Duj')
})

test('first page: cold-start deep link opens directly when signed in, becomes next= when signed out', () => {
  const app = O + '/app'
  const link = O + '/app/rendelesek/123?status=uj'
  assert.equal(firstPageUrl(true, link, O, app), link)
  assert.equal(firstPageUrl(null, link, O, app), link, 'offline/slow check: open it, the page guard decides')
  assert.equal(firstPageUrl(false, link, O, app), O + '/belepes?next=%2Fapp%2Frendelesek%2F123%3Fstatus%3Duj')
  assert.equal(firstPageUrl(true, null, O, app), app)
  assert.equal(firstPageUrl(false, null, O, app), O + '/belepes?next=%2Fapp')
})

test('a page opened before the check has answered stays hidden until it is kept', () => {
  const page = createFirstPage(O + '/app')
  page.navigated(O + '/app')
  page.finished()
  assert.equal(page.ready(), false)
  page.answer(null)
  assert.equal(page.ready(), true)
})

test('a page opened early is never shown when the answer names another one', () => {
  const page = createFirstPage(O + '/app')
  page.answer(O + '/belepes?next=%2Fapp')
  // The early page arrives and finishes after the sign-in page was asked for.
  page.navigated(O + '/app')
  page.finished()
  assert.equal(page.decided(), false)
  assert.equal(page.ready(), false)
  page.navigated(O + '/belepes?next=%2Fapp')
  assert.equal(page.ready(), false)
  page.finished()
  assert.equal(page.ready(), true)
})

test('the early address opened again after the answer is an ordinary page', () => {
  const page = createFirstPage(O + '/app')
  page.navigated(O + '/app')
  page.answer(O + '/belepes?next=%2Fapp')
  page.navigated(O + '/app')
  assert.equal(page.decided(), true)
})

test('… also when its first load never arrived', () => {
  const page = createFirstPage(O + '/app')
  page.started(O + '/app')
  page.answer(O + '/belepes?next=%2Fapp')
  page.started(O + '/belepes?next=%2Fapp')
  page.started(O + '/app')
  page.navigated(O + '/app')
  assert.equal(page.decided(), true)
})

test('after the automatic sign-in the same address is loaded again before it is shown; without an early page any page counts', () => {
  const again = createFirstPage(O + '/app')
  again.navigated(O + '/app')
  again.finished()
  again.answer(O + '/app')
  assert.equal(again.ready(), false)
  again.navigated(O + '/app')
  again.finished()
  assert.equal(again.ready(), true)
  const none = createFirstPage(null)
  none.answer(O + '/app')
  none.navigated('data:text/html,offline')
  none.finished()
  assert.equal(none.ready(), true)
})

test('deep link with shop path requires sign-in', () => {
  const deepLink = new URL('https://haszno.com/shop/hirdetes/456')
  const result = signInUrl(O, deepLink)
  assert.equal(result, O + '/belepes?next=%2Fshop%2Fhirdetes%2F456')
})

test('deep link preserves query string in next parameter', () => {
  const deepLink = new URL('https://haszno.com/app/kapcsolat?message=hello&from=app#section')
  const result = signInUrl(O, deepLink)
  // Fragment is stripped, query is preserved
  assert.equal(result, O + '/belepes?next=%2Fapp%2Fkapcsolat%3Fmessage%3Dhello%26from%3Dapp')
})

test('only a 200 with an account id counts as signed in (public demo does not)', () => {
  assert.equal(isSignedInAnswer(200, { id: 7, email: 'a@b.hu' }), true)
  assert.equal(isSignedInAnswer(401, { error: 'x' }), false)
  assert.equal(isSignedInAnswer(503, { error: 'temporarily unavailable' }), null)
  assert.equal(isSignedInAnswer(200, null), false)
  assert.equal(isSignedInAnswer(200, {}), false)
  assert.equal(isSignedInAnswer(200, { id: null }), false)
  assert.equal(isSignedInAnswer(200, { demo: true, id: 7 }), false)
  assert.equal(isSignedInAnswer(200, { demo: true }), false)
})

test('desktop user agent: one marker, no Electron token', () => {
  const ua = desktopUserAgent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) hasznoapp/0.4.0 Chrome/140.0 Electron/45.4.1 Safari/537.36', '0.4.0')
  assert.match(ua, /HasznoDesktop\/0\.4\.0$/)
  assert.doesNotMatch(ua, /Electron\//)
  assert.equal(desktopUserAgent(ua, '0.4.1').match(/HasznoDesktop/g)?.length, 1)
})
