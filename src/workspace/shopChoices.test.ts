import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chosenPlace, shopChoices } from './renderer/blue/shopChoices'

const shops = [{ slug: 'bolt', name: 'Bolt' }]
const stores = [{ id: 12, name: 'Koronakert', domain: 'koronakert.hu', platform: 'woocommerce' }, { id: 13, name: 'Bolt', domain: 'bolt.webshop.haszno.com', platform: 'medusa' }, { id: 14, name: 'Bolt', domain: null, platform: 'mas' }]

test('the choice before a start holds the webshops of Haszno and the connected stores, each once', () => {
  assert.deepEqual(shopChoices(shops, stores), [{ value: 'shop:bolt', label: 'Bolt', shop: 'bolt' }, { value: 'store:12', label: 'Koronakert (bekötött bolt, WooCommerce)', store: 12 }, { value: 'store:14', label: 'Bolt (bekötött bolt)', store: 14 }])
})

test('a store counts until it is gone, then the webshop does; without a webshop the first store stands there', () => {
  const places = shopChoices(shops, stores)
  assert.equal(chosenPlace(places, 'bolt', 12)?.value, 'store:12')
  assert.equal(chosenPlace(places, 'bolt', null)?.value, 'shop:bolt')
  assert.equal(chosenPlace(places, 'bolt', 99)?.value, 'shop:bolt')
  assert.equal(chosenPlace(shopChoices([], stores), '', null)?.value, 'store:12')
  assert.equal(chosenPlace([], '', null), undefined)
})
