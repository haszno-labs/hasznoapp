import test from 'node:test'
import assert from 'node:assert/strict'
import { BODY_MAX, FAILED, openPage, ownWords, pageNotes, readThread, roomFor, sendReport, shorten, tellable, wholeReport, type Post } from './problem-logic'

const who = { home: '/home/kovacs.anna', user: 'kovacs.anna', host: 'anna-laptop' }

test('problem report: the names of the computer and its user, addresses and keys stay here', () => {
  const text = [
    'Mappa: /home/kovacs.anna/Letöltések/cimke.pdf', 'Másé: /Users/peter/x', 'Windows: C:\\Users\\Kiss Péter\\AppData', 'Nyomtató: HP kovacs.anna gépén (192.168.1.20)',
    'Gép: anna-laptop', 'E-mail: bolt.nev+x@pelda.hu', 'token=abcdef123456', 'Authorization: Bearer abcdefghijkl123', 'Chrome: 142.0.7444.59', 'Haszno verzió: 0.8.25'
  ].join('\n')
  const out = tellable(text, who)
  for (const gone of ['kovacs', 'peter', 'Kiss', 'Péter', 'anna', '192.168', 'pelda', 'abcdef']) assert.ok(!out.includes(gone), `${gone}\n${out}`)
  assert.match(out, /Mappa: ~\/Letöltések\/cimke\.pdf/)
  // Versions are no addresses.
  assert.match(out, /Chrome: 142\.0\.7444\.59/)
  assert.match(out, /Haszno verzió: 0\.8\.25/)
  // Written in another case it is the same computer and the same user.
  const loud = tellable('C:\\USERS\\KOVACS.ANNA\\x, /HOME/KOVACS.ANNA/y, \\\\ANNA-LAPTOP\\Zebra, Kovacs.Anna', who)
  assert.ok(!/anna/i.test(loud), loud)
  // IPv6 in all its forms; a time of day and a version stay.
  for (const address of ['2a01:36d:1200:4c::1', 'fe80::1ff:fe23:4567:890a%eth0', '::1', '::ffff:192.168.1.20', '2001:DB8:0:0:8:800:200C:417A']) assert.equal(tellable(`Cím: [${address}]:443, ${address}.`, who), 'Cím: [[cím]]:443, [cím].', address)
  assert.equal(tellable('Ekkor: 2026-12-26 10:45:34, arány 16:9, std::vector', who), 'Ekkor: 2026-12-26 10:45:34, arány 16:9, std::vector')
  // A name of one or two letters would blot out half of the text.
  assert.equal(tellable('Az app adatai', { home: '/', user: 'a', host: 'p' }), 'Az app adatai')
})

test('problem report: what goes always fits, and is the words with the data shown', () => {
  const diag = shorten(Array.from({ length: 200 }, (_, i) => `Sor ${i}: érték`).join('\n'))
  assert.ok(diag.length <= 1800 && diag.endsWith('\n…') && /Sor \d+: érték\n…$/.test(diag))
  assert.equal(shorten('rövid\n'), 'rövid')
  assert.ok(shorten('x'.repeat(5000)).length <= 1800)
  const words = 'á'.repeat(roomFor(diag))
  assert.equal(wholeReport(words, diag).length, BODY_MAX)
  assert.ok(wholeReport(words, diag).endsWith(diag))
})

test('problem report: a password among the words is hidden, ordinary ones stay', () => {
  assert.ok(!ownWords('Beírtam: jelszó: hunter2abc').includes('hunter2'))
  const plain = 'A 1024-es rendelésnél (vevo@pelda.hu) nem indult a nyomtatás.\nhttps://haszno.com/app/rendelesek?lap=2'
  assert.equal(ownWords(`  ${plain}\r\n`), plain)
})

const server = (...answers: [number, unknown][]) => {
  const calls: { path: string; body: Record<string, string>; headers: Record<string, string> }[] = []
  const post: Post = async (path, body, headers) => {
    calls.push({ path, body, headers })
    const [status, json] = answers.shift()!
    return { status, json }
  }
  return { post, calls }
}
const made = { id: 'conv_1', token: 'tok-1', messages: [{ id: 5, author: 'visitor', body: 'x' }] }
const old = { id: 'conv_0', token: 'tok-0' }

