// How full the context of a Claude Code or Codex is, and which tool it is in now, from the program's own record: two numbers and
// a name, never a word of what was said.
import { open, readFile, stat, type FileHandle } from 'node:fs/promises'
import * as path from 'node:path'
import { isObject } from './logic'

/** Tokens. max is missing where nothing tells the size of the window: it is not guessed from the model's name. */
export interface ContextUse { used: number; max?: number }

/** The end of a record is enough; one step with a large output may be longer than the first piece. */
const TAILS = [256 * 1024, 4 * 1024 * 1024]
const FRESH_MS = 10_000
const AT_ONCE = 3
const TOKENS_MAX = 100_000_000

const tokens = (v: unknown): number => typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0
const parsed = (line: string): Record<string, unknown> | null => { try { const v: unknown = JSON.parse(line); return isObject(v) ? v : null } catch { return null } }

/** What the last step of the conversation had in its context. null: it was emptied since, and nobody has measured it yet. undefined: these lines do not tell. */
export function contextIn(lines: readonly string[], kind: 'claude' | 'codex'): ContextUse | null | undefined {
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!
    // Looked at before it is parsed: most lines are long and say nothing of it.
    if (!(kind === 'claude' ? /"usage":|"compact_boundary"/ : /"token_count"|"type":"compacted"/).test(line)) continue
    const d = parsed(line)
    if (!d) continue
    if (kind === 'claude') {
      // A helper has a context of its own.
      if (d.isSidechain) continue
      if (d.type === 'system' && d.subtype === 'compact_boundary') return null
      const m = d.type === 'assistant' && isObject(d.message) ? d.message : null, u = m && isObject(m.usage) ? m.usage : null
      const used = u ? tokens(u.input_tokens) + tokens(u.cache_creation_input_tokens) + tokens(u.cache_read_input_tokens) : 0
      // What the program itself puts there, such as a network error, has used nothing.
      if (used) return { used: Math.min(used, TOKENS_MAX) }
    } else {
      if (d.type === 'compacted') return null
      const info = d.type === 'event_msg' && isObject(d.payload) && d.payload.type === 'token_count' && isObject(d.payload.info) ? d.payload.info : null
      const used = info && isObject(info.last_token_usage) ? tokens(info.last_token_usage.total_tokens) : 0
      if (info && used) return withMax(used, tokens(info.model_context_window))
    }
  }
  return undefined
}
/** A window smaller than what is in it is not this one's. */
export const withMax = (used: number, max: number): ContextUse => ({ used: Math.min(used, TOKENS_MAX), ...(max >= used && max <= TOKENS_MAX ? { max } : {}) })

async function tail(f: FileHandle, size: number, length: number): Promise<string[]> {
  const from = Math.max(0, size - length), { bytesRead, buffer } = await f.read(Buffer.alloc(size - from), 0, size - from, from)
  const lines = buffer.toString('utf8', 0, bytesRead).split('\n')
  // The first one began before.
  return from ? lines.slice(1) : lines
}

/** From what Claude Code gives to its status line, as long as that is of this session. */
async function sizeInStatus(file: string, session: string): Promise<number> {
  try {
    const d: unknown = JSON.parse(await readFile(file, 'utf8'))
    return isObject(d) && d.session_id === session && isObject(d.context_window) ? tokens(d.context_window.context_window_size) : 0
  } catch { return 0 }
}

/** The size of the window of the Claude Code session whose record this is; 0: nothing tells it. */
export async function windowOf(windows: string, file: string, status?: string): Promise<number> {
  const id = path.basename(file, '.jsonl')
  const max = /^[\w-]{8,64}$/.test(id) ? await readFile(path.join(windows, id), 'utf8').then((t) => /^\d{1,9}\s*$/.test(t) ? Number(t) : 0, () => 0) : 0
  return max || (status ? await sizeInStatus(status, id) : 0)
}

/**
 * windows: where Haszno's status line notes the size of each Claude Code session's window (claude-install.sh), by the session's id.
 * status: the file the status line of this one is kept in, where the app itself has started it: that one does not run the owner's.
 */
