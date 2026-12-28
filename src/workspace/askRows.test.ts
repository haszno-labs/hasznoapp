import assert from 'node:assert/strict'
import { test } from 'node:test'
import { askRows } from './renderer/blue/askRows'

const row = (label: string, value: string) => ({ label, value })

test('a price before and after stands in one row, with both labels', () => {
  const name = row('Termék', 'Tál'), was = row('Mostani ár', '7 990 Ft'), now = row('Új ár', '8 990 Ft')
  assert.deepEqual(askRows([name, was, now]), [name, { ...now, was }])
  assert.deepEqual(askRows([row('jelenlegi készlet', '3'), row('új készlet', '12')]).length, 1)
})

test('what is not certain stays as it came', () => {
  for (const pair of [
    [row('Mostani ár', '7 990 Ft'), row('Új név', '8 990 Ft')],
    [row('Mostani ár', '7 990 Ft'), row('Új ár', '20 EUR')],
    [row('Mostani ár', '7 990 Ft'), row('Új ár', '8 990 Ft, minden boltban')],
    [row('Mostani ár', '7 990 Ft → 1 Ft'), row('Új ár', '8 990 Ft')],
    [row('Mostani ár', '7 990 Ft'), row('Új ár', '7 990 Ft')],
    [row('Új ár', '8 990 Ft'), row('Mostani ár', '7 990 Ft')],
    [row('body.price', '7990'), row('price', '8990')],
    [row('Mostani ár', '7 990 Ft')]
  ]) assert.deepEqual(askRows(pair), pair)
})

test('two pairs with the same labels stay as they came: nobody could tell which belongs to which', () => {
  const rows = [row('Mostani ár', '1 Ft'), row('Új ár', '2 Ft'), row('Mostani ár', '3 Ft'), row('Új ár', '4 Ft')]
  assert.deepEqual(askRows(rows), rows)
})
