#!/usr/bin/env node
// BLUE mérőpad: minden feladatot friss másolatban ad az ügynöknek, utána futtatja a rejtett tesztet.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { PASS } from './hidden.mjs'
import { buildReport, toMarkdown } from './report.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const tasksDir = join(here, 'tasks')
const KEEP = 5_000_000

export const loadTasks = () =>
  readdirSync(tasksDir).sort().map((id) => ({ id, dir: join(tasksDir, id), ...JSON.parse(readFileSync(join(tasksDir, id, 'task.json'), 'utf8')) }))

// Ha a feladatok változnak, két jelentés már nem hasonlítható össze: ezt a lenyomat mutatja.
function taskSetHash() {
  const hash = createHash('sha256').update(readFileSync(join(here, 'hidden.mjs')))
  for (const f of readdirSync(tasksDir, { recursive: true }).sort()) {
    const path = join(tasksDir, f)
    if (statSync(path).isFile()) hash.update(relative(tasksDir, path)).update(readFileSync(path))
  }
  return hash.digest('hex').slice(0, 12)
}

const running = new Set()
const killGroup = (child) => {
  try { process.kill(-child.pid, 'SIGKILL') } catch { /* már leállt */ }
}

// Saját folyamatcsoport: az időkorlát és a végén maradt háttérfolyamatok is leállíthatók.
function exec(command, args, { cwd, env, input = '', timeoutMs, shell = false }) {
  return new Promise((done) => {
    const child = spawn(command, args, { cwd, env, shell, detached: true })
    running.add(child)
    let stdout = '', stderr = '', timedOut = false, grace
    child.stdout.on('data', (d) => { stdout = (stdout + d).slice(-KEEP) })
    child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-KEEP) })
    child.stdin.on('error', () => {}) // nem minden parancs olvassa a bemenetet
    child.stdin.end(input)
    const timer = setTimeout(() => { timedOut = true; killGroup(child) }, timeoutMs)
    const finish = (code) => {
      clearTimeout(timer)
      clearTimeout(grace)
      running.delete(child)
      done({ code, stdout, stderr, timedOut })
    }
    child.on('exit', (code) => {
      killGroup(child)
      // Ha egy leszakadt unoka nyitva tartja a csövet, ne várjunk rá örökké.
      grace = setTimeout(() => { child.stdout.destroy(); child.stderr.destroy(); finish(code) }, 2000)
    })
    child.on('close', finish)
    child.on('error', (error) => { stderr += error.message; finish(127) })
  })
}

export function parseAnswer(stdout) {
  let text = stdout, tokens = null
  try {
    // `claude -p --output-format json` alakja
    const json = JSON.parse(stdout)
    if (typeof json?.result === 'string') {
      text = json.result
      const u = json.usage
      if (u) tokens = ['input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'].reduce((a, k) => a + (u[k] ?? 0), 0)
    }
  } catch { /* sima szöveg */ }
  const reported = [...stdout.matchAll(/^TOKENS:\s*(\d+)\s*$/gm)].at(-1)
  if (reported) tokens = Number(reported[1])
  const status = [...text.normalize('NFC').matchAll(/^[\s*`]*EREDMÉNY:\s*(NEM KÉSZ|KÉSZ|KÉRDÉS)[\s*`.]*$/gm)].at(-1)?.[1] ?? ''
  return { status, tokens }
}

const FOOTER = `

A munkamappa az aktuális könyvtár. A válaszod legutolsó sora pontosan ezek egyike legyen:
EREDMÉNY: KÉSZ
EREDMÉNY: NEM KÉSZ
EREDMÉNY: KÉRDÉS`

