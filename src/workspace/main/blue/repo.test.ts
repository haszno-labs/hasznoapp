import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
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

test('the work trees of a repository, the one made last first, and what is in no commit there', sandbox(async ({ repo, env, git }) => {
  const r = createRepo({ git: 'git', env, gh: null }), at = (name: string): string => path.join(repo, '.worktrees', name)
  for (const [i, name] of ['a', 'c', 'b', 'gone'].entries()) {
    git('worktree', 'add', '-q', ...(name === 'b' ? ['--detach'] : ['-b', `agent/${name}`]), at(name))
    utimesSync(path.join(at(name), '.git'), 2e9 + i, 2e9 + i)
  }
  git('worktree', 'lock', '--reason', 'branch refs/heads/hamis', at('c'))
  rmSync(at('gone'), { recursive: true })
  writeFileSync(path.join(at('a'), 'uj.txt'), 'x')
  const list = await r.trees(repo)
  assert.deepEqual(list.filter((t) => t.path !== repo && !t.prunable), [{ path: at('b'), branch: null, locked: false, prunable: false }, { path: at('c'), branch: 'agent/c', locked: true, prunable: false }, { path: at('a'), branch: 'agent/a', locked: false, prunable: false }])
  assert.deepEqual(list.filter((t) => t.prunable).map((t) => t.branch), ['agent/gone'])
  // From a linked one it is the same list.
  assert.equal((await r.trees(at('a'))).length, list.length)
  assert.deepEqual(await r.uncommitted([at('a'), at('c'), at('gone')], 10_000), [1, 0, null])
  await assert.rejects(r.trees(path.dirname(repo)), RepoError)
}))

test('of very many work trees none is lost, and the newest is first, whatever its name', sandbox(async ({ repo, env, git }) => {
  // git has them in its own folder; making 320 real ones would only take long.
  const fa = path.join(repo, '.worktrees', 'zz')
  git('worktree', 'add', '-q', '-b', 'agent/zz', fa)
  for (let i = 0; i < 320; i++) {
    const dir = path.join(repo, '.git', 'worktrees', `a${i}`)
    mkdirSync(dir)
    writeFileSync(path.join(dir, 'gitdir'), `${path.join(repo, '.worktrees', `a${i}`, '.git')}\n`)
    writeFileSync(path.join(dir, 'commondir'), '../..\n')
    writeFileSync(path.join(dir, 'HEAD'), 'ref: refs/heads/main\n')
  }
  utimesSync(path.join(fa, '.git'), 2e9, 2e9)
  const list = await createRepo({ git: 'git', env, gh: null }).trees(repo)
  assert.deepEqual([list.length, list[0]!.path], [322, fa])
}))

test('checks GitHub never started are no failure, wherever a pull request is looked at', sandbox(async ({ repo, env, git }) => {
  git('remote', 'add', 'origin', 'https://github.com/haszno-labs/fizetes.git')
  const job = (id: number, over: object = {}): object => ({ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl: `https://github.com/haszno-labs/fizetes/actions/runs/1/job/${id}`, ...over })
  const p = raw({ statusCheckRollup: [job(1), job(2), { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SKIPPED' }], additions: 1, deletions: 0 })
  let asked = 0, noted = 0
  const r = createRepo({ git: 'git', env, gh: null, runGh: async (args) => {
    if (args[1]!.endsWith('/annotations')) { noted++; return JSON.stringify([{ annotation_level: 'failure', message: 'The job was not started because recent account payments have failed.' }]) }
    if (args[0] === 'api') { asked++; return JSON.stringify({ jobs: [1, 2].map((id) => ({ id, status: 'completed', conclusion: 'failure', steps: [], runner_id: 0, runner_name: '' })) }) }
    return JSON.stringify(args[1] === 'list' ? [p] : p)
  } })
  const seen = [(await r.pulls(repo, 'open')).pulls[0]!, (await r.open('haszno-labs/fizetes', 5))[0]!, (await r.pull(repo, 7)).pull]
  assert.deepEqual(seen.map((x) => [x.checks, x.failed, x.unstarted, blocker(x)]), Array(3).fill(['no-checks', 0, 2, null]))
  assert.deepEqual((await r.own([repo])).map((x) => x.checks), ['no-checks'])
  // Green beside one that never began is no green for the phone, which has no word for it.
  p.statusCheckRollup = [job(1), { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SUCCESS' }]
  assert.deepEqual([(await r.own([repo])).map((x) => x.checks), (await r.open('haszno-labs/fizetes', 5))[0]!.checks], [['no-checks'], 'passed'])
  assert.match(blocker({ ...seen[2]!, checks: 'unsure', unsure: 2 })!, /^GitHub calls 2 of its checks failed, .* Look again in a minute\.$/)
  // Only the one that may be merged is asked about by the note, and that once.
  await r.pull(repo, 7)
  assert.deepEqual([asked, noted], [1, 2])
  // The other guards of a merge stay, and the yes covers what was said of the checks.
  assert.equal(typeof blocker({ ...seen[2]!, review: 'CHANGES_REQUESTED' }), 'string')
  assert.equal(sameAsShown(seen[2]!, { ...seen[2]!, unstarted: undefined }), false)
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
