// Measures what a run uses. Claude Code writes the tokens of every answer into its own log and hands the time it waited for them to
// the status line; both are read here, and only numbers go on. No text of a log leaves this file, and none of it leaves the
// computer: neither the phone's page nor the diagnostics have it (spent.test.ts).
import { constants } from 'node:fs'
import { open, readFile, writeFile } from 'node:fs/promises'
import * as path from 'node:path'
import { addUse, parseSpent, type BlueSpent, type ClaudeUse, type RunSpent, type SpentSum } from '../../spent'
import type { BlueRun } from '../../types'
import type { ToolResult } from './gate'
import { isObject } from './logic'
import { isAccount, readJson, writeJson } from './memory'
import { spendsCredits } from './needs-owner'

const CHUNK = 1 << 20
/** One line of a log holds one block of an answer, or a picture. */
const LINE_MAX = 32 * CHUNK
const count = (v: unknown): number => typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0
type Tokens = Pick<ClaudeUse, 'input' | 'output' | 'cacheRead' | 'cacheWrite'>
const usage = (u: Record<string, unknown>): Tokens => ({ input: count(u.input_tokens), output: count(u.output_tokens), cacheRead: count(u.cache_read_input_tokens), cacheWrite: count(u.cache_creation_input_tokens) })

/** An answer stands in the log once for each of its blocks, each time with the use of the whole: it counts once, by its id. */
export function countLine(line: string, seen: Map<string, Tokens>): void {
  if (!line.includes('"usage"')) return
  let v: unknown
  try { v = JSON.parse(line) } catch { return }
  const m = isObject(v) && v.type === 'assistant' ? v.message : null
  if (!isObject(m) || typeof m.id !== 'string' || !isObject(m.usage)) return
  const now = usage(m.usage), old = seen.get(m.id)
  seen.set(m.id, !old ? now : { input: Math.max(old.input, now.input), output: Math.max(old.output, now.output), cacheRead: Math.max(old.cacheRead, now.cacheRead), cacheWrite: Math.max(old.cacheWrite, now.cacheWrite) })
}

/** One log, read on from where the last look ended. */
class Log {
  private at = 0
  private rest = Buffer.alloc(0)
  private readonly seen = new Map<string, Tokens>()
  constructor(private readonly file: string) {}
  /** False: it cannot be read now. */
  async read(): Promise<boolean> {
    const h = await open(this.file, constants.O_RDONLY | constants.O_NOFOLLOW).catch(() => null)
    if (!h) return false
    try {
      const s = await h.stat()
      if (!s.isFile()) return false
      // Shorter than before: another file under the same name.
      if (s.size < this.at) { this.at = 0; this.rest = Buffer.alloc(0); this.seen.clear() }
      const buf = Buffer.allocUnsafe(CHUNK)
      while (this.at < s.size) {
        const { bytesRead } = await h.read(buf, 0, CHUNK, this.at)
        if (!bytesRead) break
        this.at += bytesRead
        let all = Buffer.concat([this.rest, buf.subarray(0, bytesRead)])
        for (let end = all.indexOf(10); end !== -1; end = all.indexOf(10)) { countLine(all.toString('utf8', 0, end), this.seen); all = all.subarray(end + 1) }
        this.rest = all.length > LINE_MAX ? Buffer.alloc(0) : Buffer.from(all)
      }
      return true
    } catch { return false } finally { await h.close().catch(() => undefined) }
  }
  sum(): Tokens | null {
    if (!this.seen.size) return null
    const t: Tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
    for (const x of this.seen.values()) { t.input += x.input; t.output += x.output; t.cacheRead += x.cacheRead; t.cacheWrite += x.cacheWrite }
    return t
  }
}

/** A conversation as the status line last told of it. */
interface Session { log: string; ms: number | null }
function sessionOf(status: unknown): Session | null {
  if (!isObject(status) || typeof status.transcript_path !== 'string' || !path.isAbsolute(status.transcript_path) || !status.transcript_path.endsWith('.jsonl')) return null
  const ms = isObject(status.cost) ? status.cost.total_api_duration_ms : undefined
  return { log: path.normalize(status.transcript_path), ms: typeof ms === 'number' && Number.isFinite(ms) && ms >= 0 ? ms : null }
}

