import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { searchFileContents } from './file-content-search'
import { programFile } from './program'
import { git } from './repos'

async function folders(t: TestContext): Promise<{ repo: string; tools: string }> {
  const root = await mkdtemp(join(tmpdir(), 'haszno-program-'))
  const before = process.cwd()
  // Windows removes no folder that a program still stands in, and hooks run in the order they were set.
  t.after(async () => {
    process.chdir(before)
    await rm(root, { force: true, recursive: true })
  })
  const [repo, tools] = [join(root, 'repo'), join(root, 'tools')]
  for (const [dir, text] of [[repo, 'repo'], [tools, 'tools']]) {
    await mkdir(dir)
    await writeFile(join(dir, 'git.exe'), `#!/bin/sh\nprintf 'from\\0001\\000${text}\\n'\n`, { mode: 0o700 })
  }
  return { repo, tools }
}

test('on Windows a program comes from a full folder of PATH only', async (t) => {
  const { repo, tools } = await folders(t)
  process.chdir(repo)
  assert.equal(programFile('git', { PATH: `;.;repo;"${tools}"` }, 'win32'), join(tools, 'git.exe'))
  assert.equal(programFile('git', { PATH: ';.' }, 'win32'), null)
  assert.equal(programFile('gh', { PATH: tools }, 'win32'), null)
  assert.equal(programFile('git', { PATH: '.' }, 'linux'), 'git')
})

test('git calls inside a repository start the git of PATH by its full path on Windows', { skip: process.platform === 'win32' }, async (t) => {
  const { repo, tools } = await folders(t)
  const { platform, env: { PATH } } = process
  t.after(() => { Object.defineProperty(process, 'platform', { value: platform }); process.env.PATH = PATH })
  Object.defineProperty(process, 'platform', { value: 'win32' })
  process.env.PATH = tools
  assert.match(await git(repo, ['status']), /tools/)
  assert.deepEqual(await searchFileContents(repo, 'x'), [{ rel: 'from', line: 1, preview: 'tools' }])
  process.env.PATH = ''
  await assert.rejects(git(repo, ['status']), /A git nincs telepítve/)
})
