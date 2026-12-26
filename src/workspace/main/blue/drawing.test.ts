// What BLUE draws itself: what is refused and why, what the app sees in the finished drawing, and the way into the chat and to
// the phone. The window that draws is a stand-in (rig.test.ts); the real one needs Electron.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BlueMessage } from '../../types'
import { ok } from './gate'
import { BOARD, HTML_MAX, POLICY, readable, SIZES, whyNot, withPictures, type Word } from './drawing'
import { BLUE_TEAM_TOOLS, parseSaved, WORKER_TEAM_TOOLS } from './logic'
import { PICTURE_HERE, VIDEO_HERE } from './phone'
import { jpeg, rig, skip, until, type Rig } from './rig.test'

const P12 = 'data:image/jpeg;base64,/9j/AA=='
const drawn = (html: string, pictures: Record<string, string> = {}): { html: string; width: number; height: number; pictures: Record<string, string> } => ({ html, ...SIZES.landscape, pictures })

test('a picture goes where an address stands, and nowhere else', () => {
  const html = `<img src="picture:p12"><img src=picture:p12><image xlink:href='picture:p12'/><image href = "picture:p12"/><i style="background:url(picture:p12)"></i><i style="background:url(&quot;picture:p12&quot;)"></i><style>b{background:url( 'picture:p12' )}</style><p>picture:p12 a neve, src nélkül</p>`
  const out = withPictures({ html, pictures: { p12: P12 } })
  assert.equal(out.split(P12).length - 1, 7)
  assert.ok(out.includes('<p>picture:p12 a neve'))
  assert.equal(whyNot(drawn(html, { p12: P12 })), null)
  // What is given as a picture stands in the middle of an attribute.
  for (const bad of ['https://bolt.test/a.jpg', `${P12}" onerror="x`, 'data:text/html;base64,AA==', 'data:image/svg+xml;base64,AA==']) assert.throws(() => withPictures({ html, pictures: { p12: bad } }), /cannot be used/)
})

test('what cannot work is refused with what to do instead', () => {
  const no = (html: string, why: RegExp, pictures = {}): void => assert.match(whyNot(drawn(html, pictures)) ?? 'drawn', why, html)
  no(' \n', /html is required/)
  no('x'.repeat(HTML_MAX + 1), /too long/)
  no('<b>x</b><SCRIPT>1</SCRIPT>', /Without <script>/)
  no('<link rel="stylesheet" href="https://fonts.test/x">', /Without <link>.*font is there/)
  no('<canvas id="c"></canvas>', /Without <canvas>/)
  for (const far of ['<img src="https://bolt.test/a.jpg">', '<img src=//bolt.test/a.jpg>', '<style>i{background:url("http://bolt.test/a.jpg")}</style>', '<svg><image href="https://bolt.test/a.jpg"/></svg>', '<svg><image x="1" xlink:href="https://bolt.test/a.jpg"/></svg>']) no(far, /Nothing is loaded from an address.*bolt\.test\/a\.jpg.*picture:p<id>/)
  no('<style>@import "x.css";</style>', /Nothing is loaded/)
  no('<img src="picture:p9">', /no picture „p9”.*Give the ids/)
  no('<img src="picture:p9">', /There are: p12/, { p12: P12 })
  no('<img src="picture:constructor">', /no picture/)
  no('<img src="picture:p12">', /too big/, { p12: `data:image/jpeg;base64,${'A'.repeat(41_000_000)}` })
})

test('no drawing holds the app up while it is looked through', () => {
  const began = performance.now()
  assert.match(whyNot(drawn('<img src="picture:p12">'.repeat(2000), { p12: `data:image/jpeg;base64,${'A'.repeat(8_000_000)}` }))!, /too big/)
  for (const gap of ['<img src=', '<i style="background:url(', '<image href="', '<image ']) assert.equal(whyNot(drawn(gap + ' '.repeat(59_000))), null)
  for (const part of ['<image ', '<image href=', 'url( ', 'src= " ']) assert.equal(whyNot(drawn(part.repeat(Math.floor(HTML_MAX / part.length)))), null)
  assert.ok(performance.now() - began < 1500, `${performance.now() - began} ms`)
})

