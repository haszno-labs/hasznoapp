// The pictures BLUE puts into the chat: what is refused, how big and how many they are, and what the phone gets.
// The browser, the draft pictures and the server are stand-ins (rig.test.ts).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BlueMessage } from '../../types'
import { BLUE_TEAM_TOOLS, WORKER_TEAM_TOOLS } from './logic'
import { KEPT_HERE, PICTURE_HERE } from './phone'
import { fetchOwnerPictures, pictureNote } from './phone-picture'
import { BYTES_MAX, createPictures, fitPicture, jpegSize, LONGEST_MAX, newestPictured, PICTURES_MAX, SHARP_MAX, sharpness } from './pictures'
import { closedPage, signInPage } from './reach'
import { jpeg, rig, skip, until, type Rig } from './rig.test'

const ID = '00000000-0000-4000-8000-0000000000aa', OTHER = '00000000-0000-4000-8000-0000000000bb'

test('the size is read from the picture itself', () => {
  assert.deepEqual(jpegSize(jpeg(1280, 1500)), { width: 1280, height: 1500 })
  // A segment before the frame is stepped over.
  assert.deepEqual(jpegSize(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 1]), jpeg(20, 10).subarray(2)])), { width: 20, height: 10 })
  for (const b of [Buffer.alloc(0), Buffer.from('<html>nem kép</html>'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])]) assert.equal(jpegSize(b), null)
})

test('a picture within the limits stays as it is, a bigger one is made smaller, or refused', () => {
  const good = jpeg(LONGEST_MAX, 900, BYTES_MAX)
  assert.equal(fitPicture(good, () => assert.fail('not needed')), good)
  const asked: number[][] = []
  const small = fitPicture(jpeg(1280, 1500, BYTES_MAX + 1), (_b, longest, quality) => { asked.push([longest, quality]); return jpeg(longest, 100, asked.length < 3 ? BYTES_MAX + 1 : 300) })
  assert.deepEqual([jpegSize(small!), asked], [{ width: 1280, height: 100 }, [[1600, 70], [1600, 50], [1280, 50]]])
  assert.equal(fitPicture(jpeg(LONGEST_MAX + 1, 10)), null)
  assert.equal(fitPicture(jpeg(5000, 10), (b) => b), null)
  assert.equal(fitPicture(Buffer.from('nem kép'), () => jpeg(1, 1)), null)
})

test('a screenshot has the points of a good screen, gives up quality before size, and fits what Haszno takes', () => {
  assert.deepEqual([sharpness(375, 812, true), sharpness(375, 1500, true), sharpness(1280, 800, false)], [3, 2, 2])
  assert.ok(Math.ceil(BYTES_MAX / 3) * 4 <= 600_000)
  const good = jpeg(SHARP_MAX, 1600, BYTES_MAX)
  assert.equal(fitPicture(good, () => assert.fail('not needed'), SHARP_MAX), good)
  const asked: number[][] = []
  const small = fitPicture(jpeg(2560, 3000, BYTES_MAX + 1), (_b, longest, quality) => { asked.push([longest, quality]); return jpeg(100, longest, asked.length < 3 ? BYTES_MAX + 1 : 300) }, SHARP_MAX)
  assert.deepEqual([jpegSize(small!), asked], [{ width: 100, height: 2400 }, [[3000, 70], [3000, 55], [2400, 60]]])
})

test('the oldest messages give way, and the pictures of one stay or go together', () => {
  const one = (id: number, more = 0): { picture: string; pictures?: string[] } => ({ picture: `${id}`, ...(more ? { pictures: Array.from({ length: more }, (_, i) => `${id}.${i}`) } : {}) })
  const kept = (...list: ReturnType<typeof one>[]): string[] => [...newestPictured<{ picture?: string; pictures?: string[] }>([{}, ...list], 12)].map((m) => m.picture!).sort()
  assert.deepEqual(kept(one(1, 4)), ['1'])
  assert.deepEqual(kept(one(1), one(2, 4), one(3), one(4, 4), one(5), one(6)), ['3', '4', '5', '6'])
  assert.deepEqual(kept(one(1), one(2, 4), one(3), one(4), one(5, 4)), ['2', '3', '4', '5'])
  assert.deepEqual(kept(), [])
})