export function createContextReader(windows: string): (file: string, kind: 'claude' | 'codex', status?: string) => Promise<ContextUse | undefined> {
  const known = new Map<string, { size: number; at: number; use: ContextUse | undefined }>()
  return async (file, kind, status) => {
    const { size, mtimeMs: at } = await stat(file), last = known.get(file)
    let use = last?.use
    if (last?.size !== size || last.at !== at) {
      const f = await open(file, 'r')
      try {
        let found: ContextUse | null | undefined
        for (const length of TAILS) {
          found = contextIn(await tail(f, size, length), kind)
          if (found !== undefined || length >= size) break
        }
        use = found ?? undefined
      } finally { await f.close() }
      if (known.size > 100) known.clear()
      known.set(file, { size, at, use })
    }
    if (!use || kind === 'codex') return use
    return withMax(use.used, await windowOf(windows, file, status))
  }
}

/** The tool that has been called and has not come back: undefined when there is none. Of several at once the newest. */
export function toolIn(lines: readonly string[], kind: 'claude' | 'codex'): string | undefined {
  const back = new Set<unknown>()
  /** Claude Code writes the parts of one answer on lines of their own. */
  let answer: unknown
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!
    if (!(kind === 'claude' ? /"type":"(?:user|assistant)"/ : /"type":"(?:response_item|event_msg)"/).test(line)) continue
    const d = parsed(line)
    if (!d || d.isSidechain) continue
    if (kind === 'claude') {
      const m = isObject(d.message) ? d.message : null, parts = (Array.isArray(m?.content) ? m.content as unknown[] : []).filter(isObject)
      if (d.type === 'user') {
        const results = parts.filter((p) => p.type === 'tool_result')
        // Its own words, or what stopped it: what was called before is over.
        if (!results.length) { if (d.isMeta) continue; return undefined }
        for (const p of results) back.add(p.tool_use_id)
      } else if (d.type === 'assistant') {
        if (answer !== undefined && answer !== m?.id) return undefined
        answer = m?.id ?? null
        for (const p of parts.reverse()) if (p.type === 'tool_use' && !back.has(p.id)) return nameOf(p.name)
      }
    } else {
      const p = isObject(d.payload) ? d.payload : null, type = p?.type
      if (!p || typeof type !== 'string') continue
      if (/^(?:function|custom_tool)_call_output$/.test(type)) back.add(p.call_id)
      else if (/^(?:function|custom_tool|local_shell)_call$/.test(type)) { if (!back.has(p.call_id)) return nameOf(type === 'local_shell_call' ? 'shell' : p.name) }
      else if (type === 'message' || /^(?:user_message|agent_message|(?:task|turn)_(?:started|complete|aborted))$/.test(type)) return undefined
    }
  }
  return undefined
}
/** A tool that was called and has not come back, as far as „Automata mód” has to know it (auto.ts). */
export interface Call {
  /** The whole command of a shell call, with nothing beside it that changes how it runs. */
  command?: string
  /** What the agent wrote to it for its owner. */
  note?: string
  /** Where it would run. */
  folder?: string
  /** The choices the agent puts before its owner. */
  questions?: { header: string; question: string; options: { label: string; description: string }[] }[]
}
const text = (v: unknown): string => typeof v === 'string' ? v : ''
const absolute = (v: unknown): { folder?: string } => typeof v === 'string' && path.isAbsolute(v) ? { folder: v } : {}
/** All calls that have not come back; null: these lines do not tell. */
export function callsIn(lines: readonly string[], kind: 'claude' | 'codex'): Call[] | null {
  const back = new Set<unknown>(), calls: Call[] = []
  let answer: unknown
  /** Of Codex: found, but not yet where they run. */
  let open = false
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!
    if (!(kind === 'claude' ? /"type":"(?:user|assistant)"/ : /"type":"(?:response_item|event_msg|turn_context)"/).test(line)) continue
    const d = parsed(line)
    // The newest line may still be being written: then it says nothing for certain.
    if (!d) return null
    if (kind === 'claude') {
      if (d.isSidechain) continue
      const m = isObject(d.message) ? d.message : null, parts = (Array.isArray(m?.content) ? m.content as unknown[] : []).filter(isObject)
      if (d.type === 'user') {
        const results = parts.filter((p) => p.type === 'tool_result')
        if (!results.length) { if (d.isMeta) continue; return calls }
        for (const p of results) back.add(p.tool_use_id)
      } else if (d.type === 'assistant') {
        if (answer !== undefined && answer !== m?.id) return calls
        answer = m?.id ?? null
        for (const p of parts) if (p.type === 'tool_use' && !back.has(p.id)) calls.push(claudeCall(p, d.cwd))
      }
      continue
    }
    const p = isObject(d.payload) ? d.payload : null, type = p?.type
    if (!p) continue
    if (d.type === 'turn_context') return calls.map((c) => c.command && !c.folder ? { ...c, ...absolute(p.cwd) } : c)
    if (open || typeof type !== 'string') continue
    if (/^(?:function|custom_tool)_call_output$/.test(type)) back.add(p.call_id)
    else if (/^(?:function|custom_tool|local_shell)_call$/.test(type)) { if (!back.has(p.call_id)) calls.push(codexCall(p)) }
    else if (type === 'message' || /^(?:user_message|agent_message|(?:task|turn)_(?:started|complete|aborted))$/.test(type)) { if (!calls.length) return calls; open = true }
  }
  return calls
}
function claudeCall(p: Record<string, unknown>, cwd: unknown): Call {
  const input = isObject(p.input) ? p.input : {}
  // Another field, such as the one that switches its sandbox off, makes it another command than what is read here.
  if (p.name === 'Bash') return typeof input.command === 'string' && Object.keys(input).every((k) => /^(?:command|description|timeout|run_in_background)$/.test(k)) ? { command: input.command, note: text(input.description), ...absolute(cwd) } : {}
  if (p.name !== 'AskUserQuestion' || !Array.isArray(input.questions)) return {}
  return { questions: input.questions.filter(isObject).filter((q) => q.multiSelect !== true).map((q) => ({ header: text(q.header), question: text(q.question), options: (Array.isArray(q.options) ? q.options : []).filter(isObject).map((o) => ({ label: text(o.label), description: text(o.description) })) })) }
}
/** Only its plain call: a program of its own may put its commands together while it runs. */
function codexCall(p: Record<string, unknown>): Call {
  if (p.type !== 'function_call' || p.name !== 'exec_command') return {}
  const input = parsed(text(p.arguments))
  if (!input || typeof input.cmd !== 'string' || !Object.keys(input).every((k) => /^(?:cmd|workdir|yield_time_ms|max_output_tokens|sandbox_permissions|justification|prefix_rule)$/.test(k))) return {}
  if (input.workdir !== undefined && !absolute(input.workdir).folder) return {}
  return { command: input.cmd, note: text(input.justification), ...absolute(input.workdir) }
}
/** Read anew each time: a permission hangs on it. */
export async function readCalls(file: string, kind: 'claude' | 'codex'): Promise<Call[] | null> {
  const f = await open(file, 'r')
  try { return callsIn(await tail(f, (await f.stat()).size, TAILS[1]!), kind) } finally { await f.close() }
}
/** As the server takes it. */
export const nameOf = (v: unknown): string | undefined => typeof v === 'string' && /^[A-Za-z][\w.-]{0,119}$/.test(v) ? v : undefined

