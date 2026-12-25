// The conversation of the Claude Code or Codex that runs in a panel, from the program's own record of it. Which record is
// asked of the running process, never guessed by folder or time: several panels often work in one folder. Where it cannot
// be found for certain, what stands on the screen is all there is. Everything here only reads.
import { execFile } from 'node:child_process'
import { open, readdir, readFile, readlink, stat, type FileHandle } from 'node:fs/promises'
import * as path from 'node:path'
import { fitChat, ITEMS_MAX, screenChat, type Chat } from './chat'
import { isObject } from './logic'
import type { MachineAgent } from './machine'
import { accountsDir } from './programs'
import { claudeTalk, codexTalk, type Talk } from './record-parse'

/** A record is read from its end back in pieces of this size, until there are enough items; a long day makes tens of megabytes. */
const PIECE = 1024 * 1024
const READ_MAX = 16 * PIECE
/** A longer line, of large pictures, is passed over. */
const LINE_MAX = 4 * PIECE
/** The system tells when a process began by the second, and the program notes it a little later. */
const BORN_MS = 10_000
/** Where a session's record was found is believed so long: it can go on in another folder. */
const FOUND_MS = 60_000
/** The phone looks at a few chats at most. */
const KEPT = 4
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
}
export interface Records {
  /** Throws only when not even the screen can be read. The same object while nothing has changed. */
  chat(a: MachineAgent): Promise<Chat>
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
/** What was read of a panel's record so far. */
interface Reading { file: string; ino: number; size: number; at: number; /** Up to here it was read. */ end: number; /** The last bytes before that: a file written anew is another one. */ tie: Buffer; talk: Talk; more: boolean; chat: Chat }

export function createRecords(deps: RecordDeps): Records {
  const { home, now = Date.now, proc = process.platform === 'linux' ? '/proc' : null, born = bornBy } = deps
  const found = new Map<string, { at: number; file: string }>()
  const kept = new Map<string, Reading>()

  async function children(pid: number): Promise<number[]> {
    const threads = await readdir(`${proc}/${pid}/task`).catch((): string[] => [])
    const lists = await Promise.all(threads.map((t) => readFile(`${proc}/${pid}/task/${t}/children`, 'utf8').catch(() => '')))
    return lists.join(' ').split(/\s+/).filter(Boolean).map(Number)
  }
  /** A script around the real program: the owner's, or npm's. What the program itself has started is none, whatever that runs. */
  async function isWrapper(pid: number, by: RegExp, name: RegExp): Promise<boolean> {
    const [first = '', second = ''] = (await readFile(`${proc}/${pid}/cmdline`, 'utf8')).split('\0').map((a) => path.basename(a))
    return by.test(first) && name.test(second)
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
  /** The one the process holds open. */
  async function codexRecord(pid: number, deep = 0): Promise<string | null> {
    const files = [...new Set(await rolloutsOf(pid))]
    const main = (await Promise.all(files.map(async (f) => await isHelper(f) ? [] : [f]))).flat()
    if (files.length || !proc || deep > 2 || !await isWrapper(pid, /^(?:node|bun|(?:ba|da|z)?sh)$/, /^codex(?:\.m?js)?$/)) return main.length === 1 ? main[0]! : null
    const inside = (await Promise.all((await children(pid)).slice(0, 50).map((child) => codexRecord(child, deep + 1).catch(() => null)))).filter((f) => f !== null)
    return inside.length === 1 ? inside[0]! : null
  }

  // ── Reading ───────────────────────────────────────────────────────────────

  /** The last lines, oldest first, as many as make a chat. from: where they begin; end: where the reading goes on. */
  async function lastLines(f: FileHandle, size: number, talk: () => Talk): Promise<{ parts: string[][]; from: number; end: number }> {
    const parts: string[][] = []
    let from = size, end = size, items = 0
    /** The end of a line that begins in an earlier piece; null when it is too long. */
    let rest: Buffer | null = Buffer.alloc(0)
    while (from > 0 && size - from < READ_MAX && items < ITEMS_MAX) {
      const at = Math.max(0, from - PIECE), piece = await bytes(f, at, from - at), first = at ? piece.indexOf(10) + 1 : 0
      from = at
      if (at && !first) { rest = rest && rest.length + piece.length <= LINE_MAX ? Buffer.concat([piece, rest]) : null; continue }
      const { lines, used } = linesOf(rest ? Buffer.concat([piece.subarray(first), rest]) : piece.subarray(first, piece.lastIndexOf(10) + 1))
      if (!parts.length) end = at + first + used
      parts.unshift(lines)
      const some = talk()
      some.add(lines)
      items += some.items().length
      rest = piece.subarray(0, first)
    }
    return { parts, from, end }
  }
  /** When the first of these lines was written that says so. */
  const writtenAt = (lines: readonly string[] = []): number => Date.parse(lines.slice(0, 50).flatMap((l) => /"timestamp":"([^"]{1,40})"/.exec(l)?.[1] ?? [])[0] ?? '')

  async function fromRecord(a: MachineAgent, file: string, since: () => Promise<number | null>): Promise<Chat> {
    const { size, mtimeMs: at, ino } = await stat(file), last = kept.get(a.id), same = last?.file === file && last.ino === ino ? last : undefined
    if (same?.size === size && same.at === at) return same.chat
    const f = await open(file, 'r')
    try {
      let known = same && size >= same.end && size - same.end <= LINE_MAX ? same : undefined
      if (known) {
        const { tie } = known, grown = await bytes(f, known.end - tie.length, size - known.end + tie.length)
        if (grown.subarray(0, tie.length).equals(tie)) {
          const { lines, used } = linesOf(grown.subarray(tie.length))
          known.talk.add(lines)
          known.end += used
        } else known = undefined
      }
      if (!known) {
        const start = a.kind === 'codex' ? codexTalk : claudeTalk
        const { parts, from, end } = await lastLines(f, size, start)
        // A conversation from before this process was taken up again: its first words are not BLUE's.
        const opened = a.own === true && !from && !(writtenAt(parts[0]) < (await since() ?? 0) - BORN_MS)
        known = { file, ino, size, at, end, tie: Buffer.alloc(0), talk: start(opened), more: from > 0, chat: { source: 'record', items: [] } }
        // One after another, with the app's other work in between.
        for (const lines of parts) { known.talk.add(lines); await new Promise((done) => setImmediate(done)) }
      }
      Object.assign(known, { size, at, tie: await bytes(f, Math.max(0, known.end - 64), Math.min(64, known.end)), chat: fitChat('record', known.talk.items(), known.more) })
      kept.delete(a.id)
      kept.set(a.id, known)
      for (const id of [...kept.keys()].slice(0, -KEPT)) kept.delete(id)
      return known.chat
    } finally { await f.close() }
  }

  return {
    async chat(a) {
      const { pid } = a
      const record = pid === undefined || a.kind === 'worker' ? null : await (a.kind === 'codex' ? codexRecord(pid).then((file) => file && { file, since: null }) : claudeRecord(pid)).catch(() => null)
      const chat = record && await fromRecord(a, record.file, async () => record.since || await born(pid!)).catch(() => null)
      return chat && chat.items.length ? chat : screenChat(await deps.read(a.id))
    }
  }
}