export interface Meter {
  /** Everything the agents of the run have used so far, each conversation once. dirs: where each agent's status line writes. */
  read(dirs: readonly string[]): Promise<{ claude: ClaudeUse | null; missing: number }>
}
/** For one run. Which logs belong to it is kept beside the status line's file, because an agent that is started again gets a new one. */
export function createMeter(): Meter {
  const logs = new Map<string, Log>()
  return {
    async read(dirs) {
      let claude: ClaudeUse | null = null, missing = 0
      const counted = new Set<string>()
      for (const dir of dirs) {
        const json = async (name: string): Promise<unknown> => { try { return JSON.parse(await readFile(path.join(dir, name), 'utf8')) as unknown } catch { return null } }
        const list = await json('logs.json'), now = sessionOf(await json('status.json'))
        const known = (Array.isArray(list) ? list as unknown[] : []).flatMap((s): Session[] => isObject(s) && typeof s.log === 'string' ? [{ log: s.log, ms: typeof s.ms === 'number' ? s.ms : null }] : [])
        const old = known.find((s) => s.log === now?.log)
        if (now && (!old || old.ms !== now.ms)) {
          // Gone on with, its time may begin anew: the longer one is the one that holds both.
          if (old) old.ms = Math.max(old.ms ?? 0, now.ms ?? 0); else known.push(now)
          await writeFile(path.join(dir, 'logs.json'), JSON.stringify(known), { mode: 0o600 }).catch(() => undefined)
        }
        // It has not answered anything yet, or runs without a status line.
        if (!known.length) { missing++; continue }
        for (const s of known) {
          if (counted.has(s.log)) continue
          counted.add(s.log)
          const log = logs.get(s.log) ?? new Log(s.log)
          logs.set(s.log, log)
          const sum = await log.read() ? log.sum() : null
          if (sum) claude = addUse(claude, { ...sum, ms: s.ms, agents: 1 }); else missing++
        }
      }
      return { claude, missing }
    }
  }
}

/** What `claude -p --output-format json` prints: its answer, and what it took. An older one that prints the bare answer is fine too. */
export function thoughtOf(out: string): { text: string; use: ClaudeUse | null } {
  try {
    const v: unknown = JSON.parse(out)
    if (isObject(v) && v.type === 'result' && typeof v.result === 'string') return { text: v.result, use: isObject(v.usage) ? { ...usage(v.usage), ms: typeof v.duration_api_ms === 'number' && v.duration_api_ms >= 0 ? v.duration_api_ms : null, agents: 1 } : null }
  } catch { /* the bare answer */ }
  return { text: out, use: null }
}

// ── Haszno credits ──────────────────────────────────────────────────────────