test('the owner\'s pictures are fetched at the same time, come in their order, and all end with the first that fails', async () => {
  const waits = new Map<string, (r: Response) => void>(), ended: string[] = [], logged: string[] = []
  const get = (ids: string[], alive = (): boolean => true): Promise<Buffer[]> => fetchOwnerPictures({
    fetch: ((url: string, init: RequestInit) => new Promise<Response>((done, fail) => {
      const id = url.split('/').at(-1)!
      waits.set(id, done)
      init.signal!.addEventListener('abort', () => { ended.push(id); fail(init.signal!.reason as Error) })
    })) as typeof fetch, origin: 'https://haszno.test', token: 'k', ids, alive, log: (m) => logged.push(m) })
  const there = (n: number): Response => new Response(new Uint8Array(jpeg(n, n)))
  const all = get(['a', 'b', 'c'])
  assert.deepEqual([...waits.keys()], ['a', 'b', 'c'])
  for (const [id, n] of [['c', 3], ['a', 1], ['b', 2]] as const) waits.get(id)!(there(n))
  assert.deepEqual((await all).map((b) => jpegSize(b)!.width), [1, 2, 3])
  ended.length = 0
  const failing = get(['a', 'b', 'c'])
  waits.get('a')!(there(1))
  waits.get('b')!(new Response(null, { status: 404 }))
  await assert.rejects(failing, /Az egyik képet nem sikerült letölteni, ezért az üzenet nem ment át/)
  assert.ok(ended.includes('c'))
  const unfit = get(['a', 'b'])
  waits.get('b')!(new Response('nem kép'))
  await assert.rejects(unfit, /Az egyik kép nem használható/)
  // One alone is told of as before.
  const one = get(['a'])
  waits.get('a')!(new Response(null, { status: 404 }))
  await assert.rejects(one, /^UserError: A képet nem sikerült|^Error: A képet nem sikerült/)
  assert.equal(logged.length, 2)
  // A stop ends all of them, and is no fault.
  ended.length = 0
  let alive = true
  const stopped = get(['a', 'b', 'c'], () => alive)
  alive = false
  await assert.rejects(stopped, /Leállítottad, mielőtt elindult/)
  assert.deepEqual([ended.sort(), logged.length], [['a', 'b', 'c'], 2])
})

test('each picture of a message gives the slow line more time', async (t) => {
  const waits: number[] = [], { timeout } = AbortSignal
  t.mock.method(AbortSignal, 'timeout', (ms: number) => { waits.push(ms); return timeout.call(AbortSignal, ms) })
  const get = (ids: string[]): Promise<Buffer[]> => fetchOwnerPictures({ fetch: (async () => new Response(new Uint8Array(jpeg(1, 1)))) as typeof fetch, origin: 'https://haszno.test', token: 'k', ids, log: () => undefined })
  await get(['a'])
  await get(['a', 'b', 'c', 'd', 'e'])
  assert.deepEqual(waits, [30_000, ...Array.from({ length: 5 }, () => 150_000)])
})

test('BLUE is told how many pictures came, and the id of each', () => {
  assert.equal(pictureNote([ID]), `\n\n(Haszno app: a tulajdonos képet is küldött ezzel az üzenettel. Nézd meg, mielőtt válaszolsz: look_at_owner_picture, id: ${ID})`)
  assert.match(pictureNote([ID, OTHER]), new RegExp(`2 képet is küldött[^]*mindegyiket[^]*look_at_owner_picture[^]*: ${ID}, ${OTHER}\\)$`))
})

test('the files are kept by run and picture, and only under those names', () => {
  const box = mkdtempSync(path.join(tmpdir(), 'haszno-pictures-'))
  try {
    const p = createPictures(path.join(box, 'pictures'), () => assert.fail('nothing to log'))
    p.keepRuns([]) // nothing there yet
    for (const run of ['a1', 'b2']) for (const id of [ID, OTHER]) p.save(run, id, jpeg(1, 1))
    p.only('a1', [OTHER])
    assert.deepEqual([p.read('a1', ID), p.read('a1', OTHER)?.length, p.read('b2', ID)?.length], [null, 200, 200])
    p.keepRuns(['a1'])
    assert.deepEqual(readdirSync(path.join(box, 'pictures')), ['a1'])
    assert.throws(() => p.save('../x', ID, jpeg(1, 1)))
    assert.throws(() => p.save('a1', '../x', jpeg(1, 1)))
    assert.equal(p.read('..', ID), null)
  } finally { rmSync(box, { recursive: true, force: true }) }
})

test('the pages of Haszno with keys, accounts, the team and billing are closed to a picture', () => {
  const own = 'https://haszno.test'
  for (const u of [`${own}/app/api-kulcsok`, `${own}/app/beallitasok`, `${own}/app/be%C3%A1ll%C3%ADt%C3%A1sok`, `${own}/app/csapat`, `${own}/app/asztali-app`, `${own}/app/settings/billing`, `${own}/app/x#api-keys`, `${own}/auth/x`, `${own}/app/api`, `${own}/app/fejlesztoknek`, `${own}/app/bekotesek`, `${own}/app/dijak`, `${own}/app/modulok`, `${own}/hu/app/dijak`, `${own}/app/valami-uj`, `${own}/admin/blue`, `${own}/app`, `${own}/app/rendelesek`, `${own}/app/etterem/konyha`, `${own}/app/webshop/editor`, `${own}/hu/app/webshop/x`, 'https://admin.haszno.test/', 'https://support.haszno.test/inbox', 'https://admin.munchi.test/bolt/konyha', 'https://support.bolt.test/', 'https://www.haszno.test/app/tokens', `${own}/%zz`,
    'file:///etc/passwd', 'about:blank', 'chrome://settings', 'data:text/html,x', '']) assert.equal(closedPage(u, own), true, u)
  for (const u of [`${own}/`, `${own}/rolunk`, `${own}/hu/adat-api`, 'https://bolt.webshop.haszno.test/termekek', 'https://bolt.test/app/dijak', 'https://bolt.test/csapat', 'http://localhost:3000/']) assert.equal(closedPage(u, own), false, u)
})

