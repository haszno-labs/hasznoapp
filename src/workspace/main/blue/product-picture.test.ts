// The pictures of products for a drawing: what is asked, from where, and what BLUE hears when there is none.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ok, type ToolResult } from './gate'
import { PRODUCTS_MAX } from './drawing'
import { createProductPictures, imageType } from './product-picture'

const webp = Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPVP8 '), Buffer.alloc(40, 1)])
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 1)])
const KEYED = `/api/shop/images/12-${'ab'.repeat(16)}`

function shop(pictures: Record<number, string | null>, serve: (url: URL) => Response = () => new Response(new Uint8Array(webp))) {
  const read: { tool: string; args: Record<string, unknown> }[] = [], fetched: { url: string; init: RequestInit }[] = []
  const get = createProductPictures({
    origin: 'https://haszno.test', token: () => 'TITOK', log: () => undefined,
    read: async (tool, args): Promise<ToolResult> => {
      read.push({ tool, args })
      const id = Number((args.query as { id: string }).id)
      return ok({ status: 200, ok: true, data: { items: id in pictures ? [{ id, name: 'Lámpa', imageUrl: pictures[id] }] : [], total: 1 } })
    },
    fetch: (async (url: string, init: RequestInit) => { fetched.push({ url, init }); return serve(new URL(url)) }) as typeof fetch
  })
  return { get, read, fetched }
}

test('a product\'s photo comes through Haszno\'s picture service, one small read for each product', async () => {
  const s = shop({ 7: 'https://cdn.example.com/a b.jpg?x=1&y=2', 8: 'https://cdn.example.com/c.png' })
  assert.deepEqual(await s.get([7, 8, 7]), { p7: `data:image/webp;base64,${webp.toString('base64')}`, p8: `data:image/webp;base64,${webp.toString('base64')}` })
  assert.deepEqual(s.read.map((r) => [r.tool, r.args]), [7, 8].map((id) => ['haszno_api_read', { path: '/api/products', query: { id: String(id), all: '1', facets: '0', limit: '1' } }]))
  const url = new URL(s.fetched[0]!.url)
  assert.deepEqual([url.origin, url.pathname, url.searchParams.get('w'), url.searchParams.get('u')], ['https://haszno.test', '/api/img', '960', 'https://cdn.example.com/a b.jpg?x=1&y=2'])
  for (const { init } of s.fetched) assert.deepEqual([init.redirect, init.headers], ['error', {}])
})

test('an uploaded picture comes from Haszno itself; the key goes only where the address has none of its own', async () => {
  const s = shop({ 1: KEYED, 2: '/api/shop/images/12' }, () => new Response(new Uint8Array(jpg)))
  assert.deepEqual(Object.keys(await s.get([1, 2]) as object), ['p1', 'p2'])
  assert.deepEqual(s.fetched.map((f) => [f.url, f.init.headers]).sort(), [[`https://haszno.test${KEYED}`, {}], ['https://haszno.test/api/shop/images/12', { authorization: 'Bearer TITOK' }]].sort())
})

const leadsTo = (location: string) => (url: URL): Response => url.pathname.startsWith('/api/shop/images/') ? new Response(null, { status: 302, headers: { location } }) : new Response(new Uint8Array(webp))

test('an uploaded picture kept in Haszno\'s store is taken from there, without the key and only one step far', async () => {
  const store = 'https://abc123.public.blob.vercel-storage.com/shop-images/12.jpg'
  const s = shop({ 1: '/api/shop/images/12' }, leadsTo(store))
  assert.deepEqual(Object.keys(await s.get([1]) as object), ['p1'])
  assert.deepEqual(s.fetched.map((f) => [f.url, f.init.redirect, f.init.headers]), [['https://haszno.test/api/shop/images/12', 'manual', { authorization: 'Bearer TITOK' }], [store, 'error', undefined]])
})

test('a picture whose address leads anywhere else is not followed; the picture service is asked instead', async () => {
  for (const to of ['https://evil.test/a.jpg', 'http://abc.public.blob.vercel-storage.com/a.jpg', 'https://abc.public.blob.vercel-storage.com.evil.test/a.jpg', 'https://x@abc.public.blob.vercel-storage.com/a.jpg', 'https://abc.public.blob.vercel-storage.com:8443/a.jpg', 'http://127.0.0.1/a.jpg', '/api/tokens', '']) {
    const s = shop({ 1: KEYED }, leadsTo(to))
    assert.deepEqual(Object.keys(await s.get([1]) as object), ['p1'], to)
    assert.deepEqual(s.fetched.map((f) => new URL(f.url).pathname), [KEYED, '/api/img'], to)
    assert.equal(new URL(s.fetched[1]!.url).searchParams.get('u'), `https://haszno.test${KEYED}`)
  }
})

test('BLUE hears why there is no picture, and nothing outside Haszno is ever asked', async () => {
  const s = shop({ 1: null, 2: 'http://cdn.example.com/a.jpg', 3: '//evil.test/a.jpg', 4: '/api/tokens', 5: '/api/shop/images/12/../../tokens', 6: 'javascript:alert(1)' })
  assert.match(await s.get([1]) as string, /Product 1 has no picture/)
  assert.match(await s.get([99]) as string, /no product 99.*haszno_catalog_list_products/)
  for (const id of [2, 3, 4, 5, 6]) assert.match(await s.get([id]) as string, /address that cannot be used/, String(id))
  assert.deepEqual(s.fetched, [])
  for (const body of [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), Buffer.from('GIF89a and so on, long enough'), Buffer.alloc(7_000_000, 0xff)]) {
    assert.match(await shop({ 1: 'https://cdn.example.com/a.jpg' }, () => new Response(new Uint8Array(body))).get([1]) as string, /could not be loaded/)
  }
  assert.match(await shop({ 1: 'https://cdn.example.com/a.jpg' }, () => new Response(null, { status: 403 })).get([1]) as string, /could not be loaded/)
})

test('only a short list of ids is taken; without one there are no pictures', async () => {
  const s = shop({ 1: KEYED })
  assert.deepEqual([await s.get(undefined), await s.get([])], [{}, {}])
  for (const bad of [null, 'x', 1, ['1'], [0], [-1], [1.5], [2 ** 31], [{ id: 1 }], ['https://evil.test/a.jpg'], Array.from({ length: PRODUCTS_MAX + 1 }, (_, i) => i + 1)]) assert.match(await s.get(bad) as string, /at most 4 product ids/, JSON.stringify(bad))
  assert.deepEqual(s.read, [])
})

test('an answer that is no list of products is no "there is none"', async () => {
  for (const answer of [ok('hopp'), ok({ status: 500, ok: false }), ok({ status: 200, truncated: true, preview: '{' }), { ...ok({}), isError: true }]) {
    const get = createProductPictures({ origin: 'https://haszno.test', token: () => 'x', log: () => undefined, read: async () => answer, fetch })
    assert.match(await get([1]) as string, /did not give product 1 now/)
  }
})

test('a picture is known by its first bytes', () => {
  assert.deepEqual([webp, jpg, Buffer.from('\x89PNG\r\n\x1a\n12345678', 'latin1'), Buffer.from('<html>'), Buffer.alloc(0)].map(imageType), ['image/webp', 'image/jpeg', 'image/png', null, null])
})
