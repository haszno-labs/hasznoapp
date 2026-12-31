import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { checksOn, createCheck, githubRepo, plainChecks, repairHints, REPAIR_TEXT } from './check'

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
  const generic = await checker.check(mark)
  assert.equal(generic.check.ok, false)
  assert.equal(generic.failedChecks, undefined)
  answer = () => asked.at(-1)![0] === 'api'
    ? JSON.stringify({ jobs: [{ id: 41, status: 'completed', conclusion: 'failure', runner_id: 1, runner_name: 'ci', steps: [{ name: 'Upload test results', conclusion: 'failure' }] }] })
    : JSON.stringify({ state: 'OPEN', headRefOid: head, statusCheckRollup: [job('acme/bolt', 41)] })
  assert.equal((await checker.check(mark)).failedChecks, undefined)
  answer = () => asked.at(-1)![0] === 'api'
    ? JSON.stringify({ jobs: [{ id: 42, status: 'completed', conclusion: 'failure', runner_id: 1, runner_name: 'ci', steps: [{ name: 'Run tests', conclusion: 'failure' }] }] })
    : JSON.stringify({ state: 'OPEN', headRefOid: head, statusCheckRollup: [job('acme/bolt', 42)] })
  const failed = await checker.check(mark)
  assert.equal(failed.check.ok, false)
  assert.ok(mark)
  const repairs = repairHints()
  assert.ok(repairs.after('first', failed).includes(REPAIR_TEXT))
  answer = () => JSON.stringify({ state: 'MERGED', headRefOid: head, statusCheckRollup: [job('acme/bolt', 42)] })
  assert.equal((await checker.check(mark)).failedChecks, undefined)
  repairs.delivered('first', 'unrelated message')
  assert.ok(repairs.after('first', failed).includes(REPAIR_TEXT))
  repairs.delivered('first', REPAIR_TEXT)
  assert.match(repairs.after('first', failed), /do not retry/)
  assert.ok(repairs.after('new-task', failed).includes(REPAIR_TEXT))
  pr([{ status: 'IN_PROGRESS', conclusion: '' }])
  assert.equal((await checker.check(mark)).check.ok, null)
  assert.equal(repairs.after('first', await checker.check(mark)), '')
  assert.match(repairs.after('first', failed), /do not retry/)
  pr([{ state: 'SUCCESS' }])
  assert.equal(repairs.after('first', await checker.check(mark)), '')
  assert.match(repairs.after('first', failed), /do not retry/)
  // One GitHub never started is no result: nothing speaks against the work, and it is said. One a deployment rule refused is a failure.
  let note = 'Not allowed to deploy to production due to environment protection rules.'
  answer = () => asked.at(-1)!.some((a) => a.includes('/annotations')) ? JSON.stringify([{ annotation_level: 'failure', message: note }]) : asked.at(-1)![0] === 'api' ? JSON.stringify({ jobs: [NEVER(3)] })
    : JSON.stringify({ state: 'OPEN', headRefOid: head, statusCheckRollup: [job('acme/bolt', 3)] })
  const refused = await checker.check(mark)
  assert.equal(refused.check.ok, false)
  assert.equal(refused.failedChecks, undefined)
  note = 'The job was not started because recent account payments have failed.'
  answer = () => asked.at(-1)!.some((a) => a.includes('/annotations')) ? JSON.stringify([{ annotation_level: 'failure', message: note }]) : asked.at(-1)![0] === 'api' ? JSON.stringify({ jobs: [NEVER(1)] }) : JSON.stringify({ state: 'OPEN', headRefOid: head, statusCheckRollup: [job('acme/bolt', 1)] })
  const never = await checker.check(mark)
  assert.equal(never.check.ok, true)
  assert.equal(repairs.after('first', never), '')
  assert.match(repairs.after('first', failed), /do not retry/)
  assert.match(never.check.text, /1 GitHub-ellenőrzést a GitHub el sem indított/)
  assert.match(never.line, /pr_checks=no-checks pr_checks_github_never_started=1\./)
  // Not known in time is neither: not settled yet.
  answer = () => { if (asked.at(-1)![0] === 'api') throw new Error('gh'); return JSON.stringify({ state: 'OPEN', headRefOid: head, statusCheckRollup: [job('acme/bolt', 2)] }) }
  const unsure = await checker.check(mark)
  assert.equal(unsure.check.ok, null)
  assert.match(unsure.check.text, /1 hibásnak jelzett GitHub-ellenőrzésről nem derült ki időben/)
  assert.match(unsure.line, /not settled yet.* pr_checks=unsure pr_checks_failed_or_never_started=1\./)
  pr([{ status: 'COMPLETED', conclusion: 'FAILURE' }], '0'.repeat(40))
  assert.match((await checker.check(mark)).line, /pr_checks=stale/)
  answer = () => { throw Object.assign(new Error('gh'), { stderr: 'no pull requests found for branch "main"' }) }
  assert.match((await checker.check(mark)).line, /pr_checks=no-pr/)

  git('config', 'remote.origin.url', 'https://example.invalid/acme/bolt.git')
  const before = asked.length
  await checker.check(mark)
  assert.equal(asked.length, before)
}))

