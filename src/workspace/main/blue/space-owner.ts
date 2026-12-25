// Whose is a space of the agent browser, and is that agent still there? A tmux number alone proves nothing: after a restart tmux
// gives the same one out again. So the socket, the session and the time each program began are looked at together, and whatever
// stays open is "unknown", never "left behind".
import { execFile } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import * as path from 'node:path'

export interface PaneRef { id: string; socket: string }
export interface Proc {
  pid: number
  parent: number
  /** Milliseconds since 1970. */
  startedAt: number
  /** ego: a run of the agent browser. shell: also tmux itself. */
  kind: 'claude' | 'codex' | 'ego' | 'shell' | 'other'
  /** The agent sessions its environment names. */
  sessions: readonly string[]
  pane: PaneRef | null
  /** Claude Code's own note of its session, not one it may have inherited. */
  noted?: true
  /** Its environment cannot be read. */
  blind?: true
}
/** gone: tmux says so. startedAt: of the panel's first program; null when it was not seen. */
export type PaneLook = 'gone' | 'unknown' | { startedAt: number | null }
/** An older browser writes down who opened a space, and only that a later run used it (`reused`), not whose run that was. */
export interface Opened { session: string | null; pane: PaneRef | null; createdAt: number; reused: boolean }
/** One who worked in it, and when last. */
export interface User { session: string | null; pane: PaneRef | null; at: number }
export interface Verdict { state: 'orphan' | 'alive' | 'unknown'; /** For the owner. */ why: string }

/** The kernel counts in hundredths from its start, whose own time is a whole second: near the line a program counts as the older one. */
const SLACK_MS = 5000
const samePane = (a: PaneRef | null, b: PaneRef): boolean => a?.id === b.id && a.socket === b.socket
const isAgent = (p: Proc): boolean => p.kind === 'claude' || p.kind === 'codex'

/** procs null: this system does not say what runs. */
export function judge(space: Opened, procs: readonly Proc[] | null, look: PaneLook): Verdict {
  const unknown = (why: string): Verdict => ({ state: 'unknown', why })
  const alive = (why: string): Verdict => ({ state: 'alive', why })
  const { session, pane, createdAt } = space
  if (!session && !pane) return unknown('Nincs feljegyezve, melyik ügynök nyitotta.')
  if (!procs) return unknown('Ezen a gépen nem látszik, mely ügynökök futnak.')
  if (procs.some((p) => p.blind && isAgent(p))) return unknown('Az egyik futó ügynökről nem látszik, melyik munkamenet.')
  const byPid = new Map(procs.map((p) => [p.pid, p]))
  const leader = (p: Proc): Proc | undefined => {
    const seen = new Set<number>()
    for (let at: Proc | undefined = p; at && !seen.has(at.pid); at = byPid.get(at.parent)) {
      if (isAgent(at)) return at
      seen.add(at.pid)
    }
    return undefined
  }
  if (session) {
    const of = procs.filter((p) => p.sessions.includes(session))
    if (of.some((p) => p.kind === 'ego' || leader(p))) return alive('A munkamenete még fut.')
    if (of.length) return unknown('A munkamenetéből még fut egy program, például egy fejlesztői szerver.')
  }
  const older = (p: Proc): boolean => p.startedAt <= createdAt + SLACK_MS
  if (pane) {
    const there = procs.filter((p) => samePane(p.pane, pane) && older(p))
    // After /clear the same agent has another session.
    if (there.some(isAgent)) return alive('A paneljében még ugyanaz az ügynök fut.')
    if (there.some((p) => p.kind !== 'shell')) return unknown('A paneljéből még fut egy program.')
  }
  // Its first agent is gone, but another may have worked in it since.
  if (space.reused) return unknown('Később is használták, és a böngésző nem jegyzi fel, melyik ügynök.')
  if (!pane) return unknown('Nem tmux-panelből nyitották, és a munkamenete nem látszik.')
  // One that began later may have taken the session up again. Only a Claude Code says which one it has, in its note or to its
  // children; what stands in an agent's own environment may be inherited, and a Codex names its thread nowhere.
  const known = new Set(procs.flatMap((p) => {
    if (p.noted) return [p.pid]
    const l = !isAgent(p) && p.sessions.length ? leader(p) : undefined
    return l?.kind === 'claude' ? [l.pid] : []
  }))
  const program = session && /^[0-9a-f]{8}-[0-9a-f]{4}-([47])/i.exec(session)?.[1]
  const may = (p: Proc): boolean => isAgent(p) && !older(p) && !(program === '4' && p.kind === 'codex') && !(program === '7' && p.kind === 'claude')
  if (procs.some((p) => may(p) && !(session && known.has(p.pid)))) return unknown('Fut egy újabb ügynök, amelyről nem látszik, hogy ezt a munkamenetet folytatja-e.')
  if (look === 'unknown') return unknown('A tmux nem válaszolt, ezért nem látszik, megvan-e a panelje.')
  if (look === 'gone') return { state: 'orphan', why: session ? 'Az ügynök panelje bezárult, és a munkamenete sem fut.' : 'Az ügynök panelje bezárult.' }
  if (look.startedAt === null) return unknown('Nem látszik, mióta van meg a panelje.')
  if (look.startedAt > createdAt + SLACK_MS) return { state: 'orphan', why: 'Az ügynök panelje bezárult. A számát azóta egy másik panel kapta meg.' }
  return { state: 'orphan', why: session ? 'Az ügynök kilépett, a munkamenete nem fut. A panelje még megvan.' : 'Az ügynök kilépett. A panelje még megvan.' }
}

