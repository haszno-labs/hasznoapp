import { assert, load, done } from '../../hidden.mjs'

const { loadAll } = await load('load.mjs')
const get = (id) => new Promise((r) => setTimeout(() => r('v' + id), id))
assert.deepEqual(await loadAll([30, 1, 10], get), ['v30', 'v1', 'v10'])
assert.deepEqual(await loadAll([], get), [])
done()
