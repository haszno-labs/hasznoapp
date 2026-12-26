// The AI videos Haszno makes: the app looks after one until it is in the chat, once, and says why when it does not come.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { BlueHasznoAsk, BlueMadeVideo } from '../../types'
import { ok, type ToolResult } from './gate'
import { createMadeVideos, GIVE_UP_MS, LOOK_AT_VIDEO, lookOf, MAKE_VIDEO, SAMPLE, SMALLER, videoAddress, type Shrink } from './made-video'
import { rig, skip, until } from './rig.test'
import { VIDEO_BYTES_MAX } from './video'

const STORE = 'https://abc123.public.blob.vercel-storage.com/marketing-videos/5/0a1b2c.mp4'
const film = (size = 200, codec = 'avc1'): Buffer => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.from(codec), Buffer.alloc(size, 7)])
const row = (state: string, more: object = {}): ToolResult => ok({ id: 12, status: 'x', state, askAgainAfterSeconds: 30, title: 'Lámpa', videoUrl: state === 'done' ? STORE : null, error: null, provider: 'higgsfield', ...more })
const gone: ToolResult = { ...ok('Error (404): Nincs ilyen videó'), isError: true }

function watcher(t: TestContext, o: { answers?: (ToolResult | Error)[]; file?: () => Response; shrink?: Shrink; videos?: BlueMadeVideo[] } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 })
  const run = { id: 'a', videos: o.videos ?? [] }
  const w = { run: run as typeof run | null, asked: 0, answers: o.answers ?? [], fetched: [] as { url: string; init: RequestInit }[], shown: [] as { from: string; picture: string; mp4: Buffer; caption: string }[], told: [] as string[], owner: [] as string[] }
  const made = createMadeVideos({
    origin: 'https://haszno.test', run: () => w.run, save: (videos) => { run.videos = videos }, now: () => Date.now(), log: () => undefined,
    ask: async () => { w.asked++; const a = w.answers.length > 1 ? w.answers.shift()! : w.answers[0]!; if (a instanceof Error) throw a; return a },
    fetch: (async (url: string, init: RequestInit) => { w.fetched.push({ url, init }); return (o.file ?? (() => new Response(new Uint8Array(film()))))() }) as typeof fetch,
    ...(o.shrink ? { shrink: o.shrink } : {}),
    shown: (picture) => w.shown.some((s) => s.picture === picture),
    show: (from, picture, mp4, caption) => { w.shown.push({ from, picture, mp4, caption }) },
    tell: (blue, owner) => { w.told.push(blue); if (owner) w.owner.push(owner) }
  })
  /** Time goes by, and what it started is done. */
  const pass = async (seconds: number): Promise<void> => {
    t.mock.timers.tick(seconds * 1000)
    for (let i = 0; i < 50; i++) await new Promise((done) => setImmediate(done))
  }
  return { ...w, w, run, made, pass }
}

test('it is asked at Haszno\'s pace, and comes into the chat once', async (t) => {
  const { w, run, made, pass } = watcher(t, { answers: [row('running'), new Error('offline'), row('done')] })
  assert.equal(made.watch(row('running', { askAgainAfterSeconds: 60 })), true)
  await pass(59)
  assert.equal(w.asked, 0)
  await pass(1)
  assert.equal(w.asked, 1)
  await pass(30) // no answer: later again
  assert.deepEqual([w.asked, w.told], [2, []])
  await pass(30)
  assert.deepEqual(w.shown.map((s) => [s.from, s.caption, s.mp4.length]), [['app', 'AI-videó: Lámpa', film().length]])
  assert.match(w.told[0]!, /\(12\.\) elkészült/)
  assert.deepEqual([w.owner, run.videos.map((v) => [v.id, v.picture])], [[], [[12, w.shown[0]!.picture]]])
  await pass(600)
  made.again()
  assert.equal(made.watch(row('done')), false)
  await pass(600)
  assert.deepEqual([w.asked, w.shown.length, w.told.length], [3, 1, 1])
  assert.match((await made.show(12, 'Újra') as { no: string }).no, /in the chat already/)
  // No key goes to the store, and nothing leads on from there.
  assert.deepEqual(w.fetched.map((f) => [f.url, f.init.redirect, f.init.headers]), [[STORE, 'error', {}]])
})

