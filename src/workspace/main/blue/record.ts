// The conversation of the Claude Code or Codex that runs in a panel, from the program's own record of it. Which record is
// asked of the running process, never guessed by folder or time: several panels often work in one folder. Where it cannot
// be found for certain, what stands on the screen is all there is. Everything here only reads.
import { open, readdir, readFile, readlink, stat } from 'node:fs/promises'
import * as path from 'node:path'
import { fitChat, screenChat, type Chat } from './chat'
import { isObject } from './logic'
import type { MachineAgent } from './machine'
import { accountsDir } from './programs'
import { claudeItems, codexItems } from './record-parse'

/** So much of the end of a record is read; a long day makes tens of megabytes. */
const TAIL = 2 * 1024 * 1024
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
}
export interface Records {
  /** Throws only when not even the screen can be read. The same object while nothing has changed. */
  chat(a: MachineAgent): Promise<Chat>
}

export function createRecords(deps: RecordDeps): Records {
  const { home, now = Date.now, proc = process.platform === 'linux' ? '/proc' : null } = deps
  const found = new Map<string, { at: number; file: string }>()
  const kept = new Map<string, { stamp: string; chat: Chat }>()

  async function children(pid: number): Promise<number[]> {
    const threads = await readdir(`${proc}/${pid}/task`).catch((): string[] => [])
    const lists = await Promise.all(threads.map((t) => readFile(`${proc}/${pid}/task/${t}/children`, 'utf8').catch(() => '')))
    return lists.join(' ').split(/\s+/).filter(Boolean).map(Number)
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
    // Left behind by another process that had the same number.
    const begun = proc && typeof s.procStart === 'string' && /^\d+$/.test(s.procStart) ? (await readFile(`${proc}/${pid}/stat`, 'utf8')).replace(/^.*\)\s+/s, '').split(' ')[19] : undefined
    return begun && begun !== s.procStart ? null : { dir, id: s.sessionId, since: Number(s.startedAt) || 0 }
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
  async function claudeRecord(pid: number, deep = 0): Promise<string | null> {
    const sessions = (await Promise.all((await settingsOf(pid)).map((dir) => sessionOf(pid, dir).catch(() => null)))).filter((s) => s !== null)
    const session = sessions.sort((a, b) => b.since - a.since)[0]
    if (session) return recordOf(session)
    // A script of the owner's around it: the program is what the script has started.
    if (!proc || deep > 1 || !/^(?:ba|da|z)?sh$/.test((await readFile(`${proc}/${pid}/comm`, 'utf8')).trim())) return null
    for (const child of await children(pid)) {
      const file = await claudeRecord(child, deep + 1).catch(() => null)
      if (file) return file
    }
    return null
  }

  // ── Codex ─────────────────────────────────────────────────────────────────

  const rolloutsOf = async (pid: number): Promise<string[]> => {
    const fds = await readdir(`${proc}/${pid}/fd`).catch((): string[] => [])
    return (await Promise.all(fds.map((fd) => readlink(`${proc}/${pid}/fd/${fd}`).catch(() => '')))).filter((f) => ROLLOUT.test(f))
  }
  /** A helper of the conversation keeps a record of its own; its first line says so. */
  const isHelper = async (file: string): Promise<boolean> => /"source":\s*\{\s*"sub_?agent"/i.test((await part(file, 0, 256 * 1024)).split('\n', 1)[0] ?? '')
  /** The one the process holds open. From npm the process is a script around the real program. */
  async function codexRecord(pid: number): Promise<string | null> {
    for (let level = [pid], deep = 0; proc && level.length && deep < 4; deep++) {
      const files = [...new Set((await Promise.all(level.map(rolloutsOf))).flat())]
      if (files.length === 1) return files[0]!
      if (files.length) {
        const main = (await Promise.all(files.map(async (f) => await isHelper(f) ? [] : [f]))).flat()
        return main.length === 1 ? main[0]! : null
      }
      level = (await Promise.all(level.map(children))).flat().slice(0, 50)
    }
    return null
  }

  // ── Reading ───────────────────────────────────────────────────────────────

  async function part(file: string, from: number, length: number): Promise<string> {
    const f = await open(file, 'r')
    try {
      const { bytesRead, buffer } = await f.read(Buffer.alloc(length), 0, length, from)
      return buffer.toString('utf8', 0, bytesRead)
    } finally { await f.close() }
  }
  async function fromRecord(a: MachineAgent, file: string): Promise<Chat | null> {
    const s = await stat(file)
    const stamp = JSON.stringify([file, s.size, s.mtimeMs]), known = kept.get(a.id)
    if (known?.stamp === stamp) return known.chat
    const from = Math.max(0, s.size - TAIL)
    const text = await part(file, from, Math.min(s.size, TAIL))
    // The line it was cut in goes; one that is still being written does not parse and comes with the next look.
    const lines = (from ? text.slice(text.indexOf('\n') + 1) : text).split('\n')
    const items = (a.kind === 'codex' ? codexItems : claudeItems)(lines, a.own === true && from === 0)
    const chat = fitChat('record', items, from > 0)
    kept.delete(a.id)
    kept.set(a.id, { stamp, chat })
    for (const id of [...kept.keys()].slice(0, -KEPT)) kept.delete(id)
    return chat
  }

  return {
    async chat(a) {
      const file = a.pid === undefined || a.kind === 'worker' ? null : await (a.kind === 'codex' ? codexRecord(a.pid) : claudeRecord(a.pid)).catch(() => null)
      const chat = file && await fromRecord(a, file).catch(() => null)
      return chat && chat.items.length ? chat : screenChat(await deps.read(a.id))
    }
  }
}