test('an ordinary drawing is not refused for what only looks like an address', () => {
  for (const html of ['<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><use href="#a"/><rect fill="url(#g)"/></svg>', '<p>Nézd meg: https://haszno.com</p>', '<a href="https://haszno.com">Haszno</a>', '<!doctype html><html><head><meta charset="utf-8"><title>x</title></head><body>Szia</body></html>']) assert.equal(whyNot(drawn(html)), null, html)
})

test('the page lets nothing in or out, and every animation waits for its time', () => {
  for (const rule of ['default-src \'none\'', 'img-src data:', 'style-src \'unsafe-inline\'', 'font-src data:', 'form-action \'none\'', 'base-uri \'none\'']) assert.ok(POLICY.split('; ').includes(rule), rule)
  // Alone, so without allow-scripts or anything else.
  assert.equal(POLICY.split('; ').at(-1), 'sandbox')
  assert.match(BOARD, /animation-play-state: paused !important/)
})

const word = (id: number, more: Partial<Word> = {}): Word => ({ id, text: `Szöveg ${id}`, px: 24, lines: [[0, id * 40, 100, id * 40 + 30]], cut: false, ...more })
test('cut text is wrong; small text and text on text is told', () => {
  assert.deepEqual(readable([[word(1), word(2)]], 960), { wrong: [], notes: [] })
  const f = readable([[word(1, { cut: true }), word(2, { px: 13 }), word(3), word(4, { lines: [[500, 0, 600, 30], [10, 125, 90, 140]] })]], 960)
  assert.match(f.wrong[0]!, /cut off.*„Szöveg 1”.*aria-hidden/)
  assert.match(f.notes[0]!, /at least 22px.*„Szöveg 2” 13px/)
  assert.match(f.notes[1]!, /on each other: „Szöveg 3”, „Szöveg 4”/)
  assert.deepEqual(readable([[word(1, { px: 16 })]], 720).notes, [])
})

test('in an animation a text may come from outside, but it must be whole once', () => {
  const came = [[word(1, { cut: true }), word(2, { cut: true })], [word(1), word(2, { cut: true })]]
  const { wrong } = readable(came, 960)
  assert.match(wrong[0]!, /at every moment.*„Szöveg 2”/)
  assert.equal(wrong[0]!.includes('Szöveg 1'), false)
  // On the way they pass over each other; at the end they do not.
  const lines = [[0, 0, 100, 30]] as const
  assert.deepEqual(readable([[word(1, { lines }), word(2, { lines })], [word(1), word(2)]], 960), { wrong: [], notes: [] })
})

// ── Through the tools ─────────────────────────────────────────────────────

const HTML = '<h1>Bevétel</h1>'
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(80, 7)])
const shown = async (r: Rig): Promise<BlueMessage[]> => (await r.state()).run!.messages.filter((m) => m.picture)
const idIn = (text: string): string => /Its id: ([0-9a-f-]{36})\./.exec(text)![1]!
async function phoned(t: TestContext, r: Rig): Promise<void> {
  await r.call('blue.phone', true)
  await until(t, async () => (await r.state()).run?.phone === true && !(await r.state()).starting)
}