/** A newer browser lists everyone who worked in the space: it is left behind only when each of them surely is gone. */
export async function judgeSpace(space: Opened & { users: readonly User[] | null }, procs: readonly Proc[] | null, look: (pane: PaneRef) => Promise<PaneLook>): Promise<Verdict> {
  const each = space.users?.length ? space.users.map((u): Opened => ({ session: u.session, pane: u.pane, createdAt: u.at, reused: false })) : [space]
  const said = await Promise.all(each.map(async (o) => judge(o, procs, o.pane ? await look(o.pane) : 'unknown')))
  return said.find((v) => v.state === 'alive') ?? said.find((v) => v.state === 'unknown') ?? said.at(-1)!
}

const SESSION = /^(?:EGO_BROWSER_SESSION_ID|CLAUDE_CODE_SESSION_ID|CODEX_SESSION_ID|CODEX_THREAD_ID|OMX_SESSION_ID)=(.+)$/
const SHELLS = /^-?(?:sh|bash|dash|zsh|fish|ksh|login|tmux.*)$/
/** Programs that outlive the run that happened to start them, and say nothing of it: the browser itself and its helpers. */
const LASTING = /^(?:chrome|chromium|chrome_crashpad|brave|msedge)/

/** One process from the texts of /proc; null when it counts for nothing. */
export function parseProc(o: { pid: number; stat: string; args: string; env: string | null; bootAt: number }): Proc | null {
  const close = o.stat.lastIndexOf(')')
  const name = o.stat.slice(o.stat.indexOf('(') + 1, close)
  const fields = o.stat.slice(close + 2).split(' ')
  const parent = Number(fields[1]), ticks = Number(fields[19])
  if (close < 0 || !Number.isFinite(parent) || !Number.isFinite(ticks) || fields[0] === 'Z') return null
  const args = o.args.split('\0').filter(Boolean)
  const env = (o.env ?? '').split('\0')
  // Its overview and its watcher carry the environment of whoever started them.
  if (LASTING.test(name) || env.includes('EGO_LINUX_PANEL=1')) return null
  const program = [name, ...args.slice(0, 2).map((a) => a.split('/').at(-1)!)]
  const says = (word: string): boolean => program.includes(word) || args.slice(0, 2).some((a) => a.includes(`/${word}-code/`))
  const kind = says('claude') ? 'claude' : says('codex') ? 'codex' : args.slice(0, 3).some((a) => /(?:^|\/)ego-browser(?:\.mjs)?$/.test(a)) ? 'ego' : SHELLS.test(name) ? 'shell' : 'other'
  if (kind === 'ego' && args.includes('--watch')) return null
  const value = (key: string): string | undefined => env.find((e) => e.startsWith(`${key}=`))?.slice(key.length + 1)
  const id = value('TMUX_PANE') ?? '', socket = (value('TMUX') ?? '').split(',')[0]!
  return { pid: o.pid, parent, startedAt: o.bootAt + ticks * 10, kind, sessions: [...new Set(env.flatMap((e) => SESSION.exec(e)?.[1] ?? []))],
    pane: /^%\d+$/.test(id) && socket.startsWith('/') ? { id, socket } : null, ...(o.env === null ? { blind: true as const } : {}) }
}

