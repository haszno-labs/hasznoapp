// The project's own test behind a "kész" of a plan: one command the owner said yes to, run on the step's work tree through
// `blue test` (own server, cloud, or here one at a time). Kept in the app's folder, never read from a repository.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import * as path from 'node:path'
import type { BlueProof } from '../../types'
import { TESTS_NOT_RUN, TESTS_NOT_RUN_LINE, type Checked } from './check'
import { hideSecrets } from './hide'
import { isAccount, readJson, writeJson } from './memory'
import { hideMore, homeless } from './secrets'

const FILE_MAX = 256 * 1024
const PROOFS_MAX = 200
export const COMMAND_MAX = 500
/** With the wait for other tests: a longer one gives no result. */
export const PROOF_MS = 45 * 60_000
/** `blue test` gives its command 5 seconds to end; only after that it is killed itself. */
const KILL_MS = 15_000
const HEAD = 8 * 1024
const TAIL = 32 * 1024

/** none: nobody knows; why is for the owner, fact for BLUE. */
export type Outcome =
  | { is: 'pass' | 'red'; code: number; passed?: number; failed?: number; lines: string[] }
  | { is: 'none'; why: string; fact: string }
const none = (why: string, fact: string): Outcome => ({ is: 'none', why, fact })

/** Null when it may stand on a card; else why not. What the owner cannot see there whole, or what `blue test` would take as its own word, never gets one. */
export function badCommand(command: unknown): string | null {
  if (typeof command !== 'string' || !command.trim() || command !== command.trim()) return 'Give one command, without blanks around it.'
  if (command.length > COMMAND_MAX || /[\p{C}\p{Zl}\p{Zp}]/u.test(command)) return `The command is one plain line of at most ${COMMAND_MAX} characters.`
  if (/^(?:-|(?:local|cloud)$)/.test(command)) return 'The command begins with the name of a program.'
  if (hideMore(hideSecrets(command)) !== command) return 'The command seems to hold a secret. Keep that in the project\'s own settings.'
  return null
}

/** Which project has which command, by the git folder all of its work trees share. */
export function createProofs(dir: string) {
  const file = (account: string): string => path.join(dir, `proofs-${account}.json`)
  const list = (account: string | null): BlueProof[] => {
    const v = isAccount(account) ? readJson(file(account), FILE_MAX) as { version?: unknown; proofs?: unknown } | null : null
    return v?.version !== 1 || !Array.isArray(v.proofs) ? [] : (v.proofs as (Partial<BlueProof> | null)[]).flatMap((p): BlueProof[] =>
      typeof p?.project === 'string' && path.isAbsolute(p.project) && typeof p.folder === 'string' && badCommand(p.command) === null ? [{ project: p.project, folder: p.folder, command: p.command! }] : [])
  }
  const save = (account: string, proofs: BlueProof[]): void => writeJson(file(account), { version: 1, proofs: proofs.slice(-PROOFS_MAX) }, FILE_MAX)
  return {
    list,
    get: (account: string | null, project: string): string | null => list(account).find((p) => p.project === project)?.command ?? null,
    keep(account: string, proof: BlueProof): void { if (isAccount(account)) save(account, [...list(account).filter((p) => p.project !== proof.project), proof]) },
    remove(account: string, project: string): void { if (isAccount(account)) save(account, list(account).filter((p) => p.project !== project)) }
  }
}

/** The packages a project asks for are nowhere from its folder upwards. */
function noPackages(top: string): boolean {
  let wants = false
  try {
    const p = JSON.parse(readFileSync(path.join(top, 'package.json'), 'utf8')) as Record<string, unknown> | null
    wants = ['dependencies', 'devDependencies'].some((k) => Object.keys((p?.[k] ?? {}) as object).length > 0)
  } catch { return false }
  if (!wants || existsSync(path.join(top, '.pnp.cjs'))) return false
  for (let dir = top; ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, 'node_modules'))) return false
    if (dir === path.dirname(dir)) return true
  }
}

const HERE = /^Ezen a gépen fut: /m
const BEGAN = /^(?:Ezen a gépen fut: |A saját Hasznoservereden fut\.|A Claude-felhőben fut\.)/m
/** 75, 78 and 96: the server's, the cloud's and blue test's own "no result". 126 and 127: the shell could not start the command. */
const NO_RESULT = new Set([75, 78, 96, 126, 127])

