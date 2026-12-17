import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDiff, parseNameStatus, parseNumstat } from './diff-parse'

test('names: every status, and paths with spaces, tabs and new lines', () => {
  assert.deepEqual(parseNameStatus('A\0új fájl\0M\0a\tb\nc\0D\0x\0R087\0régi\0új\0C100\0a\0b\0T\0t\0'), [
    { rel: 'új fájl', from: null, status: 'added' }, { rel: 'a\tb\nc', from: null, status: 'modified' }, { rel: 'x', from: null, status: 'deleted' },
    { rel: 'új', from: 'régi', status: 'renamed' }, { rel: 'b', from: null, status: 'added' }, { rel: 't', from: null, status: 'modified' }])
  assert.deepEqual(parseNameStatus(''), [])
})

test('numbers: normal, renamed and binary', () => {
  assert.deepEqual([...parseNumstat('12\t3\ta\tb\x001\t0\t\0régi\0új\0-\t-\tkép.png\0')],
    [['a\tb', { added: 12, removed: 3 }], ['új', { added: 1, removed: 0 }], ['kép.png', { added: null, removed: null }]])
  assert.equal(parseNumstat('').size, 0)
})

test('diff: line numbers, left-out counts, dashes inside a hunk, two hunks', () => {
  const d = parseDiff('a', '--- a/a\n+++ b/a\n@@ -1,3 +1,2 @@ f()\n egy\r\n--- comment\n-+x\n+++ y\n\\ No newline at end of file\n@@ -9 +8 @@\n-r\n+ú\n')
  assert.deepEqual(d.hunks.map((h) => h.header), ['@@ -1,3 +1,2 @@ f()', '@@ -9 +8 @@'])
  assert.deepEqual(d.hunks[0]!.lines.map((l) => [l.kind, l.oldNo, l.newNo, l.text]), [['same', 1, 1, 'egy'], ['del', 2, null, '-- comment'], ['del', 3, null, '+x'], ['add', null, 2, '++ y']])
  assert.deepEqual(d.hunks[1]!.lines.map((l) => [l.oldNo, l.newNo]), [[9, null], [null, 8]])
  assert.equal(d.truncated, false)
})

test('diff: binary, empty and too long', () => {
  assert.deepEqual(parseDiff('k', 'diff --git a/k b/k\nBinary files a/k and b/k differ\n'), { rel: 'k', binary: true, truncated: false, hunks: [] })
  assert.deepEqual(parseDiff('k', ''), { rel: 'k', binary: false, truncated: false, hunks: [] })
  const exact = '@@ -0,0 +1,2 @@\n+a\n+b\n'
  assert.equal(parseDiff('k', exact, 2).truncated, false)
  const cut = parseDiff('k', exact, 1)
  assert.deepEqual([cut.truncated, cut.hunks[0]!.lines.length], [true, 1])
})