test('a page where one signs in is told by its address', () => {
  for (const u of ['https://bolt.test/login', 'https://bolt.test/wp-login.php', 'https://bolt.test/hu/bel%C3%A9p%C3%A9s', 'https://haszno.test/belepes', 'https://bolt.test/#/sign-in', 'https://accounts.google.com/v3/x', 'https://auth.bolt.test/', 'https://bolt.test/users/sign_in', 'https://bolt.test/u/mfa-otp-challenge']) assert.equal(signInPage(u), true, u)
  for (const u of ['https://bolt.test/', 'https://bolt.test/arak', 'https://bolt.test/blog/login-tippek', 'https://identitas.test/', 'https://bolt.test/fizetes/otp-simplepay', 'http://localhost:3000/']) assert.equal(signInPage(u), false, u)
})

// ── Through the tool ──────────────────────────────────────────────────────

const SPACE = { id: 3, name: 'bolt', ownership: 'agent', title: 'Bolt', url: 'https://bolt.test/arak', pane: null }
/** What the agent browser holds, and where its next picture is taken. */
function browse(r: Rig, o: { spaces?: object[]; urls?: string[] } = {}): void {
  r.knobs.ego = true
  writeFileSync(path.join(r.box, 'spaces.json'), JSON.stringify({ spaces: o.spaces ?? [SPACE] }))
  writeFileSync(path.join(r.box, 'shot'), `BLUE_SHOT ${JSON.stringify({ data: jpeg(1600, 900).toString('base64'), urls: o.urls ?? [SPACE.url] })}\n`)
}
const scripts = (r: Rig): string => { try { return readFileSync(path.join(r.box, 'scripts'), 'utf8') } catch { return '' } }
const pictured = async (r: Rig): Promise<BlueMessage[]> => (await r.state()).run!.messages.filter((m) => m.picture)
async function phoned(t: TestContext, r: Rig): Promise<void> {
  await r.call('blue.phone', true)
  await until(t, async () => (await r.state()).run?.phone === true && !(await r.state()).starting)
}
const refusedWith = async (r: Rig, args: Record<string, unknown>, why: RegExp): Promise<void> => {
  const result = await r.tool('show_picture', { caption: 'Kép', ...args })
  assert.equal(result.isError, true, JSON.stringify(args))
  assert.match(result.content[0]!.text!, why, JSON.stringify(args))
}

test('BLUE puts a picture of a draft or of the browser into the chat; the file is beside the saved state, not in it', { skip }, (t) => rig(t, false, async (r) => {
  browse(r)
  assert.equal((await r.tool('show_picture', { page: 'home', size: 'phone', caption: 'A főoldal\nmost' })).isError, undefined)
  // Without the agent browser having been used, the run has seen nothing of the computer.
  assert.equal((await r.state()).run!.sawMachine, false)
  assert.equal((await r.tool('show_picture', { space: 3, caption: 'Az árak' })).isError, undefined)
  const run = (await r.state()).run!
  const [draft, screen] = await pictured(r)
  assert.deepEqual([draft!.text, draft!.screen, screen!.text, screen!.screen, run.sawMachine], ['A főoldal most', undefined, 'Az árak', true, true])
  assert.deepEqual([draft!.from, draft!.to, draft!.kind], ['blue', 'owner', 'message'])
  assert.equal(await r.call('blue.picture', run.id, draft!.picture), jpeg(375, 1500).toString('base64'))
  assert.equal(await r.call('blue.picture', run.id, screen!.picture), jpeg(1600, 900).toString('base64'))
  for (const args of [[run.id, undefined], [run.id, ID], ['x', draft!.picture], ['..', 'state']]) await assert.rejects(r.call('blue.picture', ...args), /nincs meg/)
  await r.call('blue.stop')
  const saved = (): string => readFileSync(path.join(r.box, 'blue', 'state.json'), 'utf8')
  await until(t, () => saved().includes(screen!.picture!))
  assert.equal(saved().includes(jpeg(1600, 900).toString('base64').slice(0, 40)), false)
  // It stays with the past run.
  assert.equal(await r.call('blue.picture', run.id, draft!.picture), jpeg(375, 1500).toString('base64'))
}))

