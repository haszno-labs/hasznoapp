// Several pictures on one sheet: how they are laid out, what the tool refuses, and that nothing of the computer slips to the phone.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { test } from 'node:test'
import type { BlueMessage } from '../../types'
import { whyNot, withPictures, type Drawing } from './drawing'
import { BLUE_TEAM_TOOLS, WORKER_TEAM_TOOLS } from './logic'
import { pictureSize, SHARP_MAX } from './pictures'
import { jpeg, rig, skip, type Rig } from './rig.test'
import { LEAST, sheetOf, type Shot } from './sheet'

const DATA = 'data:image/jpeg;base64,AAAA'
const shot = (label: string, width: number, height: number, page = width): Shot => ({ label, width, height, page, data: DATA })
const boxes = (d: Drawing): number[][] => [...d.html.matchAll(/width="(\d+)" height="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])])
const inRow = (d: Drawing): boolean => d.html.includes('flex-direction:row')

test('phone and desktop stand side by side, as high as each other; two wide ones under each other', () => {
  const pair = sheetOf([shot('Telefonon', 375, 812), shot('Gépen', 1280, 800)])
  const [phone, desktop] = boxes(pair)
  assert.equal(inRow(pair), true)
  assert.equal(phone![1], desktop![1])
  // No picture is stretched.
  for (const [[w, h], ratio] of [[phone!, 375 / 812], [desktop!, 1.6]] as const) assert.ok(Math.abs(w! / h! - ratio) < 0.02, `${w}×${h}`)
  const wide = sheetOf([shot('Előtte', 2560, 1600, 1280), shot('Utána', 2560, 1600, 1280)])
  assert.equal(inRow(wide), false)
  for (const list of [[shot('a', 375, 1500), shot('b', 1280, 1500)], [shot('a', 1600, 100), shot('b', 1600, 100)], [shot('a', 1, 5000), shot('b', 5000, 1)], Array.from({ length: 4 }, () => shot('Hosszú név, ami több sor', 375, 1500))]) {
    const d = sheetOf(list)
    assert.ok(Math.max(d.width, d.height) <= SHARP_MAX / 2 + 2, `${d.width}×${d.height}`)
    assert.ok(d.width % 2 === 0 && d.height % 2 === 0 && boxes(d).every(([w, h]) => w! >= 1 && h! >= 1))
  }
})

test('five phones and two desktops can be read on one sheet, four long desktops cannot; none is drawn bigger than it was taken', () => {
  const phone = shot('Telefon', 1125, 2436, 375), desktop = shot('Gép', 2560, 1600, 1280)
  assert.ok(sheetOf(Array(5).fill(phone)).least > 1.4)
  assert.ok(sheetOf([desktop, desktop]).least > 1.1)
  assert.ok(sheetOf(Array(5).fill(shot('Hosszú', 2560, 3000, 1280))).least < LEAST)
  for (const [w, h] of boxes(sheetOf([shot('a', 200, 100), shot('b', 200, 100)]))) assert.deepEqual([w, h], [100, 50])
})

test('a label is only words, whatever stands in it', () => {
  const d = sheetOf([shot('<script>1</script>"', 10, 10), shot('url(picture:s0) picture:x', 10, 10)])
  assert.equal(whyNot(d), null)
  assert.doesNotMatch(d.html, /<script/)
  assert.equal(withPictures(d).split(DATA).length, 3)
})

test('the size of a PNG and a WebP is read from the file itself', () => {
  const png = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(32)])
  png.writeUInt32BE(1024, 16)
  png.writeUInt32BE(768, 20)
  assert.deepEqual(pictureSize(png), { width: 1024, height: 768 })
  const webp = (kind: string, fill: (b: Buffer) => void): Buffer => { const b = Buffer.alloc(40); b.write('RIFF', 0, 'latin1'); b.write(`WEBP${kind}`, 8, 'latin1'); fill(b); return b }
  assert.deepEqual(pictureSize(webp('VP8X', (b) => { b.writeUIntLE(1599, 24, 3); b.writeUIntLE(899, 27, 3) })), { width: 1600, height: 900 })
  assert.deepEqual(pictureSize(webp('VP8L', (b) => b.writeUInt32LE((1023 | (511 << 14)) >>> 0, 21))), { width: 1024, height: 512 })
  assert.deepEqual(pictureSize(webp('VP8 ', (b) => { b.writeUInt16LE(640, 26); b.writeUInt16LE(480, 28) })), { width: 640, height: 480 })
  assert.deepEqual(pictureSize(jpeg(20, 10)), { width: 20, height: 10 })
  for (const b of [Buffer.alloc(0), Buffer.alloc(40), png.subarray(0, 20), webp('XXXX', () => undefined)]) assert.equal(pictureSize(b), null)
})

// ── Through the tool ──────────────────────────────────────────────────────

