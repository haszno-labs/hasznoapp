import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { blocker, createRepo, RepoError, sameAsShown, type Pull } from './repo'

interface Box { repo: string; env: NodeJS.ProcessEnv; git: (...args: string[]) => string; write: (file: string, text?: string) => void }

function sandbox(run: (s: Box) => Promise<void>): () => Promise<void> {
  return async () => {
    const box = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'hr-')))
    try {
      const config = path.join(box, 'gitconfig')
      writeFileSync(config, '[user]\n\tname = t\n\temail = t@example.invalid\n[core]\n\tautocrlf = false\n')
      const env = { ...process.env, HOME: box, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1' }
      const repo = path.join(box, 'bolt')
      mkdirSync(repo)
      const git = (...args: string[]): string => execFileSync('git', args, { cwd: repo, env, stdio: 'pipe' }).toString()
      const write = (file: string, text = 'x\n'): void => writeFileSync(path.join(repo, file), text)
      git('init', '-q', '-b', 'main')
      write('a.txt')
      git('add', '-A')
      git('commit', '-q', '-m', 'first')
      await run({ repo, env, git, write })
    } finally {
      rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  }
}

const HEAD = 'a'.repeat(40)
const raw = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  number: 7, title: 'Kosár gomb', headRefName: 'kosar', baseRefName: 'main', state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', reviewDecision: 'APPROVED',
  statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'SUCCESS' }], updatedAt: '2026-12-25T10:00:00Z', headRefOid: HEAD,
  author: { login: 'viktor' }, headRepository: { name: 'bolt' }, headRepositoryOwner: { login: 'haszno-labs' }, ...over
})
const pull = (over: Partial<Pull> = {}): Pull => ({ number: 7, title: 't', branch: 'b', base: 'main', state: 'OPEN', draft: false, mergeable: 'MERGEABLE', checks: 'passed', failed: 0, review: '', author: 'a', from: 'haszno-labs/bolt', updated: '', head: HEAD, ...over })

test('a work tree is described from git alone: branch, sides, open files and the last commits', sandbox(async ({ repo, env, git, write }) => {
  git('remote', 'add', 'origin', 'https://github.com/haszno-labs/bolt.git')
  write('b.txt')
  git('add', '-A')
  git('commit', '-q', '-m', 'second\u202e line')
  write('c.txt')
  const look = await createRepo({ git: 'git', env, gh: null }).look(repo)
  assert.equal(look.repo, 'haszno-labs/bolt')
  assert.equal(look.branch, 'main')
  assert.deepEqual([look.ahead, look.behind, look.uncommitted, look.unfinished], [null, null, 1, null])
  // The newest first; a character that turns the text round is not passed on.
  assert.deepEqual(look.commits.map((c) => c.subject), ['second line', 'first'])
  assert.match(look.commits[0]!.id, /^[0-9a-f]{7,}$/)
}))

test('one of many folders: the last commit, the default branch, and the same shared folder for all its work trees', sandbox(async ({ repo, env, git, write }) => {
  const r = createRepo({ git: 'git', env, gh: null })
  assert.deepEqual([(await r.stand(repo)).main, (await r.stand(repo)).ahead], [null, null])
  const far = path.join(path.dirname(repo), 'tavoli.git'), linked = path.join(path.dirname(repo), 'fa')
  git('clone', '-q', '--bare', '.', far)
  git('remote', 'add', 'origin', far)
  git('fetch', '-q', 'origin')
  git('branch', '-q', '-u', 'origin/main')
  git('remote', 'set-head', 'origin', 'main')
  write('b.txt')
  git('add', '-A')
  git('commit', '-q', '-m', 'second')
  git('worktree', 'add', '-q', '-b', 'mas', linked)
  const at = await r.stand(repo)
  assert.deepEqual([at.branch, at.main, at.ahead, at.behind, at.commits.map((c) => c.subject), at.common], ['main', 'main', 1, 0, ['second'], path.join(repo, '.git')])
  const other = await r.stand(linked)
  assert.deepEqual([other.branch, other.ahead, other.common], ['mas', null, at.common])
  await assert.rejects(r.stand(path.dirname(repo)), RepoError)
  // GitHub is asked by the repository's name, and nothing else gets into its arguments.
  const asked: string[][] = []
  const g = createRepo({ git: 'git', env, gh: null, runGh: async (args) => { asked.push(args); return JSON.stringify([raw(), raw({ number: 8 })]) } })
  assert.deepEqual((await g.open('haszno-labs/bolt', 1)).map((p) => p.number), [7])
  await assert.rejects(g.open('haszno-labs/bolt --web', 1), RepoError)
  assert.deepEqual(asked.map((a) => a.slice(0, 5)), [['pr', 'list', '--repo=haszno-labs/bolt', '--state=open', '--limit=1']])
  await assert.rejects(r.open('haszno-labs/bolt', 1), RepoError)
}))

test('a folder that is no work tree is said so, not thrown as a fault', sandbox(async ({ repo, env }) => {
  await assert.rejects(createRepo({ git: 'git', env, gh: null }).look(path.dirname(repo)), RepoError)
}))

