import assert from 'node:assert/strict'
import { test } from 'node:test'
import { draftUrl, findDraft } from './look'

const shops = { items: [{ id: 3, slug: 'masik' }, { id: 7, slug: 'bolt' }] }
const outline = { slug: 'bolt', draftVersion: 12, pages: [{ page: 'home', path: '/' }, { page: 'rolunk', path: '/rolunk' }] }

test('the draft of a page and its private address', () => {
  assert.deepEqual(findDraft(shops, outline, 'home'), { slug: 'bolt', webshopId: 7, version: 12, path: '/' })
  assert.equal(draftUrl('https://haszno.test', findDraft(shops, outline, 'rolunk')!), 'https://haszno.test/rolunk?storefront=bolt&preview=1&webshop=7&themeVersion=12')
  for (const [s, o, p] of [[shops, outline, 'nincs'], [{ items: [] }, outline, 'home'], [shops, { ...outline, draftVersion: null }, 'home'], [null, null, 'home']] as const) assert.equal(findDraft(s, o, p), null)
  assert.throws(() => draftUrl('https://haszno.test', { slug: 'bolt', webshopId: 7, version: 1, path: '//rossz.test/' }), /foreign/)
})
