import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { checksOn, createCheck, githubRepo } from './check'

interface Box { box: string; repo: string; env: NodeJS.ProcessEnv; git: (...args: string[]) => string; write: (file: string, text?: string) => void }

function sandbox(run: (s: Box) => Promise<void>): () => Promise<void> {
  return async () => {
    const box = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'hk-')))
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
      await run({ box, repo, env, git, write })
    } finally {
      rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  }
}

test('nothing changed is a problem, and what was dirty before the step is not its work', sandbox(async ({ repo, env, write }) => {
  const checker = createCheck({ git: 'git', env, gh: null })
  write('old.txt', 'left there\n')
  const mark = await checker.mark(repo)
  const idle = await checker.check(mark)
  assert.deepEqual([idle.check.ok, idle.check.files], [false, 0])
  assert.match(idle.check.text, /nem változott semmi.*tesztjeit az app nem futtatta/)
  write('old.txt', 'touched\n')
  write('new.txt')
  const worked = await checker.check(mark)
  assert.deepEqual([worked.check.ok, worked.check.files], [true, 2])
  assert.match(worked.line, /uncommitted=2/)
  assert.doesNotMatch(worked.line, /new\.txt/)
}))

test('with more uncommitted files than can be written down, nothing is taken as the step\'s work', sandbox(async ({ repo, env, write }) => {
  const checker = createCheck({ git: 'git', env, gh: null })
  for (let i = 0; i <= 1000; i++) write(`left-${i}.txt`)
  const mark = await checker.mark(repo)
  assert.equal(mark, null)
  assert.equal((await checker.check(mark)).check.ok, null)
}))

test('commits, conflict markers and an unfinished merge are found', sandbox(async ({ repo, env, git, write }) => {
  const checker = createCheck({ git: 'git', env, gh: null })
  const mark = await checker.mark(repo)
  write('a.txt', 'two\n')
  git('commit', '-q', '-am', 'second')
  const done = await checker.check(mark)
  assert.deepEqual([done.check.ok, done.check.files], [true, 1])
  assert.match(done.line, /new_commits=1 uncommitted=0 conflict_marker_files=0/)

  git('checkout', '-q', '-b', 'side', 'HEAD~1')
  write('a.txt', 'three\n')
  git('commit', '-q', '-am', 'side')
  assert.throws(() => git('merge', '-q', 'main'))
  const broken = await checker.check(mark)
  assert.equal(broken.check.ok, false)
  assert.match(broken.line, /conflict_marker_files=1 unmerged=1 unfinished=merge/)
}))

test('the pull request\'s checks are asked for the origin on github.com and only count for this commit', sandbox(async ({ repo, env, git, write }) => {
  git('config', 'remote.origin.url', 'git@github.com:acme/bolt.git')
  let answer: () => string = () => ''
  const asked: string[][] = []
  const checker = createCheck({ git: 'git', env, gh: null, runGh: async (args) => { asked.push(args); return answer() } })
  const mark = await checker.mark(repo)
  write('b.txt')
  git('add', '-A')
  git('commit', '-q', '-m', 'second')
  const head = git('rev-parse', 'HEAD').trim()
  const pr = (rollup: unknown[], oid = head): void => { answer = () => JSON.stringify({ state: 'OPEN', headRefOid: oid, statusCheckRollup: rollup }) }

  pr([{ status: 'COMPLETED', conclusion: 'SUCCESS' }, { state: 'SUCCESS' }])
  assert.equal((await checker.check(mark)).check.ok, true)
  assert.deepEqual(asked[0], ['pr', 'view', '--repo=acme/bolt', '--json', 'headRefOid,state,statusCheckRollup', '--', 'main'])
  pr([{ status: 'COMPLETED', conclusion: 'FAILURE' }, { state: 'SUCCESS' }])
  assert.equal((await checker.check(mark)).check.ok, false)
  pr([{ status: 'IN_PROGRESS', conclusion: '' }])
  assert.equal((await checker.check(mark)).check.ok, null)
  // One GitHub never started is no result: nothing speaks against the work, and it is said.
  answer = () => asked.at(-1)![0] === 'api' ? JSON.stringify([NEVER]) : JSON.stringify({ state: 'OPEN', headRefOid: head, statusCheckRollup: [job('acme/bolt', 1)] })
  const never = await checker.check(mark)
  assert.equal(never.check.ok, true)
  assert.match(never.check.text, /1 GitHub-ellenőrzést a GitHub el sem indított/)
  assert.match(never.line, /pr_checks=no-checks pr_checks_github_never_started=1\./)
  pr([{ status: 'COMPLETED', conclusion: 'FAILURE' }], '0'.repeat(40))
  assert.match((await checker.check(mark)).line, /pr_checks=stale/)
  answer = () => { throw Object.assign(new Error('gh'), { stderr: 'no pull requests found for branch "main"' }) }
  assert.match((await checker.check(mark)).line, /pr_checks=no-pr/)

  git('config', 'remote.origin.url', 'https://example.invalid/acme/bolt.git')
  const before = asked.length
  await checker.check(mark)
  assert.equal(asked.length, before)
}))