test('what the tool refuses', { skip }, (t) => rig(t, false, async (r) => {
  browse(r, { spaces: [SPACE, { ...SPACE, id: 4, ownership: 'agentDelegatedToUser' }, { ...SPACE, id: 5, url: 'https://haszno.test/app/api-kulcsok' }] })
  await refusedWith(r, { page: 'home', caption: ' ' }, /caption is required/)
  for (const args of [{}, { page: 'home', space: 3 }, { space: 3, address: 'https://haszno.test/' }]) await refusedWith(r, args, /exactly one/)
  for (const part of [0, 21, 1.5, '1']) await refusedWith(r, { page: 'home', part }, /whole number/)
  await refusedWith(r, { page: 'home', part: 2 }, /ends before this part/)
  await refusedWith(r, { page: '../x' }, /page is required/)
  await refusedWith(r, { page: 'home', size: 'tablet' }, /size/)
  for (const space of [9, '3', null]) await refusedWith(r, { space }, /no such browser space/)
  await refusedWith(r, { space: 4 }, /owner has this browser space in hand/)
  await refusedWith(r, { space: 5 }, /Keys, accounts, the team and billing are closed/)
  assert.deepEqual([scripts(r), (await pictured(r)).length], ['', 0])
  // A page that has led to a closed one meanwhile.
  browse(r, { urls: [SPACE.url, 'https://haszno.test/app/api-kulcsok'] })
  await refusedWith(r, { space: 3 }, /closed to BLUE/)
  r.knobs.ego = false
  await refusedWith(r, { space: 3 }, /not installed/)
  assert.equal((await pictured(r)).length, 0)
}))

test('any open tab can be shown, as it was in the last list of this run', { skip }, (t) => rig(t, false, async (r) => {
  const HELD = { ...SPACE, id: 4, ownership: 'agentDelegatedToUser' }
  browse(r, { spaces: [SPACE, HELD] })
  const tabs = (list: object[]): void => writeFileSync(path.join(r.box, 'tabs'), `BLUE_TABS ${JSON.stringify([{ id: 3, tabs: list }])}\n`)
  const [front, behind] = [{ id: 'f', title: 'Árak', url: 'https://bolt.test/arak?kod=titok', active: true }, { id: 'h', title: 'Rólunk', url: 'https://masik.test:8080/rolunk?q=1', active: false }]
  // Without the tabs the spaces are still listed.
  type Listed = { id: number; tabs?: object[] }[]
  const list = async (): Promise<Listed> => JSON.parse((await r.tool('list_browser', {})).content[0]!.text!) as Listed
  assert.deepEqual((await list()).map((s) => s.tabs), [undefined, undefined])
  tabs([front, behind, { id: 'b', title: 'Belépés', url: 'https://bolt.test/belepes', active: false }, { id: 'k', title: 'Kulcsok', url: 'https://haszno.test/app/api-kulcsok', active: false }])
  await refusedWith(r, { space: 3, tab: 'h' }, /not in your last list_browser/)
  const listed = await list()
  assert.deepEqual(listed[0]!.tabs!.slice(0, 2), [{ id: 'f', title: 'Árak', active: true, domain: 'bolt.test' }, { id: 'h', title: 'Rólunk', active: false, domain: 'masik.test:8080' }])
  assert.equal(listed[1]!.tabs, undefined)
  assert.equal(scripts(r), '')
  assert.equal((await r.tool('show_picture', { space: 3, tab: 'h', caption: 'Rólunk' })).isError, undefined)
  assert.ok(scripts(r).includes(JSON.stringify({ space: 3, tab: 'h', at: 'https://masik.test:8080/rolunk?q=1' })))
  assert.equal((await r.tool('show_picture', { space: 3, caption: 'Az elöl lévő' })).isError, undefined)
  const before = scripts(r)
  for (const tab of ['x', 7, null]) await refusedWith(r, { space: 3, tab }, /not in your last list_browser/)
  await refusedWith(r, { tab: 'h', page: 'home' }, /tab goes with space/)
  await refusedWith(r, { space: 4, tab: 'h' }, /owner has this browser space in hand/)
  await refusedWith(r, { space: 3, tab: 'b' }, /signs in/)
  await refusedWith(r, { space: 3, tab: 'k' }, /closed to BLUE/)
  assert.equal(scripts(r), before)
  // Closed meanwhile, or led to a sign-in page.
  writeFileSync(path.join(r.box, 'shot'), 'BLUE_SHOT {"error":"closed"}\n')
  await refusedWith(r, { space: 3, tab: 'h' }, /tab has been closed/)
  browse(r, { urls: ['https://masik.test:8080/rolunk', 'https://masik.test:8080/login'] })
  await refusedWith(r, { space: 3, tab: 'h' }, /signs in/)
  assert.equal((await pictured(r)).length, 2)
  // Another run has to look for itself.
  await r.call('blue.stop')
  await r.call('blue.start', 'Nézd meg a boltot', 'bolt')
  await refusedWith(r, { space: 3, tab: 'h' }, /not in your last list_browser/)
}))

