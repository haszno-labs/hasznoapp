// The owner's whole computer, for BLUE: every tmux panel in which Claude Code or Codex runs, and the fcc-worker swarms.
// It looks, passes messages on, opens new panels and stops them. It answers a question only with the one key it was told,
// and closes only what BLUE itself opened. No flag here skips a permission.
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { readdirSync, realpathSync, statSync } from 'node:fs'
import { freemem, homedir } from 'node:os'
import * as path from 'node:path'
import type { BlueWaiting } from '../../types'
import { command } from '../terminals'
import { agentCommand, NO_SERVER, placeOf } from './control'
import { bringToFront } from './front'
import { cleanName, cleanText, noFiles, notView, TMUX_SEP, tmuxFields, visible } from './logic'
import { createMail, NotSure } from './mail'
import type { AgentCredit } from './credit-way'
import { claudeWords, createPrograms, setupOf, setupOfProcess, type Launch, type Setup } from './programs'
import { hideSecrets } from './hide'
import { notedBusy } from './session'
import { createShells, type Shells } from './shells'
import { typeSlash, type SlashTo } from './slash'
import { BLOCKED_TOP, blockedBox, CODEX_KEYS, CODEX_TOP, isBusy as busy, mainPart, openRequest, OUT_OF_SIGHT, steady, surePart, TOP, wants } from './waiting'
import { as, because, FCC, whyOf } from './sent'

