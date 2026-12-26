import './logic'
import assert from 'node:assert/strict'
import * as path from 'node:path'
import { test } from 'node:test'
import { createPlaces, FILE_KEY } from './edited-file'

test('a file has one key in one chat, however its path is written, and another one elsewhere', { skip: path.sep !== '/' }, () => {
  const places = createPlaces('/home/anna', Buffer.from('titok')), at = places('a')
  const { file, folder } = at('/home/anna/bolt/web/BlueTurn.json')
  assert.match(file!, FILE_KEY)
  assert.equal(folder, 'web')
  for (const [same, cwd] of [['~/bolt/web/BlueTurn.json'], ['/home/anna/bolt/x/../web/BlueTurn.json'], ['web/BlueTurn.json', '/home/anna/bolt'], ['BlueTurn.json', '/home/anna/bolt/web/']] as const) assert.deepEqual(at(same, cwd), { file, folder }, same)
  assert.notEqual(at('/home/anna/bolt/api/BlueTurn.json').file, file)
  assert.notEqual(places('b')('/home/anna/bolt/web/BlueTurn.json').file, file)
  // After a new start of the app it is another secret.
  assert.notEqual(createPlaces('/home/anna')('a')('/home/anna/bolt/web/BlueTurn.json').file, file)
  // Where a path begins is not known: no key is better than one that two files share.
  for (const [no, cwd] of [['web/BlueTurn.json'], ['x', 'web'], [''], [`/${'x'.repeat(5000)}`]] as const) assert.deepEqual(at(no, cwd), {}, no)
})

test('the name of a home folder, which is a person\'s, is no folder to tell', { skip: path.sep !== '/' }, () => {
  const at = createPlaces('/home/anna')('a')
  for (const file of ['/home/anna/x.md', '~/x.md', '/home/bela/x.md', '/Users/bela/x.md', '/x.md', '/mnt/anna/x.md', '/home/anna/.claude/projects/-home-anna-bolt/x.md']) {
    const its = at(file)
    assert.match(its.file!, FILE_KEY, file)
    assert.equal(its.folder, undefined, file)
  }
  assert.equal(at('/home/anna/.claude/projects/-home-anna-bolt/memory/x.md').folder, 'memory')
})
