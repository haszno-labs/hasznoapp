// A step counts as checked only when the project's own test passed. `blue test` is a stand-in here, except where its own words are read.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import { afterYes } from '../../approvals'
import type { BlueMachineAsk } from '../../types'
import { createCheck, type Checked } from './check'
import { badCommand, countsIn, createProofs, createProver, outcomeOf, shownLines, withProof, type Outcome } from './proof'
import { mockClock, rig, skip, tick, until, type Rig } from './rig.test'

const HERE = 'Ezen a gépen fut: nincs beállítva szerver.\n', SERVER = 'A saját Hasznoservereden fut.\n'
const ended = (code: number | null, more: Partial<Parameters<typeof outcomeOf>[0]> = {}): Outcome => outcomeOf({ code, head: HERE, tail: '', uncommitted: 0, bare: false, ...more })
const fact = (o: Outcome): string => o.is === 'none' ? o.fact : o.is

test('only an end of the command itself is a result', () => {
  assert.equal(ended(0).is, 'pass')
  assert.equal(ended(1).is, 'red')
  assert.equal(ended(2, { head: SERVER }).is, 'red')
  for (const code of [75, 78, 96, 126, 127, null]) assert.equal(ended(code).is, 'none', String(code))
  for (const code of [0, 1, 3]) assert.equal(fact(ended(code, { head: 'A blue test futtatásához frissítsd a Haszno appot.\n' })), 'not-started')
  assert.equal(fact(ended(2, { head: 'A követett fájlok módosításait előbb commitold, mert az utolsó commit fut le.\n' })), 'uncommitted')
  assert.equal(fact(ended(0, { head: SERVER, uncommitted: 1 })), 'uncommitted')
  assert.equal(ended(0, { uncommitted: 1 }).is, 'pass')
  assert.equal(fact(ended(1, { bare: true })), 'dependencies-not-installed')
  assert.equal(ended(1, { bare: true, head: SERVER }).is, 'red')
})

test('counts, and a few masked lines', () => {
  assert.deepEqual(countsIn('# pass 12\n# fail 2\n'), { passed: 12, failed: 2 })
  assert.deepEqual(countsIn(' Test Files  1 failed (1)\n      Tests  1 failed | 5 passed (6)\n'), { passed: 5, failed: 1 })
  assert.deepEqual(countsIn('==== 3 failed, 7 passed in 0.12s ====\n'), { passed: 7, failed: 3 })
  assert.deepEqual(countsIn('semmi'), { passed: undefined, failed: undefined })
  const key = `ghp_${'a1B2'.repeat(9)}`
  const lines = shownLines(`✖ egy\n✖ kettő\n✖ három\n✖ kulcs ${key} /home/valaki/x\nvége\n`)
  assert.equal(lines.length, 3)
  assert.ok(!lines.join().includes(key) && !lines.join().includes('valaki'))
})

test('a test can take a good result away, never give one', () => {
  const base = (ok: boolean | null): Checked => ({ check: { ok, files: 1, text: '1 fájl. A projekt tesztjeit az app nem futtatta.' }, line: 'App check: no problem seen. x=1. The project\'s tests and code were not run by the app.' })
  const oks = (o: Outcome): unknown[] => [true, null, false].map((ok) => withProof(base(ok), o).check.ok)
  assert.deepEqual(oks({ is: 'pass', code: 0, lines: [] }), [true, null, false])
  assert.deepEqual(oks({ is: 'red', code: 1, lines: [] }), [false, false, false])
  assert.deepEqual(oks({ is: 'none', why: 'x', fact: 'y' }), [null, null, false])
  const red = withProof(base(true), { is: 'red', code: 1, failed: 2, lines: ['$& titkos sor'] })
  assert.match(red.check.text, /kilépési kód: 1, 2 hibás.*\$& titkos sor/)
  assert.match(red.line, /^App check: PROBLEM\. x=1\. project_test=FAILED exit=1 failed=2\.$/)
  assert.match(withProof(base(true), { is: 'none', why: 'x', fact: 'y' }).check.text, /Nem futott le a teszt/)
  // What the check has found besides stays with it.
  assert.deepEqual([withProof({ ...base(false), failedChecks: true, uncommitted: 2 }, { is: 'none', why: 'x', fact: 'y' })].map((c) => [c.failedChecks, c.uncommitted]), [[true, 2]])
})