const SPACE = { id: 3, name: 'bolt', ownership: 'agent', title: 'Bolt', url: 'https://bolt.test/arak', pane: null }
function browse(r: Rig, urls = [SPACE.url]): void {
  r.knobs.ego = true
  writeFileSync(path.join(r.box, 'spaces.json'), JSON.stringify({ spaces: [SPACE] }))
  writeFileSync(path.join(r.box, 'shot'), `BLUE_SHOT ${JSON.stringify({ data: jpeg(1600, 900).toString('base64'), urls })}\n`)
}
const shown = async (r: Rig): Promise<BlueMessage[]> => (await r.state()).run!.messages.filter((m) => m.picture)
const PAIR = [{ label: 'Telefonon', page: 'home', size: 'phone' }, { label: 'Gépen', page: 'home' }]

test('phone and desktop come as one picture; an earlier one can stand beside a new one', { skip }, (t) => rig(t, false, async (r) => {
  const drawn: Drawing[] = []
  r.knobs.drawn = async (d) => void drawn.push(d)
  assert.equal((await r.tool('show_pictures', { caption: 'A főoldal\nmost', pictures: PAIR })).isError, undefined)
  const [one] = await shown(r)
  assert.deepEqual([one!.text, one!.from, one!.screen, (await shown(r)).length], ['A főoldal most', 'blue', undefined, 1])
  assert.deepEqual(Object.values(drawn[0]!.pictures), [jpeg(375, 1500), jpeg(1280, 1500)].map((b) => `data:image/jpeg;base64,${b.toString('base64')}`))
  assert.match(drawn[0]!.html, /Telefonon.*Gépen/s)
  const before = /Its id: ([0-9a-f-]{36})\./.exec((await r.tool('show_picture', { page: 'home', caption: 'Előtte' })).content[0]!.text!)![1]!
  assert.equal((await r.tool('show_pictures', { caption: 'Mi változott', pictures: [{ label: 'Előtte', shown: before }, { label: 'Utána', page: 'home' }] })).isError, undefined)
  assert.equal((await shown(r)).length, 3)
  assert.deepEqual([BLUE_TEAM_TOOLS, WORKER_TEAM_TOOLS].map((list) => list.some((x) => x.name === 'show_pictures')), [true, false])
}))

test('one picture of the computer makes the whole sheet one, also when it is taken from the chat', { skip }, (t) => rig(t, false, async (r) => {
  browse(r)
  await r.tool('show_pictures', { caption: 'Össze', pictures: [PAIR[0], { label: 'Másik bolt', space: 3 }] })
  const [first] = await shown(r)
  assert.equal(first!.screen, true)
  await r.tool('show_pictures', { caption: 'Újra', pictures: [PAIR[0], { label: 'Az előbbi', shown: first!.picture }] })
  assert.equal((await shown(r))[1]!.screen, true)
}))

test('what could not be read together comes one by one, in its order', { skip }, (t) => rig(t, false, async (r) => {
  const result = await r.tool('show_pictures', { caption: 'A lépések', pictures: ['Egy', 'Kettő', 'Három', 'Négy', 'Öt'].map((label) => ({ label, page: 'home' })) })
  assert.equal(result.isError, undefined)
  assert.match(result.content[0]!.text!, /one by one:\nEgy: Shown to the owner/)
  assert.deepEqual((await shown(r)).map((m) => m.text), ['Egy', 'Kettő', 'Három', 'Négy', 'Öt'].map((l) => `A lépések – ${l}`))
}))

test('once BLUE has seen the computer its names on a sheet of drafts stay there too', { skip }, (t) => rig(t, false, async (r) => {
  browse(r)
  await r.tool('list_browser', {})
  assert.equal((await r.state()).run!.sawMachine, true)
  await r.tool('show_pictures', { caption: 'Össze', pictures: PAIR })
  assert.equal((await shown(r))[0]!.screen, true)
}))

test('when one cannot be taken nothing is shown, and BLUE hears which', { skip }, (t) => rig(t, false, async (r) => {
  browse(r, [SPACE.url, 'https://haszno.test/app/api-kulcsok'])
  const refused = async (args: Record<string, unknown>, why: RegExp): Promise<void> => {
    const result = await r.tool('show_pictures', { caption: 'Kép', pictures: PAIR, ...args })
    assert.equal(result.isError, true, JSON.stringify(args))
    assert.match(result.content[0]!.text!, why)
  }
  await refused({ caption: ' ' }, /caption is required/)
  for (const pictures of [undefined, [], [PAIR[0]], Array(6).fill(PAIR[0]), [PAIR[0], 'x']]) await refused({ pictures }, /list of 2 to 5/)
  const second = (p: object, why: RegExp): Promise<void> => refused({ pictures: [PAIR[0], p] }, why)
  await second({ page: 'home' }, /Picture 2: label is required/)
  await second({ label: 'x' }, /Picture 2: give exactly one/)
  await second({ label: 'x', page: 'home', space: 3 }, /exactly one/)
  await second({ label: 'x', page: 'home', tab: 'a' }, /tab goes with space/)
  await second({ label: 'x', page: 'home', size: 'tablet' }, /size must be/)
  await second({ label: 'x', page: 'home', part: 2 }, /Nothing was shown\. Picture 2 .*ends before this part/)
  await second({ label: 'x', shown: '../state' }, /no picture with the id/)
  await second({ label: 'x', space: 3 }, /closed to BLUE/)
  r.knobs.faults = { wrong: ['A picture did not load: x.'], notes: [] }
  await refused({}, /could not be put together/)
  assert.equal((await shown(r)).length, 0)
}))
