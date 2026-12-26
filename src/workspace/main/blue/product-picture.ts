// The pictures of the owner's products for a drawing of BLUE. BLUE names products, never addresses: what it has read
// somewhere must not make the app open one. The address comes from Haszno's own answer, and only Haszno is asked for it.
import { download } from './download'
import { PRODUCTS_MAX } from './drawing'
import type { ToolResult } from './gate'
import { isObject } from './logic'

/** Name (p<product id>) → data: address, or why not (for BLUE). */
export type ProductPictures = (products: unknown) => Promise<Record<string, string> | string>

/** One of the widths Haszno's picture service gives; sharp enough for a product that fills a phone. */
const WIDTH = 960
/** An uploaded picture comes as the owner sent it. */
const BYTES_MAX = 6_000_000
const WAIT_MS = 30_000
/** A picture uploaded to the shop: its number and mostly a key (shared/shop-images.ts in Haszno). */
const UPLOADED = /^\/api\/shop\/images\/[1-9]\d{0,8}(?:-[0-9a-f]{32})?$/

/** By its first bytes: what a server calls it does not count. */
export function imageType(b: Buffer): string | null {
  if (b.length < 16) return null
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.toString('latin1', 0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png'
  return b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : null
}

export function createProductPictures(o: {
  origin: string
  /** Reads with one of Haszno's own tools, as any shop data BLUE reads. */
  read(tool: string, args: Record<string, unknown>): Promise<ToolResult>
  token(): string
  fetch: typeof fetch
  log(message: string, err?: unknown): void
}): ProductPictures {
  const resized = (address: string): string => {
    const url = new URL('/api/img', o.origin)
    url.searchParams.set('w', String(WIDTH))
    url.searchParams.set('u', address)
    return url.href
  }
  /** The picture's address as Haszno has it; null: the product has none. */
  async function addressOf(id: number): Promise<string | null | { no: string }> {
    // The addresses of the products take no key from outside, only Haszno's own tools do. This one row is all it reads.
    const r = await o.read('haszno_api_read', { path: '/api/products', query: { id: String(id), all: '1', facets: '0', limit: '1' } })
    let v: unknown
    try { v = JSON.parse(r.content[0]?.text ?? '') } catch { /* no answer to use */ }
    const items: unknown = isObject(v) && isObject(v.data) ? v.data.items : null
    if (r.isError || !Array.isArray(items) || (isObject(v) && v.truncated === true)) return { no: `Haszno did not give product ${id} now. Try again later, or draw without its picture.` }
    const product = items.find((p: unknown) => isObject(p) && p.id === id) as Record<string, unknown> | undefined
    if (!product) return { no: `There is no product ${id} in the owner's Haszno catalogue. Use the id from haszno_catalog_list_products (all: true shows the unlisted ones too); ids of a connected store are other numbers.` }
    return typeof product.imageUrl === 'string' && product.imageUrl ? product.imageUrl : null
  }
  async function pictureOf(id: number): Promise<{ data: string } | { no: string }> {
    const address = await addressOf(id)
    if (address === null) return { no: `Product ${id} has no picture in Haszno. Draw it without one, or ask the owner to add a photo to it.` }
    if (typeof address !== 'string') return address
    const uploaded = UPLOADED.test(address)
    if (!uploaded && URL.parse(address)?.protocol !== 'https:') return { no: `The picture of product ${id} has an address that cannot be used. Draw it without the picture.` }
    // An uploaded one is mostly kept in Haszno's store, and its own address leads there. The picture service may still have it when that fails.
    const own = new URL(address, o.origin).href
    // Only an address that is a number alone needs the owner's key.
    const ways: { url: string; toStore?: boolean; key?: boolean }[] = uploaded ? [{ url: own, toStore: true, key: !address.includes('-') }, { url: resized(own) }] : [{ url: resized(address) }]
    for (const { url, toStore, key } of ways) {
      try {
        const bytes = await download(o.fetch, url, { max: BYTES_MAX, ms: WAIT_MS, toStore, headers: key ? { authorization: `Bearer ${o.token()}` } : {} })
        const type = imageType(bytes)
        if (type) return { data: `data:${type};base64,${bytes.toString('base64')}` }
        o.log('blue: product picture', new Error('not a picture'))
      } catch (err) { o.log('blue: product picture', err) }
    }
    return { no: `The picture of product ${id} could not be loaded. Draw it without the picture, and tell the owner that the photo is missing from it.` }
  }
  return async (products) => {
    if (products === undefined) return {}
    if (!Array.isArray(products) || products.length > PRODUCTS_MAX || !products.every((id): id is number => typeof id === 'number' && Number.isInteger(id) && id > 0 && id < 2 ** 31)) return `products must be a list of at most ${PRODUCTS_MAX} product ids (whole numbers).`
    const ids = [...new Set(products)]
    const found = await Promise.all(ids.map(pictureOf))
    const no = found.flatMap((f) => 'no' in f ? [f.no] : [])
    if (no.length) return no.join(' ')
    return Object.fromEntries(found.flatMap((f, i) => 'data' in f ? [[`p${ids[i]!}`, f.data]] : []))
  }
}
