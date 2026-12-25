// The owner's whole computer, for BLUE: every tmux panel in which Claude Code or Codex runs, and the fcc-worker swarms.
// It looks, passes messages on, opens new panels and stops them. It answers a question only with the one key it was told,
// and closes only what BLUE itself opened. No flag here skips a permission.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readdirSync, realpathSync, statSync } from 'node:fs'
import { freemem, homedir } from 'node:os'
import * as path from 'node:path'
import type { BlueWaiting } from '../../types'
import { command } from '../terminals'
import { cleanName, cleanText, noFiles, TMUX_SEP, tmuxFields, visible } from './logic'
import { createMail, NotSure } from './mail'
import { claudeWords, createPrograms, setupOf, setupOfProcess, type Setup } from './programs'
import { createShells, type Shells } from './shells'
import { BLOCKED_TOP, blockedBox, wants } from './waiting'
import { as, because, whyOf } from './sent'

export interface MachineAgent {
  /** "tmux:<server>:%12" or "fcc:<worker id>" */
  id: string
  kind: 'claude' | 'codex' | 'worker'
  title: string
  where: string
  /** The panel's folder, absolute; absent for workers and when unknown. */
  folder?: string
  /** panels: idle | working | question | permission | unknown; workers keep fcc-worker's words */
  state: string
  /** This panel was opened by BLUE. */
  own?: true
  /** The agent's own process: another one means another agent, also when it runs in the same panel. */
  pid?: number
  /** The cue profile and the account a Claude Code runs with; absent when unknown. */
  profile?: string
  account?: string
}
export interface MachineDeps {
  tmux: string | null
  fcc: string | null
  /** With cue, Claude Code is opened with the folder's profile. */
  cue?: string | null
  env: Record<string, string>
  /** BLUE's own tmux server: its team has its own tools. */
  ownSocket: string
  socketDir?: string
  /** Bytes of memory that can still be had; os.freemem() unless a test says otherwise. */
  freeMemory?: () => number
}
export interface Prompt { text: string; options: { key: string; label: string }[]; /** Auto mode's own question: its options are the app's (RUN_ONCE, LEAVE_IT). */ blocked?: true }
export interface Machine extends Shells {
  list(): Promise<MachineAgent[]>
  /** The folder every open panel stands in, whatever runs there. Throws when that is not known for certain, where list() just has fewer. */
  folders(): Promise<string[]>
  read(id: string): Promise<string>
  /** What the agents in the panels want from the owner. */
  waiting(): Promise<BlueWaiting[]>
  /** Brings an agent's panel to the front in the owner's own tmux. */
  show(id: string): Promise<void>
  /** The same agent still runs in that panel. Far quicker than list(): it looks at no screen and asks no fcc-worker. */
  same(to: MachineAgent): Promise<boolean>
  /** Types the text into the agent's input line and sends it. With `mail` a Claude Code whose input line is taken gets it through
   *  cue's mailbox instead, when it has one ('mail'): at once, and what stands in the line stays. Not for the owner's own words:
   *  Claude Code tells the agent that such a message is not from its user. */
  send(id: string, text: string, alive?: () => boolean, mail?: boolean): Promise<void | 'mail'>
  /** Opens a new window in the owner's tmux with Claude Code or Codex in it, waits for its input box and gives it the task. No task any more once `alive` says no. */
  open(o: { kind: 'claude' | 'codex'; folder: string; name: string; task: string; /** Whose cue settings count, when the folder is a work tree made from it. */ from?: string; /** The owner started it, not BLUE: the panel gets no mark, so BLUE cannot close it. */ owners?: true } & Setup, alive?: () => boolean): Promise<MachineAgent>
  /** Stops what a working agent is doing (one Escape); the panel stays open. `still` is asked when its turn has come, with who is there by then. */
  interrupt(id: string, still?: (now: MachineAgent) => boolean): Promise<void>
  /** Stops an fcc-worker that runs or waits for its turn; what it has done so far stays. Only the owner's own button leads here. */
  stopWorker(id: string, still?: (now: MachineAgent) => boolean): Promise<void>
  /** The open choice of a panel that stands before a prompt: its text and options, or null. `blocked`: also what auto mode has
   *  blocked and only its owner may run (parseBlocked); never for BLUE's own tools. */
  prompt(id: string, blocked?: boolean): Promise<Prompt | null>
  /** Presses the key of one option, only while exactly the same prompt is still on the screen. `still` as for interrupt. `blocked`:
   *  the prompt was auto mode's own question; without it that one is never answered, whatever its words. */
  choose(id: string, key: string, text: string, still?: (now: MachineAgent) => boolean, blocked?: boolean): Promise<void>
  /** Closes a panel BLUE itself opened; any other one is refused. */
  close(id: string): Promise<void>
  /** The real folder when an agent may be started in it; else it throws, with the reason. */
  folder(asked: string): string
}
/** send() throws this while the owner is typing or scrolling there, or the input line is not visible: worth trying again later. */
export class PanelBusy extends Error {}

/** send() throws this while a question stands on the screen: the Enter would be its answer. */
export class PanelAsks extends Error {}

/** send() throws this when the message may have arrived or not: it must not go again by itself. */
export { NotSure }

/** choose() throws this when the keys went out, but the question did not go away or could not be looked at any more. */
export class NotTaken extends Error {}

/** open() throws this for every failure after the new panel was opened: its agent may still run there. */
export class PanelLeft extends Error {
  /** `unsure`: its agent may have the task all the same. */
  constructor(message: string, readonly id: string, readonly unsure = false) { super(message) }
}
/** Nobody can say whether the words arrived; anything else that send() and open() throw means they did not. */
export const notSure = (err: unknown): boolean => whyOf(err) === 'unsure' || err instanceof NotSure || (err instanceof PanelLeft && err.unsure)

