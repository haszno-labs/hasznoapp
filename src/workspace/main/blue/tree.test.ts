import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { createTrees, DirtyTree, oldStart, shortName } from './tree'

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

  writeFileSync(note, 'x\n')
  git(made.path, 'add', 'note')
  git(made.path, 'commit', '-q', '-m', 'work')
  assert.match((await trees.remove(made.path)).line, /neither pushed nor in another branch/)
  assert.ok(existsSync(note))

  git(repo, 'update-ref', 'refs/remotes/origin/x', made.branch)
  mkdirSync(path.join(made.path, 'node_modules'))
  writeFileSync(path.join(made.path, 'node_modules', 'm'), 'x\n')
  writeFileSync(path.join(made.path, '.env'), 'x\n')
  assert.match((await trees.remove(made.path)).line, /ignored files/)
  rmSync(path.join(made.path, '.env'))
  assert.equal((await trees.remove(made.path)).removed, true)
  assert.ok(!existsSync(made.path))
  assert.ok(git(repo, 'branch', '--list', made.branch).includes(made.branch))
  assert.deepEqual(await trees.list(), [])
}))

test('what git ignores and nobody can make again keeps the tree, by name; it goes only with a yes to exactly that', sandbox(async ({ repo, git, trees }) => {
  writeFileSync(path.join(repo, '.gitignore'), 'node_modules/\nout/\ndist/\nbuild/\ncoverage/\ntarget/\n.env\n*.log\n')
  git(repo, 'commit', '-q', '-a', '-m', 'ignore')
  const made = await trees.create(repo, 'film')
  const put = (...file: string[]): void => {
    mkdirSync(path.dirname(path.join(made.path, ...file)), { recursive: true })
    writeFileSync(path.join(made.path, ...file), 'x\n')
  }
  put('node_modules', 'm')
  for (const folder of ['out', 'dist', 'build', 'coverage', 'target']) {
    put(folder, 'film.mp4')
    const kept = await trees.remove(made.path)
    assert.deepEqual([kept.removed, kept.line], [false, `The work tree stays: it holds ignored files that exist only there: ${folder}/.`])
    assert.equal((await trees.removeUntouched(made.path)).removed, false)
    rmSync(path.join(made.path, folder), { recursive: true })
  }
  put('out', 'film.mp4')
  put('web', 'dist', 'x')
  const { text, lost } = await trees.remove(made.path)
  assert.equal(text, 'A munkafa megmarad: ezek csak itt vannak meg, mert a git nem követi őket: out/, web/dist/.')
  // Something changed deep inside: that is a new question too.
  put('out', 'mely', 'jegyzet')
  const deep = await trees.remove(made.path, lost)
  put('out', 'mely', 'masik')
  const deeper = await trees.remove(made.path, deep.lost)
  assert.deepEqual([deep.removed, deeper.removed, new Set([lost, deep.lost, deeper.lost]).size], [false, false, 3])
  // Something else has come since: that is a new question.
  put('.env')
  const now = await trees.remove(made.path, lost)
  assert.deepEqual([now.removed, now.text.includes('.env, out/, web/dist/'), now.lost !== lost], [false, true, true])
  for (let n = 0; n < 8; n++) put(`${n}.log`)
  put('utolso.log')
  const many = await trees.remove(made.path, now.lost)
  assert.match(many.text, /: \.env, 0\.log, .*4\.log és még 6\.$/)
  // The yes covers nothing the owner was not shown, and what a build made comes last.
  assert.deepEqual(many.names, ['.env', ...Array.from({ length: 8 }, (_, n) => `${n}.log`), 'utolso.log', 'out/ (3 fájl)', 'web/dist/ (1 fájl)'])
  for (let n = 0; n < 200; n++) put(`sok-${n}.log`)
  const tooMany = await trees.remove(made.path, many.lost)
  assert.deepEqual([tooMany.removed, tooMany.lost, tooMany.names], [false, undefined, undefined])
  assert.match(tooMany.text, /212 olyan fájl és mappa van csak itt/)
  for (let n = 0; n < 200; n++) rmSync(path.join(made.path, `sok-${n}.log`))
  // Nothing but these files may be lost with that yes.
  writeFileSync(path.join(made.path, 'note'), 'x\n')
  const more = await trees.remove(made.path, many.lost)
  assert.deepEqual([more.removed, more.lost], [false, undefined])
  rmSync(path.join(made.path, 'note'))
  assert.equal((await trees.remove(made.path, many.lost)).removed, true)
  assert.ok(!existsSync(made.path))
}))

