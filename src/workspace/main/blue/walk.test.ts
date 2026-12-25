import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { repoAmong, walk } from './walk'

const sandbox = (run: (box: string, put: (file: string, text?: string) => void) => Promise<void>) => async (): Promise<void> => {
  const box = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'hw-')))
  try {
    await run(box, (file, text = 'x') => { mkdirSync(path.dirname(path.join(box, file)), { recursive: true }); writeFileSync(path.join(box, file), text) })
  } finally { rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) }
}
const print = async (box: string, ...names: string[]): Promise<string> => (await walk(box, names))!.print

test('whatever comes, goes or changes in it is noticed, however deep it lies', sandbox(async (box, put) => {
  for (const f of ['out/a/b/film', 'out/a/c', '.env', 'other']) put(f)
  const names = ['.env', 'out/']
  const first = (await walk(box, names))!
  assert.deepEqual([first.files, first.repo], [[1, 2], undefined])
  put('other', 'more')
  assert.equal(await print(box, ...names), first.print)
  const seen = new Set([first.print])
  const old = new Date('2020-01-01')
  for (const change of [
    () => put('out/a/b/new'), () => rmSync(path.join(box, 'out/a/b/new')), () => put('out/a/b/film', 'xy'), () => put('.env', 'y'),
    // As large as before, and with an old time.
    () => { put('out/a/b/film', 'yx'); utimesSync(path.join(box, 'out/a/b/film'), old, old) }
  ]) {
    await new Promise((done) => setTimeout(done, 20))
    change()
    seen.add(await print(box, ...names))
  }
  assert.equal(seen.size, 6)
}))

test('a git repository is found at any depth, and past the bound nothing is said', sandbox(async (box, put) => {
  put('tmp/a/b/masik/.git/HEAD')
  assert.equal((await walk(box, ['tmp/']))!.repo, 'tmp/a/b/masik')
  // A work tree has a file there.
  put('fa/x/.git')
  assert.equal((await walk(box, ['fa/']))!.repo, 'fa/x')
  for (const f of ['HEAD', 'objects/x', 'refs/x']) put(`bare/x.git/${f}`)
  assert.equal((await walk(box, ['bare/']))!.repo, 'bare/x.git')
  for (let n = 0; n < 9; n++) put(`sok/${n}`)
  assert.deepEqual((await walk(box, ['sok/'], 10))!.files, [9])
  assert.equal(await walk(box, ['sok/'], 9), null)
  await assert.rejects(walk(box, ['nincs/']))
  put('web/src/.git/HEAD')
  assert.equal(repoAmong(box, ['a.txt', 'web/x/y.txt', 'web/src/main.ts']), 'web/src')
  assert.equal(repoAmong(box, ['a.txt', 'web/x/y.txt']), undefined)
}))

test('no link is followed, and what cannot be read is an error', { skip: process.platform === 'win32' ? 'links need rights on Windows' : false }, sandbox(async (box, put) => {
  put('kint/masik/.git/HEAD')
  mkdirSync(path.join(box, 'out'))
  symlinkSync(path.join(box, 'kint'), path.join(box, 'out', 'link'))
  symlinkSync(box, path.join(box, 'out', 'kor'))
  const { print: before, files, repo } = (await walk(box, ['out/']))!
  assert.deepEqual([files, repo], [[2], undefined])
  put('kint/uj')
  assert.equal(await print(box, 'out/'), before)
  if (process.getuid?.() === 0) return
  mkdirSync(path.join(box, 'out', 'zart'))
  chmodSync(path.join(box, 'out', 'zart'), 0)
  await assert.rejects(walk(box, ['out/']))
  chmodSync(path.join(box, 'out', 'zart'), 0o700)
}))