/** A failed job as GitHub's jobs API gives it: never started, unless told otherwise. */
const NEVER = (id: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({ id, status: 'completed', conclusion: 'failure', steps: [], runner_id: 0, runner_name: '', runner_group_id: 0, ...over })
const job = (repo: string, id: number, over: Record<string, unknown> = {}, run = 9): Record<string, unknown> => ({ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl: `https://github.com/${repo}/actions/runs/${run}/job/${id}`, ...over })
test('a job GitHub never started is left out, by what the job itself cannot write; everything else that failed stays failed', async () => {
  const repo = 'pelda/a', asked: string[] = []
  // 3 and 4 ran, whatever note they left. Of 5 too little is known, 6 is not in the answer.
  const jobs = [NEVER(1), NEVER(2), NEVER(3, { steps: [{ name: 'Set up job' }], runner_id: 12, runner_name: 'GitHub Actions 12' }), NEVER(4, { runner_id: 12, runner_name: 'sajat' }), NEVER(5, { steps: undefined }), NEVER(7, { conclusion: 'cancelled' })]
  const gh = async (args: string[]): Promise<string> => { asked.push(args.join(' ')); return JSON.stringify({ total_count: jobs.length, jobs }) }
  const of = async (...rollup: unknown[]): Promise<unknown[]> => { const c = (await checksOn(gh, repo, [rollup]))[0]!; return [c.state, c.failed, c.unstarted, c.unsure] }
  assert.deepEqual(await of(job(repo, 1), job(repo, 2)), ['no-checks', 0, 2, undefined])
  assert.deepEqual(asked, ['api repos/pelda/a/actions/runs/9/jobs?filter=all&per_page=100'])
  // What waited for it was skipped, and that is no green light; what did run counts.
  assert.deepEqual(await of(job(repo, 1), { status: 'COMPLETED', conclusion: 'SKIPPED' }), ['no-checks', 0, 1, undefined])
  assert.deepEqual(await of(job(repo, 1), { status: 'COMPLETED', conclusion: 'SUCCESS' }), ['passed', 0, 1, undefined])
  assert.deepEqual(await of(job(repo, 1), { state: 'PENDING' }), ['pending', 0, 1, undefined])
  assert.deepEqual(await of(job(repo, 1), job(repo, 3)), ['failed', 1, 1, undefined])
  assert.deepEqual(await of(job(repo, 4)), ['failed', 1, undefined, undefined])
  // One answer was enough for all of the run, and is kept; what it did not settle is asked for again.
  assert.equal(asked.length, 1)
  for (const id of [5, 6, 7]) assert.deepEqual(await of(job(repo, id)), ['failed', 1, undefined, undefined], String(id))
  assert.equal(asked.length, 4)
  // Not a job of Actions in this very repository, or not a plain failure: never asked about.
  const others = [job('masvalaki/a', 1), job(repo, 1, { detailsUrl: 'https://ci.invalid/pelda/a/actions/runs/9/job/1' }), job(repo, 1, { __typename: 'StatusContext' }), job(repo, 1, { conclusion: 'TIMED_OUT' }), job(repo, 1, { detailsUrl: null })]
  for (const x of others) assert.deepEqual(await of(x), ['failed', 1, undefined, undefined])
  assert.equal(asked.length, 4)
})

test('where it decides, a job that never got a runner counts as never started only when GitHub says it refused to start it', async () => {
  const repo = 'pelda/szabaly', bill = { annotation_level: 'failure', message: 'The job was not started because recent account payments have failed.' }
  const rule = { annotation_level: 'failure', message: 'Branch "x" is not allowed to deploy to production due to environment protection rules.' }
  const notes: Record<string, unknown> = { 1: [bill], 2: [rule], 3: [bill, rule], 4: [] }, asked: string[] = []
  const gh = async (args: string[]): Promise<string> => {
    asked.push(args[1]!)
    const id = /check-runs\/(\d+)\/annotations$/.exec(args[1]!)?.[1]
    if (id && !notes[id]) throw new Error('gh')
    return JSON.stringify(id ? notes[id] : { jobs: [1, 2, 3, 4, 5].map((n) => NEVER(n)) })
  }
  const of = async (strict: boolean, ...ids: number[]): Promise<unknown> => (await checksOn(gh, repo, [ids.map((id) => job(repo, id))], strict))[0]
  // The lists ask no more than before.
  assert.deepEqual([await of(false, 1, 2), asked.length], [{ state: 'no-checks', failed: 0, unstarted: 2 }, 1])
  assert.deepEqual(await of(true, 1), { state: 'no-checks', failed: 0, unstarted: 1 })
  assert.deepEqual(await of(true, 1, 2), { state: 'failed', failed: 1, unstarted: 1 })
  assert.deepEqual([await of(true, 3), await of(true, 4)], [{ state: 'failed', failed: 1 }, { state: 'failed', failed: 1 }])
  assert.deepEqual(await of(true, 1, 5), { state: 'unsure', failed: 0, unstarted: 1, unsure: 1 })
  // What was read is kept; an empty answer and a fault are not.
  const before = asked.length
  await of(true, 1, 2, 3, 4, 5)
  assert.deepEqual(asked.slice(before), [4, 5].map((id) => `repos/${repo}/check-runs/${id}/annotations`))
})

test('an empty answer and a fault are not kept for good; what GitHub will not show stays failed', async () => {
  let answer = async (): Promise<string> => '{"jobs":[]}'
  const of = async (): Promise<unknown> => (await checksOn(() => answer(), 'pelda/ures', [[job('pelda/ures', 1)]]))[0]
  assert.deepEqual(await of(), { state: 'failed', failed: 1 })
  const fails = (stderr: string) => async (): Promise<string> => { throw Object.assign(new Error('gh'), { stderr }) }
  answer = fails('gh: Resource not accessible by integration (HTTP 403)')
  assert.deepEqual(await of(), { state: 'failed', failed: 1 })
  for (const why of ['gh: API rate limit exceeded (HTTP 403)', 'error connecting to api.github.com']) {
    answer = fails(why)
    assert.deepEqual(await of(), { state: 'unsure', failed: 0, unsure: 1 }, why)
  }
  answer = async () => JSON.stringify({ jobs: [NEVER(1)] })
  assert.deepEqual(await of(), { state: 'no-checks', failed: 0, unstarted: 1 })
})

test('several repositories share the line: all is known in time, and what is not is called unsure and holds up nobody', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let running = 0, most = 0, asked = 0, ms = 600
  const gh = async (args: string[]): Promise<string> => {
    asked++; most = Math.max(most, ++running)
    await new Promise((done) => setTimeout(done, ms))
    running--
    const run = Number(/runs\/(\d+)/.exec(args[1]!)![1])
    return JSON.stringify({ jobs: Array.from({ length: 4 }, (_, i) => NEVER(run * 10 + i)) })
  }
  const pass = async (time: number): Promise<void> => { for (let at = 0; at < time; at += 100) { for (let i = 0; i < 5; i++) await new Promise((done) => setImmediate(done)); t.mock.timers.tick(100) } }
  const pulls = (repo: string, from = 0): unknown[][] => Array.from({ length: 9 }, (_, n) => Array.from({ length: 4 }, (_, i) => job(repo, (from + n) * 10 + i, {}, from + n)))
  const names = Array.from({ length: 8 }, (_, n) => `pelda/sor-${n}`)
  const all = Promise.all(names.map((repo) => checksOn(gh, repo, pulls(repo))))
  await pass(8000)
  assert.deepEqual([[...new Set((await all).flat().map((c) => JSON.stringify(c)))], asked, most], [['{"state":"no-checks","failed":0,"unstarted":4}'], 72, 8])

  ms = 3000; asked = 0
  const slow = Promise.all(names.map((repo) => checksOn(gh, repo, pulls(repo, 100))))
  await pass(8000)
  const found = (await slow).flat()
  assert.deepEqual([found.filter((c) => c.state === 'no-checks').length, found.filter((c) => c.state === 'unsure' && c.unsure === 4 && !c.failed).length], [16, 56])
  // Who asks now, for example before a merge, does not wait behind the questions nobody waits for any more.
  const next = checksOn(gh, 'pelda/kovetkezo', [[job('pelda/kovetkezo', 10, {}, 1)], [job('pelda/kovetkezo', 20, {}, 2), { status: 'COMPLETED', conclusion: 'FAILURE' }]])
  await pass(5000)
  assert.deepEqual([await next, asked], [[{ state: 'no-checks', failed: 0, unstarted: 1 }, { state: 'failed', failed: 1, unstarted: 1 }], 26])

  // No answer at all: the really failed one still decides, and the phone hears of nothing it does not know.
  const never = checksOn(() => new Promise(() => undefined), 'pelda/lassu', [[job('pelda/lassu', 1)], [job('pelda/lassu', 1), { state: 'FAILURE' }]])
  await pass(8100)
  const [open, bad] = await never
  assert.deepEqual([open, bad], [{ state: 'unsure', failed: 0, unsure: 1 }, { state: 'failed', failed: 1, unsure: 1 }])
  assert.deepEqual([open!, { state: 'passed' as const, failed: 0, unstarted: 1 }, { state: 'passed' as const, failed: 0 }, bad!].map(plainChecks), ['pending', 'no-checks', 'passed', 'failed'])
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