test('problem report: a new conversation, and never the field that is a trap for robots', async () => {
  const s = server([201, made])
  assert.deepEqual(await sendReport(s.post, { thread: null, body: 'x', email: 'a@b.hu' }), { ok: true, thread: { id: 'conv_1', token: 'tok-1' }, last: { id: 5, author: 'visitor' } })
  assert.deepEqual(s.calls, [{ path: '/api/support/conversations', body: { body: 'x', topic: 'egyeb', locale: 'hu', email: 'a@b.hu' }, headers: {} }])
})

test('problem report: into the conversation there is; one that is gone or full is replaced', async () => {
  const s = server([201, { messages: [{ id: 9, author: 'visitor' }] }])
  assert.deepEqual(await sendReport(s.post, { thread: old, body: 'x', email: null }), { ok: true, thread: old, last: { id: 9, author: 'visitor' } })
  assert.deepEqual(s.calls, [{ path: '/api/support/conversations/conv_0/messages', body: { body: 'x' }, headers: { 'x-support-token': 'tok-0' } }])
  for (const status of [404, 429]) {
    const t = server([status, null], [201, made])
    assert.deepEqual((await sendReport(t.post, { thread: old, body: 'x', email: null })).ok, true)
    assert.equal(t.calls[1].path, '/api/support/conversations')
  }
})

test('problem report: no answer is not tried again, for it may have arrived', async () => {
  for (const [status, why] of [[0, 'unsure'], [500, 'unsure'], [502, 'unsure'], [403, 'refused']] as const) {
    const s = server([status, null])
    assert.deepEqual(await sendReport(s.post, { thread: old, body: 'x', email: null }), { ok: false, why })
    assert.equal(s.calls.length, 1)
  }
  assert.deepEqual(await sendReport(server([429, null]).post, { thread: null, body: 'x', email: null }), { ok: false, why: 'limit' })
  // An answer without a conversation in it is no success, and no certain failure either.
  assert.deepEqual(await sendReport(server([201, { id: 'a b', token: 'x' }]).post, { thread: null, body: 'x', email: null }), { ok: false, why: 'unsure' })
  assert.match(FAILED.unsure, /lehet, hogy a bejelentésed megérkezett/)
})

test('problem report: a page that hangs holds nothing up', async () => {
  const never = pageNotes(() => new Promise(() => undefined), 20)
  assert.deepEqual([await never.thread(7), await never.keep(7, old, null)], [null, false])
  const gone = pageNotes(() => Promise.reject(new Error('closed')), 20)
  assert.deepEqual([await gone.thread(7), await gone.keep(7, old, null)], [null, false])
  const asked: string[] = []
  const there = pageNotes(async (code) => { asked.push(code); return code.startsWith('localStorage.getItem') ? JSON.stringify(old) : true }, 20)
  assert.deepEqual([await there.thread(7), await there.keep(7, old, null)], [old, true])
  assert.equal(asked[0], 'localStorage.getItem("haszno.support.thread.7")')
})

test('problem report: a conversation from the page is only one of the right shape', () => {
  assert.deepEqual(readThread({ ...old, more: 1 }), old)
  for (const bad of [null, 'x', {}, { id: '../../admin', token: 'x' }, { id: 'a', token: 'x\ny' }, { id: 'a', token: '' }]) assert.equal(readThread(bad), null)
})

test('problem report: of the open page only its plain words are told, never a token or a number in its address', () => {
  assert.equal(openPage('https://haszno.com/hu/app/rendelesek?x=titok#titok'), '/hu/app/rendelesek')
  assert.equal(openPage('https://haszno.com/futar/kovetes/aBcDeFgHiJkL'), '/futar/…')
  // A code can look like a word: only the first part of an address is a page's name.
  assert.equal(openPage('https://haszno.com/meghivo/qwhzkdmvbn'), '/meghivo/…')
  assert.equal(openPage('https://haszno.com/hu/taxi/fuvar/qwhzkdmvbn'), '/hu/taxi/…')
  assert.equal(openPage('https://haszno.com/app/rendelesek/48213'), '/app/rendelesek/…')
  assert.equal(openPage('https://haszno.com/futar/abcdefghijklmnopqrstuvwxyzabcdef'), '/futar/…')
  assert.equal(openPage('https://haszno.com/app/vevok/teszt%40example.test'), '/app/vevok/…')
  assert.equal(openPage(''), '/')
})
