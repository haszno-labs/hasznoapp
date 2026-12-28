// BLUE's pictures on the owner's Vászon: what is sent, and what stays on this computer.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { test } from 'node:test'
import { frameOf, putPicture } from './canvas'
import { jpeg, rig, skip } from './rig.test'

type Sent = { url: string; method?: string; auth: string; body: Record<string, unknown> }
const server = (answer: () => Response): { sent: Sent[]; to: Parameters<typeof putPicture>[0] } => {
  const sent: Sent[] = []
  return { sent, to: { origin: 'https://haszno.test', token: 'kulcs', log: () => undefined, fetch: (async (url: string, init: RequestInit) => {
    sent.push({ url, method: init.method, auth: (init.headers as Record<string, string>).authorization!, body: JSON.parse(init.body as string) as Record<string, unknown> })
    return answer()
  }) as typeof fetch } }
}

test('the frame has the shape of the picture', () => {
  assert.deepEqual([frameOf(jpeg(1600, 900)), frameOf(jpeg(375, 750)), frameOf(jpeg(375, 9000))], [{ w: 960, h: 540 }, { w: 390, h: 780 }, { w: 390, h: 1600 }])
})

test('a new picture is put there, a replaced one keeps its place', async () => {
  const s = server(() => Response.json({ item: { id: 7 } }))
  const picture = jpeg(1600, 900)
  assert.deepEqual(await putPicture(s.to, { title: 'Árak', jpeg: picture, url: 'https://bolt.test/arak' }), { id: 7 })
  assert.deepEqual(await putPicture(s.to, { title: 'Árak', jpeg: picture, url: 'about:blank', replaces: 7 }), { id: 7 })
  const data = picture.toString('base64')
  assert.deepEqual(s.sent, [
    { url: 'https://haszno.test/api/canvas/items', method: 'POST', auth: 'Bearer kulcs', body: { kind: 'picture', w: 960, h: 540, title: 'Árak', data, url: 'https://bolt.test/arak' } },
    { url: 'https://haszno.test/api/canvas/items/7', method: 'PATCH', auth: 'Bearer kulcs', body: { title: 'Árak', data } }
  ])
})

test('what the server refuses, and no answer, are told as they are', async () => {
  const full = server(() => Response.json({ error: 'A vászon megtelt.' }, { status: 409 }))
  assert.deepEqual(await putPicture(full.to, { title: 'x', jpeg: jpeg(10, 10) }), { no: 'The picture is not on the Vászon (409): A vászon megtelt.' })
  const gone = server(() => { throw new Error('offline') })
  assert.match((await putPicture(gone.to, { title: 'x', jpeg: jpeg(10, 10) }) as { no: string }).no, /not certain/)
})

test('what the tool refuses; the browser leaves the computer only with the owner\'s switches', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.ego = true
  writeFileSync(path.join(r.box, 'spaces.json'), JSON.stringify({ spaces: [{ id: 3, name: 'bolt', ownership: 'agent', title: 'Bolt', url: 'https://bolt.test/arak', pane: null }] }))
  const refusedWith = async (args: Record<string, unknown>, why: RegExp): Promise<void> => {
    const result = await r.tool('put_picture_on_canvas', { title: 'Kép', ...args })
    assert.equal(result.isError, true, JSON.stringify(args))
    assert.match(result.content[0]!.text!, why)
  }
  await refusedWith({ title: ' ', space: 3 }, /title is required/)
  for (const args of [{}, { page: 'home', space: 3 }]) await refusedWith(args, /exactly one/)
  await refusedWith({ page: 'home', size: 'tablet' }, /size/)
  await refusedWith({ page: 'home', replaces: 0 }, /replaces/)
  await refusedWith({ space: 3 }, /switched on/)
}))
