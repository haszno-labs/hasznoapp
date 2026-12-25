// The videos BLUE puts into the chat: what is filmed, what is refused, how many are kept, and what the phone gets.
// The agent browser, the film and the server are stand-ins (rig.test.ts).
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BlueMessage } from '../../types'
import { BLUE_TEAM_TOOLS, WORKER_TEAM_TOOLS } from './logic'
import { VIDEO_HERE } from './phone'
import { rig, skip, until, type Rig } from './rig.test'
import { isMp4, parseVideo, STEPS_IN_VIDEO, VIDEOS_MAX, videoScript, videoSteps } from './video'

const said = (...lines: object[]): string => `${lines.map((l) => `BLUE_VIDEO ${JSON.stringify(l)}`).join('\n')}\n[1 "BLUE videót készít" closed]\n`
const WALK = said({ at: 40, jpeg: 'AAAA' }, { at: 140, jpeg: 'BBBB' }, { done: 3040, frames: 2, missed: ['Not on the page: {"click":"Nincs"}'] })

test('the steps are checked and cut; none means the whole page', () => {
  assert.deepEqual(videoSteps(undefined), [])
  assert.deepEqual(videoSteps([{ click: ' Termékek\n ', say: 'x'.repeat(80) }, { scroll_to: 'Árak' }, { scroll: 'up' }]),
    [{ click: 'Termékek', say: 'x'.repeat(60) }, { scroll_to: 'Árak', say: '' }, { scroll: 'up', say: '' }])
  for (const bad of ['x', [{}], [null], [{ click: 'a', scroll: 'down' }], [{ click: ' ' }], [{ scroll: 'left' }], Array.from({ length: STEPS_IN_VIDEO + 1 }, () => ({ scroll: 'down' }))]) assert.equal(typeof videoSteps(bad), 'string', JSON.stringify(bad))
})

test('what BLUE wrote reaches the script as data, never as code, and the script is one', () => {
  const script = videoScript({ url: 'https://haszno.test/?themeVersion=7', version: 7, phone: true, steps: [{ click: '`${process.exit()}` "); evil()', say: '' }] })
  assert.ok(script.includes(JSON.stringify('`${process.exit()}` "); evil()')))
  const AsyncFunction = (async () => undefined).constructor as new (code: string) => unknown
  assert.doesNotThrow(() => new AsyncFunction(script))
})

test('the frames are read from what the browser says, or why there are none', () => {
  assert.deepEqual(parseVideo(WALK), { frames: [{ at: 0, jpeg: 'AAAA' }, { at: 100, jpeg: 'BBBB' }], ms: 3000, missed: ['Not on the page: {"click":"Nincs"}'] })
  assert.throws(() => parseVideo(said({ at: 0, jpeg: 'AAAA' }, { at: 9, jpeg: 'BBBB' }, { error: 'left' })), /led out of the draft/)
  assert.throws(() => parseVideo(said({ error: 'not-open' })), /connect haszno/)
  // Cut off in the middle.
  assert.throws(() => parseVideo(said({ at: 0, jpeg: 'AAAA' }, { at: 9, jpeg: 'BBBB' })), /no video/)
  assert.equal(isMp4(Buffer.from('<html>nem videó</html>')), false)
})

const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(80, 7)])
function browse(r: Rig, walk = WALK): void {
  r.knobs.ego = true
  r.knobs.film = mp4
  writeFileSync(path.join(r.box, 'shot'), walk)
}
const videos = async (r: Rig): Promise<BlueMessage[]> => (await r.state()).run!.messages.filter((m) => m.video)
async function phoned(t: TestContext, r: Rig): Promise<void> {
  await r.call('blue.phone', true)
  await until(t, async () => (await r.state()).run?.phone === true && !(await r.state()).starting)
}