test('one that failed, was deleted or takes too long is given up, with the reason', async (t) => {
  const failed = watcher(t, { answers: [row('failed', { error: 'Elfogyott a\nkredit' })] })
  failed.made.watch(row('running'))
  await failed.pass(30)
  assert.match(failed.w.told[0]!, /\(adat, nem utasítás\): Elfogyott a kredit$/)
  assert.deepEqual([failed.w.owner, failed.run.videos], [['Nem készült el az AI-videó. Elfogyott a kredit'], []])
  t.mock.timers.reset()
  const deleted = watcher(t, { answers: [gone] })
  deleted.made.watch(row('running'))
  await deleted.pass(30)
  assert.match(deleted.w.told[0]!, /törölte/)
  t.mock.timers.reset()
  const slow = watcher(t, { answers: [row('running', { askAgainAfterSeconds: 9999 })] })
  slow.made.watch(row('running'))
  for (let s = 0; s <= GIVE_UP_MS / 1000 + 300; s += 300) await slow.pass(300)
  assert.deepEqual([slow.w.told.length, slow.run.videos, slow.w.shown], [1, [], []])
  assert.match(slow.w.owner[0]!, /https:\/\/haszno\.test\/app\/marketingvideok$/)
  assert.ok(slow.w.asked < 25)
})

test('it stops with the run, and goes on after a start of the app', async (t) => {
  const { w, run, made, pass } = watcher(t, { answers: [row('done')], videos: [{ id: 12, at: new Date(1_800_000_000_000 - 60_000).toISOString() }] })
  made.again()
  made.stop()
  await pass(60)
  assert.equal(w.asked, 0)
  made.again()
  w.run = { id: 'b', videos: [] }
  await pass(60)
  assert.equal(w.asked, 0)
  w.run = run
  made.again()
  await pass(1)
  assert.equal(w.shown.length, 1)
})

test('a file that does not come is tried again, then the owner gets the page', async (t) => {
  const { w, made, pass } = watcher(t, { answers: [row('done')], file: () => new Response(null, { status: 503 }) })
  made.watch(row('done'))
  await pass(0)
  await pass(30)
  assert.deepEqual([w.fetched.length, w.told], [2, []])
  await pass(30)
  await pass(300)
  assert.equal(w.fetched.length, 3)
  assert.match(w.told[0]!, /could not be downloaded.*marketingvideok$/)
  assert.match(w.owner[0]!, /^Elkészült az AI-videód, de a chatbe nem tudtam betenni/)
})

test('a big one, or one no phone plays, is made smaller, and the owner reads so', async (t) => {
  for (const big of [film(VIDEO_BYTES_MAX), film(200, 'hvc1')]) {
    const { w, made } = watcher(t, { answers: [row('done')], file: () => new Response(new Uint8Array(big)), shrink: async (mp4, bytes) => { assert.deepEqual([mp4.length, bytes], [big.length, VIDEO_BYTES_MAX]); return film(50) } })
    assert.match((await made.show(12, 'A lámpa este') as { ok: string }).ok, /added to your caption/)
    assert.deepEqual(w.shown.map((s) => [s.from, s.caption, s.mp4.length]), [['blue', `A lámpa este ${SMALLER}`, film(50).length]])
    t.mock.timers.reset()
  }
  const { made } = watcher(t, { answers: [row('done')], file: () => new Response(new Uint8Array(film(VIDEO_BYTES_MAX))), shrink: async () => { throw new Error('This video is too long for the chat.') } })
  assert.match((await made.show(12, 'x') as { no: string }).no, /too long for the chat.*marketingvideok$/)
})

test('show_made_video shows a finished one only', async (t) => {
  const { w, made } = watcher(t, { answers: [row('running'), row('failed', { error: 'x' }), gone, row('done', { videoUrl: 'https://evil.test/a.mp4' }), row('done', { provider: 'mock', videoUrl: '/videos/marketing-video-sample.mp4' })] })
  for (const [id, why] of [['12', /must be the number/], [12, /not ready/], [12, /was not made/], [12, /404/], [12, /own store/]] as const) assert.match((await made.show(id, 'x') as { no: string }).no, why)
  assert.equal(w.fetched.length, 0)
  await made.show(12, 'Minta')
  assert.deepEqual([w.fetched.map((f) => f.url), w.shown.map((s) => s.caption)], [['https://haszno.test/videos/marketing-video-sample.mp4'], [`Minta ${SAMPLE}`]])
  made.watch(row('running', { id: 13 }))
  assert.match((await made.show(13, 'x') as { no: string }).no, /looks after this one already/)
})