/** The end of a record is read anew only when it has grown. */
export function createToolReader(): (file: string, kind: 'claude' | 'codex') => Promise<string | undefined> {
  const known = new Map<string, { size: number; at: number; tool: string | undefined }>()
  return async (file, kind) => {
    const { size, mtimeMs: at } = await stat(file), last = known.get(file)
    if (last?.size === size && last.at === at) return last.tool
    const f = await open(file, 'r')
    try {
      const tool = toolIn(await tail(f, size, TAILS[0]!), kind)
      if (known.size > 100) known.clear()
      known.set(file, { size, at, tool })
      return tool
    } finally { await f.close() }
  }
}

/** Of the panels, read in the background a few at a time: the phone never waits for it. */
export function createContexts<T extends { id: string }, V = ContextUse>(deps: { read(a: T): Promise<V | undefined>; now(): number; /** So long what was read counts as new. */ freshMs?: number }) {
  const freshMs = deps.freshMs ?? FRESH_MS
  const kept = new Map<string, { at: number; use: V | undefined }>()
  const reading = new Set<string>()
  return {
    /** list: with a key each, which is another one when another agent runs in the same panel. */
    refresh(list: readonly { key: string; agent: T }[]): void {
      for (const key of kept.keys()) if (!list.some((x) => x.key === key)) kept.delete(key)
      const old = list.filter(({ key }) => !reading.has(key) && deps.now() - (kept.get(key)?.at ?? -Infinity) >= freshMs)
        .sort((a, b) => (kept.get(a.key)?.at ?? 0) - (kept.get(b.key)?.at ?? 0))
      for (const { key, agent } of old.slice(0, Math.max(0, AT_ONCE - reading.size))) {
        reading.add(key)
        void deps.read(agent).catch(() => undefined).then((use) => { kept.set(key, { at: deps.now(), use }) }).finally(() => reading.delete(key))
      }
    },
    last: (key: string): V | undefined => kept.get(key)?.use
  }
}