export { hideSecrets }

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
  /** Where its work runs now, when that is not this computer. */
  place?: Place
}
/** cloud: a session in Anthropic's cloud that the panel only shows. server, vercel: a check or a worker it has started runs there. */
export type Place = 'cloud' | 'server' | 'vercel'
export interface MachineDeps {
  tmux: string | null
  fcc: string | null
  /** With cue, Claude Code is opened with the folder's profile. */
  cue?: string | null
  env: Record<string, string>
  /** BLUE's own tmux server: its team has its own tools. */
  ownSocket: string
  socketDir?: string
  /** Where the blue launcher finds the running app. */
  blueDir?: string
  /** Settings for a new Claude Code: it asks before a command that cannot be undone. Null: it starts without them. */
  guard?: () => string | null
  /** Bytes of memory that can still be had; os.freemem() unless a test says otherwise. */
  freeMemory?: () => number
}
export interface Prompt { text: string; options: { key: string; label: string }[]; /** Auto mode's own question: its options are the app's (RUN_ONCE, LEAVE_IT). */ blocked?: true }
export interface Machine extends Shells {
  /** missed: gets a word for each place that gave no answer, so that its agents are not taken for gone. */
  list(missed?: Set<string>): Promise<MachineAgent[]>
  /** The folder every open panel stands in, whatever runs there. Throws when that is not known for certain, where list() just has fewer. */
  folders(): Promise<string[]>
  read(id: string): Promise<string>
  /** What the agents in the panels want from the owner. */
  waiting(missed?: Set<string>): Promise<BlueWaiting[]>
  /** Shows an agent's panel in the terminal the owner used last, and brings that terminal's window to the front. */
  show(id: string): Promise<void>
  /** A second window for a panel already given its task. */
  openView?(id: string): Promise<boolean>
  /** The same agent still runs in that panel. Far quicker than list(): it looks at no screen and asks no fcc-worker. */
  same(to: MachineAgent): Promise<boolean>
  /** Types the text into the agent's input line and sends it. With `mail` a Claude Code whose input line is taken gets it through
   *  cue's mailbox instead, when it has one ('mail'): at once, and what stands in the line stays. Not for the owner's own words:
   *  Claude Code tells the agent that such a message is not from its user. */
  send(id: string, text: string, alive?: () => boolean, mail?: boolean): Promise<void | 'mail'>
  /** Runs a slash command in that very agent, once (slash.ts). Only the owner's own tap or key may lead here: never BLUE, another
   *  agent, the `blue` command or a schedule. args as slashArgs() gives them. */
  slash(to: SlashTo, name: string, args: string, alive: () => boolean): Promise<void>
  /** Opens a new window in the owner's tmux with Claude Code or Codex in it, waits for its input box and gives it the task. No task any more once `alive` says no. */
  open(o: { kind: 'claude' | 'codex'; folder: string; name: string; task: string; /** Whose cue settings count, when the folder is a work tree made from it. */ from?: string; /** The owner started it, not BLUE: the panel gets no mark, so BLUE cannot close it. */ owners?: true; /** Claude only: it works on Haszno credits. */ credit?: AgentCredit; /** Right before the panel opens: throws when it may not any more. */ still?: () => void } & Setup, alive?: () => boolean, /** The new agent first asks its owner something. With this it is waited for, up to an hour, and the task goes in after the answer; without it that is a failed start. */ asks?: () => void): Promise<MachineAgent>
  /** Stops what a working agent is doing (one Escape); the panel stays open. `still` is asked when its turn has come, with who is there by then.
   *  At an open permission or choice it presses nothing, unless `request` is the mark of that very one: then the Escape refuses
   *  it, and this is done only when it has left the screen and the input line is there again. */
  interrupt(id: string, still?: (now: MachineAgent) => boolean, request?: string): Promise<void>
  /** The open permission or choice of a panel, also one that prompt() does not show: a mark that tells it from any other, and
   *  what prompt() says of it. Null when none stands there for certain; throws when an Escape would not just refuse it. */
  request(id: string): Promise<{ mark: string; prompt: Prompt | null } | null>
  /** Stops an fcc-worker that runs or waits for its turn; what it has done so far stays. Only the owner's own button leads here. */
  stopWorker(id: string, still?: (now: MachineAgent) => boolean): Promise<void>
  /** The open choice of a panel that stands before a prompt: its text and options, or null. `blocked`: also what auto mode has
   *  blocked and only its owner may run (parseBlocked); never for BLUE's own tools. */
  prompt(id: string, blocked?: boolean): Promise<Prompt | null>
  /** Presses the key of one option, only while exactly the same prompt is still on the screen (its countdown aside). `still` as for interrupt. `blocked`:
   *  the prompt was auto mode's own question; without it that one is never answered, whatever its words. */
  choose(id: string, key: string, text: string, still?: (now: MachineAgent) => boolean, blocked?: boolean): Promise<void>
  /** Closes a panel BLUE itself opened; any other one is refused. */
  close(id: string, still?: () => boolean): Promise<void>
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
export const notSure = (err: unknown): boolean => ['unsure', 'mailed', 'blind'].includes(whyOf(err) ?? '') || err instanceof NotSure || (err instanceof PanelLeft && err.unsure)

/** Below this no new agent is opened. On Linux os.freemem() is MemAvailable in current Node; on macOS it counts only the
 *  unused pages, far less than could be had, so it refuses sooner there; on Windows (no tmux) it is the available memory. */
export const MIN_FREE_MEMORY = 2 * 1024 ** 3
export const MAX_OWN_PANELS = 8
const OPEN_WAIT = 60_000
/** So long a new agent's own first question waits for the owner, as long as a card does. */
const ASKED_WAIT = 60 * 60_000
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
export const QUESTION = 'It is asking its owner a question; only the owner may answer that.'

/**
 * How Codex is started, as words for the owner's shell. Its newer versions keep the conversations of all panels in one
 * server, where nobody can tell which is whose (record.ts); this one is to keep its own. A version that does not know the
 * option refuses to start with it, so its help is asked first. Not by the setting `features.daemon_auto_start=false`: when
 * the server already runs, Codex then stops to ask whether to restart it, under the owner's other panels.
 */
export function codexWords(shell: string): string[] {
  const ask = "codex --help 2>/dev/null | sed -n '/^ *--no-daemon *$/{s/ //g;p;q;}'"
  const name = path.basename(shell)
  return ['codex', ...(name === 'fish' ? [`(${ask})`] : /^(?:ba|z|da|k)?sh$/.test(name) ? [`$(${ask})`] : [])]
}

export const PANE_FORMAT = ['#{pane_id}', '#{pane_pid}', '#{pane_dead}', '#{session_name}:#{window_index}.#{pane_index}', '#{b:pane_current_path}', '#{pane_current_path}', '#{@haszno_blue}', '#{pane_title}'].join(TMUX_SEP)

/** Haszno's own scripts that wait here while the work runs elsewhere. remote-check.sh goes on to vercel-check.sh when the server is full. */
const ELSEWHERE: Record<string, Place | undefined> = { 'remote-check.sh': 'server', 'server-worker.sh': 'server', 'vercel-check.sh': 'vercel' }
/** Options of Claude Code whose value is a word of its own. */
const CLAUDE_TAKES = /^(?:-[nr]|--(?:model|fallback-model|permission-mode|name|resume|session-id|settings|setting-sources|add-dir|mcp-config|agent|agents|effort|tools|allowedTools|allowed-tools|disallowedTools|disallowed-tools|plugin-dir|betas|output-format|input-format))$/
/** Only among the options before the first other word: a task may have the same letters in it. */
function inCloud(args: string): boolean {
  const words = args.split(/\s+/), at = words.findIndex((w) => w.split('/').at(-1) === 'claude') + 1, end = words.findIndex((w, i) => i >= at && !w.startsWith('-') && !(i > at && CLAUDE_TAKES.test(words[i - 1]!)))
  return words.slice(at, end < 0 ? undefined : end).some((w) => w === '--cloud' || w.startsWith('--cloud='))
}

/** Which agent has the terminal of a panel right now. One in the background or suspended leaves the shell in front, and a shell would run our text. */
export function agentsByProcess(ps: string): (pid: number) => { kind: 'claude' | 'codex'; pid: number; place?: Place } | null {
  const places = new Map<number, Place>()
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
    const place = kind === 'claude' ? inCloud(m[4]) ? 'cloud' : undefined : ELSEWHERE[program ?? '']
    if (place) places.set(pid, place)
  }
  /** What it has started is looked through too: of several places the one that is reached last counts. */
  const placeOf = (root: number): { place?: Place } => {
    const seen = new Set<number>(), next = [root], all = new Set<Place>()
    for (let pid = next.shift(); pid !== undefined; pid = next.shift()) {
      if (seen.has(pid)) continue
      seen.add(pid)
      const place = places.get(pid)
      if (place && (place !== 'cloud' || pid === root)) all.add(place)
      next.push(...children.get(pid) ?? [])
    }
    const place = (['cloud', 'vercel', 'server'] as const).find((p) => all.has(p))
    return place ? { place } : {}
  }
  return (root) => {
    const seen = new Set<number>()
    const next = [root]
    for (let pid = next.shift(); pid !== undefined; pid = next.shift()) {
      if (seen.has(pid)) continue
      seen.add(pid)
      const kind = kinds.get(pid)
      if (kind) return { kind, pid, ...placeOf(pid) }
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
export const plain = (s: string): string => s.replace(/\x1b\[[0-9;:]*m/g, '')
const INPUT = { claude: /^\s*[│|]?\s*❯/, codex: /^\s*[│|]?\s*›/ }
/** From the first column on: what an agent shows, such as another box, is indented. */
const RULE = /^[─━╭╰]{8}/
/** The rule of a box that is longer than its place: so many rows are not shown. */
const MORE = /^[─━]{2,} [↑↓] (\d+) more [─━]/

// tmux joins what ends the cursor and what begins the dim part into one (0;2), and a colour may stand between the cursor and its letter.
// eslint-disable-next-line no-control-regex
const HINT_CURSOR = /\x1b\[(?:0;)?7m(?:\x1b\[[0-9;:]*m)*[^\x1b]*(?=(?:\x1b\[(?:0|27)?m)?\x1b\[(?:(?:0|27);)?2m)/g
// eslint-disable-next-line no-control-regex
const HINT_REST = /\x1b\[(?:(?:0|27);)?2m[^\x1b]*/g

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
  } else while (end < text.length && text[end].trim() && !RULE.test(text[end]) && !(/^\s{0,2}\S.*·/.test(text[end]) && !text.slice(end + 1).some((l) => l.trim()))) end++
  // A suggestion is dim; its first letter is under the inverted cursor.
  const shown = lines.slice(at, end).map((l) => plain(l.replace(HINT_CURSOR, '').replace(HINT_REST, '')))
  return { shown, hidden }
}
export const rowsOf = (kind: 'claude' | 'codex', screen: string): number => {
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

/** So much before the end of a line says whether the next one goes on with a key. */
const BEFORE = 1000
/** The same for a screen: a program that breaks its lines at the edge also breaks a key, and neither half looks like one. */
export function hideOnScreen(screen: string): string {
  const lines = screen.split('\n').map((l) => l.trimEnd()), edge = Math.max(30, lines.reduce((most, l) => Math.max(most, l.length), 0) - 12)
  const bare = (line: string): string => line.replace(/\s*[│|]$/, '')
  for (let i = 0; i < lines.length - 1; i++) {
    let whole = bare(lines[i]), last = whole, end = whole.slice(-BEFORE)
    while (i + 1 < lines.length && last.length >= edge && /[\w+/.~=-]$/.test(end)) {
      const [, margin, more, rest] = /^([\s│|⎿]*)([\w+/.~=-]*)(.*)$/.exec(lines[i + 1])!
      // Another NAME=value is a line of its own.
      if (!more || /^\w+=./.test(more) || hideSecrets(end + more) === hideSecrets(end) + hideSecrets(more)) break
      whole += more
      end = (end + more).slice(-BEFORE)
      if (rest.replace(/[\s│|]+$/, '')) { lines[i + 1] = margin + rest; last = '' } else last = bare(lines.splice(i + 1, 1)[0])
      lines[i] = whole
    }
  }
  return hideSecrets(lines.join('\n'))
}
/** A panel's screen as others may read it: without the list beside the conversation, and without keys. Beside that list the
 *  program breaks its lines further to the left than under it. */
function shownOf(screen: string): string {
  const all = screen.split('\n').map((l) => l.trimEnd()), main = mainPart(screen).split('\n')
  const cut = main.length === all.length ? main.map((l, i) => l !== all[i]).lastIndexOf(true) + 1 : 0
  return [main.slice(0, cut), main.slice(cut)].filter((part) => part.length).map((part) => hideOnScreen(part.join('\n'))).join('\n')
}


const OPTION = /^(\s*)([❯›]\s*)?(\d+)[.)]\s+(\S.*)$/
const EDGE = /^\s*[╭╰]?[─━╌]{8,}[╮╯]?\s*$/
const HINT = /esc to|enter to|tab to|↑\/↓|ctrl\+|shift\+tab|press enter/i
/** Choices that only open a line to write in: from the phone neither they nor the words could be given. */
const TO_WRITE = /^(?:type something(?: else)?|tell claude what to change)\.?$/i
/** The marked choice is such a line just now, or the owner writes beside their yes or no: a digit would be a letter there. */
const writing = (keys: string, marked: string): boolean =>
  !CODEX_KEYS.test(keys) && /enter to submit|ctrl\+g to edit/i.test(keys) || TO_WRITE.test(marked) || (/^\s*esc to cancel\s*$/i.test(keys) && !/^(?:yes|no)$/i.test(marked))

/** What was typed last into each panel, to which process, and how many rows its box had: a text as it is, a long one as the line
 *  the program shows for it. Of all machines together: the window and the phone write into the same panels. */
const lastTyped = new Map<string, { pid?: number; line: string; rows: number }>()
/** An input line without what only its box adds: the breaks at the edge, and the border inputText takes away. */
const inOneLine = (t: string): string => t.replace(/[\s│|]+/g, '')
const PASTED = /^\[Pastedtext#(\d+)\]$/
/** Stands exactly that text in the input line of this screen again? A long one is counted anew when Claude Code puts it back, so
 *  it has the next number then; with any other number it is one the owner has pasted since. Of one that is higher than its box
 *  the end is shown: then it has to be as high as before. */
function putBack(screen: string, typed: { line: string; rows: number }): boolean {
  const now = inOneLine(inputText('claude', screen) ?? ''), was = PASTED.exec(typed.line), is = PASTED.exec(now)
  if (!now) return false
  if (inputBox('claude', screen)?.hidden) return rowsOf('claude', screen) === typed.rows && typed.line.endsWith(now)
  return now === typed.line || (!!was && !!is && Number(is[1]) === Number(was[1]) + 1)
}
/** Claude Code's own work is over, only what it has started goes on: Escape does not reach that. */
const HELPERS = /^\s*[✻✽✶✢·] Waiting for \d+ background\b/m

/** The program cut something: not the whole command. Better one too many at the computer. */
const CUT = /…|\.\.\.\s*$|\b\d+\s+(?:more|hidden)\b|\b\d+\s+(?:\w+\s+)?(?:lines?|char(?:acter)?s?)\b|\b(?:truncated|hidden|not shown)\b/im

/**
 * Where Codex's own question begins, or -1 when that is not certain. It draws no rule there, and a command stands under it as
 * it is, so a line of the command may look just like the first one: with two of them nobody can tell which is the real one.
 * Only the two kinds that were seen on real screens: one about edits shows them further up, others show who knows what. In the
 * words of such another kind that first line may stand too, so `yes`, the first choice, has to be the one of its kind.
 * With something else and two empty rows above it, it has the place it needs; else Codex leaves out its last lines.
 */
function codexTop(raw: readonly string[], first: number, yes: string): number {
  const tops = raw.flatMap((l, i) => CODEX_TOP.test(l) ? [i] : []), [top, next] = tops
  if (top === undefined || top < 3 || top >= first || raw[top - 1].trim() || raw[top - 2].trim() || !raw.slice(0, top).some((l) => l.trim())) return -1
  if (tops.length === 1 && raw[top].trimEnd() === '  Would you like to run the following command?') return yes === 'Yes, proceed (y)' ? top : -1
  return yes === 'Allow Run the tool and continue' && tops.length === 2 && next === top + 1 && raw[top].trimEnd() === '  Field 1/1' && /^ {2}Allow the \S.* MCP server to run tool "/.test(raw[next]) ? top : -1
}

/** Can be shown to its owner as it is, with nothing left out. */
const whole = (t: string, max: number): boolean => t.length < max && t === cleanText(t, max) && t === visible(t) && t === hideSecrets(t)

/**
 * The numbered choice that stands at the very end of a screen (plain text), or null when it is not certainly one.
 * `text` holds the options too, so that comparing it compares the whole prompt. Whoever says yes must see all of it: a
 * prompt whose top is not on the screen, that is too long or that holds something like a password is null, and its owner
 * answers it in the panel. kind: whose screen it is, when that is known.
 */
export function parsePrompt(screen: string, kind?: 'claude' | 'codex'): Prompt | null {
  if (busy(screen)) return null
  // A box's left border becomes a space, so the columns stay. Only the drawn one: a plain | is a part of the command.
  const { rows: raw, from } = surePart(screen)
  if (raw.some((l) => OUT_OF_SIGHT.test(l))) return null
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
  const keys = lines.slice(end).filter((l) => l.trim() && !EDGE.test(l)).join(' ')
  if (writing(keys, found.find((o) => o.marked)!.label)) return null

  const codex = kind === 'codex' || CODEX_KEYS.test(keys)
  // Codex draws no rule above its question: one further up belongs to something else.
  let start = codex ? codexTop(raw, first, found[0].label.replace(/\s+/g, ' ')) : first
  if (!codex) while (start > 0 && !TOP.test(raw[start - 1])) start--
  // With its first row: what was cut off beside all of it must certainly be the list, and nothing of a command.
  if (start <= 0 || start - 1 < from) return null
  const above = lines.slice(start, first).filter((l) => l.trim() && !EDGE.test(l)).map((l) => l.trim())
  // Neither half of a key the program has broken into two lines looks like one.
  const asked = ['─'.repeat(Math.max(...raw.map((l) => l.length))), ...lines.slice(start, end)].join('\n')
  if (hideOnScreen(asked) !== asked) return null
  if (codex && (CUT.test(above.join('\n')) || found.some((o) => o.label.includes('…')) || !/^(?:No|Cancel)\b/.test(found.at(-1)!.label))) return null
  const options = found.filter((o) => !TO_WRITE.test(o.label)).map(({ key, label }) => ({ key, label }))
  const text = [...above, ...options.map((o) => `${o.key}. ${o.label}`)].join('\n')
  return above.length && whole(text, 4000) && options.every((o) => whole(o.label, 300)) ? { text, options } : null
}

/** The two answers to what auto mode has blocked. The second presses nothing: the command stays blocked. */
export const RUN_ONCE = '1', LEAVE_IT = '2'
const BLOCKED_OPTIONS = [{ key: RUN_ONCE, label: 'Futtatás most, csak egyszer' }, { key: LEAVE_IT, label: 'Ne fusson le' }]
/** The part of the keys line that belongs to Ctrl+X O says "once", and nothing wider: the owner can give the keys other meanings. */
const onceKey = (keys: string): boolean => keys.split(/[·•,|]|\s{2,}/).some((k) => /ctrl\+x o\b/i.test(k) && k.match(/ctrl\+/gi)?.length === 1 && /\bonce\b/i.test(k) && !/always|session|project/i.test(k))

/**
 * Auto mode's own question, "Run anyway?", or null when it is not certainly there and whole. It has no numbers: a box above
 * the input line with the command in it, and its keys on the box's last line. Only the documented "allow once" (Ctrl+X O) is
 * ever pressed, and only when that line says so: a wider yes, or another key of the owner's, stays at the computer.
 */
export function parseBlocked(screen: string): Prompt | null {
  if (busy(screen)) return null
  const { rows, from } = surePart(screen), at = rows.flatMap((l, i) => l ? [i] : []), lines = at.map((i) => rows[i])
  const box = blockedBox(lines)
  // Two of them on one screen: an agent has written one that looks like it. The owner looks for themselves.
  // And as with any question: what was cut off beside all of it must certainly be the list.
  if (!box || box.top < 0 || at[box.top] < from || lines.filter((l) => /╭.*run anyway\?/i.test(l)).length !== 1) return null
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

/** A cue profile brings settings of its own, which may name another Claude: the credits do not go there. */
function paidFor(launch: Launch, credit: AgentCredit | undefined): Launch {
  if (credit && (launch.profile || launch.account)) throw because('payer', new Error('Nothing was started: the folder has a cue profile now, and with one an agent cannot work on Haszno credits. Call the tool again, and the owner is asked.'))
  return launch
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

  /** missed: gets the servers that gave no answer. One where tmux says that none runs is not missed: it has no panels. */
  async function panels(missed?: Set<string>): Promise<MachineAgent[]> {
    if (!deps.tmux) return []
    const agentOf = agentsByProcess(await run('ps', ['-A', '-o', 'pid=,ppid=,stat=,args=']))
    const lists = await Promise.all(servers().map(async (server) => {
      // A socket without a server is left behind after a restart.
      const out = await tmux(server, ['list-panes', '-a', '-F', notView(PANE_FORMAT)]).catch((err) => { if (!NO_SERVER.test(String(err))) missed?.add(server); return '' })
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
      const out = await tmux(server, ['list-panes', '-a', '-F', notView(['#{pane_dead}', '#{pane_current_path}'].join(TMUX_SEP))]).catch((err: unknown) => {
        // A socket without a server is left behind after a restart: nobody is there.
        if (NO_SERVER.test(String(err))) return ''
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
  /** The list this agent would be on. When it could not be read nobody knows whether the agent still runs: that is not 'gone'. */
  async function listFor(id: string): Promise<MachineAgent[]> {
    const missed = new Set<string>(), all = await (id.startsWith('fcc:') ? workers() : panels(missed)).catch(as('unseen'))
    if (missed.has(split(id).server)) throw because('unseen', new Error('That panel cannot be looked at right now. Try later.'))
    return all
  }
  /** Only what is on the list right now, so an id can neither be made up nor carry an option or a path. */
  async function find(id: string): Promise<MachineAgent> {
    const found = (await listFor(id)).find((a) => a.id === id)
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
  const withState = (a: MachineAgent): Promise<MachineAgent> => lookAt(a).catch((err) => { if (whyOf(err) !== 'unseen') throw err; return { ...a, state: 'unknown' } })
  /** The screen says more than the title: a question, a permission, or work under way. */
  async function lookAt(a: MachineAgent): Promise<MachineAgent> {
    const { server, pane } = split(a.id)
    const screen = await capture(server, pane).catch(as('unseen'))
    const state = wants(screen)?.kind ?? (busy(screen) ? 'working' : a.state)
    return { ...a, state: state === 'idle' && a.kind === 'claude' && a.pid && await notedBusy(a.pid, deps.env.HOME || homedir()) ? 'working' : state }
  }
  /** For what only a panel can do. */
  async function findPanel(id: string): Promise<MachineAgent & { kind: 'claude' | 'codex' }> {
    const agent = await find(id)
    if (agent.kind === 'worker') throw new Error('That is an fcc-worker, not a panel; this cannot be done to it.')
    return { ...agent, kind: agent.kind }
  }
  const scrolling = async (server: string, pane: string): Promise<boolean> => (await tmux(server, ['display-message', '-p', '-t', pane, '#{pane_in_mode}'])).trim() !== '0'
  async function promptOf(id: string, kind: 'claude' | 'codex', blocked: boolean): Promise<Prompt | null> {
    const { server, pane } = split(id)
    const screen = await tmux(server, ['capture-pane', '-p', '-J', '-t', pane])
    return parsePrompt(screen, kind) ?? (blocked ? parseBlocked(screen) : null)
  }

  /** What stands open there, with its beginning above the screen too: a long command does not fit on it. */
  async function requestOn(id: string): Promise<{ mark: string | null; cancels: boolean; screen: string }> {
    const { server, pane } = split(id)
    const screen = await tmux(server, ['capture-pane', '-p', '-J', '-S', '-1000', '-t', pane]), open = openRequest(screen)
    return { mark: open && createHash('sha256').update(open.text).digest('hex'), cancels: open?.cancels === true, screen }
  }
  const LEAVES = 'Nobody can say that an Escape would only refuse this request: it may end the program. Only its owner answers it, in the panel.'
  /** One Escape for the request with that mark, and never another key. */
  async function refuse(agent: MachineAgent & { kind: 'claude' | 'codex' }, mark: string, still: (now: MachineAgent) => boolean): Promise<void> {
    const { server, pane } = split(agent.id)
    // The last look before the key: the same agent, and the same request.
    const [now, open] = await Promise.all([find(agent.id), requestOn(agent.id).catch(as('unseen'))])
    if (now.kind !== agent.kind || now.pid !== agent.pid) throw because('gone', new Error('Another agent runs in that panel now.'))
    if (open.mark !== mark) throw because('other', new Error('That request is not on the screen any more, or it has changed. Nothing was pressed. Look at list_machine again.'))
    if (!open.cancels) throw because('leaves', new Error(LEAVES))
    if (!still(now)) throw because('stopped', new Error(STOPPED))
    await tmux(server, ['send-keys', '-t', pane, 'Escape']).catch(as('blind'))
    const until = Date.now() + ANSWER_WAIT
    for (let gone = 0; gone < 2;) {
      await pause(150)
      const after = await requestOn(agent.id).catch(as('blind'))
      // Gone, and a message can be written there again.
      gone = after.mark === null && inputText(agent.kind, after.screen) !== null ? gone + 1 : 0
      if (gone || Date.now() < until) continue
      if (after.mark === mark) throw because('stands', new NotTaken('The Escape was pressed, but the request still stands there.'))
      if (after.mark) throw because('next', new NotTaken('That request was refused, but the agent has opened another one at once. Look at list_machine again.'))
      throw because('blind', new NotTaken('The Escape was pressed, but it cannot be seen what became of the request. Read its panel.'))
    }
    if ((await find(agent.id).catch(() => null))?.pid !== agent.pid) throw because('blind', new NotTaken('The Escape was pressed, but that agent does not run there any more.'))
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
          const agent = await find(id)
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
      .catch(async (err) => { await tmux(server, ['delete-buffer', '-b', buffer]).catch(() => undefined); throw because('left', err instanceof Error ? err : new Error(String(err))) })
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
      const line = inOneLine(inputText(kind, now) ?? '')
      lastTyped.set(`${dir} ${id}`, { pid, line: PASTED.test(line) ? line : inOneLine(message), rows })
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
    try { return ownFolder(folder) } catch (err) { return as('folder')(err) }
  }
  function ownFolder(folder: string): string {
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
    if (!found) throw because('tmux', new Error('No tmux is running on this computer. The owner has to start tmux first.'))
    return found
  }

  const ownPanels = async (server: string): Promise<string[]> =>
    (await tmux(server, ['list-panes', '-a', '-F', notView('#{pane_id} #{@haszno_blue}')]).catch(() => '')).split('\n').flatMap((l) => /^(%\d+) 1$/.exec(l)?.[1] ?? [])

  /** The owner's format follows the mark unchanged, on this window alone. */
  async function badge(server: string, pane: string): Promise<void> {
    await Promise.all(['window-status-format', 'window-status-current-format'].map(async (option) => {
      const format = (await tmux(server, ['show-options', '-gwv', option]).catch(() => '')).replace(/\n$/, '')
      if (!format || format.includes('@haszno_blue')) return
      await tmux(server, ['set-option', '-w', '-t', pane, option, `#[fg=#2f7df6,bold]b#[default] ${format.replace(/;$/, '\\;')}`]).catch(() => {})
    }))
  }

  async function openView(id: string): Promise<boolean> {
    const place = placeOf(id)
    if (!place || !deps.tmux || !deps.blueDir || process.platform === 'win32') return false
    const { server, pane } = place
    const args = agentCommand(deps.blueDir, id).map((a) => a.replace(/;$/, '\\;'))
    const [window, target, own] = (await tmux(server, ['display-message', '-p', '-t', pane, '#{window_id} #{pane_id} #{@haszno_blue}'])).trim().split(' ')
    if (!/^@\d+$/.test(window) || target !== pane || own !== '1') return false
    const view = (await tmux(server, ['new-window', '-d', '-a', '-t', window, '-P', '-F', '#{pane_id}', '-n', 'BLUE Code', ...args])).trim()
    if (!/^%\d+$/.test(view) || view === pane) return false
    try {
      await tmux(server, ['set-option', '-p', '-t', view, '@haszno_blue_view', '1', ';', 'set-option', '-p', '-t', view, '@haszno_blue_for', pane])
      return true
    } catch {
      await tmux(server, ['kill-pane', '-t', view]).catch(() => {})
      return false
    }
  }

  return {
    ...createShells({ env: deps.env, tmux: deps.tmux ? tmux : null, program: deps.tmux, socket: (server) => path.join(dir, server), servers, ownersSession, inTurn, hide: hideSecrets }),
    list: async (missed) => {
      const none = (what: string) => (): MachineAgent[] => { missed?.add(what); return [] }
      return (await Promise.all([panels(missed).then((all) => Promise.all(all.map(withState))).catch(none('ps')), workers().catch(none(FCC))])).flat()
    },
    folders,
    openView: (id) => inPanel(id, () => openView(id)).catch(() => false),
    async read(id) {
      const agent = await find(id)
      if (agent.kind === 'worker') return hideSecrets(cleanText((await run(deps.fcc!, [agent.state === 'running' || agent.state === 'queued' ? 'log' : 'result', id.slice(4)])).slice(-6000), 6000))
      const { server, pane } = split(id)
      return shownOf(await capture(server, pane)).split('\n').filter(Boolean).slice(-60).join('\n')
    },
    async waiting(missed) {
      const all = await panels(missed).catch((err) => { if (!missed) throw err; missed.add('ps'); return [] })
      const found = await Promise.all(all.map(async (a): Promise<BlueWaiting[]> => {
        const { server, pane } = split(a.id)
        const screen = await capture(server, pane).catch(() => { missed?.add(server); return '' }), w = wants(screen)
        if (!w) return []
        // Hidden on the screen itself: once its lines are taken apart, a broken key is not known any more.
        const hidden = wants(shownOf(screen)), text = hidden?.kind === w.kind ? hidden.text : hideOnScreen(w.text)
        return [{ id: a.id, title: a.title.replace(/^[^\p{L}\p{N}[]+/u, '') || 'Névtelen ablak', where: a.where, kind: w.kind, text: hideSecrets(cleanText(text, 900)) }]
      }))
      // A permission holds up work that is under way, so it comes first.
      return found.flat().sort((a, b) => Number(b.kind === 'permission') - Number(a.kind === 'permission'))
    },
    async show(id) {
      if ((await find(id)).kind === 'worker') return
      const { server, pane } = split(id)
      const client = (await tmux(server, ['list-clients', '-F', '#{client_activity} #{client_pid} #{client_name}'])).split('\n').filter(Boolean).sort().at(-1)?.match(/^\d+ (\d+) (.+)$/)
      if (!client) throw new Error('No terminal shows this tmux server.')
      await tmux(server, ['switch-client', '-c', client[2], '-t', pane])
      await tmux(server, ['select-window', '-t', pane])
      await tmux(server, ['select-pane', '-t', pane])
      await bringToFront(Number(client[1]), deps.env)
    },
    same: async (to) => (await listFor(to.id)).some((a) => a.id === to.id && a.kind === to.kind && a.pid === to.pid),
    send,
    slash: (to, name, args, alive) => inTurnOf(`${dir} ${to.id} send`, () => inPanel(to.id, async () => {
      const there = async (): Promise<MachineAgent | undefined> => (await listFor(to.id)).find((a) => a.id === to.id && a.kind === to.kind && a.pid === to.pid)
      const agent = await there()
      if (!agent || agent.kind !== 'claude' || !agent.pid) throw because('gone', new Error('There is no such agent on this computer now.'))
      const { server, pane } = split(agent.id)
      await typeSlash({
        screen: () => tmux(server, ['capture-pane', '-p', '-e', '-t', pane]),
        scrolled: () => scrolling(server, pane),
        state: async () => (await withState(agent)).state,
        same: async () => !!await there(),
        async paste(text) {
          const buffer = `haszno-blue-${randomUUID()}`
          await tmux(server, ['load-buffer', '-b', buffer, '-', ';', 'paste-buffer', '-d', '-p', '-r', '-b', buffer, '-t', pane], text)
            .catch(async (err) => { await tmux(server, ['delete-buffer', '-b', buffer]).catch(() => undefined); throw err })
        },
        keys: async (...keys) => { await tmux(server, ['send-keys', '-t', pane, ...keys]) }
      }, name, args, alive, (line, rows) => lastTyped.set(`${dir} ${agent.id}`, { pid: agent.pid, line: inOneLine(line), rows }))
    })),
    folder: workFolder,
    async open({ kind, folder, name, task, from, owners, profile, account, credit, still }, alive = () => true, asks) {
      if (kind !== 'claude' && kind !== 'codex') throw new Error('Only claude or codex can be opened.')
      if (!task.trim()) throw new Error('The task is empty.')
      const cwd = workFolder(folder)
      if (kind !== 'claude' && (profile || account)) throw new Error('A profile or an account can be chosen for claude only.')
      if (profile || account) await programs.validate({ profile, account })
      const guard = kind === 'claude' ? deps.guard?.() ?? null : null
      const words = kind === 'claude'
        ? claudeWords(paidFor(await programs.launchOf(from ? realpathSync(from.startsWith('~/') ? path.join(deps.env.HOME || homedir(), from.slice(2)) : from) : cwd, { profile, account }), credit), !!deps.cue, deps.env, credit ? null : guard)
        : codexWords(deps.env.SHELL || (process.platform === 'darwin' ? 'zsh' : 'bash'))
      // In one turn, so two openings cannot both slip under the limits. The waiting below holds nobody up.
      const { server, pane } = await inTurn(async () => {
        if (!alive()) throw new Error(STOPPED)
        const { server, session } = await ownersSession()
        if ((deps.freeMemory ?? freemem)() < MIN_FREE_MEMORY) throw because('room', new Error('Less than 2 GB of memory is available on this computer; no new agent now.'))
        if ((await Promise.all(servers().map(ownPanels))).flat().length >= MAX_OWN_PANELS) throw because('many', new Error(`${MAX_OWN_PANELS} panels opened by BLUE are open already. Close one first.`))
        // A tmux started from a session of another account hands that account on. BLUE was asked for the default one.
        const clean = kind === 'claude' && !account && setupOf(await inherited(server, session)).account ? ['/usr/bin/env', '-u', 'CLAUDE_CONFIG_DIR'] : []
        still?.()
        // Claude Code takes one file of settings, so the guard goes into that of the credits.
        const paid = kind === 'claude' ? credit?.words(deps.env.SHELL || (process.platform === 'darwin' ? 'zsh' : 'bash'), guard) : undefined
        const shell = command(kind, [...(paid?.before ?? []), ...words, ...(paid?.after ?? []), ';', `printf '\\n${ENDED}\\n'`], deps.env, process.platform)
        // tmux expands # in the folder, so it is doubled. -d: the owner's view stays where it is.
        const out = await tmux(server, ['new-window', '-d', '-a', '-t', `${session}:`, '-P', '-F', '#{pane_id}', '-n', cleanName(name) || kind, '-c', cwd.replaceAll('#', '##'), ...clean, shell.file, ...shell.args])
        const pane = out.trim()
        if (!/^%\d+$/.test(pane)) throw new Error('tmux did not open a new window.')
        if (!owners) await tmux(server, ['set-option', '-p', '-t', pane, '@haszno_blue', '1'])
          .catch(() => { throw new PanelLeft('The new panel could not be marked as BLUE\'s; the task was not given.', `tmux:${server}:${pane}`) })
        if (!owners) await badge(server, pane)
        return { server, pane }
      })
      const id = `tmux:${server}:${pane}`
      const screen = (): Promise<string | null> => tmux(server, ['capture-pane', '-p', '-e', '-t', pane]).catch(() => null)
      const failed = async (why: string): Promise<Error> => {
        const shown = plain(await screen() ?? '').split('\n').map((l) => l.trimEnd()).filter(Boolean).slice(-15).join('\n')
        return new PanelLeft(`${why} The task was not given; the panel stays open as ${id}. On its screen:\n${hideOnScreen(cleanText(shown, 4000)).slice(-700)}`, id)
      }
      // A first sign of ! / # would be a command to the program, not words of a task.
      const message = /^\s*[!/#&]/.test(task) ? `Task: ${task}` : task
      try {
        let until = Date.now() + OPEN_WAIT, asked = 0
        /** Nothing was typed: the owner answers, and then it goes on. */
        const waits = async (): Promise<void> => {
          if (!asks || (asked && Date.now() - asked >= ASKED_WAIT)) throw because('asks', await failed('The new agent asks a question first, which only the owner may answer.'))
          if (!asked) { asked = Date.now(); asks() }
          until = Date.now() + OPEN_WAIT
        }
        for (;;) {
          if (!alive()) throw new Error(STOPPED)
          const now = await screen()
          if (now === null) throw because('program', new PanelLeft('The new panel closed at once.', id))
          if (plain(now).includes(ENDED)) throw because('program', await failed('The program ended.'))
          const problem = cannotType(kind, now)
          if (problem === QUESTION) await waits()
          if (!problem && (await panels()).some((a) => a.id === id && a.kind === kind)) {
            try {
              await send(id, message, alive)
              break
            } catch (err) {
              if (notSure(err)) throw because('unsure', new PanelLeft(`${err instanceof Error ? err.message : 'It is not known whether the task arrived.'} The panel stays open as ${id}.`, id, true))
              // The question came up between the two looks.
              if (err instanceof PanelAsks) await waits()
              else if (!(err instanceof PanelBusy) || Date.now() >= until) throw await failed(err instanceof Error ? err.message : 'Sending failed.')
            }
          }
          if (Date.now() >= until) throw await failed('No input box appeared within a minute.')
          // The owner may take a while.
          await new Promise((done) => setTimeout(done, problem === QUESTION ? 1000 : 300))
        }
      } catch (err) {
        // Whatever went wrong, a panel was opened and its agent may be running: whoever asked must not take its folder away.
        throw err instanceof PanelLeft ? err : new PanelLeft(err instanceof Error ? err.message : 'Starting failed.', id)
      }
      // The task is given: a look that fails now is no failed start.
      return find(id).then(withState).catch((): MachineAgent => ({ id, kind, title: cleanName(name) || kind, where: '', folder: cwd, state: 'unknown', ...(owners ? {} : { own: true as const }) }))
    },
    async request(id) {
      const { kind } = await findPanel(id)
      const before = await requestOn(id).catch(as('unseen'))
      if (!before.mark) return null
      if (!before.cancels) throw because('leaves', new Error(LEAVES))
      const prompt = await promptOf(id, kind, false).catch(as('unseen'))
      // Both are of one and the same request.
      return (await requestOn(id).catch(as('unseen'))).mark === before.mark ? { mark: before.mark, prompt } : null
    },
    interrupt: (id, still = () => true, request) => inPanel(id, async () => {
      const agent = await findPanel(id)
      const { server, pane } = split(id)
      if (await scrolling(server, pane).catch(as('unseen'))) throw because('scrolls', new Error('Its owner is scrolling in that panel right now. Try later.'))
      if (request !== undefined) return refuse(agent, request, still)
      const { state } = await lookAt(agent)
      const asking = (): Error => because('asking', new Error('It stands at an open permission or choice now. Nothing was pressed. Look at list_machine again.'))
      if (state === 'permission') throw asking()
      if (state === 'question') throw because('waits', new Error('It is not working right now: it has finished and waits for the words of its owner. There is nothing to stop.'))
      if (state !== 'working') throw because('idle', new Error('It is not working right now; there is nothing to stop.'))
      if (!still(agent)) throw new Error(STOPPED)
      const screen = (): Promise<string> => tmux(server, ['capture-pane', '-p', '-e', '-t', pane]).catch(() => '')
      const now = plain(await screen())
      if (agent.kind === 'claude' && !busy(now) && HELPERS.test(mainPart(now).split('\n').filter((l) => l.trim()).slice(-12).join('\n'))) throw because('idle', new Error('It has finished; only a helper of its goes on in the background, and that can be stopped at the computer alone.'))
      const last = await screen()
      // Asked for in this very moment: the yes was not for refusing that.
      if (wants(plain(last))?.kind === 'permission') throw asking()
      const empty = agent.kind === 'claude' && inputText('claude', last) === ''
      await tmux(server, ['send-keys', '-t', pane, 'Escape']).catch(as('unsure'))
      if (!empty) return
      // Stopped before its first word, Claude Code puts the message back into its input line. What the app itself typed there
      // would pass for the owner's own text and keep out the next message. Only that very text: with a letter of the owner's
      // behind it, or when they have sent something themselves since, it stays. The key takes away one line at a time.
      const sent = lastTyped.get(`${dir} ${id}`)
      if (!sent) return
      await new Promise((done) => setTimeout(done, 600))
      if (!putBack(await screen(), sent) || (await find(id).catch(() => null))?.pid !== sent.pid) return
      // Once more right before the keys: the owner may have begun to type.
      if (putBack(await screen(), sent)) await tmux(server, ['send-keys', '-t', pane, ...Array<string>(40).fill('C-u')]).catch(() => {})
    }),
    stopWorker: (id, still = () => true) => inPanel(id, async () => {
      const agent = await find(id)
      if (agent.kind !== 'worker') throw new Error('That is a panel, not an fcc-worker.')
      if (agent.state !== 'running' && agent.state !== 'queued') throw new Error('This worker is not running.')
      if (!still(agent)) throw new Error(STOPPED)
      await run(deps.fcc!, ['stop', id.slice(4)])
    }),
    async prompt(id, blocked = false) {
      const { kind } = await find(id)
      return kind === 'worker' ? null : promptOf(id, kind, blocked)
    },
    choose: (id, key, text, still = () => true, blocked = false) => inPanel(id, async () => {
      const agent = await findPanel(id)
      const { server, pane } = split(id)
      if (await scrolling(server, pane).catch(as('unseen'))) throw because('scrolls', new Error('Its owner is scrolling in that panel right now. Try later.'))
      const now = await promptOf(id, agent.kind, blocked).catch(as('unseen'))
      if (!now || steady(now.text) !== steady(text) || !!now.blocked !== blocked) throw because('changed', new Error('That question is not on the screen any more. Look again.'))
      if (!now.options.some((o) => o.key === key)) throw because('changed', new Error('There is no such option in this question.'))
      if (!still(agent)) throw because('stopped', new Error(STOPPED))
      if (now.blocked && key !== RUN_ONCE) return
      // The one digit, never Enter.
      await tmux(server, ['send-keys', '-t', pane, ...now.blocked ? ['C-x', 'o'] : ['-l', key]]).catch(as('unsure'))
      // The panel is held until this question is gone: another answer to it, on its way already, would else be taken for the next one,
      // which nobody has seen yet.
      const there = (): Promise<Prompt | null> => promptOf(id, agent.kind, blocked).catch(async () => {
        // With its panel the question is gone too.
        if (await find(id).then(() => false, (err) => whyOf(err) === 'gone')) return null
        throw because('unsure', new NotTaken('It cannot be seen any more.'))
      })
      for (const until = Date.now() + ANSWER_WAIT; steady((await there())?.text ?? '') === steady(text);) {
        if (Date.now() >= until) throw because('unsure', new NotTaken('The answer was given, but the question still stands there.'))
        await new Promise((done) => setTimeout(done, 150))
      }
    }),
    close: (id, still = () => true) => inPanel(id, async () => {
      // By the mark, not by the list: a panel whose program has ended is still BLUE's to close.
      const { server, pane } = split(id)
      if (!deps.tmux || !id.startsWith('tmux:') || !servers().includes(server) || !(await ownPanels(server)).includes(pane) || id !== `tmux:${server}:${pane}`) throw new Error('BLUE did not open that panel, so it does not close it.')
      const agent = (await listFor(id)).find((a) => a.id === id)
      if (agent && (await lookAt(agent)).state === 'working') throw because('works', new Error('It is still working. Stop it with interrupt_machine first.'))
      if (!still()) throw because('stopped', new Error(STOPPED))
      await tmux(server, ['kill-pane', '-t', pane])
      // The pane options survive an app restart. Never close another pane the owner put in that window.
      const views = await tmux(server, ['list-panes', '-a', '-F', '#{pane_id} #{@haszno_blue_view} #{@haszno_blue_for}']).catch(() => '')
      for (const line of views.split('\n')) {
        const [view, mark, target] = line.split(' ')
        if (mark === '1' && target === pane && /^%\d+$/.test(view)) await tmux(server, ['kill-pane', '-t', view]).catch(() => {})
      }
    })
  }
}
