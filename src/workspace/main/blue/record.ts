// The conversation of the Claude Code or Codex that runs in a panel, from the program's own record of it. Which record is
// asked of the running process, never guessed by folder or time: several panels often work in one folder. Where it cannot
// be found for certain, what stands on the screen is all there is. Everything here only reads.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { open, readdir, readFile, readlink, stat, type FileHandle } from 'node:fs/promises'
import * as path from 'node:path'
import { cleanFirst, fitChat, ITEMS_MAX, screenChat, type Chat, type ChatItem } from './chat'
import { createContextReader, createToolReader, readCalls, type Call, type ContextUse } from './context'
import { createPlaces } from './edited-file'
import { isObject } from './logic'
import type { MachineAgent } from './machine'
import { accountsDir } from './programs'
import { claudeTalk, codexTalk, type Talk } from './record-parse'

/** A record is read from its end back in pieces of this size, until there are enough items; a long day makes tens of megabytes. */
const PIECE = 1024 * 1024
const READ_MAX = 16 * PIECE
/** A longer line, of large pictures, is passed over. */
const LINE_MAX = 4 * PIECE
/** So much after a page of earlier items is looked at for how the tools in it ended. */
const AHEAD = 256 * 1024
/** The system tells when a process began by the second, and the program notes it a little later. */
const BORN_MS = 10_000
/** Where a session's record was found is believed so long: it can go on in another folder. */
const FOUND_MS = 60_000
/** So long the app's other work waits for the reading of a record, as far as one line and one item allow. */
const HOLD_MS = 40
/** The phone looks at a few chats at most. */
const KEPT = 4
/** A helper's own record is read whole, up to this size; of a longer one it is assumed that it has edited files. */
const HELPER_MAX = 8 * PIECE
/** The calls in such a record, and those of them that only look. Any other may have edited a file: a shell, a connected server, a helper
 *  of its own, a tool that is not known here. In a text the quotes would have a sign before them. */
const CALLS = /"type"\s*:\s*"tool_use"/g
const LOOKS = /"type":"tool_use","id":"[^"]*","name":"(?:Read|Grep|Glob|LS|LSP|NotebookRead|WebFetch|WebSearch|ToolSearch|TodoWrite|TaskCreate|TaskGet|TaskList|TaskUpdate|SubagentHandback|StructuredOutput)"/g
const onlyLooked = (record: string): boolean => record.match(CALLS)?.length === record.match(LOOKS)?.length
/** What Codex calls its records. */
const ROLLOUT = /(?:^|\/)rollout-[^/]+\.jsonl$/

export interface RecordDeps {
  /** The owner's home folder. */
  home: string
  /** What stands on a panel's screen, without keys (machine.read). */
  read(id: string): Promise<string>
  now?(): number
  /** Where the system tells of its processes; null: nowhere (macOS). */
  proc?: string | null
  /** When a process began; null: there is no telling. */
  born?(pid: number): Promise<number | null>
  /** Where the sizes of Claude Code's context windows are noted (context.ts). */
  windows?: string
}
export interface Records {
  /** Throws only when not even the screen can be read. The same object while nothing has changed. */
  chat(a: MachineAgent): Promise<Chat>
  /** What stands before that mark (`before` of a chat of this agent), as much as makes a chat. */
  older(a: MachineAgent, mark: string): Promise<Chat>
  /** How full its context is; undefined: there is no telling. */
  context(a: MachineAgent): Promise<ContextUse | undefined>
  /** The name of the tool it is in now; undefined: none, or there is no telling. */
  tool(a: MachineAgent): Promise<string | undefined>
  /** The calls that have not come back, whole; null: there is no telling. */
  calls(a: MachineAgent): Promise<Call[] | null>
  /** Which record is its own, and those of Codex's helpers, which its process holds open too. Empty: there is no telling. */
  files(a: MachineAgent): Promise<{ file: string; helper?: true }[]>
}

