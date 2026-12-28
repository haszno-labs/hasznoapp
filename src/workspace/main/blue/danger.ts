// The warnings on the card of a command: what it would destroy, in plain words. They only warn: whatever is found, or not found, the
// command still waits for the same yes. The look itself is a small program of its own (danger-check.ts) with a short time and little
// memory: a file of a project can be made so that reading it takes for ever, and the app must not stand still for that.
import { spawn } from 'node:child_process'
import { stat } from 'node:fs/promises'
import * as path from 'node:path'
import { UNCHECKED } from '../../approvals'
import type { Looked, Row } from './danger-look'
import { CANNOT, NOT_ALL } from './danger-words'

export const LOOK_MS = 1500
export const MEMORY_MB = 192
const ANSWER_MAX = 256 * 1024
export const CHECKER = path.join(__dirname, 'danger-check.js')

export interface Dangers { rows: Row[]; /** Whether the files it takes its commands from are still what was looked at. */ same: () => Promise<boolean> }

/** Without what could make the program run something else, or as something else than Node. */
export function checkerEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const { NODE_OPTIONS: _options, NODE_PATH: _path, NODE_V8_COVERAGE: _coverage, ...rest } = env
  return { ...rest, ELECTRON_RUN_AS_NODE: '1' }
}
const isLooked = (v: unknown): v is Looked => typeof v === 'object' && v !== null && Array.isArray((v as Looked).rows) && Array.isArray((v as Looked).scripts)

/** The warnings for the card of this command, for the app and the phone alike; none for an ordinary one. Never fails, and is ready in time. */
export async function dangers(command: string, folder: string, o: { ms?: number; script?: string; log?: (message: string, err?: unknown) => void } = {}): Promise<Dangers> {
  const ms = o.ms ?? LOOK_MS
  const { last, done } = await new Promise<{ last: Looked | null; done: boolean }>((resolve) => {
    let out = '', over = false
    const end = (whole: boolean): void => {
      if (over) return
      over = true
      clearTimeout(timer)
      child?.kill('SIGKILL')
      let last: Looked | null = null, lines = 0
      for (const line of out.split('\n').slice(0, -1)) try { const v: unknown = JSON.parse(line); if (isLooked(v)) { last = v; lines++ } } catch { /* half a line */ }
      // The first answer is only what is known at once.
      resolve({ last, done: whole && lines > 1 })
    }
    const timer = setTimeout(() => { o.log?.('blue: command check, out of time'); end(false) }, ms)
    let child: ReturnType<typeof spawn> | undefined
    try {
      child = spawn(process.execPath, [`--max-old-space-size=${MEMORY_MB}`, o.script ?? CHECKER, 'card', String(Math.max(100, ms - 400))], { env: checkerEnv(process.env), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
      child.on('error', (err) => { o.log?.('blue: command check', err); end(false) })
      child.on('close', (code) => end(code === 0))
      child.stdout!.setEncoding('utf8').on('data', (t: string) => { out += t; if (out.length > ANSWER_MAX) end(false) })
      child.stdin!.on('error', () => undefined)
      child.stdin!.end(JSON.stringify({ command, folder }))
    } catch (err) { o.log?.('blue: command check', err); end(false) }
  })
  const found = last?.rows ?? []
  const rows = done || found.some((r) => r.label === UNCHECKED) ? found : [...found, { label: UNCHECKED, value: found.length ? NOT_ALL : CANNOT }]
  const files = last?.scripts ?? []
  const before = await seen(files)
  return { rows, same: async () => await seen(files) === before }
}

/** How the files stand now, in one word. A disk that does not answer counts as changed. */
async function seen(files: readonly string[]): Promise<string> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<string>((done) => { timer = setTimeout(() => done(`late ${Math.random()}`), 1000) })
  const all = Promise.all(files.map(async (f) => stat(f).then((s) => `${s.ino} ${s.size} ${s.mtimeMs}`, () => 'none')))
  try { return files.length ? await Promise.race([all.then((x) => x.join()), late]) : '' } finally { clearTimeout(timer) }
}
