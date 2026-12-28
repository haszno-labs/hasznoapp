// Who works in a run of BLUE's and what each of them has used, for BLUE Code: tokens, calls and the name of a tool, from the
// programs' own records on this computer. Never a word of what was said, and never a guess: what no record tells stays unknown.
import { open, readdir, readFile, stat } from 'node:fs/promises'
import * as path from 'node:path'
import type { BlueRun, BlueTask } from '../../types'
import type { CodeScreen, CodeSwarm, CodeUsed, CodeWorker } from './control'
import { nameOf, withMax } from './context'
import { BLUE_ID, isObject } from './logic'
import type { MachineAgent } from './machine'
import { count, Growing, sessionsIn, usage, type Since, type Tokens } from './spent'
import { isOver } from './tasks'

/** BLUE Code waits no longer than this for the first reading of long records. */
const WAIT_MS = 250
/** A helper that is over is looked at again so often: it may have been asked to go on. */
const REST_MS = 10_000
/** A helper that has written nothing for so long, while the one it helps is not at work, has been stopped. */
const QUIET_MS = 60_000
/** One that is not in a tool, and has written nothing for so long while the other is at work, has been stopped too: no answer takes as long. */
const SILENT_MS = 10 * 60_000
/** The time decides who has stopped: the figures are worked out anew this often even where nothing was written. */
const AGAIN_MS = 5_000
/** A new agent has no record yet. */
const NEW_MS = 15_000
const WORKERS_MAX = 150
const PIECE = 256 * 1024
/** By these a helper hands over its result: it says nothing after them. */
const HANDS_OVER = /^(?:SubagentHandback|StructuredOutput)$/

/** Its answers have no id: the sum at each of them stands for one, within its own conversations. */
const CODEX = 'codex/'

type Call = Tokens & { at: number }
/** One conversation: the main one of a record, or a helper's. */
class Talk {
  readonly calls = new Map<string, Call>()
  readonly tools = new Map<string, number>()
  /** Called and not back yet, the newest last. */
  open: { id: string; name: string | undefined }[] = []
  first = NaN
  last = NaN
  /** It has said its last word. */
  over = false
  /** Somebody interrupted it. */
  cut = false
  /** It was found to have stopped when this was the last it had written. */
  gone = NaN
  context = 0
  max = 0
  private answer: unknown
  private total: Tokens | null = null

  seen(at: number): void {
    if (Number.isNaN(at)) return
    if (!(this.first <= at)) this.first = at
    if (!(this.last >= at)) this.last = at
  }
  private add(id: string, use: Tokens, at: number): void {
    if (!(use.input + use.output + use.cacheRead + use.cacheWrite)) return
    const old = this.calls.get(id)
    // A line without its time is as old as the newest thing known.
    this.calls.set(id, !old ? { ...use, at: Number.isNaN(at) ? this.last || 0 : at } : { at: old.at, input: Math.max(old.input, use.input), output: Math.max(old.output, use.output), cacheRead: Math.max(old.cacheRead, use.cacheRead), cacheWrite: Math.max(old.cacheWrite, use.cacheWrite) })
  }
  called(id: unknown, name: unknown, at: number): void {
    if (typeof id !== 'string' || this.tools.has(id)) return
    this.tools.set(id, at)
    this.open.push({ id, name: nameOf(name) })
  }
  back(ids: readonly string[]): void { this.open = this.open.filter((o) => !ids.includes(o.id)) }