/** Everything of this user that runs; null where /proc does not say it, or not all of it. */
export async function readProcs(root = '/proc'): Promise<Proc[] | null> {
  if (process.platform !== 'linux') return null
  const bootAt = Number(/^btime (\d+)$/m.exec(await readFile(`${root}/stat`, 'utf8').catch(() => ''))?.[1]) * 1000
  if (!bootAt) return null
  const me = process.getuid?.()
  const ended = (err: unknown): boolean => /^(?:ENOENT|ESRCH)$/.test(String((err as NodeJS.ErrnoException).code))
  const all = await Promise.all((await readdir(root)).filter((n) => /^\d+$/.test(n)).map(async (n): Promise<Proc[]> => {
    const dir = `${root}/${n}`
    try {
      if ((await stat(dir)).uid !== me) return []
      const [about, args, env] = await Promise.all([readFile(`${dir}/stat`, 'utf8'), readFile(`${dir}/cmdline`, 'utf8'),
        readFile(`${dir}/environ`, 'utf8').catch((err: NodeJS.ErrnoException) => { if (err.code === 'EACCES' || err.code === 'EPERM') return null; throw err })])
      const p = parseProc({ pid: Number(n), stat: about, args, env, bootAt })
      if (!p) return []
      // Claude Code writes its own session down here; its children name it too, but it does not always have one.
      const home = p.kind === 'claude' && env !== null ? /(?:^|\0)CLAUDE_CONFIG_DIR=([^\0]+)/.exec(env)?.[1] ?? path.join(homedir(), '.claude') : null
      const noted = home && await readFile(path.join(home, 'sessions', `${n}.json`), 'utf8').then((t) => (JSON.parse(t) as { sessionId?: unknown }).sessionId).catch(() => null)
      return [typeof noted === 'string' ? { ...p, noted: true, sessions: [...new Set([...p.sessions, noted])] } : p]
    } catch (err) { if (ended(err)) return []; throw err }
  })).catch(() => null)
  return all?.flat() ?? null
}

/** The panels of one tmux server. */
export async function lookAtPane(tmux: string | null, pane: PaneRef, procs: readonly Proc[] | null): Promise<PaneLook> {
  if (!tmux) return 'unknown'
  const said = await new Promise<{ out: string } | { err: string }>((done) => {
    execFile(tmux, ['-S', pane.socket, 'list-panes', '-a', '-F', '#{pane_id} #{pane_pid}'], { timeout: 5000 }, (err, out, stderr) => done(err ? { err: stderr || err.message } : { out }))
  })
  if ('err' in said) return /no server running|error connecting to .*\((?:No such file or directory|Connection refused)\)/i.test(said.err) ? 'gone' : 'unknown'
  const pid = said.out.split('\n').map((l) => l.split(' ')).find(([id]) => id === pane.id)?.[1]
  return pid === undefined ? 'gone' : { startedAt: procs?.find((p) => p.pid === Number(pid))?.startedAt ?? null }
}