test('BLUE films the draft and puts the video into the chat; only BLUE can', { skip }, (t) => rig(t, false, async (r) => {
  browse(r)
  const done = await r.tool('show_video', { page: 'home', caption: 'Az új\nfőoldal', size: 'phone', steps: [{ click: 'Termékek', say: 'Megnyitom' }] })
  assert.equal(done.isError, undefined, JSON.stringify(done))
  assert.match(done.content[0]!.text!, /3 seconds.*Left out: Not on the page/)
  const script = readFileSync(path.join(r.box, 'scripts'), 'utf8')
  assert.ok(script.includes('"phone":true') && script.includes('{"click":"Termékek","say":"Megnyitom"}') && script.includes('themeVersion='))
  const run = (await r.state()).run!
  const [m] = await videos(r)
  assert.deepEqual([m!.text, m!.from, m!.to, m!.screen], ['Az új főoldal', 'blue', 'owner', undefined])
  assert.equal(await r.call('blue.picture', run.id, m!.picture), mp4.toString('base64'))
  assert.deepEqual([BLUE_TEAM_TOOLS, WORKER_TEAM_TOOLS].map((list) => list.some((x) => x.name === 'show_video')), [true, false])
}))

test('what the tool refuses leaves nothing in the chat', { skip }, (t) => rig(t, false, async (r) => {
  browse(r)
  const refused = async (args: object, why: RegExp): Promise<void> => {
    const result = await r.tool('show_video', { page: 'home', caption: 'Videó', ...args })
    assert.equal(result.isError, true, JSON.stringify(args))
    assert.match(result.content[0]!.text!, why)
  }
  await refused({ caption: ' ' }, /caption is required/)
  await refused({ size: 'tablet' }, /size/)
  await refused({ steps: [{ click: 'a', scroll: 'up' }] }, /exactly one/)
  await refused({ page: '../x' }, /page is required/)
  browse(r, said({ error: 'left' }))
  await refused({}, /led out of the draft/)
  browse(r)
  r.knobs.film = Buffer.from('nem videó')
  await refused({}, /not usable/)
  r.knobs.ego = false
  await refused({}, /not installed/)
  assert.equal((await videos(r)).length, 0)
}))

test('a run keeps its last videos, and its pictures beside them', { skip }, (t) => rig(t, false, async (r) => {
  browse(r)
  await r.tool('show_picture', { page: 'home', caption: 'Kép' })
  for (let i = 1; i <= VIDEOS_MAX + 1; i++) assert.equal((await r.tool('show_video', { page: 'home', caption: `Videó ${i}` })).isError, undefined)
  const run = (await r.state()).run!
  assert.deepEqual((await videos(r)).map((m) => m.text), Array.from({ length: VIDEOS_MAX }, (_, i) => `Videó ${i + 2}`))
  assert.match(run.messages.find((m) => m.text.startsWith('Videó 1'))!.text, /videó már nincs meg/)
  assert.deepEqual(readdirSync(path.join(r.box, 'blue', 'pictures', run.id)).map((n) => n.slice(-3)).sort(), ['jpg', ...Array.from({ length: VIDEOS_MAX }, () => 'mp4')])
}))

test('the phone gets it as MP4; an older server that knows no videos gets a line instead', { skip }, (t) => rig(t, false, async (r) => {
  browse(r)
  await r.tool('show_video', { page: 'home', caption: 'Séta' })
  await phoned(t, r)
  const id = (await videos(r))[0]!.picture!
  await until(t, () => r.phone.state?.messages.some((m) => m.picture === id) === true)
  assert.deepEqual(r.phone.pictures.map((p) => [p.id, p.mime, p.data, p.caption]), [[id, 'video/mp4', mp4.toString('base64'), 'Séta']])
  // The server refuses a field it does not know, so the state says nothing of videos.
  assert.equal(JSON.stringify(r.phone.state).includes('"video"'), false)
  r.knobs.pictureStatus = 400
  await r.tool('show_video', { page: 'home', caption: 'Régi' })
  await until(t, () => r.phone.state!.messages.some((m) => m.text === `Régi\n${VIDEO_HERE}` && !m.picture))
  assert.equal(r.phone.pictures.length, 2)
  await r.call('blue.phone', false)
}))