/** Below this no new agent is opened. On Linux os.freemem() is MemAvailable in current Node; on macOS it counts only the
 *  unused pages, far less than could be had, so it refuses sooner there; on Windows (no tmux) it is the available memory. */
export const MIN_FREE_MEMORY = 2 * 1024 ** 3
export const MAX_OWN_PANELS = 8
const OPEN_WAIT = 60_000
const ANSWER_WAIT = 3000
/** How often the screen is looked at while a text goes in; a look is one short tmux call. */
const LOOK = 40
/** This long the text may take to stand in the input line, and this long to leave it after the Enter. */
const TYPE_WAIT = 2500, TAKE_WAIT = 5000
/** Codex says nothing of whether an Enter came too soon, so it gets the text and then this pause. */
const CODEX_WAIT = 400
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))
/** Printed after the new panel's program has left; a shell stays, so that what it said can still be read. */
const ENDED = '[haszno: program ended]'
const STOPPED = 'Stopped before the task was given.'
const QUESTION = 'It is asking its owner a question; only the owner may answer that.'

const PANE_FORMAT = ['#{pane_id}', '#{pane_pid}', '#{pane_dead}', '#{session_name}:#{window_index}.#{pane_index}', '#{b:pane_current_path}', '#{pane_current_path}', '#{@haszno_blue}', '#{pane_title}'].join(TMUX_SEP)

/** Which agent has the terminal of a panel right now. One in the background or suspended leaves the shell in front, and a shell would run our text. */
export function agentsByProcess(ps: string): (pid: number) => { kind: 'claude' | 'codex'; pid: number } | null {
  const children = new Map<number, number[]>()
  const kinds = new Map<number, 'claude' | 'codex'>()
  for (const line of ps.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line)
    if (!m) continue
    const [pid, parent] = [Number(m[1]), Number(m[2])]
    children.set(parent, [...(children.get(parent) ?? []), pid])
    // The program itself or the script an interpreter runs; not a word somewhere in the arguments.
    const [first, second] = m[4].split(/\s+/).map((a) => a.split('/').at(-1))
    const program = /^(node|bun|sh|bash)$/.test(first ?? '') ? second : first
    const kind = program === 'claude' || program === 'codex' ? program : null
    if (kind && m[3].includes('+') && !m[3].startsWith('T')) kinds.set(pid, kind)
  }
  return (root) => {
    const seen = new Set<number>()
    const next = [root]
    for (let pid = next.shift(); pid !== undefined; pid = next.shift()) {
      if (seen.has(pid)) continue
      seen.add(pid)
      const kind = kinds.get(pid)
      if (kind) return { kind, pid }
      next.push(...children.get(pid) ?? [])
    }
    return null
  }
}

/** Claude Code puts a sign in front of its title: ✳ when it waits for its owner, a moving dot while it works. */
export const titleState = (title: string): string => /^✳/.test(title) ? 'idle' : /^[\u2800-\u28ff·✢✶✻✽]/.test(title) ? 'working' : 'unknown'

export function parseWorkers(status: string): MachineAgent[] {
  return status.split('\n').flatMap((line): MachineAgent[] => {
    const m = /^([\w.-]+)\s+(running|queued|done|failed|timeout|stopped|no-memory|denied|check-failed|no-shots)\b\s*(.*)$/.exec(line)
    return m ? [{ id: `fcc:${m[1]}`, kind: 'worker', title: cleanText(m[3], 160), where: 'fcc-worker', state: m[2] }] : []
  })
}