test('pull requests are asked of the origin\'s repository, and their words are cleaned', sandbox(async ({ repo, env, git }) => {
  git('remote', 'add', 'origin', 'git@github.com:haszno-labs/bolt.git')
  const asked: string[][] = []
  const r = createRepo({ git: 'git', env, gh: null, runGh: async (args) => { asked.push(args); return JSON.stringify(args[1] === 'list' ? [raw({ title: 'Kosár\ngomb' }), raw({ number: 8, statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'FAILURE' }] })] : raw()) } })
  const { repo: name, pulls } = await r.pulls(repo, 'open')
  assert.equal(name, 'haszno-labs/bolt')
  assert.deepEqual(pulls.map((p) => [p.number, p.title, p.checks, p.failed]), [[7, 'Kosár gomb', 'passed', 0], [8, 'Kosár gomb', 'failed', 1]])
  assert.deepEqual(asked[0]!.slice(0, 4), ['pr', 'list', '--repo=haszno-labs/bolt', '--state=open'])
  assert.equal((await r.pull(repo, 7)).pull.head, HEAD)
  // An answer about another number is not taken for the one asked.
  await assert.rejects(r.pull(repo, 9), RepoError)
  assert.deepEqual(asked[1]!.slice(-2), ['--', '7'])
  assert.deepEqual([pulls[0]!.author, pulls[0]!.from], ['viktor', 'haszno-labs/bolt'])
}))

test('without gh, or with an origin elsewhere, GitHub is not asked', sandbox(async ({ repo, env, git }) => {
  git('remote', 'add', 'origin', 'https://example.invalid/x/y.git')
  let asked = 0
  await assert.rejects(createRepo({ git: 'git', env, gh: null, runGh: async () => { asked++; return '[]' } }).pulls(repo, 'open'), RepoError)
  assert.equal(asked, 0)
  git('remote', 'set-url', 'origin', 'https://github.com/haszno-labs/bolt')
  await assert.rejects(createRepo({ git: 'git', env, gh: null }).pulls(repo, 'open'), RepoError)
}))

test('only an open, ready, conflict-free pull request with settled checks may be merged', () => {
  assert.equal(blocker(pull()), null)
  assert.equal(blocker(pull({ checks: 'no-checks' })), null)
  for (const over of [{ state: 'MERGED' }, { draft: true }, { mergeable: 'CONFLICTING' }, { mergeable: 'UNKNOWN' }, { checks: 'failed' as const, failed: 2 }, { checks: 'pending' as const }, { head: '' }, { review: 'CHANGES_REQUESTED' }]) {
    assert.equal(typeof blocker(pull(over)), 'string', JSON.stringify(over))
  }
})

test('a yes covers a pull request only while nothing the owner was shown has changed', () => {
  assert.equal(sameAsShown(pull(), pull({ updated: 'later' })), true)
  for (const over of [{ base: 'release' }, { branch: 'other' }, { title: 'x' }, { head: 'b'.repeat(40) }, { number: 8 }, { author: 'b' }, { from: 'someone/bolt' }, { checks: 'no-checks' as const }, { review: 'REVIEW_REQUIRED' }]) {
    assert.equal(sameAsShown(pull(), pull(over)), false, JSON.stringify(over))
  }
})

test('a merge names the repository, the method and the very commit that was looked at', async () => {
  const asked: string[][] = []
  const r = createRepo({ git: 'git', env: process.env, gh: null, runGh: async (args) => { asked.push(args); return '' } })
  await r.merge('haszno-labs/bolt', 7, HEAD, 'squash')
  await r.merge('haszno-labs/bolt', 7, HEAD, 'merge')
  assert.deepEqual(asked, [
    ['pr', 'merge', '--repo=haszno-labs/bolt', '--squash', `--match-head-commit=${HEAD}`, '--', '7'],
    ['pr', 'merge', '--repo=haszno-labs/bolt', '--merge', `--match-head-commit=${HEAD}`, '--', '7']
  ])
  // Nothing that is not a plain repository name, number and commit reaches gh.
  await assert.rejects(r.merge('haszno-labs/bolt --admin', 7, HEAD, 'squash'), RepoError)
  await assert.rejects(r.merge('haszno-labs/bolt', 7, 'main', 'squash'), RepoError)
  await assert.rejects(r.merge('haszno-labs/bolt', 0, HEAD, 'squash'), RepoError)
  assert.equal(asked.length, 2)
})

test('the owner\'s open pull requests: one question for each repository, and one that fails hides no other', sandbox(async ({ repo, env, git }) => {
  git('remote', 'add', 'origin', 'https://github.com/haszno-labs/bolt.git')
  const asked: string[][] = []
  const mine = (over = {}): object => ({ number: 78, title: 'Kép\nminden ellenőrzésről', additions: 68, deletions: 15, isDraft: true, statusCheckRollup: [], updatedAt: '2026-12-25T10:00:00Z', ...over })
  let answer = async (): Promise<string> => JSON.stringify([mine(), mine({ number: 79, updatedAt: '2026-12-25T11:00:00Z' }), mine({ number: 80, additions: 'sok' })])
  const r = createRepo({ git: 'git', env, gh: null, runGh: async (args) => { asked.push(args); return answer() } })
  const list = await r.own([repo, repo, path.dirname(repo), '/nincs/ilyen'])
  assert.deepEqual(list.map((p) => p.number), [79, 78])
  assert.deepEqual(list[1], { repo: 'haszno-labs/bolt', number: 78, title: 'Kép minden ellenőrzésről', added: 68, removed: 15, draft: true, checks: 'no-checks' })
  assert.equal(asked.length, 1)
  assert.ok(asked[0]!.includes('--author=@me'))
  answer = async () => { throw new Error('offline') }
  await assert.rejects(r.own([repo]), RepoError)
  assert.deepEqual(await createRepo({ git: 'git', env, gh: null }).own([repo]), [])
}))
