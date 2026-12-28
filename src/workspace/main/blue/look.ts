// Where the saved draft of a page can be seen. The pictures are taken in eyes.ts.
import type { Smaller } from './pictures'

/** Claude shrinks bigger pictures, and then small text can no longer be read. */
export const PART_HEIGHT = 1500

export interface Draft { slug: string; webshopId: number; version: number; path: string }
export interface Shot { name: 'phone' | 'desktop'; jpeg: string | null; parts: number }

/** The private, read-only view of one saved version; it counts as no visit and sends no form. */
export function draftUrl(origin: string, d: Draft): string {
  const url = new URL(d.path, origin)
  if (url.origin !== new URL(origin).origin) throw new Error('The page has a foreign address.')
  url.search = new URLSearchParams({ storefront: d.slug, preview: '1', webshop: String(d.webshopId), themeVersion: String(d.version) }).toString()
  return url.href
}

/** What the read-only tools of Haszno say about a page of the draft. */
export function findDraft(shops: unknown, outline: unknown, page: string): Draft | null {
  const o = outline as { slug?: unknown; draftVersion?: unknown; pages?: unknown } | null
  const list = (shops as { items?: unknown } | null)?.items
  const shop = Array.isArray(list) ? (list as { id?: unknown; slug?: unknown }[]).find((s) => s?.slug === o?.slug) : undefined
  const entry = page === 'home' ? { path: '/' } : Array.isArray(o?.pages) ? (o.pages as { page?: unknown; slug?: unknown; path?: unknown }[]).find((p) => p?.slug === page || p?.page === page) : undefined
  if (typeof o?.slug !== 'string' || typeof o.draftVersion !== 'number' || typeof shop?.id !== 'number' || typeof entry?.path !== 'string' || !entry.path.startsWith('/')) return null
  return { slug: o.slug, webshopId: shop.id, version: o.draftVersion, path: entry.path }
}

export interface Eyes {
  /** sharp: for the owner's eyes, with the points of a real screen; Claude is given the plain size (see PART_HEIGHT). */
  shoot(url: string, version: number, part: number, sharp?: boolean): Promise<Shot[]>
  /** The same JPEG again, with at most this longest side and this quality. */
  smaller?: Smaller
}