const bornBy = (pid: number): Promise<number | null> => new Promise((done) => {
  execFile('ps', ['-o', 'lstart=', '-p', String(pid)], { env: { ...process.env, LC_ALL: 'C' }, timeout: 5000, windowsHide: true }, (err, out) => { const at = err ? NaN : Date.parse(out.trim()); done(Number.isNaN(at) ? null : at) })
})
/** Whole lines, and how many bytes they are. The last one may still be being written: without its line break it counts only when it is complete. */
function linesOf(b: Buffer): { lines: string[]; used: number } {
  const used = b.lastIndexOf(10) + 1, lines = b.toString('utf8', 0, used).split('\n'), rest = b.toString('utf8', used)
  try { if (rest) { JSON.parse(rest); return { lines: [...lines, rest], used: b.length } } } catch { /* it comes with the next look */ }
  return { lines, used }
}
async function bytes(f: FileHandle, from: number, length: number): Promise<Buffer> {
  const { bytesRead, buffer } = await f.read(Buffer.alloc(length), 0, length, from)
  return buffer.subarray(0, bytesRead)
}
/** Some lines of a record, and the byte the first one begins at. */
interface Part { lines: string[]; at: number }
/** Asked between two pieces of work: lets the app do its other work when this one has held it up for long enough. */
function breather(): () => Promise<void> | null {
  let since = performance.now()
  return () => performance.now() - since < HOLD_MS ? null : new Promise((done) => setImmediate(() => { since = performance.now(); done() }))
}
/** all: none of the old items is let go. */
async function feed(talk: Talk, { lines, at }: Part, all = false): Promise<void> {
  const pause = breather()
  for (const line of lines) { at = talk.add([line], at, all); await pause() }
}
/** Options of Codex that take the next word; that one is no subcommand. */
const TAKES = /^(?:-[cmpsaCi]|--(?:config|model|profile|sandbox|ask-for-approval|cd|add-dir|image|enable|disable|remote|remote-auth-token-env|local-provider))$/

/** The mark no longer fits: another conversation, or a record written anew. */
const NO_WAY_BACK: Chat = { source: 'record', items: [], more: true }
const hash = (v: string | Buffer): string => createHash('sha256').update(v).digest('hex').slice(0, 12)
/** Of a line, enough to know it again. */
const HEAD = 512
async function headOf(f: FileHandle, at: number): Promise<string> {
  const head = await bytes(f, at, HEAD), end = head.indexOf(10)
  return hash(end < 0 ? head : head.subarray(0, end))
}
/** Where the ones before go on: which record, the byte a line begins at, and how that line begins. All of it is in the mark: nothing is kept here for it. */
const markOf = async (f: FileHandle, file: string, at: number): Promise<string> => `${hash(file)}-${at.toString(36)}-${await headOf(f, at)}`

/** What was read of a panel's record so far. */
interface Reading { file: string; ino: number; size: number; at: number; /** Up to here it was read. */ end: number; /** The last bytes before that: a file written anew is another one. */ tie: Buffer; talk: Talk; more: boolean; chat: Chat }