const NEVER = { path: '.github', annotation_level: 'failure', message: 'The job was not started because recent account payments have failed or your spending limit needs to be increased.' }
const job = (repo: string, id: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl: `https://github.com/${repo}/actions/runs/9/job/${id}`, ...over })
test('a job GitHub never started is left out, by its one note alone; everything else that failed stays failed', async () => {
  const ran = { annotation_level: 'failure', message: 'Process completed with exit code 1.' }, repo = 'pelda/a'
  const notes: Record<string, unknown> = { 1: [NEVER], 2: [NEVER], 3: [ran], 4: [NEVER, ran], 5: [], 6: { message: 'Not Found' }, 7: [{ ...NEVER, annotation_level: 'notice' }], 8: [{ ...NEVER, message: `Error: ${NEVER.message}` }] }
  const asked: string[] = []
  const gh = async (args: string[]): Promise<string> => { asked.push(args.join(' ')); return JSON.stringify(notes[/check-runs\/(\d+)/.exec(args[1]!)![1]!]) }
  const of = async (...rollup: unknown[]): Promise<unknown[]> => { const c = (await checksOn(gh, repo, [rollup]))[0]!; return [c.state, c.failed, c.unstarted] }
  assert.deepEqual(await of(job(repo, 1), job(repo, 2)), ['no-checks', 0, 2])
  assert.deepEqual(asked, ['api repos/pelda/a/check-runs/1/annotations', 'api repos/pelda/a/check-runs/2/annotations'])
  // What waited for it was skipped, and that is no green light; what did run counts.
  assert.deepEqual(await of(job(repo, 1), { status: 'COMPLETED', conclusion: 'SKIPPED' }), ['no-checks', 0, 1])
  assert.deepEqual(await of(job(repo, 1), { status: 'COMPLETED', conclusion: 'SUCCESS' }), ['passed', 0, 1])
  assert.deepEqual(await of(job(repo, 1), { state: 'PENDING' }), ['pending', 0, 1])
  assert.deepEqual(await of(job(repo, 1), job(repo, 3)), ['failed', 1, 1])
  assert.equal(asked.length, 3)
  for (const id of [4, 5, 6, 7, 8]) assert.deepEqual(await of(job(repo, id)), ['failed', 1, undefined], String(id))
  // The answer about a finished run is kept, one that could not be read is asked for again.
  const before = asked.length
  await of(job(repo, 3)); await of(job(repo, 4)); await of(job(repo, 6))
  assert.equal(asked.length, before + 1)
  // Not a job of Actions in this very repository, or not a plain failure: never asked about.
  const others = [job('masvalaki/a', 1), job(repo, 1, { detailsUrl: 'https://ci.invalid/pelda/a/actions/runs/9/job/1' }), job(repo, 1, { __typename: 'StatusContext' }), job(repo, 1, { conclusion: 'TIMED_OUT' }), job(repo, 1, { detailsUrl: null })]
  for (const x of others) assert.deepEqual(await of(x), ['failed', 1, undefined])
  assert.equal(asked.length, before + 1)
  assert.deepEqual((await checksOn(null, repo, [[job(repo, 1)], 'x']))[0], { state: 'failed', failed: 1 })
})

test('many failed checks: a few questions at a time and not more than a limit, and GitHub that hangs holds up nobody for long', async (t) => {
  let running = 0, most = 0, asked = 0
  const gh = async (): Promise<string> => { asked++; most = Math.max(most, ++running); await new Promise((done) => setImmediate(done)); running--; return JSON.stringify([NEVER]) }
  const pull = (n: number): unknown[] => Array.from({ length: 25 }, (_, i) => job('pelda/sok', n * 100 + i))
  const all = await checksOn(gh, 'pelda/sok', Array.from({ length: 8 }, (_, n) => pull(n)))
  assert.deepEqual([asked, most, all[0], all[7]], [100, 6, { state: 'failed', failed: 5, unstarted: 20 }, { state: 'failed', failed: 25 }])
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const answer = checksOn(() => new Promise(() => undefined), 'pelda/lassu', [[job('pelda/lassu', 1)]])
  await new Promise((done) => setImmediate(done))
  t.mock.timers.tick(8000)
  assert.deepEqual(await answer, [{ state: 'failed', failed: 1 }])
})

test('only github.com addresses name a repository', () => {
  assert.equal(githubRepo('https://github.com/acme/bolt.git\n'), 'acme/bolt')
  assert.equal(githubRepo('https://token@github.com/acme/bolt'), 'acme/bolt')
  assert.equal(githubRepo('ssh://git@github.com/acme/bolt.git'), 'acme/bolt')
  for (const url of ['https://github.com.evil.invalid/a/b', 'https://evil.invalid/github.com/a/b', 'git@gitlab.com:a/b.git', 'https://github.com/--help/b', '/srv/repo']) assert.equal(githubRepo(url), null, url)
})

test('the folder\'s own filters and hooks are not run, and what cannot be switched off is not looked at', sandbox(async ({ box, repo, env, git, write }) => {
  mkdirSync(path.join(repo, '.git', 'info'), { recursive: true })
  write('.git/info/attributes', '*.txt filter=evil\n')
  git('config', 'filter.evil.clean', 'echo ran > ran.marker; cat')
  utimesSync(path.join(repo, 'a.txt'), new Date(0), new Date(0))
  const checker = createCheck({ git: 'git', env, gh: null })
  const mark = await checker.mark(repo)
  assert.ok(mark)
  await checker.check(mark)
  assert.ok(!existsSync(path.join(repo, 'ran.marker')) && !existsSync(path.join(box, 'ran.marker')))

  git('config', 'hook.x.command', 'echo ran')
  assert.equal(await checker.mark(repo), null)
  assert.equal((await checker.check(mark)).check.ok, null)
  assert.equal((await checker.check(null)).check.ok, null)
  assert.equal(await checker.mark(path.join(box, 'none')), null)
}))