  /** One answer stands in the record once for each of its parts, each time with the use of the whole. */
  claude(m: Record<string, unknown>, at: number): void {
    const parts = (Array.isArray(m.content) ? m.content as unknown[] : []).filter(isObject).filter((p) => p.type === 'tool_use')
    if (m.id !== this.answer) this.open = []
    this.answer = m.id
    this.cut = false
    if (typeof m.id === 'string' && isObject(m.usage)) {
      const use = usage(m.usage), size = use.input + use.cacheRead + use.cacheWrite
      this.add(m.id, use, at)
      if (size) this.context = size
    }
    for (const p of parts) this.called(p.id, p.name, at)
    this.over = parts.length ? parts.some((p) => typeof p.name === 'string' && HANDS_OVER.test(p.name)) : /^(?:end_turn|stop_sequence|max_tokens|refusal)$/.test(String(m.stop_reason))
  }
  /** Codex tells the sum of the whole conversation after each answer, and tells it again when only something else has changed. */
  codex(info: Record<string, unknown>, at: number): void {
    const last = isObject(info.last_token_usage) ? info.last_token_usage : null, size = count(last?.total_tokens)
    if (size) { this.context = size; this.max = count(info.model_context_window) }
    if (!isObject(info.total_token_usage)) return
    const all = codexUse(info.total_token_usage), was = this.total
    this.total = all
    const grown = was && { input: all.input - was.input, output: all.output - was.output, cacheRead: all.cacheRead - was.cacheRead, cacheWrite: 0 }
    // The first one of a conversation that was gone on with holds what came before it, and one that shrinks began anew: the last answer is told beside it.
    const use = grown && Object.values(grown).every((n) => n >= 0) ? grown : last ? codexUse(last) : all
    this.add(`${CODEX}${all.input}/${all.cacheRead}/${all.output}`, use, at)
  }
}
/** What came from the cache is in Codex's input. */
const codexUse = (u: Record<string, unknown>): Tokens => ({ input: Math.max(0, count(u.input_tokens) - count(u.cached_input_tokens)), output: count(u.output_tokens), cacheRead: count(u.cached_input_tokens), cacheWrite: 0 })

const timeOf = (line: string): number => Date.parse(/"timestamp":"([^"\\]{10,40})"/.exec(line)?.[1] ?? '')
const jsonOf = (line: string): Record<string, unknown> | null => { try { const v: unknown = JSON.parse(line); return isObject(v) ? v : null } catch { return null } }

