import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { BLUE_PICTURES, bluePicture, bundledPicture, isWebp, livePictures, startBlueDesign } from './blue-design'

const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(8)])
const serves = (status: number, body: Buffer): typeof fetch => (async () => new Response(status === 200 ? new Uint8Array(body) : null, { status })) as typeof fetch

test('every drawn size is bundled and is a webp', () => {
  for (const name of BLUE_PICTURES) assert.ok(isWebp(Buffer.from(bundledPicture(name).split(',')[1]!, 'base64')), name)
})

test('the live picture is kept for the next start; a wrong answer changes nothing, a 404 goes back to the bundled one', async (t) => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'blue-design-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const start = async (get: typeof fetch): Promise<string> => { startBlueDesign(dir, get); await livePictures(); return bluePicture('logo-64') }
  const bundled = bundledPicture('logo-64'), live = `data:image/webp;base64,${webp.toString('base64')}`

  assert.equal(await start(serves(404, webp)), bundled)
  assert.equal(await start(serves(200, Buffer.from('<html>not a picture</html>'))), bundled)
  assert.equal(await start(serves(200, Buffer.concat([webp, Buffer.alloc(1_000_000)]))), bundled)
  assert.equal(await start(serves(200, webp)), live)
  assert.equal(await start((async () => { throw new Error('offline') }) as typeof fetch), live)
  assert.equal(await start(serves(500, webp)), live)
  assert.equal(await start(serves(404, webp)), bundled)
  assert.deepEqual(fs.readdirSync(path.join(dir, 'blue-design')), [])
})