test('a drawing goes into the chat and back to BLUE, an animation as a video; only BLUE can', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.film = mp4
  const asked: unknown[] = []
  r.knobs.drawn = async (d) => void asked.push([d.width, d.height, d.html])
  r.knobs.faults = { wrong: [], notes: ['Too small: „x”.'] }
  const still = await r.tool('show_drawing', { html: HTML, caption: 'Bevétel\nhetente' })
  assert.equal(still.isError, undefined, JSON.stringify(still))
  assert.match(still.content[0]!.text!, /^Shown to the owner.*Too small: „x”/)
  assert.deepEqual(still.content.slice(1), [{ type: 'image', data: jpeg(1600, 900).toString('base64'), mimeType: 'image/jpeg' }])
  const film = await r.tool('show_animation', { html: HTML, caption: 'Bemutató', seconds: 5, size: 'tall' })
  assert.equal(film.content.filter((c) => c.type === 'image').length, 4)
  assert.deepEqual(asked, [[960, 540, HTML], [720, 1280, HTML]])
  const run = (await r.state()).run!, [a, b] = await shown(r)
  // A long animation takes more than the minute Claude Code waits by itself.
  const { mcpServers } = JSON.parse(readFileSync(path.join(r.box, 'blue', 'runs', run.id, 'blue', 'mcp.json'), 'utf8')) as { mcpServers: { blue: { timeout?: number } } }
  assert.ok((mcpServers.blue.timeout ?? 0) >= 6 * 60_000)
  assert.deepEqual([a!.text, a!.from, a!.to, a!.screen, a!.video, b!.text, b!.video], ['Bevétel hetente', 'blue', 'owner', undefined, undefined, 'Bemutató', true])
  assert.equal(await r.call('blue.picture', run.id, a!.picture), jpeg(1600, 900).toString('base64'))
  assert.equal(await r.call('blue.picture', run.id, b!.picture), mp4.toString('base64'))
  // Nobody else's words were in it, so "the owner's own words only" still holds.
  assert.equal(run.readElse, false)
  for (const name of ['show_drawing', 'show_animation']) assert.deepEqual([BLUE_TEAM_TOOLS, WORKER_TEAM_TOOLS].map((list) => list.some((x) => x.name === name)), [true, false])
}))

test('what is refused, and what the app finds wrong, leaves nothing in the chat', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.film = mp4
  const refused = async (tool: string, args: object, why: RegExp): Promise<void> => {
    const result = await r.tool(tool, { html: HTML, caption: 'Rajz', ...args })
    assert.equal(result.isError, true, JSON.stringify(args))
    assert.match(result.content[0]!.text!, why)
  }
  await refused('show_drawing', { caption: ' ' }, /caption is required/)
  await refused('show_drawing', { size: 'A4' }, /landscape, square, portrait, tall/)
  await refused('show_drawing', { html: '<script>1</script>' }, /Without <script>/)
  await refused('show_drawing', { html: 7 }, /html is required/)
  await refused('show_drawing', { products: 12 }, /products must be a list/)
  await refused('show_drawing', { products: [12] }, /did not give product 12/)
  await refused('show_drawing', { replaces: 'x' }, /replaces/)
  for (const seconds of [undefined, 1, 16, '5', NaN]) await refused('show_animation', { seconds }, /seconds must be/)
  // BLUE sees what went wrong: Claude Code keeps pictures only of an answer that is no error.
  r.knobs.faults = { wrong: ['Text is cut off: „Bev”.'], notes: [] }
  for (const [tool, pictures] of [['show_drawing', 1], ['show_animation', 4]] as const) {
    const wrong = await r.tool(tool, { html: HTML, caption: 'Rajz', seconds: 3 })
    assert.match(wrong.content[0]!.text!, /^NOT shown to the owner\. Text is cut off/)
    assert.deepEqual([wrong.isError, wrong.content.length - 1], [undefined, pictures])
  }
  r.knobs.faults = undefined
  r.knobs.film = Buffer.from('nem videó')
  await refused('show_animation', { seconds: 3 }, /not usable/)
  r.knobs.drawn = async () => { throw new Error('The drawing took too long.') }
  await refused('show_drawing', {}, /too long/)
  assert.equal((await shown(r)).length, 0)
}))

