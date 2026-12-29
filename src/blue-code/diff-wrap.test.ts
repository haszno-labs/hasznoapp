import test from 'node:test'
import assert from 'node:assert/strict'
import { changeRows, type Change } from './changes'
import { plain, width } from './text'
import { syntaxBand } from './syntax'

const add = (text: string, group = 0) => ({ kind: 'add' as const, newNo: 42, oldNo: null, text, group })
const del = (text: string, group = 0) => ({ kind: 'del' as const, oldNo: 37, newNo: null, text, group })

function preview(lines: NonNullable<Change['preview']>, columns: number, split = false) {
  const added = lines.filter(l => l.kind === 'add').length
  const file = { file: 'adat.json', fresh: false, added, removed: lines.length - added, preview: lines }
  const rows = changeRows({ branch: null, from: null, files: [file] }, columns, 'diff', split)
  for (const row of rows) assert.ok(width(row) <= columns, `${columns}: ${plain(row)}`)
  return rows.slice(3, -1)
}

test('long JSON keeps indentation and spaces across wraps', () => {
  const text = '    ' + JSON.stringify({ név: 'alma   körte '.repeat(8), kész: true })
  const rows = preview([add(text)], 20).map(plain)
  assert.ok(rows.length > 1)
  assert.equal(rows[0]!.slice(0, 7), '  42 + ')
  assert.ok(rows.slice(1).every(row => row.startsWith('     ↳ ')))
  assert.equal(rows.map(row => row.slice(7)).join('').trimEnd(), text)
})

test('Hungarian accents and joined emoji stay intact on coloured continuations', () => {
  const first = 'árvíztűrő tü'
  const last = '👩‍💻o\u030Bsz'
  for (const change of [add, del]) {
    const rows = preview([change(first + last)], 20)
    assert.equal(rows.length, 2)
    assert.equal(rows[1], syntaxBand('     ↳ ' + last, change === add, 20, 'adat.json'))
  }
})

test('unequal panes wrap independently and pad before the next change group', () => {
  const lines = [del('a'.repeat(28)), add('b'.repeat(28)), del('régi', 1), add('c'.repeat(29), 1)]
  const rows = preview(lines, 72, true).map(plain)
  assert.equal(rows.length, 4)
  for (const row of rows) assert.equal(row.slice(34, 37), ' │ ')
  assert.equal(rows[0]!.slice(37), '  42 + ' + 'b'.repeat(28))
  assert.equal(rows[1]!.trimEnd(), '     ↳ a' + ' '.repeat(27) + '│')
  assert.equal(rows[3]!, ' '.repeat(35) + '│ ' + '     ↳ c'.padEnd(35))
  assert.equal(preview([del('a'), add('b', 1)], 72, true).length, 2)
})

test('narrow terminals fall back to one column or file totals', () => {
  for (const n of [1, 8, 12, 19, 20, 31, 71]) {
    const rows = preview([del('猫'.repeat(40)), add('új')], n, true)
    assert.equal(rows.length === 0, n < 20)
    assert.ok(rows.every(row => !row.includes('│')))
  }
})

test('both layouts flag omitted content and bound the rendered rows', () => {
  for (const n of [20, 72, 300]) {
    const rows = preview([del('x'.repeat(3000)), add('y')], n, true)
    assert.ok(rows.length <= 17)
    assert.match(plain(rows.at(-1)!), /kimaradt/)
  }
})
