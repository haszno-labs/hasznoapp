import { assert, load, done } from '../../hidden.mjs'

const { slug } = await load('slug.mjs')
assert.equal(slug('Őszi űrlap'), 'oszi-urlap')
assert.equal(slug('  Árvíztűrő tükörfúrógép! '), 'arvizturo-tukorfurogep')
assert.equal(slug('abc 12'), 'abc-12')
done()