test('BLUE opens only a plain address of Haszno or one the owner has written', { skip }, (t) => rig(t, false, async (r) => {
  browse(r, { urls: ['https://kep.test/arlista'] })
  const said = 'https://kep.test/arlista?ev=2026'
  for (const address of [said, 'https://kep.test/?d=titok', 'https://haszno.test/api/x', 'https://haszno.test/rolunk?x=1', 'https://haszno.test.gonosz.test/']) await refusedWith(r, { address }, /only a plain address of Haszno/)
  for (const address of ['kep.test', 'file:///etc/passwd', 'javascript:alert(1)', 7]) await refusedWith(r, { address }, /complete http/)
  await refusedWith(r, { address: 'https://haszno.test/app/beallitasok' }, /closed to BLUE/)
  assert.equal(scripts(r), '')
  await r.call('blue.say', `Küldj erről képet: ${said}`)
  assert.equal((await r.tool('show_picture', { address: said, size: 'phone', caption: 'Árlista' })).isError, undefined)
  assert.ok(scripts(r).includes(JSON.stringify({ url: said, phone: true })))
  await refusedWith(r, { address: `${said}&d=titok` }, /only a plain address/)
  assert.equal((await r.tool('show_picture', { address: 'https://haszno.test/rolunk', caption: 'Rólunk' })).isError, undefined)
  assert.deepEqual((await pictured(r)).map((m) => m.screen), [true, true])
}))

test('a worker has no such tool; a look-around shows drafts only', { skip }, (t) => rig(t, true, async (r) => {
  browse(r)
  assert.deepEqual([BLUE_TEAM_TOOLS, WORKER_TEAM_TOOLS].map((list) => list.some((x) => x.name === 'show_picture')), [true, false])
  await r.tool('start_agent', { name: 'Főoldal', page: 'home', task: 'x' })
  const runs = path.join(r.box, 'blue', 'runs')
  const worker = readdirSync(path.join(runs, readdirSync(runs)[0]!)).find((n) => n.startsWith('w-'))!
  assert.equal((await r.tool('show_picture', { page: 'home', caption: 'Kép' }, worker)).isError, true)
  await r.call('blue.stop')
  await r.call('blue.survey', 'bolt')
  assert.equal((await r.tool('show_picture', { page: 'home', caption: 'Kép' })).isError, undefined)
  for (const args of [{ space: 3 }, { address: 'https://haszno.test/rolunk' }]) await refusedWith(r, args, /webshop only/)
  assert.deepEqual([scripts(r), (await pictured(r)).length], ['', 1])
}))

test('without the whole-computer switch, or after a phone message without its own, the browser gives no picture', { skip }, (t) => rig(t, true, async (r) => {
  browse(r)
  await phoned(t, r)
  for (const args of [{ space: 3 }, { address: 'https://haszno.test/rolunk' }]) await refusedWith(r, args, /written from the phone/)
  await r.call('blue.phone', false)
  await r.call('blue.machine', false, false)
  for (const args of [{ space: 3 }, { address: 'https://haszno.test/rolunk' }]) await refusedWith(r, args, /webshop only/)
  assert.equal(scripts(r), '')
}))

test('a run keeps its last twelve pictures', { skip }, (t) => rig(t, false, async (r) => {
  for (let i = 1; i <= PICTURES_MAX + 2; i++) assert.equal((await r.tool('show_picture', { page: 'home', caption: `Kép ${i}` })).isError, undefined)
  const run = (await r.state()).run!
  const folder = path.join(r.box, 'blue', 'pictures')
  assert.deepEqual((await pictured(r)).map((m) => m.text), Array.from({ length: 12 }, (_, i) => `Kép ${i + 3}`))
  assert.match(run.messages.find((m) => m.text.startsWith('Kép 1 '))!.text, /már nincs meg: egy futás a legutóbbi 12 képet/)
  assert.deepEqual(readdirSync(path.join(folder, run.id)).sort(), (await pictured(r)).map((m) => `${m.picture}.jpg`).sort())
  mkdirSync(path.join(folder, 'dead'))
  await r.call('blue.stop')
  assert.deepEqual([existsSync(path.join(folder, run.id)), existsSync(path.join(folder, 'dead'))], [true, false])
}))

test('to the phone: a draft always, the browser only while the second switch is on', { skip }, (t) => rig(t, false, async (r) => {
  browse(r)
  await r.tool('show_picture', { page: 'home', caption: 'Vázlat' })
  await r.tool('show_picture', { space: 3, caption: 'Böngésző' })
  const [draft, screen] = (await pictured(r)).map((m) => m.picture!)
  const onPhone = (id: string): boolean => r.phone.state?.messages.some((m) => m.picture === id) === true
  await phoned(t, r)
  await until(t, () => onPhone(draft!))
  assert.deepEqual(r.phone.pictures.map((p) => [p.id, p.mime, p.data, p.caption]), [[draft, 'image/jpeg', jpeg(1280, 1500).toString('base64'), 'Vázlat']])
  assert.ok(r.phone.state!.messages.some((m) => m.text === `Böngésző\n${PICTURE_HERE}` && !m.picture))
  // The first switch alone is not enough.
  await r.call('blue.machinePhone', true)
  await r.tool('tell_owner', { text: 'Jel' })
  // BLUE had read the browser before the phone message: its words stay here too.
  await until(t, () => r.phone.state!.messages.at(-1)?.text === KEPT_HERE)
  assert.deepEqual([onPhone(screen!), r.phone.pictures.length], [false, 1])
  await r.call('blue.machinePhoneWords', true)
  await until(t, () => onPhone(screen!))
  assert.deepEqual(r.phone.pictures.slice(1).map((p) => [p.id, p.caption]), [[screen, 'Böngésző']])
  await r.call('blue.machinePhoneWords', false)
  await until(t, () => !onPhone(screen!))
  assert.equal(onPhone(draft!), true)
  await r.call('blue.phone', false)
}))