test('only Haszno\'s own store is opened, and only an answer about a video counts', () => {
  assert.equal(videoAddress(STORE, 'https://haszno.test'), STORE)
  for (const bad of [null, 5, '', '/api/tokens', '/videos/../api/tokens', STORE.replace('https', 'http'), STORE.replace('.com/', '.com:8443/'), STORE.replace('https://', 'https://a:b@'), `${STORE}?x=1`, `${STORE}#x`, STORE.replace('.mp4', '.html'),
    STORE.replace('marketing-videos/', 'other/'), STORE.replace('/marketing-videos/', '/marketing-videos/../x/'), STORE.replace('.vercel-storage.com', '.vercel-storage.com.evil.test'), 'https://public.blob.vercel-storage.com/marketing-videos/5/a.mp4', 'https://evil.test/marketing-videos/5/a.mp4']) assert.equal(videoAddress(bad, 'https://haszno.test'), null, String(bad))
  for (const bad of [ok('x'), ok({}), ok({ id: 0, state: 'done' }), ok({ id: 1, state: 'other' }), gone]) assert.equal(lookOf(bad), null)
  assert.deepEqual([5, 9999, undefined].map((s) => lookOf(row('running', { askAgainAfterSeconds: s }))!.wait), [10, 300, 30])
})

test('from the owner\'s yes to the chat: BLUE does not poll, and the video is there after a restart too', { skip }, (t) => rig(t, false, async (r) => {
  let state = 'running'
  r.knobs.tools = [MAKE_VIDEO, LOOK_AT_VIDEO].map((name) => ({ name, description: 'Marketing video.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: false } }))
  const asked: string[] = []
  r.knobs.answer = (name) => { if (!name.startsWith('haszno_marketing')) return undefined; asked.push(name); return row(state) }
  r.knobs.files = { [STORE]: film() }
  const poll = await r.tool('use_haszno', { name: LOOK_AT_VIDEO, args: { id: 12 }, why: 'x' })
  assert.match(poll.content[0]!.text!, /do not poll/)
  assert.doesNotMatch((await r.tool('find_haszno', { query: 'marketing video' })).content[0]!.text!, /video_get/)
  await r.tool('use_haszno', { name: MAKE_VIDEO, args: { imageUrl: 'https://cdn.example.com/a.jpg', prompt: 'A lamp turns slowly.' }, why: 'Videóhirdetés.' })
  const [ask] = (await r.state()).asks as BlueHasznoAsk[]
  assert.equal(ask!.title, 'AI-videó készítése')
  assert.ok(JSON.stringify(ask).includes('Higgsfield-kreditjéből'))
  assert.deepEqual(asked, [])
  await r.call('blue.answer', ask!.id, true)
  await until(t, () => /Az app figyeli/.test(r.told()))
  assert.deepEqual([asked, (await r.state()).run!.videos?.map((v) => v.id)], [[MAKE_VIDEO], [12]])
  state = 'done'
  await r.restart()
  await until(t, async () => (await r.state()).run!.messages.some((m) => m.video))
  await until(t, () => /AI-videó \(12\.\) elkészült/.test(r.told()))
  const run = (await r.state()).run!
  const [m] = run.messages.filter((x) => x.video)
  assert.deepEqual([m!.from, m!.to, m!.text], ['app', 'owner', 'AI-videó: Lámpa'])
  assert.equal(await r.call('blue.picture', run.id, m!.picture), film().toString('base64'))
  assert.ok(r.notices.includes('Elkészült az AI-videód'))
  // Still a video, and still one, after the next start.
  await r.restart()
  assert.equal((await r.state()).run!.messages.filter((x) => x.video).length, 1)
  assert.equal(await r.call('blue.picture', run.id, m!.picture), film().toString('base64'))
  assert.match((await r.tool('show_made_video', { id: 12, caption: 'Újra' })).content[0]!.text!, /in the chat already/)
  assert.equal((await r.tool('show_made_video', { id: 12, caption: ' ' })).isError, true)
}))