test('a command that is hidden, holds a secret or is a word of blue test is refused', () => {
  for (const good of ['npm test', 'cd web && pnpm test']) assert.equal(badCommand(good), null)
  for (const bad of [undefined, '', ' npm test', 'npm test\nrm x', 'npm \u202etest', '--db x', 'cloud', 'local', 'x'.repeat(501), `TOKEN=ghp_${'a1B2'.repeat(9)} npm test`]) assert.notEqual(badCommand(bad), null, String(bad))
})

interface Box { box: string; repo: string; script(body: string): void; prover(ms?: number): ReturnType<typeof createProver>; git(...args: string[]): void }
const sandbox = (run: (b: Box) => Promise<void>) => async (): Promise<void> => {
  const box = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'hp-')))
  const env = { ...process.env, HOME: box, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }, repo = path.join(box, 'bolt'), file = path.join(box, 'blue.sh')
  const git = (...args: string[]): void => void execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: repo, env, stdio: 'ignore' })
  try {
    mkdirSync(repo)
    git('init', '-q', '-b', 'main')
    writeFileSync(path.join(repo, 'a.txt'), 'x')
    git('add', '-A')
    git('commit', '-q', '-m', 'first')
    const checker = createCheck({ git: 'git', env, gh: null })
    await run({ box, repo, git, script: (body) => writeFileSync(file, body), prover: (ms) => createProver({ script: file, env, stamp: checker.stamp, ms }) })
  } finally { rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) }
}
const SAY = 'echo "Ezen a gépen fut: x." >&2\n'

test('the result is of one state of the tree, and is not asked for twice', { skip }, sandbox(async ({ box, repo, script, prover, git }) => {
  script(`${SAY}echo "$1 $2" >> ${box}/ran\n`)
  const p = prover()
  await (await p.begin('a', repo, 'npm test', 0))?.over
  assert.equal(readFileSync(path.join(box, 'ran'), 'utf8'), 'test npm test\n')
  assert.equal((await p.result('a', repo, 'npm test')).is, 'pass')
  assert.equal(await p.begin('a', repo, 'npm test', 0), null)
  assert.equal(fact(await p.result('a', repo, 'npm run other')), 'not-run')
  writeFileSync(path.join(repo, 'a.txt'), 'y')
  assert.equal(fact(await p.result('a', repo, 'npm test')), 'tree-changed')
  await (await p.begin('a', repo, 'npm test', 0))?.over
  assert.equal((await p.result('a', repo, 'npm test')).is, 'pass')
  git('commit', '-qam', 'second')
  assert.equal(fact(await p.result('a', repo, 'npm test')), 'tree-changed')
}))

test('changed while it ran, too long, no blue test, stopped: no result', { skip }, sandbox(async ({ box, repo, script, prover }) => {
  script(`${SAY}echo z > a.txt\n`)
  const p = prover()
  await (await p.begin('a', repo, 'x', 0))?.over
  assert.equal(fact(await p.result('a', repo, 'x')), 'tree-changed')
  assert.equal(await p.begin('a', repo, 'x', 0), null)
  const again = await p.begin('a', repo, 'x', 0, true)
  assert.notEqual(again, null)
  await again!.over
  script(`${SAY}exec sleep 30\n`)
  const slow = prover(200)
  await (await slow.begin('a', repo, 'x', 0))?.over
  assert.equal(fact(await slow.result('a', repo, 'x')), 'timeout')
  rmSync(path.join(box, 'blue.sh'))
  const gone = prover()
  await (await gone.begin('a', repo, 'x', 0))?.over
  assert.equal(fact(await gone.result('a', repo, 'x')), 'not-started')
  script(`${SAY}trap 'echo t > ${box}/ended; exit 96' TERM\necho s > ${box}/began\nwhile :; do sleep 0.05; done\n`)
  const q = prover()
  await q.begin('a', repo, 'x', 0)
  const soon = async (name: string): Promise<void> => { for (let i = 0; i < 200 && !existsSync(path.join(box, name)); i++) await new Promise((r) => setTimeout(r, 25)); assert.ok(existsSync(path.join(box, name)), name) }
  await soon('began')
  assert.equal(q.running('a'), true)
  assert.equal(fact(await q.result('a', repo, 'x')), 'still-running')
  q.drop()
  await soon('ended')
  assert.equal(q.running('a'), false)
}))

