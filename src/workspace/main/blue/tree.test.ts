import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { createTrees, DirtyTree, shortName } from './tree'

interface Box { box: string; repo: string; file: string; env: NodeJS.ProcessEnv; git: (cwd: string, ...args: string[]) => string; trees: ReturnType<typeof createTrees> }

function sandbox(run: (s: Box) => Promise<void>): () => Promise<void> {
  return async () => {
    const box = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'ht-')))
    try {
      const config = path.join(box, 'gitconfig')
      writeFileSync(config, '[user]\n\tname = t\n\temail = t@example.invalid\n[core]\n\tautocrlf = false\n')
      const env = { ...process.env, HOME: box, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1' }
      const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env, stdio: 'pipe' }).toString()
      const repo = path.join(box, 'bolt')
      mkdirSync(repo)
      git(repo, 'init', '-q', '-b', 'main')
      writeFileSync(path.join(repo, 'a.txt'), 'x\n')
      writeFileSync(path.join(repo, '.gitignore'), '.env\nnode_modules/\n')
      writeFileSync(path.join(repo, '.gitattributes'), '*.txt filter=evil\n')
      git(repo, 'add', '-A')
      git(repo, 'commit', '-q', '-m', 'first')
      const file = path.join(box, 'data', 'trees.json')
      await run({ box, repo, file, env, git, trees: createTrees({ git: 'git', env, file }) })
    } finally {
      rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  }
}

test('a short name is plain', () => {
  assert.equal(shortName('Árvíztűrő fejléc / ../x'), 'arvizturo-fejlec-x')
  assert.equal(shortName('…'), 'step')
})

test('a tree is made next to the repository, never over anything, and no hook or filter of the folder runs', sandbox(async ({ box, repo, file, git, trees }) => {
  writeFileSync(path.join(repo, '.git', 'hooks', 'post-checkout'), `#!/bin/sh\necho ran > "${box.replaceAll('\\', '/')}/hook.marker"\n`, { mode: 0o755 })
  git(repo, 'config', 'filter.evil.smudge', 'echo ran > ../filter.marker; cat')
  // A filter that only exists on the new branch.
  writeFileSync(path.join(repo, '.git', 'more.cfg'), '[filter "evil"]\n\tprocess = echo ran > ../include.marker\n')
  git(repo, 'config', 'includeIf.onbranch:blue/**.path', 'more.cfg')
  mkdirSync(path.join(box, 'bolt-blue-fejlec'))
  writeFileSync(path.join(box, 'bolt-blue-fejlec', 'mine.txt'), 'keep\n')

  const made = await trees.create(repo, 'Fejléc')
  assert.equal(made.path, path.join(box, 'bolt-blue-fejlec-2'))
  assert.match(made.branch, /^blue\/fejlec-[0-9a-f]{6}$/)
  assert.equal(readFileSync(path.join(made.path, 'a.txt'), 'utf8'), 'x\n')
  assert.equal(readFileSync(path.join(box, 'bolt-blue-fejlec', 'mine.txt'), 'utf8'), 'keep\n')
  for (const marker of ['hook.marker', 'filter.marker', 'include.marker']) assert.ok(!existsSync(path.join(box, marker)), marker)
  assert.deepEqual(await createTrees({ git: 'git', env: process.env, file }).list(), [made])
}))

test('a tree stays while anything in it would be lost', sandbox(async ({ repo, git, trees }) => {
  const made = await trees.create(repo, 'step')
  const note = path.join(made.path, 'note')
  writeFileSync(note, 'x\n')
  assert.match((await trees.remove(made.path)).line, /uncommitted/)
  rmSync(note)

  writeFileSync(path.join(made.path, '.env'), 'x\n')
  assert.match((await trees.remove(made.path)).line, /ignored files/)
  rmSync(path.join(made.path, '.env'))

  writeFileSync(note, 'x\n')
  git(made.path, 'add', 'note')
  git(made.path, 'commit', '-q', '-m', 'work')
  assert.match((await trees.remove(made.path)).line, /neither pushed nor in another branch/)
  assert.ok(existsSync(note))

  git(repo, 'update-ref', 'refs/remotes/origin/x', made.branch)
  mkdirSync(path.join(made.path, 'node_modules'))
  writeFileSync(path.join(made.path, 'node_modules', 'm'), 'x\n')
  assert.equal((await trees.remove(made.path)).removed, true)
  assert.ok(!existsSync(made.path))
  assert.ok(git(repo, 'branch', '--list', made.branch).includes(made.branch))
  assert.deepEqual(await trees.list(), [])
}))

test('only trees the app wrote down are removed; a broken list reads as empty', sandbox(async ({ box, repo, file, git, trees }) => {
  const theirs = path.join(box, 'theirs')
  git(repo, 'worktree', 'add', '-q', '-b', 'theirs', theirs)
  assert.equal((await trees.remove(theirs)).removed, false)
  assert.equal((await trees.remove(repo)).removed, false)
  assert.ok(existsSync(theirs))

  const made = await trees.create(theirs, 'x')
  assert.equal(made.path, path.join(box, 'bolt-blue-x'))
  writeFileSync(file, '{broken')
  assert.deepEqual(await trees.list(), [])
  assert.equal((await trees.remove(made.path)).removed, false)
  assert.ok(existsSync(made.path))
}))

test('a tree built on another begins with its commits, and not past its uncommitted changes', sandbox(async ({ git, repo, trees }) => {
  const first = await trees.create(repo, 'egy')
  writeFileSync(path.join(first.path, 'b.txt'), 'x\n')
  await assert.rejects(trees.create(repo, 'kettő', first), DirtyTree)
  const anyway = await trees.create(repo, 'kettő', { ...first, anyway: true })
  assert.ok(!existsSync(path.join(anyway.path, 'b.txt')))
  git(first.path, 'add', 'b.txt')
  git(first.path, 'commit', '-q', '-m', 'work')
  const second = await trees.create(repo, 'három', first)
  assert.ok(existsSync(path.join(second.path, 'b.txt')))
}))

test('only an untouched tree goes by itself', sandbox(async ({ git, repo, trees }) => {
  const idle = await trees.create(repo, 'idle')
  assert.equal((await trees.removeUntouched(idle.path)).removed, true)
  const worked = await trees.create(repo, 'worked')
  git(worked.path, 'commit', '-q', '--allow-empty', '-m', 'work')
  // Merged elsewhere, so nothing would be lost; still not the app's to take away unasked.
  git(repo, 'update-ref', 'refs/remotes/origin/x', worked.branch)
  assert.match((await trees.removeUntouched(worked.path)).line, /work was done/)
  assert.ok(existsSync(worked.path))
}))
