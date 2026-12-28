// The warnings on the card of a command: what it would destroy, in plain words. They only warn: whatever is found, or not found, the
// command still waits for the same yes; only „Automata mód” lets one go in which nothing at all was found (clear). The look itself is a small program of its own (danger-check.ts) with a short time and little
// memory: a file of a project can be made so that reading it takes for ever, and the app must not stand still for that.
import { spawn } from 'node:child_process'
import { stat } from 'node:fs/promises'
import * as path from 'node:path'
import { UNCHECKED } from '../../approvals'
import { HOLDS } from './auto-rules'
import type { Looked, Row, Script } from './danger-look'
import { stampOf } from './danger-rules'
import { CANNOT, NOT_ALL } from './danger-words'

export const LOOK_MS = 1500
/** With „Automata mód” nobody waits for the card, and on a busy computer a look that is cut off would only ask the owner for nothing. */
export const AUTO_LOOK_MS = 4000
export const MEMORY_MB = 192
const ANSWER_MAX = 256 * 1024
export const CHECKER = path.join(__dirname, 'danger-check.js')

export interface Dangers { rows: Row[]; /** It changes files of the project, or its branch: it does not go by itself while another command that did still runs there. */ changes: boolean; /** What is the owner's to decide though nothing is lost by it, for the card; null: the whole command was read, and it holds nothing of the kind. */ owners: string | null; /** Nothing in it has to be asked: „Automata mód” may let it go, also when the rows warn of what a check of the project holds. */ clear: boolean; /** Whether the files it takes its commands from are still what was looked at. all: also those `owners` was told from, such as the branch. */ same: (all?: boolean) => Promise<boolean> }

/** Only what a program needs to start and to know the home folder: nothing that makes Node or Electron run, write or read something else. */
const NEEDS = ['HOME', 'TMPDIR', 'PATH', 'LD_LIBRARY_PATH', 'USERPROFILE', 'SystemRoot', 'SYSTEMROOT', 'windir', 'TEMP', 'TMP']
export const checkerEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({ ...Object.fromEntries(NEEDS.flatMap((k) => env[k] === undefined ? [] : [[k, env[k]]])), ELECTRON_RUN_AS_NODE: '1' })
const isLooked = (v: unknown): v is Looked => typeof v === 'object' && v !== null && Array.isArray((v as Looked).rows) && Array.isArray((v as Looked).scripts)

/** The warnings for the card of this command, for the app and the phone alike; none for an ordinary one. Never fails, and is ready in time.
 *  Its `clear` is the only door through which a command goes without its owner, whoever asks: behind it stand both locks (lookBoth in
 *  danger-look.ts), and nothing beside it may say that a command is harmless. Whoever uses it for another agent's command gives it the exact
 *  text and folder of that agent's own record (judgeChoice), never what its screen shows, which may be cut, wrapped or made up; and calls
 *  same(true) right before the act, for the files that were read may have changed. */
export async function dangers(command: string, folder: string, o: { ms?: number; /** Only the rows are wanted: clear stays false where it would need a second look. */ card?: boolean; script?: string; log?: (message: string, err?: unknown) => void } = {}): Promise<Dangers> {
  const ms = o.ms ?? LOOK_MS
  const { last, done } = await new Promise<{ last: Looked | null; done: boolean }>((resolve) => {
    let out = '', over = false
    const end = (): void => {
      if (over) return
      over = true
      clearTimeout(timer)
      child?.kill('SIGKILL')
      let last: Looked | null = null, lines = 0
      for (const line of out.split('\n').slice(0, -1)) try { const v: unknown = JSON.parse(line); if (isLooked(v)) { last = v; lines++ } } catch { /* half a line */ }
      // The first answer is only what is known at once; the second is the whole card.
      resolve({ last, done: lines > 1 })
    }
    const timer = setTimeout(() => { o.log?.('blue: command check, out of time'); end() }, ms)
    let child: ReturnType<typeof spawn> | undefined
    try {
      child = spawn(process.execPath, [`--max-old-space-size=${MEMORY_MB}`, o.script ?? CHECKER, o.card ? 'card' : 'both', String(Math.max(100, ms - 400))], { env: checkerEnv(process.env), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
      child.on('error', (err) => { o.log?.('blue: command check', err); end() })
      child.on('close', () => end())
      child.stdout!.setEncoding('utf8').on('data', (t: string) => { out += t; if (out.length > ANSWER_MAX) end() })
      child.stdin!.on('error', () => undefined)
      child.stdin!.end(JSON.stringify({ command, folder }))
    } catch (err) { o.log?.('blue: command check', err); end() }
  })
  const found = last?.rows ?? []
  const rows = done || found.some((r) => r.label === UNCHECKED) ? found : [...found, { label: UNCHECKED, value: found.length ? NOT_ALL : CANNOT }]
  const files = last?.scripts ?? [], clear = done && last?.clear === true && last.owners === null
  return { rows, clear, changes: last?.changes !== false, owners: clear ? null : rows.length ? HOLDS.unseen : last?.owners === null ? null : last?.owners || HOLDS.unseen, same: (all) => still(all ? [...files, ...Array.isArray(last?.stands) ? last.stands : []] : files) }
}

/** Whether the files stand as they did when the check read them. A disk that does not answer counts as changed. */
async function still(files: readonly Script[]): Promise<boolean> {
  if (!files.length) return true
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<boolean>((done) => { timer = setTimeout(() => done(false), 1000) })
  const all = Promise.all(files.map((f) => stat(f.path).then((s) => stampOf(s) === f.stamp, () => f.stamp === stampOf(null))))
  try { return await Promise.race([all.then((x) => x.every(Boolean)), late]) } finally { clearTimeout(timer) }
}