test('a server that knows no pictures (404) stops nothing else', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.pictureStatus = 404
  await r.tool('show_picture', { page: 'home', caption: 'Vázlat' })
  await phoned(t, r)
  await until(t, () => r.phone.state?.messages.some((m) => m.text === `Vázlat\n${PICTURE_HERE}`) === true)
  await r.tool('tell_owner', { text: 'Megy tovább' })
  await until(t, () => r.phone.state!.messages.some((m) => m.text === 'Megy tovább'))
  assert.deepEqual([r.phone.pictures.length, r.phone.state!.messages.some((m) => m.picture)], [1, false])
  await r.call('blue.phone', false)
}))

// ── From the owner ────────────────────────────────────────────────────────

const said = (r: Rig): string => { try { return readFileSync(path.join(r.box, 'told'), 'utf8') } catch { return '' } }

test('a picture the owner sends from the phone reaches BLUE with its message, and stays in the chat', { skip }, (t) => rig(t, false, async (r) => {
  const picture = jpeg(1200, 900, 500)
  r.knobs.ownerPicture = picture
  r.knobs.inbox = [{ id: ID, kind: 'say', text: 'Ilyen legyen', shop: null, picture: true }]
  await phoned(t, r)
  await until(t, () => r.phone.acks.some((a) => a.id === ID))
  assert.deepEqual(r.phone.acks.find((a) => a.id === ID), { id: ID, ok: true })
  assert.equal(r.phone.state?.takesPictures, true)
  assert.deepEqual(r.phone.fetched, [`https://haszno.test/api/blue/device/picture/${ID}`])
  assert.match(said(r), new RegExp(`Ilyen legyen[^]*look_at_owner_picture, id: ${ID}`))
  assert.deepEqual((await pictured(r)).map((m) => [m.from, m.text, m.picture]), [['owner', 'Ilyen legyen', ID]])
  const seen = await r.tool('look_at_owner_picture', { id: ID })
  assert.deepEqual(seen.content[1], { type: 'image', data: picture.toString('base64'), mimeType: 'image/jpeg' })
  assert.equal((await r.state()).run!.readElse, true)
  assert.equal((await r.tool('look_at_owner_picture', { id: OTHER })).isError, true)
  // Named to the phone at once, and not sent back up.
  await until(t, () => r.phone.state?.messages.some((m) => m.picture === ID) === true)
  assert.deepEqual(r.phone.pictures, [])
  await r.call('blue.phone', false)
}))

const extra = (n: number): string => `00000000-0000-4000-8000-0000000000c${n}`
test('five pictures in one message reach BLUE together, in their order, and push nothing out', { skip }, (t) => rig(t, false, async (r) => {
  for (let i = 1; i <= 7; i++) await r.tool('show_picture', { page: 'home', caption: `Kép ${i}` })
  const more = [3, 1, 4, 2].map(extra), ids = [ID, ...more]
  r.knobs.ownerPictures = Object.fromEntries(ids.map((id, i) => [id, jpeg(100 + i, 50)]))
  r.knobs.inbox = [{ id: ID, kind: 'say', text: 'Melyik legyen?', shop: null, picture: true, pictures: more }]
  await phoned(t, r)
  await until(t, () => r.phone.acks.some((a) => a.id === ID))
  assert.deepEqual(r.phone.acks.find((a) => a.id === ID), { id: ID, ok: true })
  assert.equal(r.phone.state?.takesMorePictures, true)
  assert.deepEqual(r.phone.fetched, ids.map((id) => `https://haszno.test/api/blue/device/picture/${id}`))
  assert.match(said(r), new RegExp(`Melyik legyen\\?[^]*5 képet is küldött[^]*${ids.join(', ')}`))
  const run = (await r.state()).run!, all = await pictured(r)
  assert.deepEqual([all.length, all.at(-1)!.text, all.at(-1)!.picture, all.at(-1)!.pictures], [8, 'Melyik legyen?', ID, more])
  for (const [i, id] of ids.entries()) {
    const data = jpeg(100 + i, 50).toString('base64')
    assert.deepEqual([(await r.tool('look_at_owner_picture', { id })).content[1], await r.call('blue.picture', run.id, id)], [{ type: 'image', data, mimeType: 'image/jpeg' }, data])
  }
  // Named to the phone, and not sent back up.
  await until(t, () => r.phone.state?.messages.some((m) => m.picture === ID && m.pictures?.join() === more.join()) === true)
  await until(t, () => r.phone.pictures.length === 7)
  assert.ok(!r.phone.pictures.some((p) => ids.includes(p.id)))
  // Newer ones push the oldest out first; the five go together.
  const folder = path.join(r.box, 'blue', 'pictures', run.id)
  for (let i = 8; i <= 14; i++) await r.tool('show_picture', { page: 'home', caption: `Kép ${i}` })
  assert.deepEqual([(await pictured(r)).map((m) => m.text), readdirSync(folder).length], [['Melyik legyen?', ...[8, 9, 10, 11, 12, 13, 14].map((n) => `Kép ${n}`)], 12])
  await r.tool('show_picture', { page: 'home', caption: 'Kép 15' })
  const [gone] = (await r.state()).run!.messages.filter((m) => m.text.startsWith('Melyik legyen?'))
  assert.deepEqual([gone!.picture, gone!.pictures, /A képek már nincsenek meg/.test(gone!.text), readdirSync(folder).length], [undefined, undefined, true, 8])
  assert.equal((await r.tool('look_at_owner_picture', { id: more[0] })).isError, true)
  await r.call('blue.phone', false)
}))

