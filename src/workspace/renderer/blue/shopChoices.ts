import type { BlueShop, BlueStore } from '../../types'

/** One line of the choice before a start: a webshop built in Haszno (shop), or a connected store. */
export interface Place { value: string; label: string; shop?: string; store?: number }

const NAMES: Readonly<Record<string, string>> = { woocommerce: 'WooCommerce', shopify: 'Shopify', unas: 'UNAS', shoprenter: 'Shoprenter', medusa: 'Medusa' }

/** A webshop of Haszno that stands among the connected ones too is there once. */
export function shopChoices(shops: readonly BlueShop[], stores: readonly BlueStore[]): Place[] {
  const own = new Set(shops.map((s) => `${s.slug}.webshop.haszno.com`.toLowerCase()))
  return [
    ...shops.map((s) => ({ value: `shop:${s.slug}`, label: s.name, shop: s.slug })),
    ...stores.filter((s) => !s.domain || !own.has(s.domain)).map((s) => ({ value: `store:${s.id}`, label: `${s.name} (bekötött bolt${NAMES[s.platform] ? `, ${NAMES[s.platform]}` : ''})`, store: s.id }))
  ]
}
/** What a start goes to now: the first one while the owner has chosen none. */
export const chosenPlace = (places: readonly Place[], shop: string, store: number | null): Place | undefined =>
  (store === null ? undefined : places.find((p) => p.store === store)) ?? places.find((p) => p.shop !== undefined && p.shop === shop) ?? places[0]
