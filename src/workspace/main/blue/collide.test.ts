import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { createCollide, createSafeGit } from './collide'
import type { MachineAgent } from './machine'

const agent = (id: string, folder: string, state = 'idle'): MachineAgent => ({ id, kind: 'claude', title: id, where: id, state, folder })

/** A temporary home with its own git config, and a repository "bolt" whose origin/main is its first commit. */
function sandbox(run: (s: { box: string; repo: string; env: NodeJS.ProcessEnv; git: (cwd: string, ...args: string[]) => void; write: (dir: string, file: string, text?: string) => void }) => Promise<void>): () => Promise<void> {
  return async () => {
    const box = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'hc-')))
    try {
      const config = path.join(box, 'gitconfig')
      writeFileSync(config, '[user]\n\tname = t\n\temail = t@example.invalid\n[core]\n\tautocrlf = false\n')
      const env = { ...process.env, HOME: box, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1' }
      const git = (cwd: string, ...args: string[]): void => { execFileSync('git', args, { cwd, env, stdio: 'pipe' }) }
      const write = (dir: string, file: string, text = 'x\n'): void => {
        mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
        writeFileSync(path.join(dir, file), text)
      }
      const repo = path.join(box, 'bolt')
      mkdirSync(repo)
      git(repo, 'init', '-q', '-b', 'main')
      write(repo, 'a.txt')
      git(repo, 'add', '-A')
      git(repo, 'commit', '-q', '-m', 'first')
      git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
      await run({ box, repo, env, git, write })
    } finally {
      rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  }
}

test('two busy agents collide in one work tree while something is being written there', sandbox(async ({ repo, env, write }) => {
  const look = (): ReturnType<ReturnType<typeof createCollide>> => createCollide({ git: 'git', env })([agent('1', repo, 'working'), agent('2', path.join(repo, 'sub'), 'question'), { ...agent('w', repo, 'running'), kind: 'worker' }])
  mkdirSync(path.join(repo, 'sub'))
  const clean = await look()
  assert.deepEqual(clean.collisions, [])
  assert.deepEqual(clean.places['2'], { repo: 'bolt', branch: 'main', changed: 0 })

  write(repo, 'sub/új fájl.txt')
  const dirty = await look()
  assert.deepEqual(dirty.collisions, [{ agents: ['1', '2'], kind: 'folder', repo: 'bolt', files: ['sub/új fájl.txt'] }])
  assert.equal(dirty.places['1'].changed, 1)
  assert.deepEqual((await createCollide({ git: 'git', env })([agent('1', repo, 'working'), agent('2', repo)])).collisions, [])
  // A change that was left there long ago is nobody's work now.
  utimesSync(path.join(repo, 'sub/új fájl.txt'), new Date(0), new Date(0))
  assert.deepEqual((await look()).collisions, [])
}))

test('two worktrees collide on the same files, committed or not, and not on lock files', sandbox(async ({ box, repo, env, git, write }) => {
  const other = path.join(box, 'other')
  git(repo, 'worktree', 'add', '-q', '-b', 'other', other)
  const look = (): ReturnType<ReturnType<typeof createCollide>> => createCollide({ git: 'git', env })([agent('1', repo, 'working'), agent('2', other)])

  write(repo, 'egy.txt')
  write(other, 'kettő.txt')
  for (const file of ['pnpm-lock.yaml', 'web/package-lock.json', 'yarn.lock', 'dist/out.js', 'web/build/out.js']) { write(repo, file); write(other, file) }
  assert.deepEqual((await look()).collisions, [])

  // Committed on one side, only changed on the other.
  write(repo, 'a.txt', 'mine\n')
  write(repo, 'közös fájl.txt')
  git(repo, 'add', 'a.txt', 'közös fájl.txt')
  git(repo, 'commit', '-q', '-m', 'second')
  write(other, 'a.txt', 'theirs\n')
  write(other, 'közös fájl.txt')
  const found = await look()
  assert.deepEqual(found.collisions, [{ agents: ['1', '2'], kind: 'files', repo: 'bolt', files: ['a.txt', 'közös fájl.txt'] }])
  assert.equal(found.places['2'].repo, 'bolt')
  assert.equal(found.places['2'].branch, 'other')
  assert.deepEqual((await createCollide({ git: 'git', env })([agent('1', repo), agent('2', other)])).collisions, [])
}))

test('outside git only two busy agents collide, never in the home folder; a failing git says nothing', sandbox(async ({ box, repo, env }) => {
  const plain = path.join(box, 'plain')
  mkdirSync(plain)
  const collide = createCollide({ git: 'git', env })
  assert.deepEqual(await collide([agent('1', plain), agent('2', plain, 'working')]), { collisions: [], places: {}, tops: { 1: plain, 2: plain } })
  assert.deepEqual((await collide([agent('1', plain, 'working'), agent('2', plain, 'working')])).collisions, [{ agents: ['1', '2'], kind: 'folder', repo: 'plain', files: [] }])
  assert.deepEqual((await collide([agent('1', box, 'working'), agent('2', box, 'working')])).collisions, [])
  const gone = path.join(box, 'gone')
  assert.deepEqual(await collide([agent('1', gone, 'working'), agent('2', gone, 'working')]), { collisions: [], places: {}, tops: {} })

  const broken = createCollide({ git: path.join(box, 'no-such-git'), env })
  assert.deepEqual(await broken([agent('1', repo, 'working'), agent('2', repo, 'working')]), { collisions: [], places: {}, tops: {} })
}))

test('a filter of the folder\'s own config is not run', sandbox(async ({ box, repo, env, git, write }) => {
  write(repo, '.git/info/attributes', '*.txt filter=evil\n')
  git(repo, 'config', 'filter.evil.clean', 'echo ran > ran.marker; cat')
  git(repo, 'config', 'filter.evil.required', 'true')
  // Same content, another time: git has to read the file again.
  utimesSync(path.join(repo, 'a.txt'), new Date(0), new Date(0))
  const found = await createCollide({ git: 'git', env })([agent('1', repo)])
  assert.equal(found.places['1']?.changed, 0)
  git(repo, 'config', 'lfs.extension.x.clean', 'echo ran')
  const unsafe = await createCollide({ git: 'git', env })([agent('1', path.join(repo, '.git', '..'))])
  assert.deepEqual([unsafe.places, unsafe.tops], [{}, { 1: repo }])
  assert.ok(!existsSync(path.join(repo, 'ran.marker')) && !existsSync(path.join(box, 'ran.marker')))
}))

test('a commit that was swapped with git replace is read as it was', sandbox(async ({ repo, env, git, write }) => {
  const safe = createSafeGit({ git: 'git', env })
  const base = (await safe.run(repo, ['rev-parse', 'HEAD'])).trim()
  write(repo, 'a.txt', 'planted\n')
  git(repo, 'commit', '-q', '-am', 'planted')
  git(repo, 'replace', base, 'HEAD')
  assert.equal(await safe.run(repo, ['show', `${base}:a.txt`]), 'x\n')
}))