test('several pictures with the message that starts a run; the saved run is read with them', { skip }, (t) => rig(t, false, async (r) => {
  await phoned(t, r)
  await r.call('blue.stop')
  r.knobs.ownerPictures = { [ID]: jpeg(10, 10), [OTHER]: jpeg(20, 20) }
  r.knobs.inbox = [{ id: ID, kind: 'say', text: 'Ilyen boltot', shop: 'bolt', picture: true, pictures: [OTHER] }]
  await until(t, () => r.phone.acks.some((a) => a.id === ID))
  assert.equal(r.phone.acks.find((a) => a.id === ID)!.ok, true)
  assert.deepEqual((await pictured(r)).map((m) => [m.text, m.picture, m.pictures]), [['Ilyen boltot', ID, [OTHER]]])
  assert.deepEqual((await r.tool('look_at_owner_picture', { id: OTHER })).content[1]!.type, 'image')
  await r.call('blue.phone', false)
}))

test('several pictures begin a run about a store, go on in it, and begin one about none of the shops', { skip }, (t) => rig(t, false, async (r) => {
  await phoned(t, r)
  await r.call('blue.stop')
  const store = { id: 12, name: 'Koronakert', domain: 'koronakert.hu', platform: 'unas' }
  const send = async (n: number, more: object): Promise<void> => {
    const [id, other] = [extra(n), extra(n + 1)]
    r.knobs.ownerPictures = { [id]: jpeg(10, 10), [other]: jpeg(20, 20) }
    r.knobs.inbox.push({ id, kind: 'say', text: `Üzenet ${n}`, shop: null, picture: true, pictures: [other], ...more })
    await until(t, () => r.phone.acks.some((a) => a.id === id))
    assert.equal(r.phone.acks.find((a) => a.id === id)!.error, undefined)
    const m = (await r.state()).run!.messages.find((x) => x.text === `Üzenet ${n}`)!
    assert.deepEqual([m.picture, m.pictures, m.command], [id, [other], id])
    assert.equal((await r.tool('look_at_owner_picture', { id: other })).content[1]!.type, 'image')
    // The page finds its own message by the id, and the pictures in the same one.
    await until(t, () => r.phone.state?.messages.some((x) => x.id === id && x.picture === id && x.pictures?.join() === other) === true)
  }
  await send(1, { store })
  const first = (await r.state()).run!
  await send(3, { store })
  assert.deepEqual([(await r.state()).run!.id, first.store], [first.id, store])
  await r.call('blue.stop')
  await send(5, { noShop: true })
  assert.deepEqual([(await r.state()).run!.noShop, (await r.state()).run!.shop], [true, null])
  await r.call('blue.phone', false)
}))

test('several pictures come with the second try of a message, once; one the disk does not take costs neither the others nor the words', { skip }, (t) => rig(t, false, async (r) => {
  await phoned(t, r)
  await r.call('blue.stop')
  r.knobs.ownerPictures = { [ID]: jpeg(10, 10), [OTHER]: jpeg(20, 20), [extra(1)]: jpeg(11, 11), [extra(2)]: jpeg(12, 12), [extra(3)]: jpeg(13, 13) }
  const real = fs.writeFileSync
  let fails = 1
  const disk = t.mock.method(fs, 'writeFileSync', ((file: string, ...rest: [string]) => {
    if (String(file).endsWith('tmux.conf') && fails > 0) { fails--; throw new Error('busy disk') }
    if (String(file).includes(extra(1))) throw new Error('full disk')
    real(file, ...rest)
  }) as never)
  r.knobs.inbox = [{ id: ID, kind: 'say', text: 'Ilyen boltot', shop: 'bolt', picture: true, pictures: [OTHER] }]
  await until(t, () => r.phone.acks.some((a) => a.id === ID))
  assert.deepEqual([r.phone.acks.filter((a) => a.id === ID).map((a) => a.ok), fails, (await pictured(r)).map((m) => [m.text, m.picture, m.pictures])], [[true], 0, [['Ilyen boltot', ID, [OTHER]]]])
  r.knobs.inbox = [{ id: extra(1), kind: 'say', text: 'És ezek', shop: null, picture: true, pictures: [extra(2), extra(3)] }]
  await until(t, () => r.phone.acks.some((a) => a.id === extra(1)))
  disk.mock.restore()
  const { messages } = (await r.state()).run!
  assert.deepEqual(messages.filter((m) => m.text === 'És ezek').map((m) => [m.picture, m.pictures]), [[extra(2), [extra(3)]]])
  assert.equal(messages.some((m) => m.from === 'app' && /^A fájlod \(kép\) nem jutott el/.test(m.text)), true)
  assert.match(said(r), new RegExp(`És ezek[^]*2 képet is küldött[^]*${extra(2)}, ${extra(3)}`))
  await r.call('blue.phone', false)
}))

