import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { parseFiles } from './attachments'
import { chatTitle, createChats } from './chats'

test('the list of chats is kept for every account by itself, the newest first', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'haszno-chats-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'chats.json')
  const chats = createChats(file, assert.fail)
  chats.put(1, { id: 'a', title: 'Első', at: 1, repos: [5] })
  chats.put(1, { id: 'b', title: 'Második', at: 2, repos: [] })
  chats.put(2, { id: 'c', title: 'Másé', at: 3, repos: [] })
  chats.put(1, { id: 'a', title: 'Első', at: 4, repos: [] })
  const again = createChats(file, assert.fail)
  assert.deepEqual(again.list(1).map(({ id }) => id), ['a', 'b'])
  assert.deepEqual(again.list(3), [])
  again.remove(1, 'a')
  assert.deepEqual(createChats(file, assert.fail).list(1).map(({ id }) => id), ['b'])
  assert.deepEqual(createChats(file, assert.fail).list(2).map(({ id }) => id), ['c'])
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
  writeFileSync(file, '{"1":[{"id":"../x","title":"a","at":1},null,{"id":"ok","title":"b","at":1}],"2":7}')
  assert.deepEqual(createChats(file, assert.fail).list(1), [{ id: 'ok', title: 'b', at: 1, repos: [] }])
  writeFileSync(file, 'broken')
  assert.deepEqual(createChats(file, assert.fail).list(1), [])
})

test('a long first message is cut for the title', () => {
  assert.equal(chatTitle('  Mi a\n helyzet? '), 'Mi a helyzet?')
  assert.equal(chatTitle('x'.repeat(200)).length, 80)
})

test('attached files are taken only in the shape and size the panel makes', () => {
  const image = { name: 'kép.png', mime: 'image/jpeg', data: 'AAAA' }
  assert.deepEqual(parseFiles(undefined), [])
  assert.deepEqual(parseFiles([{ ...image, extra: 1 }, { name: 'a/b\n.txt', text: 'alma' }]), [image, { name: 'a b .txt', text: 'alma' }])
  assert.equal(parseFiles([{ name: '😀'.repeat(150), text: '' }])?.[0].name, '😀'.repeat(100))
  assert.equal(parseFiles([{ name: 'a\ud83d', text: '' }])?.[0].name, 'a')
  for (const bad of ['x', [null], [{ name: 'a' }], [{ ...image, mime: 'text/html' }], [{ ...image, data: '<script>' }],
    [{ name: 'a', text: 'x'.repeat(200_001) }], Array(6).fill(image)]) assert.equal(parseFiles(bad), null)
})
