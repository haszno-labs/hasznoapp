import { assert, load, done } from '../../hidden.mjs'

const { createTodos } = await load('todo.mjs')
const t = createTodos()
const a = t.add('a')
t.add('b')
assert.equal(t.remove(a), true)
assert.equal(t.remove(a), false)
assert.deepEqual(t.list().map((i) => i.text), ['b'])
assert.equal(t.add('c'), 3)
done()