test('when one of several pictures does not come down, the message does not go; a stop ends all of them', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.ownerPictures = { [ID]: jpeg(10, 10), [extra(1)]: null, [extra(2)]: jpeg(10, 10) }
  r.knobs.inbox = [{ id: ID, kind: 'say', text: 'Ilyen legyen', shop: null, picture: true, pictures: [extra(1), extra(2)] }]
  await phoned(t, r)
  await until(t, () => r.phone.acks.some((a) => a.id === ID))
  const lost = r.phone.acks.find((a) => a.id === ID)!
  assert.deepEqual([lost.ok, /Az egyik képet nem sikerült letölteni/.test(lost.error ?? ''), said(r).includes('Ilyen legyen'), (await pictured(r)).length], [false, true, false, 0])
  // Three on their way when the owner stops BLUE.
  r.knobs.pictureHold = new Promise(() => undefined)
  r.phone.fetched.length = 0
  r.phone.dropped = 0
  r.knobs.inbox = [{ id: OTHER, kind: 'say', text: 'Vagy ilyen', shop: null, picture: true, pictures: [extra(3), extra(4)] }]
  await until(t, () => r.phone.fetched.length === 3)
  r.knobs.inbox.push({ id: extra(5), kind: 'stop', text: '', shop: null })
  await until(t, () => r.phone.acks.some((a) => a.id === extra(5)))
  const stopped = r.phone.acks.find((a) => a.id === OTHER)!
  assert.deepEqual([stopped.ok, /Leállítottad/.test(stopped.error ?? ''), r.phone.dropped, said(r).includes('Vagy ilyen')], [false, true, 3, false])
  await r.call('blue.phone', false)
}))

test('a message whose picture did not come down is not delivered, and the phone hears why', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.inbox = [{ id: ID, kind: 'say', text: 'Ilyen legyen', shop: null, picture: true }]
  await phoned(t, r)
  await until(t, () => r.phone.acks.some((a) => a.id === ID))
  const lost = r.phone.acks.find((a) => a.id === ID)!
  assert.deepEqual([lost.ok, /letölteni/.test(lost.error ?? ''), said(r).includes('Ilyen legyen')], [false, true, false])
  r.knobs.ownerPicture = Buffer.from('<html>nem kép</html>')
  r.knobs.inbox = [{ id: OTHER, kind: 'say', text: 'Ilyen legyen', shop: null, picture: true }]
  await until(t, () => r.phone.acks.some((a) => a.id === OTHER))
  assert.deepEqual([r.phone.acks.find((a) => a.id === OTHER)!.ok, said(r).includes('Ilyen legyen')], [false, false])
  await r.call('blue.phone', false)
}))

test('a check in the agent browser puts its picture into the chat and onto the phone; it never pushes out other pictures', { skip }, (t) => rig(t, false, async (r) => {
  browse(r)
  const result = (o: object): void => writeFileSync(path.join(r.box, 'shot'), `BLUE_CHECK ${JSON.stringify({ found: [], ...o })}\n`)
  for (let i = 1; i <= 4; i++) await r.tool('show_picture', { page: 'home', caption: `Kép ${i}` })
  const finding = { size: 'phone', problem: 'text is cut off', where: 'p' }
  result({ found: [finding], picture: jpeg(375, 1500).toString('base64') })
  for (let i = 0; i < 4; i++) assert.match((await r.tool('check_in_browser', { page: 'home' })).content[0]!.text!, /text is cut off/)
  const all = await pictured(r)
  assert.deepEqual(all.map((m) => m.check === true), [false, false, false, false, true, true])
  assert.match(all.at(-1)!.text, /^Ellenőrzés a böngészőben: Főoldal, v\d+, telefonon\. 1 észrevétel\.$/)
  assert.deepEqual([all.at(-1)!.from, (await r.state()).run!.sawMachine], ['app', false])
  // The check stands without a usable picture too.
  for (const picture of [null, 'AAAA']) {
    result({ picture })
    assert.match((await r.tool('check_in_browser', { page: 'home' })).content[0]!.text!, /nothing found/)
  }
  assert.equal((await pictured(r)).length, 6)
  await phoned(t, r)
  await until(t, () => r.phone.state?.messages.some((m) => m.picture === all.at(-1)!.picture) === true)
  await r.call('blue.phone', false)
}))