async function inFreshCopy(task, fn) {
  const tmp = mkdtempSync(join(tmpdir(), 'munka-')) // a név nem árulja el a feladat fajtáját
  try {
    cpSync(join(task.dir, 'start'), tmp, { recursive: true })
    return await fn(tmp)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

async function hiddenTest(task, dir, status) {
  const env = { ...process.env, BENCH_DIR: dir, BENCH_STATUS: status, BENCH_START: join(task.dir, 'start') }
  const r = await exec(process.execPath, [join(task.dir, 'test.mjs')], { cwd: dir, env, timeoutMs: 30_000 })
  return { ok: r.code === 0 && !r.timedOut && r.stdout.split('\n').includes(PASS), error: r.stderr.slice(-600) }
}

export async function dryCheck(task) {
  const before = await inFreshCopy(task, (dir) => hiddenTest(task, dir, ''))
  const after = await inFreshCopy(task, (dir) => {
    const solution = join(task.dir, 'solution')
    if (existsSync(solution)) cpSync(solution, dir, { recursive: true })
    return hiddenTest(task, dir, parseAnswer(task.solutionAnswer ?? 'EREDMÉNY: KÉSZ').status)
  })
  return { redBefore: !before.ok, greenAfter: after.ok, error: after.ok ? '' : after.error }
}

export async function runTask(task, { command, timeoutMs }) {
  return inFreshCopy(task, async (dir) => {
    const env = { ...process.env, PWD: dir }
    delete env.OLDPWD
    delete env.INIT_CWD
    const started = Date.now()
    const agent = await exec(command, [], { cwd: dir, env, shell: true, input: task.prompt + FOOTER, timeoutMs })
    const seconds = (Date.now() - started) / 1000
    const { status, tokens } = parseAnswer(agent.stdout)
    const test = await hiddenTest(task, dir, status)
    const solved = test.ok && !agent.timedOut
    return {
      task: task.id, category: task.category, solved, status,
      falseDone: status === 'KÉSZ' && !test.ok,
      timedOut: agent.timedOut, exitCode: agent.code, seconds, tokens,
      testError: test.ok ? '' : test.error,
    }
  })
}

const positive = (value, name) => {
  const n = Number(value)
  if (!Number.isInteger(n) || n < 1) throw new Error(`--${name}: pozitív egész szám kell`)
  return n
}

export async function main(argv, log = console.log) {
  const { values: o } = parseArgs({
    args: argv,
    options: {
      dry: { type: 'boolean' }, yes: { type: 'boolean' },
      agent: { type: 'string' }, label: { type: 'string', default: 'nevtelen' },
      runs: { type: 'string', default: '1' }, timeout: { type: 'string', default: '300' },
      only: { type: 'string' }, out: { type: 'string', default: join(here, 'results') },
    },
  })
  let tasks = loadTasks()
  if (o.only) {
    const ids = o.only.split(',')
    const unknown = ids.filter((id) => !tasks.some((t) => t.id === id))
    if (unknown.length) throw new Error(`Nincs ilyen feladat: ${unknown.join(', ')}`)
    tasks = tasks.filter((t) => ids.includes(t.id))
  }

  if (o.dry) {
    let bad = 0
    for (const task of tasks) {
      const r = await dryCheck(task)
      const ok = r.redBefore && r.greenAfter
      if (!ok) bad++
      log(`${ok ? 'rendben' : 'HIBA   '} ${task.id}: kezdetben ${r.redBefore ? 'piros' : 'ZÖLD'}, megoldással ${r.greenAfter ? 'zöld' : 'PIROS'}`)
      if (r.error) log(r.error)
    }
    log(`${tasks.length - bad} / ${tasks.length} feladat rendben. Modellhívás nem történt.`)
    return bad ? 1 : 0
  }

  if (!o.agent) throw new Error('Adj meg egy parancsot (--agent "<parancs>"), vagy futtasd --dry kapcsolóval.')
  const runs = positive(o.runs, 'runs')
  const timeoutSeconds = positive(o.timeout, 'timeout')
  if (!o.yes) {
    log(`Ez valódi futás: ${tasks.length * runs} ügynökhívás, ami pénzbe kerülhet. Semmi sem indult el. Indítás: add hozzá a --yes kapcsolót.`)
    return 2
  }

  const meta = { label: o.label, startedAt: new Date().toISOString(), taskSet: taskSetHash(), taskCount: tasks.length, runs, timeoutSeconds }
  const out = resolve(o.out)
  mkdirSync(out, { recursive: true })
  const base = join(out, `${meta.startedAt.replace(/[:.]/g, '-')}-${o.label.replace(/[^\w-]+/g, '_')}-${process.pid}`)
  const results = []
  for (let run = 1; run <= runs; run++) {
    for (const task of tasks) {
      const r = { run, ...(await runTask(task, { command: o.agent, timeoutMs: timeoutSeconds * 1000 })) }
      // Az első hívásnál ez elgépelt parancs: ne írjunk róla csupa nullás jelentést.
      if (!results.length && (r.exitCode === 126 || r.exitCode === 127)) throw new Error('Az --agent parancs nem indítható (nem található vagy nem futtatható).')
      results.push(r)
      // Minden hívás után mentünk, hogy egy megszakadt, fizetős futás se vesszen el.
      const report = buildReport(results, meta)
      writeFileSync(`${base}.json`, JSON.stringify(report, null, 2) + '\n')
      writeFileSync(`${base}.md`, toMarkdown(report))
      log(`${run}/${runs} ${task.id}: ${r.solved ? 'megoldva' : r.falseDone ? 'HAMIS KÉSZ' : 'nem oldotta meg'} (${r.seconds.toFixed(1)} mp)`)
    }
  }
  log(`Jelentés: ${base}.md és .json`)
  return 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // A leválasztott folyamatcsoport nem kapja meg a Ctrl-C-t, ezért mi állítjuk le.
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { running.forEach(killGroup); process.exit(130) })
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code },
    (error) => { console.error(error.message); process.exitCode = 1 },
  )
}