test('the photo of a product goes into the drawing; from then on BLUE has seen what others made', { skip }, (t) => rig(t, false, async (r) => {
  const photo = `/api/shop/images/12-${'ab'.repeat(16)}`
  r.knobs.answer = (name) => name === 'haszno_api_read' ? ok({ status: 200, ok: true, data: { items: [{ id: 12, name: 'Lámpa', imageUrl: photo }], total: 1 } }) : undefined
  r.knobs.files = { [`https://haszno.test${photo}`]: jpeg(800, 800) }
  const drawnOf: string[] = []
  r.knobs.drawn = async (d) => void drawnOf.push(withPictures(d))
  assert.match((await r.tool('show_drawing', { html: '<img src="picture:p13">', caption: 'Lámpa', products: [12] })).content[0]!.text!, /There are: p12/)
  assert.equal((await r.tool('show_drawing', { html: '<img src="picture:p12">', caption: 'Lámpa', products: [12] })).isError, undefined)
  assert.deepEqual(drawnOf, [`<img src="data:image/jpeg;base64,${jpeg(800, 800).toString('base64')}">`])
  const run = (await r.state()).run!
  assert.deepEqual([run.readElse, run.sawShopData, (await shown(r)).map((m) => m.text)], [true, true, ['Lámpa']])
}))

test('a corrected drawing takes the place of the earlier one', { skip }, (t) => rig(t, false, async (r) => {
  const first = idIn((await r.tool('show_drawing', { html: HTML, caption: 'Első' })).content[0]!.text!)
  await r.tool('show_picture', { page: 'home', caption: 'Kép' })
  const second = idIn((await r.tool('show_drawing', { html: HTML, caption: 'Javított', replaces: first })).content[0]!.text!)
  const run = (await r.state()).run!
  assert.deepEqual((await shown(r)).map((m) => m.text), ['Kép', 'Javított'])
  assert.equal(run.messages.some((m) => m.text.startsWith('Első')), false)
  const files = readdirSync(path.join(r.box, 'blue', 'pictures', run.id))
  assert.deepEqual([files.length, files.includes(`${second}.jpg`)], [2, true])
  assert.equal((await r.tool('show_drawing', { html: HTML, caption: 'Még egy', replaces: first })).isError, true)
}))

test('a drawing that comes too late, after the run, is not kept', { skip }, (t) => rig(t, false, async (r) => {
  let go = (): void => undefined, began = false
  r.knobs.drawn = () => new Promise((done) => { began = true; go = done })
  const late = r.tool('show_drawing', { html: HTML, caption: 'Későn' }).catch(() => null)
  await until(t, () => began)
  await r.call('blue.stop')
  go()
  await late
  assert.equal(JSON.stringify(await r.state()).includes('Későn'), false)
}))

test('after BLUE has seen the computer a drawing stays there, until the owner lets its words go', { skip }, (t) => rig(t, true, async (r) => {
  r.knobs.film = mp4
  await r.tool('show_drawing', { html: HTML, caption: 'Előtte' })
  await r.tool('list_machine')
  assert.equal((await r.state()).run!.sawMachine, true)
  await r.tool('show_drawing', { html: HTML, caption: 'Utána' })
  await r.tool('show_animation', { html: HTML, caption: 'Mozog', seconds: 2 })
  assert.deepEqual((await shown(r)).map((m) => m.screen), [undefined, true, true])
  await phoned(t, r)
  await until(t, () => r.phone.state?.messages.some((m) => m.text.startsWith('Mozog')) === true && r.phone.pictures.length > 0)
  const texts = r.phone.state!.messages.map((m) => m.text)
  assert.ok(texts.includes(`Utána\n${PICTURE_HERE}`) && texts.includes(`Mozog\n${VIDEO_HERE}`), JSON.stringify(texts))
  assert.deepEqual(r.phone.pictures.map((p) => p.caption), ['Előtte'])
  await r.call('blue.phone', false)
}))

test('a video is still one after the app was closed', () => {
  const message = { at: '2026-12-26T10:00:00.000Z', from: 'blue', to: 'owner', kind: 'message', text: 'Mozog', picture: '00000000-0000-4000-8000-0000000000aa', video: true, screen: true }
  const saved = parseSaved(JSON.stringify({ version: 1, run: { id: 'a1', goal: 'x', createdAt: message.at, state: 'finished', shop: null, summary: null, agents: [], messages: [message] } }))
  assert.deepEqual(saved.run?.messages, [message])
})