/** How many passed and failed, as node:test, vitest, jest and pytest say it; the last such line counts. */
export function countsIn(text: string): { passed?: number; failed?: number } {
  const last = (re: RegExp): number | undefined => { const m = [...text.matchAll(re)].at(-1); return m ? Number(m[1]) : undefined }
  const nodePass = last(/^(?:#|ℹ) pass (\d{1,7})$/gm), nodeFail = last(/^(?:#|ℹ) fail (\d{1,7})$/gm)
  if (nodePass !== undefined || nodeFail !== undefined) return { passed: nodePass, failed: nodeFail }
  const line = [...text.matchAll(/^(?:\s*Tests:?\s.*\d (?:passed|failed).*|=+ .*\d (?:passed|failed).* =+)$/gm)].at(-1)?.[0] ?? ''
  const of = (word: string): number | undefined => { const m = new RegExp(`(\\d{1,7}) ${word}`).exec(line); return m ? Number(m[1]) : undefined }
  return { passed: of('passed'), failed: of('failed') }
}

/** At most three lines that say what went wrong, for the owner alone. Masked before it is cut into lines: a key may run over several. */
export function shownLines(text: string): string[] {
  const all = homeless(hideMore(hideSecrets(text))).split('\n').map((l) => l.replace(/[\p{C}\s]+/gu, ' ').trim()).filter((l) => /[\p{L}\p{N}]/u.test(l))
  const bad = all.filter((l) => /^(?:✖|✗|×|●|FAIL|FAILED|not ok|E )|\b\w*Error\b|\berror TS\d/.test(l))
  return (bad.length ? bad : all).slice(-3).map((l) => l.length > 160 ? `${l.slice(0, 159)}…` : l)
}

/** What the end of `blue test` says. uncommitted: the step's own changes no commit holds. */
export function outcomeOf(o: { code: number | null; head: string; tail: string; uncommitted: number; bare: boolean }): Outcome {
  const { code } = o, here = HERE.test(o.head)
  // Without that line the command never began: the code is blue test's own.
  if (!BEGAN.test(o.head)) return /előbb commitold/.test(o.head) ? none('a módosítások nincsenek commitolva, a szerver pedig az utolsó commitot futtatja.', 'uncommitted') : none('a blue test nem tudta elindítani.', 'not-started')
  if (code === null || NO_RESULT.has(code)) return none(here && o.bare ? 'a munkafában nincsenek telepítve a projekt csomagjai.' : 'a futtatás eredmény nélkül ért véget.', here && o.bare ? 'dependencies-not-installed' : `no-result exit=${code ?? 'none'}`)
  // It fails for want of its packages, which says nothing about the work. The app installs nothing by itself.
  if (code !== 0 && here && o.bare) return none('a munkafában nincsenek telepítve a projekt csomagjai.', 'dependencies-not-installed')
  // Elsewhere the last commit ran, not what lies here.
  if (!here && o.uncommitted) return none('a módosítások nincsenek mind commitolva, és nem ezen a gépen futott.', 'uncommitted')
  return { is: code === 0 ? 'pass' : 'red', code, ...countsIn(o.tail), lines: code === 0 ? [] : shownLines(o.tail) }
}

export interface ProofDeps {
  /** The script behind the `blue` command. */ script: string
  env: NodeJS.ProcessEnv
  /** What the work tree holds now, as one word; null: not to be told. */ stamp(top: string): Promise<string | null>
  /** Tests make it short. */ ms?: number
}
interface Run { top: string; command: string; stamp: string | null; outcome: Outcome | null; stop(): void; job: Promise<void> }

/** The runs, by the agent whose work they are about. Nothing is kept over a restart, like the plan itself. */
export function createProver(deps: ProofDeps) {
  const runs = new Map<string, Run>()

  function start(top: string, command: string, uncommitted: number, hold: (stop: () => void) => void): Promise<Outcome> {
    return new Promise((done) => {
      const env: NodeJS.ProcessEnv = { ...deps.env }
      // An app that was itself started from a test: this one is not a part of that.
      delete env.HASZNO_BLUE_TEST
      const bare = noPackages(top)
      const child = spawn('sh', [deps.script, 'test', command], { cwd: top, env, stdio: ['ignore', 'pipe', 'pipe'] })
      let head = '', tail = '', late = false, kill: NodeJS.Timeout | undefined
      const stop = (): void => {
        if (kill) return
        child.kill('SIGTERM')
        kill = setTimeout(() => child.kill('SIGKILL'), KILL_MS)
        kill.unref()
      }
      const timer = setTimeout(() => { late = true; stop() }, deps.ms ?? PROOF_MS)
      timer.unref()
      hold(stop)
      const plain = (text: string): string => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r\n?/g, '\n')
      child.stdout.setEncoding('utf8').on('data', (text: string) => { tail = (tail + text).slice(-TAIL) })
      child.stderr.setEncoding('utf8').on('data', (text: string) => { if (head.length < HEAD) head = (head + text).slice(0, HEAD); tail = (tail + text).slice(-TAIL) })
      const over = (outcome: () => Outcome): void => { clearTimeout(timer); clearTimeout(kill); done(late ? none('túl sokáig tartott, ezért leállítottam.', 'timeout') : outcome()) }
      child.once('error', () => over(() => none('a blue test nem indult el.', 'not-started')))
      child.once('exit', (code) => {
        // Its last words may come after its end, but what it left running must not hold this up.
        const last = setTimeout(end, 1000)
        child.once('close', end)
        function end(): void {
          clearTimeout(last)
          child.stdout.destroy(); child.stderr.destroy()
          over(() => outcomeOf({ code, head: plain(head), tail: plain(tail), uncommitted, bare }))
        }
      })
    })
  }

  const forget = (id: string): void => { const r = runs.get(id); runs.delete(id); if (r && !r.outcome) r.stop() }
  return {
    running: (id: string): boolean => runs.get(id)?.outcome === null,
    /** Begins the test, unless this very state of the tree has had its answer. again: one without a result gets another try. Null: nothing runs.
     *  over is in an object, for who only wants to know that it began must not wait for its end. */
    async begin(id: string, top: string, command: string, uncommitted: number, again = false): Promise<{ over: Promise<void> } | null> {
      const had = runs.get(id)
      if (had && !had.outcome && had.command === command) return { over: had.job }
      const stamp = await deps.stamp(top)
      const now = runs.get(id)
      if (now !== had) return now?.outcome === null ? { over: now.job } : null
      if (had?.outcome && had.command === command && (had.outcome.is === 'none' ? !again : had.stamp === stamp)) return null
      forget(id)
      let stopped = false, stop = (): void => undefined
      const r: Run = { top, command, stamp, outcome: null, stop: () => { stopped = true; stop() }, job: Promise.resolve() }
      runs.set(id, r)
      r.job = (async () => {
        const said = stamp === null ? none('a mappa állapotát nem tudtam felírni.', 'tree-unreadable') : await start(top, command, uncommitted, (s) => { stop = s; if (stopped) s() })
        const after = said.is === 'none' ? stamp : await deps.stamp(top)
        r.outcome = after === stamp ? said : none('közben megváltozott a mappa tartalma, így az eredmény már nem erre a munkára vonatkozik.', 'tree-changed')
      })().catch(() => { r.outcome = none('a blue test nem indult el.', 'not-started') })
      return { over: r.job }
    },
    /** What is known of exactly this command on exactly what the tree holds now. */
    async result(id: string, top: string, command: string): Promise<Outcome> {
      const r = runs.get(id)
      if (!r || r.command !== command) return none('erre a munkára még nem indult el.', 'not-run')
      if (!r.outcome) return none('még fut, vagy a vége előtt lezártuk a munkát.', 'still-running')
      if (r.outcome.is === 'none' || r.stamp === await deps.stamp(top)) return r.outcome
      return none('azóta megváltozott a mappa tartalma.', 'tree-changed')
    },
    /** The agent has new work, or is gone: what runs is stopped, and its answer counts no more. */
    forget,
    /** The owner took this command back: what runs of it ends now. its: whether a work tree is of that project, for another one may have the same command. */
    async withdraw(command: string, its: (top: string) => Promise<boolean>): Promise<void> {
      await Promise.all([...runs].map(async ([id, r]) => { if (r.command === command && !r.outcome && await its(r.top) && runs.get(id) === r) forget(id) }))
    },
    drop(): void { for (const id of [...runs.keys()]) forget(id) }
  }
}

/** The app's own look together with the test. It can only take a "good" away: pass leaves what git and GitHub said. */
export function withProof(checked: Checked, o: Outcome): Checked {
  const n = o.is === 'none' ? '' : [o.failed !== undefined ? `${o.failed} hibás` : '', o.passed !== undefined ? `${o.passed} sikeres` : ''].filter(Boolean).join(', ')
  const text = o.is === 'none' ? `Nem futott le a teszt: ${o.why}`
    : o.is === 'pass' ? `A projekt tesztje lefutott, és rendben van${n ? ` (${n})` : ''}.`
      : `A projekt tesztje hibát jelzett (kilépési kód: ${o.code}${n ? `, ${n}` : ''}).${o.lines.length ? ` A kimenetéből: ${o.lines.join(' | ')}` : ''}`
  const facts = o.is === 'none' ? `project_test=no-result(${o.fact}). Nothing is proved; do not call it done.` : `project_test=${o.is === 'pass' ? 'passed' : 'FAILED'} exit=${o.code}${o.passed !== undefined ? ` passed=${o.passed}` : ''}${o.failed !== undefined ? ` failed=${o.failed}` : ''}.`
  const ok = checked.check.ok === false || o.is === 'red' ? false : o.is === 'none' ? null : checked.check.ok
  const word = ok === false ? 'PROBLEM' : ok === null ? 'not settled yet' : 'no problem seen'
  return {
    check: { ...checked.check, ok, text: checked.check.text.replace(TESTS_NOT_RUN, () => text) },
    line: checked.line.replace(/^App check: [^.]*\./, `App check: ${word}.`).replace(TESTS_NOT_RUN_LINE, () => facts),
    uncommitted: checked.uncommitted
  }
}