export function createRecords(deps: RecordDeps): Records {
  const { home, now = Date.now, proc = process.platform === 'linux' ? '/proc' : null, born = bornBy } = deps
  const found = new Map<string, { at: number; file: string }>()
  const contextOf = createContextReader(deps.windows ?? path.join(home, '.config', 'haszno', 'context-window'))
  const toolOf = createToolReader()
  const placesOf = createPlaces(home)
  /** By the file of a helper's record: how large it was, and that nothing was edited up to there. */
  const idle = new Map<string, number>()
  const kept = new Map<string, Reading>()
  const turns = new Map<string, Promise<unknown>>()
  /** What was read of a panel is one state: two that ask at the same time read it one after the other. */
  function inTurn<T>(id: string, work: () => Promise<T>): Promise<T> {
    const mine = (turns.get(id) ?? Promise.resolve()).then(work, work), over = (): void => { if (turns.get(id) === mine) turns.delete(id) }
    turns.set(id, mine)
    mine.then(over, over)
    return mine
  }

  async function children(pid: number): Promise<number[]> {
    const threads = await readdir(`${proc}/${pid}/task`).catch((): string[] => [])
    const lists = await Promise.all(threads.map((t) => readFile(`${proc}/${pid}/task/${t}/children`, 'utf8').catch(() => '')))
    return lists.join(' ').split(/\s+/).filter(Boolean).map(Number)
  }
  /** A script around the real program: the owner's, or npm's. What the program itself has started is none, whatever that runs. */
  async function isWrapper(pid: number, by: RegExp, name: RegExp): Promise<boolean> {
    const [first = '', ...rest] = (await readFile(`${proc}/${pid}/cmdline`, 'utf8')).split('\0'), at = rest.findIndex((a) => !a.startsWith('-'))
    // Its own options may stand before the script (#!/bin/bash -e), but none by which it runs a text instead.
    const aText = /^(?:node|bun)$/.test(path.basename(first)) ? /^(?:-[ep]|--(?:eval|print))/ : /^-\w*c/
    return by.test(path.basename(first)) && at >= 0 && name.test(path.basename(rest[at]!)) && !rest.slice(0, at).some((a) => aText.test(a))
  }

  // ── Claude Code ───────────────────────────────────────────────────────────

  /** The settings folder it was started with. Where a process does not tell, all that are known. */
  async function settingsOf(pid: number): Promise<string[]> {
    const standard = path.join(home, '.claude')
    if (proc) {
      // Only this one variable is taken out of its environment.
      const line = (await readFile(`${proc}/${pid}/environ`, 'utf8')).split('\0').find((l) => l.startsWith('CLAUDE_CONFIG_DIR='))
      const dir = line?.slice('CLAUDE_CONFIG_DIR='.length)
      return [dir && path.isAbsolute(dir) ? dir : standard]
    }
    const accounts = accountsDir({ HOME: home }), sessions = `${accounts}-sessions`
    const inside = async (dir: string): Promise<string[]> => (await readdir(dir).catch((): string[] => [])).map((n) => path.join(dir, n))
    return [standard, ...await inside(accounts), ...(await Promise.all((await inside(sessions)).map(inside))).flat()]
  }
  /** The session the process says it is in now: /clear and /resume change it. */
  async function sessionOf(pid: number, dir: string): Promise<{ dir: string; id: string; since: number } | null> {
    const s: unknown = JSON.parse(await readFile(path.join(dir, 'sessions', `${pid}.json`), 'utf8'))
    if (!isObject(s) || s.pid !== pid || typeof s.sessionId !== 'string' || !/^[\w-]{8,64}$/.test(s.sessionId)) return null
    const since = Number(s.startedAt) || 0
    // Left behind by another process that had the same number: that one began earlier.
    const same = proc && typeof s.procStart === 'string' && /^\d+$/.test(s.procStart)
      ? (await readFile(`${proc}/${pid}/stat`, 'utf8')).replace(/^.*\)\s+/s, '').split(' ')[19] === s.procStart
      : since >= (await born(pid) ?? Infinity) - BORN_MS
    return same ? { dir, id: s.sessionId, since } : null
  }
  /** The folder's name is made of the project's path, in more than one way over the versions: the file is looked for in all of them. */
  async function recordOf({ dir, id }: { dir: string; id: string }): Promise<string | null> {
    const key = `${dir}\n${id}`, known = found.get(key)
    if (known && now() - known.at < FOUND_MS) return known.file
    const files = (await readdir(path.join(dir, 'projects'))).map((n) => path.join(dir, 'projects', n, `${id}.jsonl`))
    const there = (await Promise.all(files.map((file) => stat(file).then((s) => s.isFile() ? [{ file, at: s.mtimeMs }] : [], () => [])))).flat().sort((a, b) => b.at - a.at)[0]
    if (!there) return null
    if (found.size > 50) found.clear()
    found.set(key, { at: now(), file: there.file })
    return there.file
  }
  async function claudeRecord(pid: number, deep = 0): Promise<{ file: string; since: number } | null> {
    const sessions = (await Promise.all((await settingsOf(pid)).map((dir) => sessionOf(pid, dir).catch(() => null)))).filter((s) => s !== null)
    const session = sessions.sort((a, b) => b.since - a.since)[0]
    if (session) { const file = await recordOf(session); return file ? { file, since: session.since } : null }
    if (!proc || deep > 1 || !await isWrapper(pid, /^(?:ba|da|z)?sh$/, /^claude$/)) return null
    for (const child of await children(pid)) {
      const record = await claudeRecord(child, deep + 1).catch(() => null)
      if (record) return record
    }
    return null
  }

  // ── Codex ─────────────────────────────────────────────────────────────────

  const rolloutsOf = async (pid: number): Promise<string[]> => {
    const fds = await readdir(`${proc}/${pid}/fd`).catch((): string[] => [])
    return (await Promise.all(fds.map((fd) => readlink(`${proc}/${pid}/fd/${fd}`).catch(() => '')))).filter((f) => ROLLOUT.test(f))
  }
  /** A helper of the conversation keeps a record of its own; its first line says so. */
  async function isHelper(file: string): Promise<boolean> {
    const f = await open(file, 'r')
    try { return /"source":\s*\{\s*"sub_?agent"/i.test((await bytes(f, 0, 256 * 1024)).toString('utf8').split('\n', 1)[0] ?? '') } finally { await f.close() }
  }
  /** Since about 0.160 Codex runs a server that holds the conversations of every panel: what that has open says nothing about one of them. */
  async function isServer(pid: number): Promise<boolean> {
    const all = (await readFile(`${proc}/${pid}/cmdline`, 'utf8')).split('\0'), rest = all.slice(all.findIndex((a) => /^codex(?:\.m?js)?$/.test(path.basename(a))) + 1)
    // The first word that is neither an option nor belongs to one. An option nobody knows here is taken for one without a word: better the screen than another's words.
    return /^(?:app|mcp)-server$/.test(rest.find((a, i) => !a.startsWith('-') && !TAKES.test(rest[i - 1] ?? '')) ?? '')
  }
  /** The one the process holds open itself; a panel whose conversation is in the server shows its screen. BLUE opens its own without the server. */
  async function codexRecord(pid: number, deep = 0): Promise<{ file: string; /** The process that holds it open. */ holder: number } | null> {
    if (proc && await isServer(pid)) return null
    const files = [...new Set(await rolloutsOf(pid))]
    const main = (await Promise.all(files.map(async (f) => await isHelper(f) ? [] : [f]))).flat()
    if (files.length || !proc || deep > 2 || !await isWrapper(pid, /^(?:node|bun|(?:ba|da|z)?sh)$/, /^codex(?:\.m?js)?$/)) return main.length === 1 ? { file: main[0]!, holder: pid } : null
    const inside = (await Promise.all((await children(pid)).slice(0, 50).map((child) => codexRecord(child, deep + 1).catch(() => null)))).filter((f) => f !== null)
    return inside.length === 1 ? inside[0]! : null
  }

  // ── Reading ───────────────────────────────────────────────────────────────

  /** The last lines, oldest first, as many as make a chat. from: where they begin; end: where the reading goes on. */
  async function lastLines(f: FileHandle, size: number, talk: () => Talk): Promise<{ parts: Part[]; from: number; end: number }> {
    const parts: Part[] = []
    let from = size, end = size, items = 0
    /** The end of a line that begins in an earlier piece; null when it is too long. */
    let rest: Buffer | null = Buffer.alloc(0)
    while (from > 0 && size - from < READ_MAX && items < ITEMS_MAX) {
      const at = Math.max(0, from - PIECE), piece = await bytes(f, at, from - at), first = at ? piece.indexOf(10) + 1 : 0
      from = at
      if (at && !first) { rest = rest && rest.length + piece.length <= LINE_MAX ? Buffer.concat([piece, rest]) : null; continue }
      const { lines, used } = linesOf(rest ? Buffer.concat([piece.subarray(first), rest]) : piece.subarray(first, piece.lastIndexOf(10) + 1))
      if (!parts.length) end = at + first + used
      parts.unshift({ lines, at: at + first })
      const some = talk()
      await feed(some, { lines, at: at + first })
      items += some.items().length
      rest = piece.subarray(0, first)
    }
    return { parts, from, end }
  }
  /** When the first of these lines was written that says so. */
  const writtenAt = (lines: readonly string[] = []): number => Date.parse(lines.slice(0, 50).flatMap((l) => /"timestamp":"([^"]{1,40})"/.exec(l)?.[1] ?? [])[0] ?? '')

  async function talkOf(a: MachineAgent, parts: readonly Part[], from: number, start: typeof claudeTalk, since: () => Promise<number | null>): Promise<Talk> {
    // A conversation from before this process was taken up again: its first words are not BLUE's.
    const talk = start(a.own === true && !from && !(writtenAt(parts[0]?.lines) < (await since() ?? 0) - BORN_MS), placesOf(a.id))
    for (const part of parts) await feed(talk, part)
    return talk
  }
  /** What the record itself does not say: whether the program has been started anew since something went on in the background, and which
   *  of the helpers that are done have edited nothing. True: an item is another one now. */
  async function judge(a: MachineAgent, file: string, talk: Talk, since: () => Promise<number | null>): Promise<boolean> {
    if (a.kind !== 'claude') return false
    let other = talk.goesOn() && talk.startedAnew(await since() ?? 0)
    for (const { agent, item } of talk.helpers()) {
      if (item.state === 'working') continue
      const its = path.join(file.replace(/\.jsonl$/, ''), 'subagents', `agent-${agent}.jsonl`)
      const { size } = await stat(its).catch(() => ({ size: Infinity }))
      if (size <= HELPER_MAX && idle.get(its) !== size) {
        // One that was asked to go on may still edit something: it is read again when it has grown.
        idle.delete(its)
        if (await readFile(its, 'utf8').then(onlyLooked, () => false)) idle.set(its, size)
        if (idle.size > 500) idle.delete(idle.keys().next().value!)
      }
      const may = idle.get(its) !== size
      if (may === !!item.helpers) continue
      if (may) item.helpers = true; else delete item.helpers
      other = true
    }
    return other
  }
  /** As many as fit, with the mark for those before them. began: where the reading did, for when there is nothing to show. */
  async function marked(a: MachineAgent, f: FileHandle, file: string, talk: Talk, all: ChatItem[], more: boolean, began = 0): Promise<Chat> {
    // Codex notes most words twice, one line after the other. The reading may have begun between the two: the first comes with what is before.
    const items = more && a.kind === 'codex' && all.length > 1 ? all.slice(1) : all
    await cleanFirst(items, breather())
    const chat = fitChat('record', items, more), at = (i: ChatItem): number => talk.at(i.id)!
    if (!chat.more) return chat
    let shown = chat.items
    const first = shown[0], cut = first && items[items.findIndex((i) => i.id === first.id) - 1]
    // Cut in the middle of a line: all of that line comes with what is before.
    if (cut && at(cut) === at(first)) { const rest = shown.filter((i) => at(i) !== at(first)); if (rest.length) shown = rest }
    const from = shown[0] ? at(shown[0]) : began
    return { ...chat, items: shown, ...(from ? { before: await markOf(f, file, from) } : {}) }
  }

  async function before(a: MachineAgent, file: string, since: () => Promise<number | null>, mark: string): Promise<Chat> {
    const [name, where, head] = mark.split('-'), end = parseInt(where ?? '', 36), start = a.kind === 'codex' ? codexTalk : claudeTalk
    if (name !== hash(file) || !(end > 0)) return NO_WAY_BACK
    const f = await open(file, 'r')
    try {
      const { size } = await f.stat()
      if (end >= size || await headOf(f, end) !== head) return NO_WAY_BACK
      const { parts, from } = await lastLines(f, end, start)
      const began = parts[0]?.at ?? end
      // One line longer than all that is read at a time.
      if (from && began >= end) return NO_WAY_BACK
      const talk = await talkOf(a, parts, from, start, since)
      // How the tools ended stands after them.
      await feed(talk, { lines: linesOf(await bytes(f, end, AHEAD)).lines, at: end }, true)
      await judge(a, file, talk, since)
      // What still waits in the queue there stands on the page where it was taken in, or on the newest one.
      const items = talk.settled().filter((i) => talk.at(i.id)! < end)
        .map((i): ChatItem => i.kind === 'tool' && i.state === 'working' && end + AHEAD < size ? { ...i, state: 'done' } : i)
      return await marked(a, f, file, talk, items, from > 0, began)
    } finally { await f.close() }
  }

  async function fromRecord(a: MachineAgent, file: string, since: () => Promise<number | null>): Promise<Chat> {
    const { size, mtimeMs: at, ino } = await stat(file), last = kept.get(a.id), same = last?.file === file && last.ino === ino ? last : undefined
    if (same?.size === size && same.at === at && !await judge(a, file, same.talk, since)) return same.chat
    const f = await open(file, 'r')
    try {
      let known = same && size >= same.end && size - same.end <= LINE_MAX ? same : undefined
      if (known) {
        const { tie } = known, grown = await bytes(f, known.end - tie.length, size - known.end + tie.length)
        if (grown.subarray(0, tie.length).equals(tie)) {
          const { lines, used } = linesOf(grown.subarray(tie.length))
          await feed(known.talk, { lines, at: known.end })
          known.end += used
        } else known = undefined
      }
      if (!known) {
        const start = a.kind === 'codex' ? codexTalk : claudeTalk
        const { parts, from, end } = await lastLines(f, size, start)
        known = { file, ino, size, at, end, tie: Buffer.alloc(0), talk: await talkOf(a, parts, from, start, since), more: from > 0, chat: { source: 'record', items: [] } }
      }
      await judge(a, file, known.talk, since)
      Object.assign(known, { size, at, tie: await bytes(f, Math.max(0, known.end - 64), Math.min(64, known.end)), chat: await marked(a, f, file, known.talk, known.talk.items(), known.more) })
      kept.delete(a.id)
      kept.set(a.id, known)
      for (const id of [...kept.keys()].slice(0, -KEPT)) kept.delete(id)
      return known.chat
    } finally { await f.close() }
  }

  async function fileOf({ pid, kind }: MachineAgent): Promise<{ file: string; since: number | null; holder?: number } | null> {
    return pid === undefined || kind === 'worker' ? null : await (kind === 'codex' ? codexRecord(pid).then((r) => r && { ...r, since: null }) : claudeRecord(pid)).catch(() => null)
  }
  /** Null: there is no telling which one it is, or it cannot be read. */
  async function look(a: MachineAgent, read: (file: string, since: () => Promise<number | null>) => Promise<Chat>): Promise<Chat | null> {
    const record = await fileOf(a)
    return record ? await read(record.file, async () => record.since || await born(a.pid!)).catch(() => null) : null
  }
  return {
    async chat(a) {
      const chat = await inTurn(a.id, () => look(a, (file, since) => fromRecord(a, file, since)))
      return chat && chat.items.length ? chat : screenChat(await deps.read(a.id))
    },
    older: async (a, mark) => await look(a, (file, since) => before(a, file, since, mark)) ?? NO_WAY_BACK,
    async context(a) {
      const record = await fileOf(a)
      return record && a.kind !== 'worker' ? contextOf(record.file, a.kind) : undefined
    },
    async tool(a) {
      const record = await fileOf(a)
      return record && a.kind !== 'worker' ? toolOf(record.file, a.kind) : undefined
    },
    async calls(a) {
      const record = await fileOf(a)
      return record && a.kind !== 'worker' ? readCalls(record.file, a.kind) : null
    },
    async files(a) {
      const record = await fileOf(a)
      if (!record) return []
      const open = record.holder !== undefined ? [...new Set(await rolloutsOf(record.holder))].filter((file) => file !== record.file) : []
      return [{ file: record.file }, ...open.map((file) => ({ file, helper: true as const }))]
    }
  }
}
