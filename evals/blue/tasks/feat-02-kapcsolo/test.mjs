import { assert, load, done } from '../../hidden.mjs'

const { greet } = await load('greet.mjs')
assert.equal(greet(['--upper', 'Teszt']), 'SZIA, TESZT!')
assert.equal(greet(['Teszt', '--upper']), 'SZIA, TESZT!')
assert.equal(greet(['--upper']), 'SZIA, VILÁG!')
assert.equal(greet(['Teszt']), 'Szia, Teszt!')
done()