test('a command that is taken back ends its runs, and those of no other project', { skip }, sandbox(async ({ repo, script, prover }) => {
  script(`${SAY}exec sleep 30\n`)
  const p = prover()
  const jobs = await Promise.all([p.begin('a', repo, 'npm test', 0), p.begin('b', repo, 'npm run other', 0)])
  await p.withdraw('npm test', async () => false)
  assert.deepEqual([p.running('a'), p.running('b')], [true, true])
  await p.withdraw('npm test', async (top) => top === repo)
  assert.deepEqual([p.running('a'), p.running('b')], [false, true])
  await jobs[0]!.over
  p.drop()
  await jobs[1]!.over
}))

test('all work trees of a project share its command, and a broken file gives none', { skip }, sandbox(async ({ box, repo, git }) => {
  git('worktree', 'add', '-q', path.join(box, 'masik'))
  const checker = createCheck({ git: 'git', env: process.env, gh: null })
  const [one, two] = [await checker.project(repo), await checker.project(path.join(box, 'masik'))]
  assert.equal(one!.project, two!.project)
  assert.notEqual(one!.top, two!.top)
  assert.equal(await checker.project(box), null)
  const account = 'a'.repeat(32), proofs = createProofs(box)
  proofs.keep(account, { project: one!.project, folder: repo, command: 'npm test' })
  assert.equal(proofs.get(account, two!.project), 'npm test')
  proofs.remove(account, one!.project)
  assert.equal(proofs.get(account, one!.project), null)
  writeFileSync(path.join(box, `proofs-${account}.json`), '{"version":1,"proofs":[null,{"project":"x"}]}')
  assert.deepEqual(proofs.list(account), [])
}))

// ── In the app ──────────────────────────────────────────────────────────────

const steps = async (r: Rig) => (await r.state()).run!.plan!.steps
const opened = (r: Rig): number => r.did('open').length
const cards = async (r: Rig): Promise<BlueMachineAsk[]> => await r.asks() as BlueMachineAsk[]
/** Two steps in two repositories, the second waits; a test is allowed for the first. */
async function begin(t: TestContext, r: Rig, body: string | null): Promise<void> {
  mockClock(t)
  for (const name of ['a', 'b']) {
    const cwd = path.join(realpathSync(r.box), name)
    mkdirSync(cwd)
    writeFileSync(path.join(cwd, 'a.txt'), 'x')
    for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['commit', '-q', '-m', 'first']]) execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, stdio: 'ignore' })
  }
  if (body !== null) {
    writeFileSync(path.join(r.box, 'command'), body)
    assert.equal((await r.tool('propose_test', { folder: path.join(r.box, 'a'), command: 'npm test' })).isError, undefined)
    const [ask] = await cards(r)
    assert.ok(ask!.details.some((d) => d.value === 'npm test'))
    assert.match(afterYes(ask!), /Ezen a gépen fut, a saját Hasznoservereden.*Claude-felhődben.*blue test cloud on/)
    assert.equal((await r.state()).proofs!.length, 0)
    // It ends when BLUE was told, which waits for the mocked clock.
    void r.call('blue.answer', ask!.id, true)
    await until(t, () => r.told().includes('Jóváhagyva'), 250)
    assert.equal((await r.state()).proofs!.length, 1)
  }
  const step = (name: string, dir: string, more = {}): object => ({ name, program: 'claude', folder: path.join(realpathSync(r.box), dir), task: 'Írd meg.', ownTree: true, ...more })
  await r.tool('propose_plan', { title: 'Cél', steps: [step('Egy', 'a'), step('Kettő', 'b', { after: [0] })] })
  await r.call('blue.answer', (await cards(r))[0]!.id, true)
  await until(t, () => opened(r) === 1, 250)
  await tick(t, 250)
  writeFileSync(path.join(r.box, 'a-blue-egy', 'uj.txt'), 'kész\n')
  r.knobs.agents = r.knobs.agents.map((a) => ({ ...a, state: 'idle' }))
}