test('a tree stays with another work tree or repository in it, and no yes covers that', sandbox(async ({ repo, git, trees }) => {
  mkdirSync(path.join(repo, 'web'))
  writeFileSync(path.join(repo, 'web', 'b.txt'), 'x\n')
  writeFileSync(path.join(repo, '.gitignore'), 'node_modules/\n.worktrees/\ntmp/\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'more')
  const made = await trees.create(repo, 'film')
  const at = (...p: string[]): string => path.join(made.path, ...p)
  mkdirSync(at('tmp'))
  writeFileSync(at('tmp', 'jegyzet'), 'x\n')
  const { lost } = await trees.remove(made.path)
  assert.equal(typeof lost, 'string')
  /** Refused with the reason, with a yes from before and without one, and nothing is offered. */
  const stays = async (where: string): Promise<void> => {
    for (const yes of [undefined, lost]) {
      const r = await trees.remove(made.path, yes)
      assert.deepEqual([r.removed, r.lost, r.names, r.text.includes(`egy másik git-munkafa vagy repó van benne: ${where}.`)], [false, undefined, undefined, true], r.text)
    }
  }
  // Agents make their own like this. Its commits are in no branch, and its files in no commit.
  git(made.path, 'worktree', 'add', '-q', '--detach', '.worktrees/javitas')
  writeFileSync(at('.worktrees', 'javitas', 'a.txt'), 'only here\n')
  await stays(path.join('.worktrees', 'javitas'))
  git(made.path, 'worktree', 'remove', '--force', '.worktrees/javitas')
  rmSync(at('.worktrees'), { recursive: true, force: true })
  // Also in a folder that can be made again.
  git(made.path, 'worktree', 'add', '-q', '--detach', 'node_modules/x')
  await stays(path.join('node_modules', 'x'))
  git(made.path, 'worktree', 'remove', '--force', 'node_modules/x')
  git(made.path, 'clone', '-q', repo, at('tmp', 'a', 'masik'))
  await stays('tmp/a/masik')
  rmSync(at('tmp', 'a'), { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  // git status says nothing about this one.
  git(at('web'), 'init', '-q')
  assert.equal(git(made.path, 'status', '--porcelain', '--untracked-files=all'), '')
  await stays('web')
  rmSync(at('web', '.git'), { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  const again = await trees.remove(made.path)
  assert.deepEqual(again.names, ['tmp/ (1 fájl)'])
  assert.equal((await trees.remove(made.path, again.lost)).removed, true)
}))

test('one that comes while the tree is looked through is seen before it goes', { skip: process.platform === 'win32' ? 'the stand-in is a shell script' : false }, sandbox(async ({ box, repo, env, file, trees }) => {
  const made = await trees.create(repo, 'film')
  const slow = path.join(box, 'slow-git'), lists = path.join(box, 'lists')
  writeFileSync(slow, `#!/bin/sh
case "$*" in *'worktree list'*)
  echo x >> '${lists}'
  [ "$(grep -c x '${lists}')" = 2 ] && git worktree add -q --detach node_modules/x ;;
esac
exec git "$@"
`, { mode: 0o755 })
  const r = await createTrees({ git: slow, env, file }).remove(made.path)
  assert.match(r.line, /another git work tree or repository lies in it: node_modules\/x/)
  assert.ok(existsSync(path.join(made.path, 'node_modules', 'x', 'a.txt')))
}))

test('a tree with more in it than can be looked through stays', sandbox(async ({ repo, env, file, trees }) => {
  const made = await trees.create(repo, 'film')
  writeFileSync(path.join(made.path, '.env'), 'x\n')
  const r = await createTrees({ git: 'git', env, file, most: 0 }).remove(made.path)
  assert.deepEqual([r.removed, r.lost], [false, undefined])
  assert.match(r.text, /túl sok fájl van abban, amit a git nem követ/)
  assert.equal(typeof (await trees.remove(made.path)).lost, 'string')
}))

test('a tree of a sparse checkout can be removed, but not with a hidden file in it that is there', sandbox(async ({ repo, git, trees }) => {
  for (const folder of ['api', 'web']) {
    mkdirSync(path.join(repo, folder))
    writeFileSync(path.join(repo, folder, 'b.txt'), 'x\n')
  }
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'more')
  git(repo, 'sparse-checkout', 'set', 'api')
  const made = await trees.create(repo, 'step')
  assert.ok(!existsSync(path.join(made.path, 'web')))
  git(made.path, 'update-index', '--skip-worktree', 'a.txt')
  writeFileSync(path.join(made.path, 'a.txt'), 'only here\n')
  // git itself drops the mark of such a file when it is there, or it still counts as hidden: it stays either way.
  assert.equal((await trees.remove(made.path)).removed, false)
  git(made.path, 'update-index', '--no-skip-worktree', 'a.txt')
  git(made.path, 'checkout', '-q', '-f', 'HEAD', '--', 'a.txt')
  assert.equal((await trees.remove(made.path)).removed, true)
}))

test('trees whose folder is gone give way, one that is there is never forgotten', sandbox(async ({ box, repo, file, trees }) => {
  const first = await trees.create(repo, 'first')
  const like = (n: number, at: string): unknown => ({ ...first, path: at, branch: `blue/x-${n}` })
  writeFileSync(file, JSON.stringify([first, ...Array.from({ length: 199 }, (_, n) => like(n, path.join(box, `gone-${n}`)))]))
  const second = await trees.create(repo, 'second')
  assert.deepEqual((await trees.list()).map((t) => t.path), [first.path, second.path])
  const there = Array.from({ length: 220 }, (_, n) => { const at = path.join(box, `there-${n}`); mkdirSync(at); return like(n, at) })
  writeFileSync(file, JSON.stringify([first, ...there]))
  const third = await trees.create(repo, 'third')
  const all = (await trees.list()).map((t) => t.path)
  assert.deepEqual([all.length, all[0], all.at(-1)], [222, first.path, third.path])
  assert.equal((await trees.remove(first.path)).removed, true)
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

/** origin is one commit ahead of the folder, which has not heard of it. */
function behind({ box, repo, git }: Box, branch = 'main'): { origin: string; newest: string } {
  const origin = path.join(box, 'origin'), other = path.join(box, 'other')
  git(box, 'clone', '-q', '--bare', repo, origin)
  if (branch !== 'main') { git(origin, 'branch', branch, 'main'); git(origin, 'symbolic-ref', 'HEAD', `refs/heads/${branch}`) }
  git(repo, 'remote', 'add', 'origin', origin)
  git(repo, 'fetch', '-q', 'origin')
  if (branch !== 'main') git(repo, 'remote', 'set-head', 'origin', branch)
  git(box, 'clone', '-q', origin, other)
  writeFileSync(path.join(other, 'new.txt'), 'x\n')
  git(other, 'add', '-A')
  git(other, 'commit', '-q', '-m', 'newer')
  git(other, 'push', '-q', 'origin', `HEAD:${branch}`)
  return { origin, newest: git(other, 'rev-parse', 'HEAD').trim() }
}

for (const branch of ['main', 'fejlesztes']) test(`a tree begins at the newest ${branch} of the remote, also from a folder that is behind and has changes`, sandbox(async (s) => {
  const { repo, git, trees } = s
  const { newest } = behind(s, branch)
  writeFileSync(path.join(repo, 'a.txt'), 'mine\n')
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'only here')
  const head = git(repo, 'rev-parse', 'HEAD')
  const made = await trees.create(repo, 'friss')
  assert.deepEqual([made.base, made.old, git(made.path, 'rev-parse', 'HEAD').trim(), existsSync(path.join(made.path, 'new.txt'))], [newest, undefined, newest, true])
  // The folder itself is as it was.
  assert.deepEqual([git(repo, 'rev-parse', 'HEAD'), readFileSync(path.join(repo, 'a.txt'), 'utf8')], [head, 'mine\n'])
  // A step that builds on another still begins with that one's commits.
  git(made.path, 'commit', '-q', '--allow-empty', '-m', 'step')
  const next = await trees.create(repo, 'ra', made)
  assert.deepEqual([next.base, next.old], [git(made.path, 'rev-parse', 'HEAD').trim(), undefined])
}))

test('without a network a tree begins at the last downloaded main, and says so', sandbox(async (s) => {
  const { repo, git, trees } = s
  const { origin } = behind(s)
  git(repo, 'fetch', '-q', 'origin')
  const last = git(repo, 'rev-parse', 'origin/main').trim()
  rmSync(origin, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  const made = await trees.create(repo, 'offline')
  assert.equal(made.base, last)
  assert.notEqual(made.base, git(repo, 'rev-parse', 'HEAD').trim())
  assert.match(made.old!.day, /^\d{4}-\d\d-\d\d$/)
  assert.match(oldStart(made), /nem sikerült letölteni, ezért a legutóbb letöltött main az alapja/)
  assert.equal((await trees.list())[0]!.old!.main, 'main')
}))

test('nothing is downloaded where the folder\'s own config names a program for it', sandbox(async (s) => {
  const { box, repo, git, trees } = s
  behind(s)
  const last = git(repo, 'rev-parse', 'origin/main').trim()
  git(repo, 'config', 'remote.origin.uploadpack', `echo ran > "${path.join(box, 'pack.marker')}"; git-upload-pack`)
  const made = await trees.create(repo, 'gyanus')
  assert.deepEqual([made.base, made.old?.main, existsSync(path.join(box, 'pack.marker'))], [last, 'main', false])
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