/** A record as far as it has been read. Older ones of Claude Code hold the talk of the helpers too. */
export class RecordUse {
  main = new Talk()
  readonly side = new Map<string, Talk>()
  /** By the id of a helper: how it ended, as the program told the one it helped. */
  readonly told = new Map<string, { state: 'done' | 'stopped' | 'failed'; at: number }>()
  /** Lines read: with the same number nothing has changed. */
  lines = 0
  /** Of a helper of Codex's: what it is for. */
  role: string | undefined
  private readonly file: Growing
  constructor(file: string, private readonly kind: 'claude' | 'codex', private readonly helper = false, from = 0) {
    this.file = new Growing(file, (line) => this.line(line), () => { this.main = new Talk(); this.side.clear(); this.told.clear() }, from)
  }
  read(): Promise<boolean> { return this.file.read() }
  private talk(aside: boolean, agent: unknown): Talk {
    if (!aside || this.helper) return this.main
    const id = typeof agent === 'string' ? agent : ''
    let t = this.side.get(id)
    if (!t) this.side.set(id, t = new Talk())
    return t
  }
  /** The first of these words are the program's own; the result of the helper stands after them. */
  private note(line: string): void {
    const [, id, how] = /<task-notification>.{0,20}?<task-id>([\w-]{1,60})<\/task-id>.{0,600}?<status>([a-z]+)<\/status>/.exec(line) ?? []
    if (id) this.told.set(id, { state: how === 'completed' ? 'done' : how === 'failed' ? 'failed' : 'stopped', at: timeOf(line) })
  }
  private line(line: string): void {
    this.lines++
    if (this.kind === 'codex') return this.codex(line)
    // Looked at before it is parsed: a line can hold a picture. Inside a text the quotation marks have a sign before them.
    if (line.includes('"type":"assistant"')) {
      const d = jsonOf(line), m = d?.type === 'assistant' && isObject(d.message) ? d.message : null
      if (!d || !m) return
      const t = this.talk(d.isSidechain === true, d.agentId), at = Date.parse(String(d.timestamp))
      t.seen(at)
      t.claude(m, at)
    } else if (line.includes('"type":"user"')) {
      const t = this.talk(line.includes('"isSidechain":true'), /"agentId":"([\w-]+)"/.exec(line)?.[1]), back = [...line.matchAll(/"tool_use_id":"([\w-]+)"/g)].map((m) => m[1]!)
      t.seen(timeOf(line))
      if (back.length) return t.back(back)
      if (/"origin":\{"kind":"task-notification"/.test(line)) this.note(line)
      if (line.includes('"isMeta":true')) return
      // Its own words, or what stopped it.
      t.open = []
      t.over = false
      t.cut = /"(?:text|content)":"\[Request interrupted by user/.test(line)
    } else if (line.includes('"type":"queue-operation"')) this.note(line)
    // Nobody has measured the context since.
    else if (line.includes('"subtype":"compact_boundary"')) this.main.context = 0
  }
  private codex(line: string): void {
    const t = this.main
    if (/"type":"session_meta"/.test(line)) this.role = /"agent_role":"([\w .-]{1,40})"/.exec(line)?.[1]
    if (line.includes('"type":"compacted"')) { t.context = 0; return }
    if (!/"type":"(?:token_count|(?:function|custom_tool|local_shell)_call(?:_output)?|(?:task|turn)_(?:started|complete|aborted))"/.test(line)) return
    const d = jsonOf(line), p = d && isObject(d.payload) ? d.payload : null, at = Date.parse(String(d?.timestamp))
    if (!p) return
    t.seen(at)
    if (p.type === 'token_count') { if (isObject(p.info)) t.codex(p.info, at) }
    else if (/_output$/.test(String(p.type))) t.back([String(p.call_id)])
    else if (/_call$/.test(String(p.type))) t.called(p.call_id ?? p.id, p.type === 'local_shell_call' ? 'shell' : p.name, at)
    else { t.open = []; t.over = /_complete$/.test(String(p.type)); t.cut = /_aborted$/.test(String(p.type)) }
  }
}

/** Where to begin reading a long record of which only what came after a time counts: somewhere before that, found from its end back. */
async function startOf(file: string, from: number): Promise<number> {
  if (!from) return 0
  const f = await open(file, 'r').catch(() => null)
  if (!f) return 0
  try {
    const { size } = await f.stat(), buf = Buffer.alloc(PIECE)
    for (let back = 4 * PIECE; back < size; back *= 2) {
      const { bytesRead } = await f.read(buf, 0, PIECE, size - back)
      const at = [...buf.toString('latin1', 0, bytesRead).matchAll(/"timestamp":"(\d{4}-[^"\\]{6,36})"/g)].map((m) => Date.parse(m[1]!)).filter((n) => !Number.isNaN(n)).at(-1)
      // The line it falls into is cut, and a cut line says nothing.
      if (at !== undefined && at < from) return size - back
    }
    return 0
  } catch { return 0 } finally { await f.close().catch(() => undefined) }
}

// ── The members of a run ────────────────────────────────────────────────────

export interface Source { file: string; kind: 'claude' | 'codex'; helper?: true; /** The file of its status line. */ status?: string }
/** files: null for one whose program leaves no figures. fixed: it told its use itself, and has no record. from: what came before is not of this run. first: when BLUE first gave it work. */
export interface Member extends Pick<CodeWorker, 'key' | 'name' | 'project' | 'row' | 'state' | 'before'> { since?: number; ended?: number; from?: number; first?: number; team?: true; files: (() => Promise<Source[]>) | null; fixed?: Tokens }

const TEAM: Record<BlueRun['agents'][number]['state'], CodeWorker['state']> = { working: 'working', waiting: 'waiting', idle: 'idle', done: 'done', blocked: 'failed', stopped: 'stopped' }
export interface RunNow {
  run: BlueRun
  /** When the last message came to BLUE. */ turn: number
  /** The panels of the computer, and how many of the run's own team stand before them in the list of BLUE Code. */ panels: readonly { id: string | null; project: string | null; state: CodeScreen['agents'][number]['state']; agent: MachineAgent }[]; team: readonly string[]
  /** Under its own name, or under none where the names may hold what BLUE has read in the shop. */ named(name: string): string; project(name: string | null): string | null
  dirOf(agent: string): string
  files(a: MachineAgent): Promise<{ file: string; helper?: true }[]>
}
export function membersOf({ run, turn, panels, team, named, project, dirOf, files }: RunNow): Member[] {
  const began = Date.parse(run.createdAt), tasks = run.tasks ?? []
  const inDir = (id: string) => async (): Promise<Source[]> => {
    const dir = dirOf(id), { known, now } = await sessionsIn(dir), status = path.join(dir, 'status.json')
    return [...known.filter((s) => s.log !== now?.log), ...(now ? [now] : [])].map((s) => ({ file: s.log, kind: 'claude', status }))
  }
  /** Its tokens are of all it did in the run, and so is its time. */
  const times = (its: readonly BlueTask[]): Pick<Member, 'since' | 'ended' | 'before'> => {
    const t = its.at(-1), before = its.slice(0, -1).reduce((n, x) => n + (Date.parse(x.endedAt ?? '') - Date.parse(x.startedAt) || 0), 0)
    return !t ? {} : { since: Date.parse(t.startedAt), ...(t.endedAt ? { ended: Date.parse(t.endedAt) } : {}), ...(before > 0 ? { before } : {}) }
  }
  const own = run.agents.map((a): Member => {
    const row = team.indexOf(a.id) + 1, blue = a.id === BLUE_ID
    return { key: a.id, name: blue ? 'BLUE' : named(a.name), project: null, team: true, state: blue && a.state === 'done' ? 'idle' : TEAM[a.state], ...(row ? { row } : {}), files: inDir(a.id), ...(blue ? { since: turn } : times(tasks.filter((t) => t.agent === a.id))) }
  })
  const its = new Map<string, BlueTask[]>()
  for (const t of tasks) if (t.kind === 'computer') { const key = `${t.agent}/${t.pid ?? ''}`; its.set(key, [...its.get(key) ?? [], t]) }
  const computer = [...its].map(([key, list]): Member => {
    const t = list.at(-1)!, at = panels.findIndex((p) => p.id === t.agent && (t.pid === undefined || p.agent.pid === undefined || p.agent.pid === t.pid)), p = panels[at]
    const kind = p?.agent.kind ?? (t.program === 'Codex' ? 'codex' : t.program === 'Claude Code' ? 'claude' : 'worker')
    return {
      key, name: named(t.name), project: p?.project ?? project(t.project), state: !isOver(t) && p?.state === 'waiting' ? 'waiting' : t.state, ...(p ? { row: team.length + at + 1 } : {}), ...times(list),
      // The panel of an agent BLUE has opened is all of BLUE's; the owner's own had a life before.
      from: t.own ? began : Date.parse(list[0]!.startedAt), first: Date.parse(list[0]!.startedAt),
      files: kind === 'worker' ? null : async () => p ? (await files(p.agent)).map((f) => ({ ...f, kind })) : []
    }
  })
  const flow = (run.workflow?.phases.flatMap((p) => p.agents) ?? []).map((a, i): Member => ({
    key: `workflow/${run.workflow!.id}/${i}`, name: named(a.name), project: null, state: a.state === 'waiting' ? 'queued' : a.state === 'skipped' ? 'stopped' : a.state, files: null,
    // It has never begun: that is known, and is nothing.
    ...(a.state === 'skipped' && !a.startedAt ? { fixed: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } } : {}),
    ...(a.startedAt ? { since: Date.parse(a.startedAt) } : {}), ...(a.endedAt ? { ended: Date.parse(a.endedAt) } : {})
  }))
  const thought = run.spent?.thought
  const ideas: Member[] = thought ? [{ key: 'ideas', name: 'Ötletelők', project: null, team: true, state: run.ideas?.state === 'running' ? 'working' : 'done', files: null, fixed: thought }] : []
  return [...own.filter((m) => m.key === BLUE_ID), ...own.filter((m) => m.key !== BLUE_ID), ...ideas, ...computer, ...flow]
}

