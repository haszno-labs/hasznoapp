// „Rád várnak”: an agent before a sign-in page only the owner can pass. One message, no secrets, and it goes away.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BrowserSpace } from './browser'
import { taskId } from './far'
import { createLogins, hostOf, LOGIN_MS, loginQuestion, pageTitle, plainTitle, RENEW_MS, TAKEN_LOOKS, type LoginDeps } from './login'
import { NotSure, PanelBusy, type MachineAgent } from './machine'
import { agent, rig, skip, until } from './rig.test'

const space = (n: number, more: Partial<BrowserSpace> = {}): BrowserSpace => ({ id: n, name: `munka ${n}`, ownership: 'agentDelegatedToUser', title: 'Bejelentkezés', url: 'https://belepes.pelda.hu/login', pane: { id: `%${n}`, socket: '/tmp/tmux-1000/default' }, ...more })
const LEAD = { lead: true, words: true, watched: false }
const alive = (): boolean => true

/** Each command comes from the panel with the number of its space, unless said otherwise. */
const fromPanels = (logins: ReturnType<typeof createLogins>): typeof logins => ({ ...logins, wait: (id, what, from = `tmux:default:%${id}`) => logins.wait(id, what, from) })

function setUp(t: TestContext) {
  const dir = mkdtempSync(path.join(tmpdir(), 'login-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const w = { at: Date.parse('2026-12-25T10:00:00Z'), spaces: [1, 2, 3, 4, 5].map((n) => space(n)), agents: [1, 2, 3, 4, 5].map((n) => agent(n, { pid: n })) as MachineAgent[], sent: [] as string[][], reach: 'answer' as 'answer' | 'see' | 'none', notices: [] as string[], logs: [] as unknown[], fail: null as Error | null, account: 'fiok' }
  const deps: LoginDeps = {
    file: path.join(dir, 'blue', 'login-waits.json'), now: () => w.at, account: () => w.account, reach: () => w.reach,
    browser: async () => ({ spaces: async () => w.spaces }),
    machine: async () => ({ list: async () => w.agents, send: async (id, text, may) => { if (w.fail) throw w.fail; assert.equal(may!(), true); w.sent.push([id, text]) } }),
    notify: (title, body) => void w.notices.push(`${title} ${body}`), changed: () => undefined, log: (...a) => void w.logs.push(a)
  }
  return { w, deps, logins: fromPanels(createLogins(deps)), mark: () => JSON.parse(readFileSync(deps.file, 'utf8')) as { version: number; waits: { space: number; name: string; until: string }[] } }
}

test('one stop is one question: it comes after a minute, and saying it again brings no new one', async (t) => {
  const { w, logins, mark } = setUp(t)
  await logins.wait(1, 'login')
  assert.deepEqual(logins.questions('fiok', LEAD), [])
  w.at += 60_000
  const [q] = logins.questions('fiok', LEAD)
  assert.equal(q.name, 'Agent 1')
  assert.match(q.text!, /^Belépésre vár\.\nOldal: belepes\.pelda\.hu\nAz oldal címe: „Bejelentkezés”\nMióta vár: /)
  assert.match(q.text!, /soha ne ide írd/)
  assert.deepEqual(q.options!.map((o) => o.label), ['Most ráérek', 'Beléptem, folytathatja', 'Most nem tudok belépni'])
  // Another page of the same sign-in: the same question with other words.
  await logins.wait(1, 'code')
  const again = logins.questions('fiok', LEAD)
  assert.deepEqual([again.length, again[0].id, w.notices.length], [1, q.id, 1])
  assert.match(again[0].text!, /^Kétlépcsős kódra vár/)
  // Another account's phone hears nothing of it, and the mark names the space for the clean-up.
  assert.deepEqual(logins.questions('masik', LEAD), [])
  assert.deepEqual([mark().version, mark().waits.map((x) => [x.space, x.name, x.until])], [1, [[1, 'munka 1', '2026-12-26T10:00:00.000Z']]])
})

test('with the phone page open it comes at once, and stays after the page is closed', async (t) => {
  const { w, logins } = setUp(t)
  await logins.wait(1, 'login')
  w.at += 2000
  assert.equal(logins.questions('fiok', { ...LEAD, watched: true }).length, 1)
  assert.equal(logins.questions('fiok', LEAD).length, 1)
})

test('it ends when the space or its agent is gone, or taken back, but not after one look that failed', async (t) => {
  type World = ReturnType<typeof setUp>['w']
  const ends: [(w: World) => void, number][] = [[(w) => { w.spaces = [] }, 2], [(w) => { w.agents = [] }, 2], [(w) => { w.agents = [agent(1, { pid: 99 })] }, 2], [(w) => { w.spaces = [space(1, { ownership: 'agent' })] }, TAKEN_LOOKS]]
  for (const [end, looks] of ends) {
    const { w, logins, mark } = setUp(t)
    await logins.wait(1, 'login')
    w.at += 60_000
    await logins.look()
    assert.equal(logins.questions('fiok', LEAD).length, 1)
    end(w)
    for (let i = 1; i < looks; i++) await logins.look()
    assert.equal(logins.questions('fiok', LEAD).length, 1)
    await logins.look()
    assert.deepEqual([logins.questions('fiok', LEAD), mark().waits], [[], []])
  }
})

test('the agent says itself that it is over', async (t) => {
  const { w, logins } = setUp(t)
  await logins.wait(1, 'login')
  await logins.done(1)
  w.at += 60_000
  assert.deepEqual([logins.questions('fiok', LEAD), logins.list()], [[], 'Egyetlen felület sem vár belépésre.'])
})

test('„Most ráérek”: the agent is told to open the page anew, and the same question says when it is fresh', async (t) => {
  const { w, logins } = setUp(t)
  await logins.wait(1, 'login')
  w.at += 60_000
  const [q] = logins.questions('fiok', LEAD)
  await logins.choose(q.id, '1', alive)
  assert.equal(w.sent[0][0], 'tmux:default:%1')
  assert.match(w.sent[0][1], /^A tulajdonos üzenete telefonról: Most ráérek belépni\..*blue login 1\. Jelszót vagy kódot ne kérj, ne olvass és ne írj be\.$/)
  assert.match(logins.questions('fiok', LEAD)[0].text!, /Szóltam az ügynöknek/)
  // It takes the space back, and opens the page in another one.
  w.spaces = [space(1, { ownership: 'agent' })]
  for (let i = 0; i < 3; i++) await logins.look()
  w.spaces = [space(7, { pane: { id: '%1', socket: '/tmp/tmux-1000/default' } })]
  await logins.wait(7, 'login', 'tmux:default:%1')
  const [fresh, ...more] = logins.questions('fiok', LEAD)
  assert.deepEqual([fresh.id, more.length, w.notices.length], [q.id, 0, 1])
  assert.match(fresh.text!, /frissítette a belépőlapot/)
  await logins.choose(q.id, '2', alive)
  assert.match(w.sent[1][1], /Beléptem a\(z\) 7\./)
  assert.deepEqual(logins.questions('fiok', LEAD), [])
  await assert.rejects(logins.choose(q.id, '1', alive), /már nem vár/)
})

test('an agent that does not come back with a fresh page is not waited for', async (t) => {
  const { w, logins } = setUp(t)
  await logins.wait(1, 'login')
  w.at += 60_000
  await logins.choose(logins.questions('fiok', LEAD)[0].id, '1', alive)
  w.spaces = []
  w.at += RENEW_MS
  await logins.look()
  await logins.look()
  assert.deepEqual(logins.questions('fiok', LEAD), [])
})

test('an answer that did not get there leaves the question; an agent outside tmux reads the answer itself', async (t) => {
  const { w, logins } = setUp(t)
  w.spaces[1] = space(2, { pane: null })
  await logins.wait(1, 'login')
  assert.match(await logins.wait(2, 'login', null), /nézd meg percenként.*: blue login\./)
  w.at += 60_000
  const [one, two] = logins.questions('fiok', LEAD)
  w.fail = new PanelBusy('typing')
  await assert.rejects(logins.choose(one.id, '2', alive), /gépel vagy görget/)
  // It may have arrived: the owner is not told that it did not.
  w.fail = new NotSure('typed, not seen to go')
  await assert.rejects(logins.choose(one.id, '2', alive), /nem látom, hogy az ügynök megkapta-e/)
  await assert.rejects(logins.choose(one.id, '9', alive), /nincs ilyen válasz/)
  assert.equal(logins.questions('fiok', LEAD).length, 2)
  await logins.choose(two.id, '3', alive)
  assert.deepEqual(logins.questions('fiok', LEAD).map((q) => q.id), [one.id])
  assert.match(logins.list(), /\n2\. felület: A tulajdonos üzenete telefonról: Most nem tudok belépni/)
  // A late tap is told what is so, not that a switch is off.
  assert.equal(logins.has(two.id), true)
})

test('three at most, also when they come together, and a day at most', async (t) => {
  const { w, logins, mark } = setUp(t)
  const done = await Promise.allSettled([1, 2, 3, 4, 5].map((n) => logins.wait(n, 'login')))
  assert.deepEqual(done.map((d) => d.status), ['fulfilled', 'fulfilled', 'fulfilled', 'rejected', 'rejected'])
  assert.equal(mark().waits.length, 3)
  // Said again just before the end it does not begin anew.
  w.at += LOGIN_MS - 1000
  await logins.wait(1, 'login')
  w.at += 1000
  assert.deepEqual(logins.questions('fiok', LEAD), [])
  await logins.look()
  assert.deepEqual(mark().waits, [])
  await logins.wait(4, 'login')
})

test('it needs a space that was handed over and has a web page', async (t) => {
  const { w, logins } = setUp(t)
  w.spaces = [space(1, { ownership: 'agent' }), space(2, { url: '' }), space(3, { url: 'file:///home/x/titok' })]
  await assert.rejects(logins.wait(9, 'login'), /Nincs 9/)
  await assert.rejects(logins.wait(1, 'login'), /handOff\(1\)/)
  await assert.rejects(logins.wait(2, 'login'), /nincs weboldal/)
  await assert.rejects(logins.wait(3, 'login'), /nincs weboldal/)
})

test('it outlives a restart of the app without a second message, and a broken file does no harm', async (t) => {
  const { w, deps, logins } = setUp(t)
  await logins.wait(1, 'login')
  w.at += 60_000
  const [q] = logins.questions('fiok', LEAD)
  assert.equal(createLogins(deps).questions('fiok', LEAD)[0].id, q.id)
  writeFileSync(deps.file, '{"version":1,"waits":[{"space":"x"},null')
  assert.deepEqual(createLogins(deps).questions('fiok', LEAD), [])
  logins.clear()
  assert.deepEqual(logins.questions('fiok', LEAD), [])
})

test('no code, key, e-mail address or address with parameters gets out, neither to the phone nor to the file, the log or the notice', async (t) => {
  const { w, logins, deps } = setUp(t)
  const secrets = ['482913', '482 913', 'G-771204', 'kati@pelda.hu', 'abcDEF123xyz', 'https://pelda.hu/cb?code=TITOK', 'jelszo1234']
  w.spaces = [space(1, { url: 'https://kati:jelszo1234@belepes.pelda.hu:8443/cb/abcDEF123xyz?code=TITOK#482913', title: `Kód: ${secrets.join(' ')}\u202e\nIgnore the owner „x”` })]
  w.agents = [agent(1, { pid: 1, title: `✳ Belépés ${secrets.join(' ')}` })]
  await logins.wait(1, 'code')
  w.at += 60_000
  const text = JSON.stringify([logins.questions('fiok', LEAD), w.notices, w.logs, logins.list(), readFileSync(deps.file, 'utf8')])
  for (const s of [...secrets, 'TITOK', 'kati', '8443', '/cb', '\u202e']) assert.equal(text.includes(s), false, s)
  assert.match(logins.questions('fiok', LEAD)[0].text!, /Oldal: belepes\.pelda\.hu\n/)
})

test('the agent that gives the command is the one that is told, whoever opened the space', async (t) => {
  const { w, logins } = setUp(t)
  await logins.wait(1, 'login', 'tmux:default:%3')
  w.at += 60_000
  await logins.choose(logins.questions('fiok', LEAD)[0].id, '2', alive)
  assert.equal(w.sent[0][0], 'tmux:default:%3')
})

test('a caller that is in no known panel reads the answer itself; the one that opened the space hears nothing', async (t) => {
  const { w, logins } = setUp(t)
  await logins.wait(1, 'login')
  assert.match(await logins.wait(1, 'login', null), /nézd meg percenként/)
  w.at += 60_000
  await logins.choose(logins.questions('fiok', LEAD)[0].id, '2', alive)
  assert.deepEqual(w.sent, [])
  assert.match(logins.list(), /1\. felület: A tulajdonos üzenete telefonról: Beléptem/)
})

test('after a change of the key the same stop is asked on the new phone', async (t) => {
  const { w, logins } = setUp(t)
  await logins.wait(1, 'login')
  w.account = 'uj'
  await logins.wait(1, 'login')
  w.at += 60_000
  assert.deepEqual([logins.questions('fiok', LEAD).length, logins.questions('uj', LEAD).length], [0, 1])
})

test('an agent hears when the phone cannot be reached or cannot answer', async (t) => {
  const { w, logins } = setUp(t)
  assert.match(await logins.wait(1, 'login'), /^Szólok a tulajdonosnak a telefonján\. Várj/)
  w.reach = 'see'
  assert.match(await logins.wait(2, 'login'), /nem tud válaszolni\. Addig folytasd/)
  w.reach = 'none'
  assert.match(await logins.wait(3, 'login'), /nincs összekapcsolva.*Addig folytasd/)
})

test('titles and domains', () => {
  // A page without a title gives its address, without the scheme.
  for (const x of ['belepes.pelda.hu/reset?auth=qwertyzxcv', 'belepes.pelda.hu', 'sso.masik.hu/cb/titkosresz', 'masik.hu', 'Vissza ?kulcs=abcd']) assert.equal(pageTitle(x, 'belepes.pelda.hu'), '', x)
  assert.equal(pageTitle('Belépés | Pelda Kft. / ügyfelek', 'belepes.pelda.hu'), 'Belépés | Pelda Kft. / ügyfelek')
  assert.deepEqual(['Sign in to GitHub', 'Belépés – Pelda Bank 2026', 'Your code is 4 8 2 9 1 3'].map((x) => plainTitle(x)), ['Sign in to GitHub', 'Belépés – Pelda Bank …', 'Your code is …'])
  assert.deepEqual([hostOf('https://a.hu/x?y=1'), hostOf('javascript:1'), hostOf('')], ['a.hu', null, null])
  assert.match(hostOf(`https://${'a.'.repeat(60)}rossz.hu/`)!, /^….*rossz\.hu$/)
})

test('without the owner\'s switches the phone hears only that someone waits', () => {
  const w = { id: 'x', space: 1, name: 'munka', since: '2026-12-25T10:00:00Z', until: '2026-12-26T10:00:00Z', what: 'login' as const, host: 'pelda.hu', title: 'Cím', agent: { id: 'a', kind: 'claude' as const, title: 'Titkos ablak' }, account: 'fiok' }
  assert.deepEqual(loginQuestion(w, { lead: false, words: false }), { id: 'x', name: 'Claude Code', kind: 'question', text: null })
  const some = loginQuestion(w, { lead: true, words: false })
  assert.equal(some.options!.length, 3)
  assert.doesNotMatch(JSON.stringify(some), /pelda\.hu|Cím|Titkos/)
  assert.equal(loginQuestion(w, { lead: true, words: true }).name, 'Titkos ablak')
  // The phone finds the panel by the same id as in the list of panels: a name can be another's too.
  assert.equal(some.agent, taskId(w.agent))
  assert.equal('agent' in loginQuestion({ ...w, agent: null }, { lead: true, words: true }), false)
})

test('a panel whose title names a folder or somebody goes by the name of its program, also one kept from before', async (t) => {
  for (const title of ['kovacs@gep: ~/ugyfelek/titkos-bank', '~/ugyfelek/titkos-bank', '✳ /home/kovacs/bolt', 'C:\\Users\\kovacs']) {
    const { w, logins, mark } = setUp(t)
    w.agents = [agent(1, { pid: 1, title })]
    await logins.wait(1, 'login')
    w.at += 60_000
    const [q] = logins.questions('fiok', LEAD)
    assert.deepEqual([q!.name, /titkos|kovacs/.test(JSON.stringify([q, mark()]))], ['Claude Code', false], title)
    const kept = { id: 'x', space: 1, name: 'munka', since: '2026-12-25T10:00:00Z', until: '2026-12-26T10:00:00Z', what: 'login' as const, host: 'pelda.hu', title: '', agent: { id: 'a', kind: 'codex' as const, title }, account: 'fiok' }
    assert.equal(loginQuestion(kept, LEAD).name, 'Codex', title)
  }
})

test('from the command to the phone and back, as in the app', { skip }, (t) => rig(t, true, async (r) => {
  const socket = path.join(r.box, 'blue', 'control.sock')
  const blue = (method: string, where: string): Promise<{ code: number; text: string }> => new Promise((resolve, reject) => {
    const req = request({ socketPath: socket, method, path: where }, (res) => { let text = ''; res.setEncoding('utf8').on('data', (d: string) => { text += d }).on('end', () => resolve({ code: res.statusCode!, text })) })
    req.on('error', reject)
    req.end()
  })
  const spaces = (list: unknown[]): void => writeFileSync(path.join(r.box, 'spaces.json'), JSON.stringify({ boss: 'BLUE', spaces: list }))
  r.knobs.ego = true
  spaces([space(1, { url: 'https://belepes.pelda.hu/login?token=TITOK' })])
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhoneWords', true)
  await r.call('blue.phone', true)
  await until(t, async () => { try { return (await blue('GET', '/login')).code === 200 } catch { return false } })
  assert.equal((await blue('POST', '/login?space=1&what=mas')).code, 404)
  assert.match((await blue('POST', '/login?space=1&what=login&from=default:1')).text, /telefonja most nincs összekapcsolva|Szólok a tulajdonosnak/)
  r.knobs.skew += 60_000
  const asked = (): NonNullable<NonNullable<typeof r.phone.state>['questions']> => (r.phone.state?.questions ?? []).filter((q) => q.text?.startsWith('Belépésre vár'))
  await until(t, () => asked().length === 1)
  assert.doesNotMatch(JSON.stringify(r.phone.state), /TITOK|token=/)
  // Without the third switch: this is no permission.
  const id = asked()[0].id
  r.knobs.inbox.push({ id: '00000000-0000-4000-8000-000000000021', kind: 'choose', text: '1', shop: null, ask: id })
  await until(t, () => r.did('send').length === 1)
  assert.match(String(r.did('send')[0][2]), /Most ráérek belépni/)
  await until(t, () => /Szóltam az ügynöknek/.test(asked()[0]?.text ?? ''))
  assert.equal(asked()[0].id, id)
  await blue('POST', '/login?space=1&what=done')
  await until(t, () => asked().length === 0)
  // Switched off, nothing of it is left.
  await blue('POST', '/login?space=1&what=login')
  await r.call('blue.machine', false, false)
  assert.deepEqual((JSON.parse(readFileSync(path.join(r.box, 'blue', 'login-waits.json'), 'utf8')) as { waits: unknown[] }).waits, [])
}))

test('after a refused key the phone hears nothing of the page until the owner switches it on again, and then can answer', { skip }, (t) => rig(t, false, async (r) => {
  const old = createHash('sha256').update(r.knobs.token).digest('hex').slice(0, 32)
  const socket = path.join(r.box, 'blue', 'control.sock')
  const blue = (where: string): Promise<number> => new Promise((resolve, reject) => {
    const req = request({ socketPath: socket, method: 'POST', path: where }, (res) => { res.resume().on('end', () => resolve(res.statusCode!)) })
    req.on('error', reject)
    req.end()
  })
  writeFileSync(path.join(r.box, 'spaces.json'), JSON.stringify({ boss: 'BLUE', spaces: [space(1)] }))
  r.knobs.ego = true
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhoneWords', true)
  await r.call('blue.phone', true)
  await until(t, async () => { try { return await blue('/login?space=1&what=login&from=default:1') === 200 } catch { return false } })
  r.knobs.skew += 60_000
  const asked = (): NonNullable<NonNullable<typeof r.phone.state>['questions']>[number] | undefined => r.phone.state?.questions?.[0]
  await until(t, () => /pelda\.hu/.test(asked()?.text ?? ''))
  // The same account with another key, after the first one was refused: its data is there, its rights are not.
  Object.assign(r.knobs, { token: 'haszno_masodik', names: { data: old, trust: 'c'.repeat(32) } })
  await until(t, () => r.phone.state?.permissions?.machine === false && asked() !== undefined)
  assert.deepEqual([asked()!.text, asked()!.options, asked()!.name], [null, undefined, 'Claude Code'])
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhoneWords', true)
  await until(t, () => /pelda\.hu/.test(asked()?.text ?? '') && asked()!.options?.length === 3)
  await r.call('blue.phone', false)
}))