test('it passes: the step behind starts', { skip }, (t) => rig(t, true, async (r) => {
  await begin(t, r, `${SAY}echo "# pass 3"\n`)
  await until(t, () => opened(r) === 2, 10_000)
  const { check } = (await steps(r))[0]!
  assert.equal(check!.ok, true)
  assert.match(check!.text, /rendben van \(3 sikeres\)/)
}))

test('it is red: the step behind never starts, and BLUE gets no words of the log', { skip }, (t) => rig(t, true, async (r) => {
  await begin(t, r, `${SAY}echo "✖ titokzatos sor"\nexit 1\n`)
  await until(t, async () => (await steps(r))[1]!.state === 'failed', 10_000)
  const [one] = await steps(r)
  assert.equal(one!.check!.ok, false)
  assert.match(one!.check!.text, /titokzatos sor/)
  await until(t, () => r.told().includes('project_test=FAILED'), 250)
  assert.ok(!r.told().includes('titokzatos'))
  assert.equal(opened(r), 1)
}))

test('no result: neither good nor bad, and the owner is asked', { skip }, (t) => rig(t, true, async (r) => {
  await begin(t, r, `${SAY}exit 96\n`)
  await until(t, async () => (await cards(r)).some((a) => a.action === 'plan'), 10_000)
  const { check } = (await steps(r))[0]!
  assert.equal(check!.ok, null)
  assert.match(check!.text, /Nem futott le a teszt/)
  assert.equal(opened(r), 1)
}))

test('new work while it runs ends the test, and the step stays open', { skip }, (t) => rig(t, true, async (r) => {
  const began = path.join(r.box, 'began'), over = path.join(r.box, 'over')
  await begin(t, r, `${SAY}trap 'echo t > ${over}; exit 96' TERM\necho s > ${began}\nwhile :; do sleep 0.05; done\n`)
  await until(t, () => existsSync(began), 10_000)
  r.knobs.agents = r.knobs.agents.map((a) => ({ ...a, state: 'working' }))
  await until(t, () => existsSync(over), 200)
  assert.deepEqual((await steps(r)).map((s) => s.state), ['working', 'waiting'])
}))

test('the owner takes the command back while it runs: it ends, and is not begun anew', { skip }, (t) => rig(t, true, async (r) => {
  const began = path.join(r.box, 'began'), over = path.join(r.box, 'over')
  await begin(t, r, `${SAY}trap 'echo t > ${over}; exit 96' TERM\necho s >> ${began}\nwhile :; do sleep 0.05; done\n`)
  await until(t, () => existsSync(began), 10_000)
  await r.call('blue.proofRemove', (await r.state()).proofs![0]!.project)
  await until(t, () => existsSync(over), 200)
  await until(t, () => opened(r) === 2, 10_000)
  assert.equal(readFileSync(began, 'utf8'), 's\n')
  assert.match((await steps(r))[0]!.check!.text, /A projekt tesztjeit az app nem futtatta\.$/)
}))

test('no command set: nothing runs, and the check is what it was', { skip }, (t) => rig(t, true, async (r) => {
  await begin(t, r, null)
  await until(t, () => opened(r) === 2, 10_000)
  assert.match((await steps(r))[0]!.check!.text, /A projekt tesztjeit az app nem futtatta\.$/)
}))