// eslint-disable-next-line no-control-regex
const plain = (s: string): string => s.replace(/\x1b\[[0-9;:]*m/g, '')
const INPUT = { claude: /^\s*[│|]?\s*❯/, codex: /^\s*[│|]?\s*›/ }
/** From the first column on: what an agent shows, such as another box, is indented. */
const RULE = /^[─━╭╰]{8}/
/** The rule of a box that is longer than its place: so many rows are not shown. */
const MORE = /^[─━]{2,} [↑↓] (\d+) more [─━]/

/** Claude Code's list of agents, one press of Left away: what is typed there starts a new session. */
const NEW_SESSION = /^\s*❯\s*describe a task for a new session\s*$/i

/** The rows of the input box of Claude Code or Codex that are shown, and how many are not; null when the box is not on the screen. Suggestions are not text. */
function inputBox(kind: 'claude' | 'codex', screen: string): { shown: string[]; hidden: number } | null {
  const lines = screen.split('\n')
  const text = lines.map(plain)
  const more = (l: string): number => Number(MORE.exec(l)?.[1] ?? 0)
  const sign = text.map((l) => INPUT[kind].test(l)).lastIndexOf(true)
  // A long text in a small panel: its beginning, and the sign with it, is above the box.
  const cut = kind === 'claude' ? text.map((l) => /↑/.test(l) && MORE.test(l)).lastIndexOf(true) : -1
  const at = cut > sign ? cut + 1 : sign
  if (at < 0) return null
  let end = at + 1
  let hidden = 0
  if (kind === 'claude') {
    // Claude's box has a rule above and below. A shell prompt with the same sign has none.
    if (at === 0 || NEW_SESSION.test(text[at]) || !(cut > sign || RULE.test(text[at - 1]))) return null
    while (end < text.length && !RULE.test(text[end]) && !MORE.test(text[end])) end++
    if (end >= text.length) return null
    hidden = more(text[at - 1]) + more(text[end])
  } else while (end < text.length && text[end].trim() && !(/^\s{0,2}\S.*·/.test(text[end]) && !text.slice(end + 1).some((l) => l.trim()))) end++
  const shown = lines.slice(at, end).map((l) => plain(l
    // A suggestion is dim; its first letter is under the inverted cursor.
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[(?:0;)?7m(?:\x1b\[[0-9;:]*m)*[^\x1b]*(?:\x1b\[(?:0|27)?m)?(?=\x1b\[(?:0;)?2m)/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[(?:0;)?2m[^\x1b]*/g, '')))
  return { shown, hidden }
}
const rowsOf = (kind: 'claude' | 'codex', screen: string): number => {
  const box = inputBox(kind, screen)
  return box ? box.shown.length + box.hidden : 0
}
/** The text in it, '' for none. */
export const inputText = (kind: 'claude' | 'codex', screen: string): string | null =>
  inputBox(kind, screen)?.shown.join('\n').replace(INPUT[kind], '').replace(/[│|]\s*$/gm, '').trim() ?? null

/**
 * Why nothing may be typed into this screen now, or null. A question on the screen would take the Enter as its answer,
 * and text the owner has begun to type would be sent off with ours. `screen` is the visible panel with colours.
 */
export function cannotType(kind: 'claude' | 'codex', screen: string): string | null {
  const text = plain(screen)
  if (/^\s*[│|]?\s*[❯›]\s*\d+[.)]\s/m.test(text) || /do you want to|\(y\/n\)|\[y\/n\]|enter to (confirm|select|submit)/i.test(text) || wants(text)?.kind === 'permission') return QUESTION
  const typed = inputText(kind, screen)
  if (typed === null) return 'Its input line is not visible right now.'
  return typed ? 'Its owner has begun to type there.' : null
}

/** Keys and passwords in a panel are nobody's business; BLUE also reads web pages that would like to have them. */
export const hideSecrets = (t: string): string => t
  .replace(/\b((?:[\w-]*(?:token|secret|password|passwd|jelszó|api[_-]?key))["']?\s*[:=]\s*)\S+/gi, '$1[elrejtve]')
  .replace(/-----BEGIN [^-]*PRIVATE KEY-----[^]*?(?:-----END [^-]*-----|$)/g, '[elrejtve]')
  .replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1[elrejtve]@')
  .replace(/\b((?:Bearer|Basic)\s+)\S+/gi, '$1[elrejtve]')
  // The commit a merge is tied to is no key, and the owner has to see which one it is.
  .replace(/(--match-head-commit(?:=|\s+))?\b((?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{32,})\b/g, (all, flag: string | undefined, word: string) => flag && /^[0-9a-f]{40}$/.test(word) ? all : `${flag ?? ''}[elrejtve]`)

const busy = (screen: string): boolean => screen.split('\n').filter((l) => l.trim()).slice(-8).some((l) => /esc to interrupt/.test(l))

const OPTION = /^(\s*)([❯›]\s*)?(\d+)[.)]\s+(\S.*)$/
const EDGE = /^\s*[╭╰]?[─━╌]{8,}[╮╯]?\s*$/
/** The top of a dialog: a rule or a box that begins in the first column. What the dialog shows is always indented. */
const TOP = /^(?:[─━]{20,}|╭[─━]{18,}╮?)\s*$/
const HINT = /esc to|enter to|tab to|↑\/↓|ctrl\+|shift\+tab|press enter/i

/** Can be shown to its owner as it is, with nothing left out. */
const whole = (t: string, max: number): boolean => t.length < max && t === cleanText(t, max) && t === visible(t) && t === hideSecrets(t)

/**
 * The numbered choice that stands at the very end of a screen (plain text), or null when it is not certainly one.
 * `text` holds the options too, so that comparing it compares the whole prompt. Whoever says yes must see all of it: a
 * prompt whose top is not on the screen, that is too long or that holds something like a password is null, and its owner
 * answers it in the panel.
 */
export function parsePrompt(screen: string): Prompt | null {
  if (busy(screen)) return null
  // A box's left border becomes a space, so the columns stay. Only the drawn one: a plain | is a part of the command.
  const raw = screen.split('\n')
  const lines = raw.map((l) => l.replace(/^(\s*)│/, '$1 ').replace(/\s*│?\s*$/, ''))
  let end = lines.length
  while (end > 0 && (!lines[end - 1].trim() || EDGE.test(lines[end - 1]) || (HINT.test(lines[end - 1]) && !OPTION.test(lines[end - 1])))) end--

  const found: { key: string; label: string; marked: boolean }[] = []
  /** Lines under an option that belong to it: they are indented further than its number. */
  let below: string[] = []
  let first = -1
  for (let i = end - 1; i >= 0 && below.length <= 4; i--) {
    const line = lines[i]
    if (!line.trim() || EDGE.test(line)) continue
    const m = OPTION.exec(line)
    if (!m) { below.unshift(line); continue }
    const column = m[1].length + (m[2]?.length ?? 0)
    if (below.some((l) => l.length - l.trimStart().length <= column)) return null
    found.unshift({ key: m[3], label: [m[4], ...below.map((l) => l.trim())].join(' '), marked: !!m[2] })
    below = []
    if (m[3] === '1') { first = i; break }
  }
  if (first < 0 || found.length < 2 || found.length > 9 || found.filter((o) => o.marked).length !== 1) return null
  // A missing number, or boxes to tick: one key would not be the answer.
  if (found.some((o, i) => o.key !== String(i + 1) || /^\[.?\]/.test(o.label))) return null
  // A rule right above the marked first line is Claude's input box: the owner's own words, not a question.
  if (found[0].marked && EDGE.test(lines[first - 1] ?? '')) return null

  let start = first
  while (start > 0 && !TOP.test(raw[start - 1])) start--
  if (start === 0) return null
  const above = lines.slice(start, first).filter((l) => l.trim() && !EDGE.test(l)).map((l) => l.trim())
  const options = found.map(({ key, label }) => ({ key, label }))
  const text = [...above, ...options.map((o) => `${o.key}. ${o.label}`)].join('\n')
  return above.length && whole(text, 4000) && options.every((o) => whole(o.label, 300)) ? { text, options } : null
}

/** The two answers to what auto mode has blocked. The second presses nothing: the command stays blocked. */
export const RUN_ONCE = '1', LEAVE_IT = '2'
const BLOCKED_OPTIONS = [{ key: RUN_ONCE, label: 'Futtatás most, csak egyszer' }, { key: LEAVE_IT, label: 'Ne fusson le' }]
/** Claude Code cut something: not the whole command. Better one too many at the computer. */
const CUT = /…|\.\.\.\s*$|\b\d+\s+(?:more|hidden)\b|\b\d+\s+(?:\w+\s+)?(?:lines?|char(?:acter)?s?)\b|\b(?:truncated|hidden|not shown)\b/im
/** The part of the keys line that belongs to Ctrl+X O says "once", and nothing wider: the owner can give the keys other meanings. */
const onceKey = (keys: string): boolean => keys.split(/[·•,|]|\s{2,}/).some((k) => /ctrl\+x o\b/i.test(k) && k.match(/ctrl\+/gi)?.length === 1 && /\bonce\b/i.test(k) && !/always|session|project/i.test(k))

/**
 * Auto mode's own question, "Run anyway?", or null when it is not certainly there and whole. It has no numbers: a box above
 * the input line with the command in it, and its keys on the box's last line. Only the documented "allow once" (Ctrl+X O) is
 * ever pressed, and only when that line says so: a wider yes, or another key of the owner's, stays at the computer.
 */
export function parseBlocked(screen: string): Prompt | null {
  if (busy(screen)) return null
  const lines = screen.split('\n').map((l) => l.trimEnd()).filter(Boolean)
  const box = blockedBox(lines)
  // Two of them on one screen: an agent has written one that looks like it. The owner looks for themselves.
  if (!box || box.top < 0 || lines.filter((l) => /╭.*run anyway\?/i.test(l)).length !== 1) return null
  const body = lines.slice(box.top + 1, box.end).map((l) => l.replace(/^ ?│/, '').replace(/│$/, '').trim()).filter(Boolean)
  // A box with a bottom line of its own has the keys above it. They stay in the text: a line in there may be the command's.
  if (!onceKey(/[\p{L}\d]/u.test(lines[box.end]) ? lines[box.end] : body.at(-1) ?? '')) return null
  const text = [BLOCKED_TOP.exec(lines[box.top])![1], ...body].join('\n')
  return body.length && !CUT.test(text) && whole(text, 4000) ? { text, options: BLOCKED_OPTIONS, blocked: true } : null
}

/** What is compared: a terminal breaks lines where it likes, and draws some signs its own way. */
const bare = (t: string): string => t.normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '') || t.replace(/\s/g, '')
/** So much of the end of a text tells it from any other. */
const TAIL = 20
/**
 * What the input line has of this text of ours: 'only' it and nothing else, so an Enter sends what we meant; 'more', when
 * something stands there with it, such as words of the owner; or 'none'. A long text is only a mark there, or its end.
 */
export function standing(typed: string, text: string): 'only' | 'more' | 'none' {
  const mark = /^\[Pasted[^\]]*\]/i.exec(typed)
  if (mark) return mark[0] === typed ? 'only' : 'more'
  const [there, ours] = [bare(typed), bare(text)]
  if (!typed) return 'none'
  if (there === ours || (there.length >= TAIL && ours.endsWith(there))) return 'only'
  return there.startsWith(ours) || (ours.length >= TAIL && there.includes(ours.slice(-TAIL))) ? 'more' : 'none'
}

/** What writes into one panel goes one after another, so two never run into each other: BLUE's window and the side chat too.
 *  Another panel does not wait for it. What opens windows has a turn of its own (''). */
const turns = new Map<string, Promise<unknown>>()
function inTurnOf<T>(key: string, work: () => Promise<T>): Promise<T> {
  const job = (turns.get(key) ?? Promise.resolve()).then(work)
  const over = job.catch(() => undefined).then(() => { if (turns.get(key) === over) turns.delete(key) })
  turns.set(key, over)
  return job
}

export function createMachine(deps: MachineDeps): Machine {
  const run = (file: string, args: string[], input?: string): Promise<string> => new Promise((resolve, reject) => {
    const child = execFile(file, args, { env: deps.env, timeout: 8000, maxBuffer: 4_000_000, windowsHide: true }, (err, out) => err ? reject(err) : resolve(out))
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(input ?? '')
  })
  const programs = createPrograms({ gx: null, cue: deps.cue ?? null, env: deps.env })
  const dir = deps.socketDir ?? path.join(deps.env.TMUX_TMPDIR || '/tmp', `tmux-${process.getuid?.() ?? 0}`)
  const servers = (): string[] => {
    try { return readdirSync(dir).filter((n) => n !== deps.ownSocket && /^[\w.-]+$/.test(n)) } catch { return [] }
  }
  const tmux = (server: string, args: string[], input?: string): Promise<string> => run(deps.tmux!, ['-u', '-S', path.join(dir, server), ...args], input)

  async function panels(): Promise<MachineAgent[]> {
    if (!deps.tmux) return []
    const agentOf = agentsByProcess(await run('ps', ['-A', '-o', 'pid=,ppid=,stat=,args=']))
    const lists = await Promise.all(servers().map(async (server) => {
      // A socket without a server is left behind after a restart.
      const out = await tmux(server, ['list-panes', '-a', '-F', PANE_FORMAT]).catch(() => '')
      return out.split('\n').flatMap((line): MachineAgent[] => {
        const [pane, pid, dead, where, short, folder, own, title = ''] = tmuxFields(line)
        const agent = /^%\d+$/.test(pane) && dead === '0' ? agentOf(Number(pid)) : null
        return agent ? [{ id: `tmux:${server}:${pane}`, ...agent, title: cleanText(title, 120), where: cleanText(`${where} ${short}`, 120), ...(path.isAbsolute(folder) ? { folder } : {}), ...(agent.kind === 'claude' ? setupOfProcess(agent.pid) : {}), state: titleState(title), ...(own === '1' ? { own: true as const } : {}) }] : []
      })
    }))
    return lists.flat()
  }
  async function folders(): Promise<string[]> {
    const sockets = ((): string[] => {
      try { return readdirSync(dir) } catch (err) { if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []; throw err }
    })().filter((n) => n !== deps.ownSocket)
    if (sockets.length && !deps.tmux) throw new Error('tmux is running, but it was not found.')
    return (await Promise.all(sockets.map(async (server) => {
      const out = await tmux(server, ['list-panes', '-a', '-F', ['#{pane_dead}', '#{pane_current_path}'].join(TMUX_SEP)]).catch((err: unknown) => {
        // A socket without a server is left behind after a restart: nobody is there.
        if (/no server running|\((?:No such file or directory|Connection refused)\)/.test(err instanceof Error ? err.message : '')) return ''
        throw err
      })
      return out.split('\n').flatMap((line) => {
        const [dead, folder = ''] = tmuxFields(line)
        if (dead === '0' && !folder) throw new Error('The folder of a panel is not known.')
        return dead === '0' ? [folder] : []
      })
    }))).flat()
  }
  async function workers(): Promise<MachineAgent[]> {
    if (!deps.fcc) return []
    const all = parseWorkers(await run(deps.fcc, ['status']))
    return [...all.filter((w) => w.state === 'running' || w.state === 'queued'), ...all.filter((w) => w.state !== 'running' && w.state !== 'queued').slice(-8)]
  }
  /** Only what is on the list right now, so an id can neither be made up nor carry an option or a path. */
  async function find(id: string): Promise<MachineAgent> {
    const found = (await (id.startsWith('fcc:') ? workers() : panels())).find((a) => a.id === id)
    if (!found) throw because('gone', new Error('There is no such agent on this computer now. Look at list_machine again.'))
    return found
  }
  const split = (id: string): { server: string; pane: string } => { const [, server, pane] = id.split(':'); return { server, pane } }
  /** The settings folder a new window of the session would get for Claude Code; '' for none. */
  async function inherited(server: string, session: string): Promise<string> {
    for (const at of [['-t', `${session}:`], ['-g']]) {
      const line = (await tmux(server, ['show-environment', ...at, 'CLAUDE_CONFIG_DIR']).catch(() => '')).trim()
      if (line === '-CLAUDE_CONFIG_DIR') return ''
      if (line.startsWith('CLAUDE_CONFIG_DIR=')) return line.slice('CLAUDE_CONFIG_DIR='.length)
    }
    return ''
  }
  const capture = (server: string, pane: string): Promise<string> => tmux(server, ['capture-pane', '-p', '-J', '-S', '-60', '-t', pane])
  /** The screen says more than the title: a question, a permission, or work under way. */
  async function withState(a: MachineAgent): Promise<MachineAgent> {
    const { server, pane } = split(a.id)
    const screen = await capture(server, pane).catch(() => null)
    return { ...a, state: screen === null ? 'unknown' : wants(screen)?.kind ?? (busy(screen) ? 'working' : a.state) }
  }
  /** For what only a panel can do. */
  async function findPanel(id: string): Promise<MachineAgent & { kind: 'claude' | 'codex' }> {
    const agent = await find(id)
    if (agent.kind === 'worker') throw new Error('That is an fcc-worker, not a panel; this cannot be done to it.')
    return { ...agent, kind: agent.kind }
  }
  const scrolling = async (server: string, pane: string): Promise<boolean> => (await tmux(server, ['display-message', '-p', '-t', pane, '#{pane_in_mode}'])).trim() !== '0'
  async function promptOf(id: string, blocked: boolean): Promise<Prompt | null> {
    const { server, pane } = split(id)
    const screen = await tmux(server, ['capture-pane', '-p', '-J', '-t', pane])
    return parsePrompt(screen) ?? (blocked ? parseBlocked(screen) : null)
  }

  const inTurn = <T>(work: () => Promise<T>): Promise<T> => inTurnOf('', work)
  /** `id` as the list has it, so one panel has one turn. */
  const inPanel = <T>(id: string, work: () => Promise<T>): Promise<T> => inTurnOf(`${dir} ${id}`, work)
  const mail = deps.cue ? createMail(deps.cue, deps.env) : null

  async function send(id: string, text: string, alive: () => boolean = () => true, byMail = false): Promise<void | 'mail'> {
    // One line: whatever else goes wrong, there is no second line to be run. No control characters: an Escape is a key.
    const message = noFiles(visible(text).replace(/\s*\n\s*/g, ' '))
    // One message after another, so that they arrive in their order. What the owner does in the panel waits only while one is typed.
    return inTurnOf(`${dir} ${id} send`, async () => {
      let pid: number | undefined
      try {
        return await inPanel(id, async () => {
          if (!alive()) throw because('stopped', new Error(STOPPED))
          const agent = await find(id).catch(as('unseen'))
          if (agent.kind === 'worker') {
            if (agent.state !== 'running') throw because('gone', new Error('This worker is not running.'))
            await run(deps.fcc!, ['msg', id.slice(4), message]).catch(as('unsure'))
            return
          }
          if (agent.kind === 'claude') pid = agent.pid
          await type({ ...agent, kind: agent.kind }, message, alive)
        })
      } catch (err) {
        // Both are thrown before anything was typed.
        if (!byMail || !mail || pid === undefined || !(err instanceof PanelBusy || err instanceof PanelAsks)) throw err
        if (alive() && await mail(pid, message, alive).catch(as('unsure'))) return 'mail'
        throw alive() ? err : because('stopped', new Error(STOPPED))
      }
    })
  }
  /** Into the input line, and off with it. For Claude Code it is done only when the line is seen without it; the sign of Codex's
   *  line stands before what was sent too, so there nothing is certain after the Enter. */
  async function type({ id, kind, pid }: MachineAgent & { kind: 'claude' | 'codex' }, message: string, alive: () => boolean): Promise<void> {
    const { server, pane } = split(id)
    const screen = (): Promise<string> => tmux(server, ['capture-pane', '-p', '-e', '-t', pane])
    const [scrolled, before] = await Promise.all([scrolling(server, pane), screen()]).catch(as('unseen'))
    if (scrolled) throw new PanelBusy('Its owner is scrolling in that panel right now. Try later.')
    const problem = cannotType(kind, before)
    if (problem) throw problem === QUESTION ? because('question', new PanelAsks(problem)) : new PanelBusy(problem)
    const buffer = `haszno-blue-${randomUUID()}`
    await tmux(server, ['load-buffer', '-b', buffer, '-', ';', 'paste-buffer', '-d', '-p', '-r', '-b', buffer, '-t', pane], message)
      .catch(async (err) => { await tmux(server, ['delete-buffer', '-b', buffer]).catch(() => undefined); return as('unsure')(err) })
    // The program needs a moment to take the text in: it goes when two looks in a row see it, on a busy computer later.
    const until = Date.now() + TYPE_WAIT
    if (kind === 'codex') await pause(CODEX_WAIT - 2 * LOOK)
    for (let seen = 0; seen < 2 && Date.now() < until;) {
      await pause(LOOK)
      seen = standing(inputText(kind, await screen().catch(as('left'))) ?? '', message) === 'only' ? seen + 1 : 0
    }
    /** Enter only while the same agent still has the terminal and nothing but our text stands in its input line, in more than so many
     *  rows. The rows it had then, or null when it was not pressed. */
    const enter = async (over = 0): Promise<number | null> => {
      const [still, now] = await Promise.all([find(id).catch(() => null), screen().catch(as('left'))])
      // A permission asked in the meantime must not take the words for a yes.
      if (still?.kind !== kind || still.pid !== pid || standing(inputText(kind, now) ?? '', message) !== 'only' || wants(plain(now))?.kind === 'permission') return null
      const rows = rowsOf(kind, now)
      if (rows <= over) return null
      if (!alive()) throw because('left', new Error(STOPPED))
      await tmux(server, ['send-keys', '-t', pane, 'Enter']).catch(as('unsure'))
      return rows
    }
    const rows = await enter()
    if (rows === null) throw because('left', new Error('The panel changed while writing. The text may still stand in its input line, not sent; tell the owner.'))
    if (kind !== 'claude') return
    const late = Date.now() + TAKE_WAIT
    for (let gone = 0, again = false; gone < 2;) {
      if (Date.now() >= late) throw because('unsure', new NotSure('It is not known whether the agent has the message: it was typed and the Enter was pressed, but it still stands in the input line, or that line is not visible. Read its panel before you send it again.'))
      await pause(LOOK / 2)
      const now = await screen().catch(() => null)
      if (now === null) { gone = 0; continue }
      const typed = inputText(kind, now)
      // Only a line that can be seen says that the text has left it; but a command such as /status, from the owner, opens something in its place.
      gone = (typed === null ? message.startsWith('/') : standing(typed, message) === 'none') ? gone + 1 : 0
      // An Enter that came too soon after the text was a line break: it is there to be seen, and only then the text gets another one.
      // A screen that did not change means nothing: the agent may have taken the first one, and a question may open under the second.
      if (!again && rowsOf(kind, now) > rows) {
        again = true
        await enter(rows)
      }
    }
  }

  /** Where a new agent may work: a real folder inside the owner's home, and none of the hidden ones there (keys, settings). */
  function workFolder(folder: string): string {
    const home = realpathSync(deps.env.HOME || homedir())
    const asked = folder.startsWith('~/') ? path.join(home, folder.slice(2)) : folder
    if (!path.isAbsolute(asked)) throw new Error('Give the folder as an absolute path or starting with ~/.')
    let real: string
    try { real = realpathSync(asked) } catch { throw new Error('There is no such folder.') }
    if (!statSync(real).isDirectory()) throw new Error('That is not a folder.')
    const inside = path.relative(home, real)
    if (!inside || inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) throw new Error('An agent may only be opened in a folder inside the owner\'s home.')
    if (inside.split(path.sep).some((part) => part.startsWith('.'))) throw new Error('An agent may not be opened in a hidden folder, such as .ssh or .config.')
    // The owner said yes to the folder as it was written.
    if (real !== path.normalize(asked).replace(/(.)\/+$/, '$1')) throw new Error(`That folder is a link. Give the real one: ${real}`)
    // tmux would read a closing semicolon as the end of its command.
    if (real.endsWith(';')) throw new Error('The name of this folder cannot be given to tmux.')
    return real
  }

  /** The server and session the owner looks at: the latest active terminal, or else the latest active session. */
  async function ownersSession(): Promise<{ server: string; session: string }> {
    const newest = async (what: 'client' | 'session'): Promise<{ server: string; session: string; at: number } | undefined> => (await Promise.all(servers().map(async (server) => {
      const out = await tmux(server, [`list-${what}s`, '-F', `#{${what}_activity} #{session_id}`]).catch(() => '')
      return out.split('\n').flatMap((line) => {
        const m = /^(\d+) (\$\d+)$/.exec(line)
        return m ? [{ server, session: m[2], at: Number(m[1]) }] : []
      })
    }))).flat().sort((a, b) => b.at - a.at)[0]
    const found = deps.tmux ? await newest('client') ?? await newest('session') : undefined
    if (!found) throw new Error('No tmux is running on this computer. The owner has to start tmux first.')
    return found
  }

  const ownPanels = async (server: string): Promise<string[]> =>
    (await tmux(server, ['list-panes', '-a', '-F', '#{pane_id} #{@haszno_blue}']).catch(() => '')).split('\n').flatMap((l) => /^(%\d+) 1$/.exec(l)?.[1] ?? [])

  return {
    ...createShells({ env: deps.env, tmux: deps.tmux ? tmux : null, program: deps.tmux, socket: (server) => path.join(dir, server), servers, ownersSession, inTurn, hide: hideSecrets }),
    list: async () => (await Promise.all([panels().then((all) => Promise.all(all.map(withState))).catch(() => []), workers().catch(() => [])])).flat(),
    folders,
    async read(id) {
      const agent = await find(id)
      if (agent.kind === 'worker') return hideSecrets(cleanText((await run(deps.fcc!, [agent.state === 'running' || agent.state === 'queued' ? 'log' : 'result', id.slice(4)])).slice(-6000), 6000))
      const { server, pane } = split(id)
      return hideSecrets((await capture(server, pane)).split('\n').map((l) => l.trimEnd()).filter(Boolean).slice(-60).join('\n'))
    },
    async waiting() {
      const found = await Promise.all((await panels()).map(async (a): Promise<BlueWaiting[]> => {
        const { server, pane } = split(a.id)
        const w = wants(await capture(server, pane).catch(() => ''))
        return w ? [{ id: a.id, title: a.title.replace(/^[^\p{L}\p{N}[]+/u, '') || 'Névtelen ablak', where: a.where, kind: w.kind, text: hideSecrets(cleanText(w.text, 900)) }] : []
      }))
      // A permission holds up work that is under way, so it comes first.
      return found.flat().sort((a, b) => Number(b.kind === 'permission') - Number(a.kind === 'permission'))
    },
    async show(id) {
      if ((await find(id)).kind === 'worker') return
      const { server, pane } = split(id)
      const client = (await tmux(server, ['list-clients', '-F', '#{client_activity} #{client_name}'])).split('\n').filter(Boolean).sort().at(-1)?.replace(/^\d+ /, '')
      if (!client) throw new Error('No terminal shows this tmux server.')
      await tmux(server, ['switch-client', '-c', client, '-t', pane])
      await tmux(server, ['select-window', '-t', pane])
      await tmux(server, ['select-pane', '-t', pane])
    },
    same: async (to) => (await (to.kind === 'worker' ? workers() : panels())).some((a) => a.id === to.id && a.kind === to.kind && a.pid === to.pid),
    send,
    folder: workFolder,
    async open({ kind, folder, name, task, from, owners, profile, account }, alive = () => true) {
      if (kind !== 'claude' && kind !== 'codex') throw new Error('Only claude or codex can be opened.')
      if (!task.trim()) throw new Error('The task is empty.')
      const cwd = workFolder(folder)
      if (kind !== 'claude' && (profile || account)) throw new Error('A profile or an account can be chosen for claude only.')
      if (profile || account) await programs.validate({ profile, account })
      const words = kind === 'claude'
        ? claudeWords(await programs.launchOf(from ? realpathSync(from.startsWith('~/') ? path.join(deps.env.HOME || homedir(), from.slice(2)) : from) : cwd, { profile, account }), !!deps.cue, deps.env)
        : [kind]
      // In one turn, so two openings cannot both slip under the limits. The waiting below holds nobody up.
      const { server, pane } = await inTurn(async () => {
        if (!alive()) throw new Error(STOPPED)
        const { server, session } = await ownersSession()
        if ((deps.freeMemory ?? freemem)() < MIN_FREE_MEMORY) throw new Error('Less than 2 GB of memory is available on this computer; no new agent now.')
        if ((await Promise.all(servers().map(ownPanels))).flat().length >= MAX_OWN_PANELS) throw new Error(`${MAX_OWN_PANELS} panels opened by BLUE are open already. Close one first.`)
        const shell = command(kind, [...words, ';', `printf '\\n${ENDED}\\n'`], deps.env, process.platform)
        // A tmux started from a session of another account hands that account on. BLUE was asked for the default one.
        const clean = kind === 'claude' && !account && setupOf(await inherited(server, session)).account ? ['/usr/bin/env', '-u', 'CLAUDE_CONFIG_DIR'] : []
        // tmux expands # in the folder, so it is doubled. -d: the owner's view stays where it is.
        const out = await tmux(server, ['new-window', '-d', '-a', '-t', `${session}:`, '-P', '-F', '#{pane_id}', '-n', cleanName(name) || kind, '-c', cwd.replaceAll('#', '##'), ...clean, shell.file, ...shell.args])
        const pane = out.trim()
        if (!/^%\d+$/.test(pane)) throw new Error('tmux did not open a new window.')
        if (!owners) await tmux(server, ['set-option', '-p', '-t', pane, '@haszno_blue', '1'])
          .catch(() => { throw new PanelLeft('The new panel could not be marked as BLUE\'s; the task was not given.', `tmux:${server}:${pane}`) })
        return { server, pane }
      })
      const id = `tmux:${server}:${pane}`
      const screen = (): Promise<string | null> => tmux(server, ['capture-pane', '-p', '-e', '-t', pane]).catch(() => null)
      const failed = async (why: string): Promise<Error> => {
        const shown = plain(await screen() ?? '').split('\n').map((l) => l.trimEnd()).filter(Boolean).slice(-15).join('\n')
        return new PanelLeft(`${why} The task was not given; the panel stays open as ${id}. On its screen:\n${hideSecrets(cleanText(shown, 4000)).slice(-700)}`, id)
      }
      // A first sign of ! / # would be a command to the program, not words of a task.
      const message = /^\s*[!/#&]/.test(task) ? `Task: ${task}` : task
      try {
        const until = Date.now() + OPEN_WAIT
        for (;;) {
          if (!alive()) throw new Error(STOPPED)
          const now = await screen()
          if (now === null) throw new Error('The new panel closed at once.')
          if (plain(now).includes(ENDED)) throw await failed('The program ended.')
          const problem = cannotType(kind, now)
          if (problem === QUESTION) throw await failed('The new agent asks a question first, which only the owner may answer.')
          if (!problem && (await panels()).some((a) => a.id === id && a.kind === kind)) {
            try {
              await send(id, message, alive)
              break
            } catch (err) {
              if (notSure(err)) throw because('unsure', new PanelLeft(`${err instanceof Error ? err.message : 'It is not known whether the task arrived.'} The panel stays open as ${id}.`, id, true))
              if (!(err instanceof PanelBusy) || Date.now() >= until) throw await failed(err instanceof Error ? err.message : 'Sending failed.')
            }
          }
          if (Date.now() >= until) throw await failed('No input box appeared within a minute.')
          await new Promise((done) => setTimeout(done, 300))
        }
      } catch (err) {
        // Whatever went wrong, a panel was opened and its agent may be running: whoever asked must not take its folder away.
        throw err instanceof PanelLeft ? err : new PanelLeft(err instanceof Error ? err.message : 'Starting failed.', id)
      }
      // The task is given: a look that fails now is no failed start.
      return find(id).then(withState).catch((): MachineAgent => ({ id, kind, title: cleanName(name) || kind, where: '', folder: cwd, state: 'unknown', ...(owners ? {} : { own: true as const }) }))
    },
    interrupt: (id, still = () => true) => inPanel(id, async () => {
      const agent = await findPanel(id)
      const { server, pane } = split(id)
      if (await scrolling(server, pane).catch(as('unseen'))) throw because('scrolls', new Error('Its owner is scrolling in that panel right now. Try later.'))
      if ((await withState(agent)).state !== 'working') throw because('idle', new Error('It is not working right now; there is nothing to stop.'))
      if (!still(agent)) throw new Error(STOPPED)
      await tmux(server, ['send-keys', '-t', pane, 'Escape']).catch(as('unsure'))
    }),
    stopWorker: (id, still = () => true) => inPanel(id, async () => {
      const agent = await find(id)
      if (agent.kind !== 'worker') throw new Error('That is a panel, not an fcc-worker.')
      if (agent.state !== 'running' && agent.state !== 'queued') throw new Error('This worker is not running.')
      if (!still(agent)) throw new Error(STOPPED)
      await run(deps.fcc!, ['stop', id.slice(4)])
    }),
    async prompt(id, blocked = false) {
      return (await find(id)).kind === 'worker' ? null : promptOf(id, blocked)
    },
    choose: (id, key, text, still = () => true, blocked = false) => inPanel(id, async () => {
      const agent = await findPanel(id)
      const { server, pane } = split(id)
      if (await scrolling(server, pane).catch(as('unseen'))) throw because('scrolls', new Error('Its owner is scrolling in that panel right now. Try later.'))
      const now = await promptOf(id, blocked)
      if (!now || now.text !== text || !!now.blocked !== blocked) throw because('changed', new Error('That question is not on the screen any more. Look again.'))
      if (!now.options.some((o) => o.key === key)) throw because('changed', new Error('There is no such option in this question.'))
      if (!still(agent)) throw because('stopped', new Error(STOPPED))
      if (now.blocked) {
        if (key !== RUN_ONCE) return
        await tmux(server, ['send-keys', '-t', pane, 'C-x', 'o']).catch(as('unsure'))
        const there = (): Promise<Prompt | null> => promptOf(id, true).catch(() => { throw new NotTaken('It cannot be seen any more.') })
        for (const until = Date.now() + ANSWER_WAIT; (await there())?.text === text;) {
          if (Date.now() >= until) throw new NotTaken('The question still stands there.')
          await new Promise((done) => setTimeout(done, 150))
        }
        return
      }
      // The one digit, never Enter.
      await tmux(server, ['send-keys', '-t', pane, '-l', key]).catch(as('unsure'))
    }),
    close: (id) => inPanel(id, async () => {
      // By the mark, not by the list: a panel whose program has ended is still BLUE's to close.
      const { server, pane } = split(id)
      if (!deps.tmux || !id.startsWith('tmux:') || !servers().includes(server) || !(await ownPanels(server)).includes(pane) || id !== `tmux:${server}:${pane}`) throw new Error('BLUE did not open that panel, so it does not close it.')
      const agent = (await panels()).find((a) => a.id === id)
      if (agent && (await withState(agent)).state === 'working') throw because('works', new Error('It is still working. Stop it with interrupt_machine first.'))
      await tmux(server, ['kill-pane', '-t', pane])
    })
  }
}