// ── Reading them ────────────────────────────────────────────────────────────

interface Helper { use: RecordUse; name: string | undefined; at: number; known: boolean }
interface Kept { from: number; main: Map<string, { use: RecordUse; known: boolean; source: Source }>; helpers: Map<string, Helper>; max: number }
const plus = (a: CodeUsed | null, b: CodeUsed | null): CodeUsed | null => !a || !b ? a ?? b : {
  input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite, ...(a.calls === undefined && b.calls === undefined ? {} : { calls: (a.calls ?? 0) + (b.calls ?? 0) })
}
/** Each answer once in the whole run, whichever records hold it. */
function sumOf(t: Talk, of: string, from: number, counted: Set<string>): CodeUsed {
  const sum = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 }
  for (const [id, c] of t.calls) {
    const key = id.startsWith(CODEX) ? `${of}/${id}` : id
    if (c.at < from || counted.has(key)) continue
    counted.add(key)
    sum.input += c.input; sum.output += c.output; sum.cacheRead += c.cacheRead; sum.cacheWrite += c.cacheWrite; sum.calls++
  }
  return sum
}
const iso = (at: number | undefined): string | undefined => at === undefined || Number.isNaN(at) ? undefined : new Date(at).toISOString()

export interface Look { run: string; members: readonly Member[]; turn: number; /** Of the run. */ credits: number; unsaid: number; /** Since the turn began. */ since: Since; /** The names of helpers may be told. */ names: boolean }
export interface Swarm { /** What was known last where the reading takes longer. undefined: nothing yet. */ look(o: Look): Promise<CodeSwarm | undefined> }
/** size: of the context window of the Claude Code whose record this is; 0: not known. */
export function createSwarm(deps: { now(): number; size(file: string, status?: string): Promise<number>; log(message: string, err: unknown): void; waitMs?: number }): Swarm {
  const began = deps.now()
  let of: string | null = null, last: CodeSwarm | undefined, made = { of: '', at: 0 }, reading: Promise<void> | null = null
  let kept = new Map<string, Kept>()

  async function helpersOf(k: Kept, source: Source): Promise<void> {
    const dir = path.join(source.file.replace(/\.jsonl$/, ''), 'subagents')
    for (const e of await readdir(dir, { withFileTypes: true, recursive: true }).catch(() => [])) {
      if (!e.isFile() || !/^agent-[\w-]+\.jsonl$/.test(e.name)) continue
      const file = path.join(e.parentPath, e.name)
      if (!k.helpers.has(file)) k.helpers.set(file, { use: new RecordUse(file, 'claude', true), name: undefined, at: 0, known: false })
    }
  }
  async function readHelper(k: Kept, file: string, h: Helper): Promise<void> {
    const now = deps.now()
    // Over, or from before this run.
    if (now - h.at < REST_MS && (h.use.main.over || !h.known)) return
    h.at = now
    if (!h.known && k.from && (await stat(file).then((s) => s.mtimeMs, () => 0)) < k.from) return
    h.known = await h.use.read() || h.known
    h.name ??= h.use.role ?? await readFile(file.replace(/\.jsonl$/, '.meta.json'), 'utf8').then((t) => { const v = jsonOf(t)?.agentType; return typeof v === 'string' && /^[\w .:-]{1,40}$/.test(v) ? v : undefined }, () => undefined)
  }
  async function readMember(m: Member): Promise<void> {
    if (!m.files) return
    let k = kept.get(m.key)
    if (!k) kept.set(m.key, k = { from: m.from ?? 0, main: new Map(), helpers: new Map(), max: 0 })
    for (const s of await m.files().catch((): Source[] => [])) {
      if (s.helper) { if (!k.helpers.has(s.file)) k.helpers.set(s.file, { use: new RecordUse(s.file, s.kind, true), name: undefined, at: 0, known: false }) }
      else if (!k.main.has(s.file)) k.main.set(s.file, { use: new RecordUse(s.file, s.kind, false, await startOf(s.file, k.from)), known: false, source: s })
      else { const old = k.main.get(s.file)!; k.main.delete(s.file); k.main.set(s.file, old) } // the one it is in now stands last
    }
    for (const r of k.main.values()) {
      r.known = await r.use.read() || r.known
      if (r.source.kind === 'claude') await helpersOf(k, r.source)
    }
    const now = [...k.main.values()].at(-1)
    if (now?.source.kind === 'claude') k.max = await deps.size(now.source.file, now.source.status).catch(() => 0)
    await Promise.all([...k.helpers].map(([file, h]) => readHelper(k, file, h)))
  }

  /** Which figures these are: the same while nobody has written anything and nothing else is asked. */
  function stateOf(o: Look): string {
    let lines = 0, known = 0
    for (const k of kept.values()) for (const r of [...k.main.values(), ...k.helpers.values()]) { lines += r.use.lines; if (r.known) known++ }
    return JSON.stringify([lines, known, [...kept.values()].map((k) => k.max), o])
  }
  /** Whether a helper that has not said its last word is still at it. */
  function stateOfHelper(talk: Talk, m: Member, told: { state: 'done' | 'stopped' | 'failed'; at: number } | undefined): CodeWorker['state'] {
    if (talk.over) return 'done'
    // Asked to go on, it writes after that.
    if (told && !(told.at < talk.last - 1000)) return told.state
    if (talk.cut || talk.gone === talk.last) return 'stopped'
    const quiet = deps.now() - talk.last
    // Where the panel waits for a yes, it may be the helper that needs it.
    if (m.state === 'working' || m.state === 'waiting' ? talk.open.length || !(quiet >= SILENT_MS) : quiet < QUIET_MS) return 'working'
    talk.gone = talk.last
    return 'stopped'
  }

  function figures(o: Look): CodeSwarm {
    const now = deps.now(), counted = new Set<string>(), lately = new Set<string>(), workers: CodeWorker[] = []
    let total: CodeUsed | null = null, team: CodeUsed | null = null, turn: CodeUsed | null = o.since.thought && { ...tokensOf(o.since.thought) }, newest = 0, missing = 0, part = false
    const take = (t: Talk, m: Member, from: number): CodeUsed => {
      const all = sumOf(t, m.key, from, counted), new_ = sumOf(t, m.key, Math.max(from, o.turn), lately)
      total = plus(total, all)
      if (m.team) team = plus(team, all)
      turn = plus(turn, new_)
      if (new_.calls) newest = Math.max(newest, ...[...t.calls.values()].map((c) => c.at))
      return all
    }
    const toolsOf = (t: Talk, from: number): number => [...t.tools.values()].filter((at) => !(at < from)).length
    for (const m of o.members) {
      const k = kept.get(m.key), records = [...k?.main.values() ?? []].filter((r) => r.known), at = records.at(-1)?.use.main, from = k?.from ?? 0
      const used = m.fixed ? tokensOf(m.fixed) : records.reduce<CodeUsed | null>((sum, r) => plus(sum, take(r.use.main, m, from)), null)
      if (m.fixed) { total = plus(total, used); if (m.team) team = plus(team, used) }
      else if (!used && m.state !== 'queued' && !(now - (m.since ?? 0) < NEW_MS)) missing++
      // It had work before the app was started again, and its record begins later: it had another one.
      if (m.first !== undefined && m.first < began && records.length && Math.min(...records.map((r) => r.use.main.first)) - m.first > QUIET_MS) part = true
      const tool = m.state === 'working' ? at?.open.at(-1)?.name : undefined, since = iso(m.since), ended = iso(m.ended)
      workers.push({
        key: m.key, name: m.name, project: m.project, under: m.key === BLUE_ID ? null : BLUE_ID, ...(m.row ? { row: m.row } : {}), state: m.state, ...(tool ? { tool } : {}),
        ...(records.length ? { tools: records.reduce((n, r) => n + toolsOf(r.use.main, from), 0) } : {}), ...(since ? { since } : {}), ...(m.before ? { before: m.before } : {}), ...(ended && !/^(?:working|waiting|queued)$/.test(m.state) ? { ended } : {}), used,
        ...(at?.context ? { context: withMax(at.context, at.max || k!.max) } : {})
      })
      const helpers = [
        ...records.flatMap((r) => [...r.use.side].map(([id, talk]) => ({ key: `${m.key}/${id}`, id, name: undefined as string | undefined, talk }))),
        ...[...k?.helpers ?? []].flatMap(([file, h]) => h.known ? [{ key: `${m.key}/${path.basename(file, '.jsonl')}`, id: path.basename(file, '.jsonl').replace(/^agent-/, ''), name: h.name, talk: h.use.main }] : [])
      ].filter(({ talk }) => !(talk.last < from)).sort((a, b) => (a.talk.first || 0) - (b.talk.first || 0))
      const names = new Map<string, number>()
      for (const { key, id, name: its, talk } of helpers) {
        const name = !o.names || !its || its === 'general-purpose' ? 'Segéd' : its, n = (names.get(name) ?? 0) + 1
        names.set(name, n)
        const state = stateOfHelper(talk, m, records.flatMap((r) => r.use.told.get(id) ?? []).at(-1)), open = state === 'working' ? talk.open.at(-1)?.name : undefined
        const began = iso(talk.first), end = state === 'working' ? undefined : iso(talk.last)
        workers.push({ key, name: n > 1 ? `${name} ${n}` : name, project: null, under: m.key, state, ...(open ? { tool: open } : {}), tools: toolsOf(talk, from), ...(began ? { since: began } : {}), ...(end ? { ended: end } : {}), used: take(talk, m, from) })
      }
    }
    // The oldest helpers that are over give way: their figures stay in the sums, and are told together.
    const spare = workers.filter((w) => w.under !== null && w.under !== BLUE_ID && w.ended).sort((a, b) => Date.parse(a.ended!) - Date.parse(b.ended!)).slice(0, Math.max(0, workers.length - WORKERS_MAX))
    const here = workers.filter((w) => !spare.includes(w)), out = [...spare, ...here.splice(WORKERS_MAX)]
    return {
      workers: here, total, team, missing, ...(part ? { part } : {}), ...(out.length ? { more: { count: out.length, used: out.reduce<CodeUsed | null>((sum, w) => plus(sum, w.used), null) } } : {}), credits: o.credits, unsaid: o.unsaid,
      turn: { since: new Date(o.turn).toISOString(), last: newest ? new Date(newest).toISOString() : null, used: turn, credits: o.since.credits, unsaid: o.since.unsaid, ...(part || o.since.part ? { part: true } : {}) }
    }
  }

  return {
    async look(o) {
      if (of !== o.run) { of = o.run; kept = new Map(); last = undefined; reading = null }
      const mine = kept
      reading ??= Promise.all(o.members.map(readMember)).then(() => {
        if (kept !== mine) return
        const now = deps.now(), state = stateOf(o)
        if (last && made.of === state && now - made.at < AGAIN_MS && now >= made.at) return
        last = figures(o)
        made = { of: state, at: now }
      }).catch((err) => deps.log('blue: swarm', err)).finally(() => { if (kept === mine) reading = null })
      let timer: NodeJS.Timeout | undefined
      await Promise.race([reading, new Promise((done) => { timer = setTimeout(done, deps.waitMs ?? WAIT_MS) })])
      clearTimeout(timer)
      return kept === mine ? last : undefined
    }
  }
}
const tokensOf = (t: Tokens): CodeUsed => ({ input: t.input, output: t.output, cacheRead: t.cacheRead, cacheWrite: t.cacheWrite })