const credits = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null
/** What this call cost by Haszno's own answer. 'unsaid': it may have cost something, and the answer does not tell. Null: it is no paid call. */
export function chargedBy(name: string, args: Record<string, unknown>, result: ToolResult | null): number | 'unsaid' | null {
  const text = result?.content.map((c) => c.text ?? '').join('') ?? ''
  let said: number | null = null
  try {
    const v: unknown = JSON.parse(text)
    if (isObject(v)) said = (isObject(v.credits) ? credits(v.credits.charged) : null) ?? (spendsCredits(name, args) ? credits(v.cost) ?? (isObject(v.data) ? credits(v.data.cost) : null) : null)
  } catch {
    // Cut in the middle. Inside a text of somebody else the quotation marks would be escaped.
    const m = /(?<!\\)"credits"\s*:\s*\{[^{}]*?"charged"\s*:\s*(\d+(?:\.\d+)?)/.exec(text)
    if (m) said = Number(m[1])
  }
  return said ?? (spendsCredits(name, args) ? 'unsaid' : null)
}

// ── The sums of the last days ───────────────────────────────────────────────

const DAY = 86_400_000
const KEEP_DAYS = 31
const ENTRIES_MAX = 2000
const FILE_MAX = 2_000_000
/** kind: what BLUE thought up for another agent's question belongs to no run; a day of them is one entry. */
interface Entry { id: string; at: string; kind: 'run' | 'answers'; spent: RunSpent }

export interface Ledger { put(account: string, id: string, spent: RunSpent, kind?: Entry['kind']): void; answered(account: string, use: ClaudeUse | null): void; sums(account: string | null): BlueSpent }
export function createLedger(deps: { dir: string; now?: () => number; log(message: string, err: unknown): void }): Ledger {
  const now = deps.now ?? Date.now
  const books = new Map<string, { since: string | null; list: Entry[] }>()
  const file = (account: string): string => path.join(deps.dir, `spent-${account}.json`)
  function book(account: string): { since: string | null; list: Entry[] } {
    let b = books.get(account)
    if (!b) {
      const v = readJson(file(account), FILE_MAX)
      const list = isObject(v) && v.version === 1 && Array.isArray(v.list) ? v.list as unknown[] : []
      books.set(account, b = {
        since: isObject(v) && typeof v.since === 'string' && !Number.isNaN(Date.parse(v.since)) ? v.since : null,
        list: list.flatMap((e): Entry[] => {
          const spent = isObject(e) ? parseSpent(e.spent) : undefined
          return isObject(e) && spent && typeof e.id === 'string' && typeof e.at === 'string' && !Number.isNaN(Date.parse(e.at)) ? [{ id: e.id, at: e.at, kind: e.kind === 'answers' ? 'answers' : 'run', spent }] : []
        })
      })
    }
    return b
  }
  function put(account: string, id: string, spent: RunSpent, kind: Entry['kind'] = 'run'): void {
    if (!isAccount(account)) return
    const b = book(account), at = new Date(now()).toISOString()
    b.since ??= at
    b.list = [...b.list.filter((e) => e.id !== id && now() - Date.parse(e.at) < KEEP_DAYS * DAY), { id, at, kind, spent }].slice(-ENTRIES_MAX)
    try { writeJson(file(account), { version: 1, ...b }, FILE_MAX) } catch (err) { deps.log('blue: spent', err) }
  }
  const sum = (list: readonly Entry[], days: number): SpentSum => list.filter((e) => now() - Date.parse(e.at) < days * DAY).reduce<SpentSum>((s, { kind, spent }) => ({
    runs: s.runs + (kind === 'run' ? 1 : 0), unknown: s.unknown + (kind === 'run' && !spent.claude ? 1 : 0), claude: addUse(s.claude, spent.claude),
    missing: s.missing + spent.missing, credits: s.credits + spent.credits, unsaid: s.unsaid + spent.unsaid
  }), { runs: 0, unknown: 0, claude: null, missing: 0, credits: 0, unsaid: 0 })
  return {
    put,
    answered(account, use) {
      if (!isAccount(account)) return
      const id = `answers-${new Date(now()).toISOString().slice(0, 10)}`
      const old = book(account).list.find((e) => e.id === id)?.spent ?? { claude: null, missing: 0, credits: 0, unsaid: 0 }
      put(account, id, { ...old, claude: addUse(old.claude, use), missing: old.missing + (use ? 0 : 1) }, 'answers')
    },
    sums(account) {
      const b = isAccount(account) ? book(account) : { since: null, list: [] }
      return { since: b.since, week: sum(b.list, 7), month: sum(b.list, 30) }
    }
  }
}

// ── Of the runs of the app ──────────────────────────────────────────────────

const LOOK_MS = 10_000
const NOTHING: RunSpent = { claude: null, missing: 0, credits: 0, unsaid: 0 }
type Of = Pick<BlueRun, 'id' | 'account' | 'spent' | 'agents'>

export interface Spending {
  /** Reads the logs of the open run anew; between two looks some seconds pass, unless it is the last one. */
  look(last?: boolean): Promise<void>
  /** What a call to Haszno cost. run: the one that made it; its answer may come after its end. */
  paid(run: string | undefined, charge: number | 'unsaid' | null): void
  /** What a Claude without a panel used; null: it did not say, or gave no answer. Without a run it answered another agent. */
  thought(run: string | null, use: ClaudeUse | null): void
  sums(account: string | null): BlueSpent
}
export function createSpending(deps: { dir: string; now?: () => number; log(message: string, err: unknown): void; run(): Of | null; find(id: string): Of | null; set(id: string, spent: RunSpent): void; dirOf(run: string, agent: string): string; account(): string | null }): Spending {
  const now = deps.now ?? Date.now
  const ledger = createLedger(deps)
  let meter: { run: string; read: Meter['read']; at: number } | null = null
  let looking: Promise<void> | null = null
  function change(id: string, how: (s: RunSpent) => RunSpent): void {
    const r = deps.find(id)
    if (!r) return
    const next = how(r.spent ?? NOTHING)
    if (r.spent && JSON.stringify(next) === JSON.stringify(r.spent)) return
    deps.set(id, next)
    const account = r.account ?? deps.account()
    if (account) ledger.put(account, id, next)
  }
  async function read(r: Of, last: boolean): Promise<void> {
    if (meter?.run !== r.id) meter = { run: r.id, read: createMeter().read, at: 0 }
    meter.at = now()
    const { claude, missing } = await meter.read(r.agents.map((a) => deps.dirOf(r.id, a.id)))
    // Nothing written yet: no news while the run goes on.
    if (!last && !claude && !r.spent) return
    change(r.id, (s) => ({ ...s, claude: addUse(claude, s.thought), missing: missing + (s.lost ?? 0) }))
  }
  return {
    async look(last = false) {
      const r = deps.run()
      if (!r) return
      if (!last && (looking || (meter?.run === r.id && now() - meter.at < LOOK_MS))) return
      await looking
      await (looking = read(r, last).catch((err) => deps.log('blue: spent', err)).finally(() => { looking = null }))
    },
    paid(run, charge) {
      if (run !== undefined && charge !== null) change(run, (s) => charge === 'unsaid' ? { ...s, unsaid: s.unsaid + 1 } : { ...s, credits: s.credits + charge })
    },
    thought(run, use) {
      if (run === null) { const account = deps.account(); if (account) ledger.answered(account, use); return }
      change(run, (s) => use ? { ...s, claude: addUse(s.claude, use), thought: addUse(s.thought, use)! } : { ...s, missing: s.missing + 1, lost: (s.lost ?? 0) + 1 })
    },
    sums: ledger.sums
  }
}
