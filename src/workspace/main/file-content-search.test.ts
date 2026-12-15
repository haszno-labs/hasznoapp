import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { searchFileContents } from './file-content-search'

test('content search is literal and reads the current worktree without ignored or binary files', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'haszno-file-search-'))
  t.after(() => rm(root, { force: true, recursive: true }))
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore' })
  git('init', '-q')
  git('config', 'color.grep', 'always')
  git('config', 'grep.column', 'true')
  await writeFile(join(root, 'tracked.txt'), 'old content\n')
  git('add', 'tracked.txt')
  await writeFile(join(root, 'tracked.txt'), 'no match\n  APP.KEY = local\n')
  await writeFile(join(root, 'untracked.txt'), 'app.key = untracked\n')
  await writeFile(join(root, '.gitignore'), 'ignored.txt\n')
  await writeFile(join(root, 'ignored.txt'), 'app.key = ignored\n')
  await writeFile(join(root, 'binary.bin'), 'app.key\0binary')
  await writeFile(join(root, 'wildcard.txt'), 'appXkey\n')
  if (process.platform !== 'win32') {
    await writeFile(join(root, 'newline\nname.txt'), 'app.key\n')
  }
  const result = await searchFileContents(root, 'app.key')
  assert.deepEqual(result.filter((hit) => !hit.rel.includes('\n')), [
    { rel: 'tracked.txt', line: 2, preview: 'APP.KEY = local' },
    { rel: 'untracked.txt', line: 1, preview: 'app.key = untracked' }
  ])
  if (process.platform !== 'win32') assert.deepEqual(result.find((hit) => hit.rel.includes('\n')),
    { rel: 'newline\nname.txt', line: 1, preview: 'app.key' })
  assert.deepEqual(await searchFileContents(root, 'not found'), [])
  assert.deepEqual(await searchFileContents(root, 'app.key\nsecond'), [])
})

test('content search caps repeated matches in a file and results across files', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'haszno-file-search-cap-'))
  t.after(() => rm(root, { force: true, recursive: true }))
  execFileSync('git', ['init', '-q'], { cwd: root })
  await Promise.all(Array.from({ length: 60 }, (_, i) =>
    writeFile(join(root, `file-${i}.txt`), 'needle\n'.repeat(10))))
  const result = await searchFileContents(root, 'needle')
  assert.equal(result.length, 100)
  assert.ok(result.every(({ line }) => line <= 3))
})
