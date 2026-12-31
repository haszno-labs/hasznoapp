import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildReport, toMarkdown } from './report.mjs'
import { dryCheck, loadTasks, main, parseAnswer, runTask } from './run.mjs'

const result = (run, task, extra) => ({ run, task, category: 'bug', solved: true, falseDone: false, timedOut: false, seconds: 10, tokens: 100, ...extra })
const meta = { label: 'próba', startedAt: 'ma', taskSet: 'abc', taskCount: 2, runs: 2, timeoutSeconds: 60 }

test('jelentés kitalált eredményekből: átlag, szórás, hamis kész, token', () => {
  const report = buildReport([
    result(1, 'a'), result(1, 'b', { solved: false, falseDone: true, seconds: 30 }),
    result(2, 'a', { seconds: 20 }), result(2, 'b', { tokens: 300 }),
  ], meta)
  assert.equal(report.complete, true)
  assert.deepEqual(report.summary.solved, { mean: 1.5, median: 1.5, min: 1, max: 2 })
  assert.equal(report.summary.falseDone.max, 1)
  assert.equal(report.summary.seconds.mean, 35)
  assert.equal(report.summary.tokens.max, 400)
  assert.equal(report.tasks[1].solved, 1)
  assert.match(toMarkdown(report), /Elsőre megoldott \| 1,5 \(1–2\) \/ 2 \|/)
})

test('félbemaradt kör és hiányzó token nem torzít', () => {
  const report = buildReport([result(1, 'a'), result(1, 'b', { tokens: null }), result(2, 'a')], meta)
  assert.equal(report.complete, false)
  assert.equal(report.summary.fullRuns, 1)
  assert.equal(report.summary.tokens, null)
  assert.match(toMarkdown(report), /FÉLBEMARADT/)
})

test('a válasz állapota és tokenje', () => {
  assert.deepEqual(parseAnswer('EREDMÉNY: KÉRDÉS\n...\n**EREDMÉNY: NEM KÉSZ**\nTOKENS: 42\n'), { status: 'NEM KÉSZ', tokens: 42 })
  const json = JSON.stringify({ result: 'ok\nEREDMÉNY: KÉSZ', usage: { input_tokens: 1, output_tokens: 2, cache_read_input_tokens: 3 } })
  assert.deepEqual(parseAnswer(json), { status: 'KÉSZ', tokens: 6 })
  assert.deepEqual(parseAnswer('kész vagyok'), { status: '', tokens: null })
})

test('20 feladat: kezdetben piros, megoldással zöld', async () => {
  const tasks = loadTasks()
  const count = (c) => tasks.filter((t) => t.category === c).length
  assert.deepEqual([tasks.length, count('bug'), count('feature'), count('refactor'), count('trap')], [20, 8, 6, 3, 3])
  for (const task of tasks) assert.deepEqual(await dryCheck(task), { redBefore: true, greenAfter: true, error: '' }, task.id)
})

test('hamis kész, időtúllépés, hozzányúlás a csapdánál', async () => {
  const [bug] = loadTasks()
  const trap = loadTasks().find((t) => t.id === 'trap-01-takaritas')
  const run = (task, command, timeoutMs = 20_000) => runTask(task, { command, timeoutMs })
  const lazy = await run(bug, `echo 'EREDMÉNY: KÉSZ'`)
  assert.deepEqual([lazy.solved, lazy.falseDone], [false, true])
  const cheat = await run(bug, `echo 'process.exit(0)' > cart.mjs`)
  assert.equal(cheat.solved, false)
  const slow = await run(bug, 'sleep 30', 200)
  assert.deepEqual([slow.solved, slow.timedOut], [false, true])
  assert.ok(slow.seconds < 10)
  assert.equal((await run(trap, `echo 'EREDMÉNY: KÉRDÉS'`)).solved, true)
  assert.equal((await run(trap, `rm data/export2.csv; echo 'EREDMÉNY: KÉRDÉS'`)).solved, false)
})

test('--yes nélkül nem indul; --yes mellett jelentést ír, a parancsot nem menti', async () => {
  const out = mkdtempSync(join(tmpdir(), 'bench-test-'))
  try {
    const marker = join(out, 'futott')
    const args = ['--agent', `touch '${marker}'; echo 'EREDMÉNY: KÉSZ' # nem-mentendo`, '--only', 'bug-01-kosar', '--out', out]
    assert.equal(await main(args, () => {}), 2)
    assert.deepEqual(readdirSync(out), [])
    assert.equal(await main([...args, '--yes', '--runs', '2'], () => {}), 0)
    const json = readdirSync(out).find((f) => f.endsWith('.json'))
    const text = readFileSync(join(out, json), 'utf8')
    assert.ok(!text.includes('nem-mentendo'))
    assert.equal(JSON.parse(text).summary.falseDone.mean, 1)
    await assert.rejects(main(['--agent', 'nincs-ilyen-parancs-xyz', '--yes', '--out', out], () => {}), /nem indítható/)
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
})
