// How full the context of a Claude Code or Codex is, from the program's own record: two numbers, never a word of what was said.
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
const withMax = (used: number, max: number): ContextUse => ({ used: Math.min(used, TOKENS_MAX), ...(max >= used && max <= TOKENS_MAX ? { max } : {}) })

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
    const id = path.basename(file, '.jsonl')
    const max = /^[\w-]{8,64}$/.test(id) ? await readFile(path.join(windows, id), 'utf8').then((t) => /^\d{1,9}\s*$/.test(t) ? Number(t) : 0, () => 0) : 0
    return withMax(use.used, max || (status ? await sizeInStatus(status, id) : 0))
  }
}

/** Of the panels, read in the background a few at a time: the phone never waits for it. */
export function createContexts<T extends { id: string }>(deps: { read(a: T): Promise<ContextUse | undefined>; now(): number }) {
  const kept = new Map<string, { at: number; use: ContextUse | undefined }>()
  const reading = new Set<string>()
  return {
    /** list: with a key each, which is another one when another agent runs in the same panel. */
    refresh(list: readonly { key: string; agent: T }[]): void {
      for (const key of kept.keys()) if (!list.some((x) => x.key === key)) kept.delete(key)
      const old = list.filter(({ key }) => !reading.has(key) && deps.now() - (kept.get(key)?.at ?? -Infinity) >= FRESH_MS)
        .sort((a, b) => (kept.get(a.key)?.at ?? 0) - (kept.get(b.key)?.at ?? 0))
      for (const { key, agent } of old.slice(0, Math.max(0, AT_ONCE - reading.size))) {
        reading.add(key)
        void deps.read(agent).catch(() => undefined).then((use) => { kept.set(key, { at: deps.now(), use }) }).finally(() => reading.delete(key))
      }
    },
    last: (key: string): ContextUse | undefined => kept.get(key)?.use
  }
}
