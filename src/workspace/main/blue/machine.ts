// The owner's whole computer, for BLUE: every tmux panel in which Claude Code or Codex runs, and the fcc-worker swarms.
// It looks, passes messages on, opens new panels and stops them. It answers a question only with the one key it was told,
// and closes only what BLUE itself opened. No flag here skips a permission.
import { createHash, randomUUID } from 'node:crypto'
import { readdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import * as path from 'node:path'
import type { BlueWaiting } from '../../types'
import { memoryRefusal, RESERVE_BYTES, SINGLE_WORKER_BELOW, systemFreeMemory } from './limits'
import { command } from '../terminals'
import { agentCommand, NO_SERVER, placeOf } from './control'
import { cleanName, cleanText, notView, TMUX_SEP, tmuxFields, visible } from './logic'
import type { AgentCredit } from './credit-way'
import { claudeWords, createPrograms, setupOf, setupOfProcess, type Launch, type Setup } from './programs'
import { hideSecrets } from './hide'
import { notedBusy } from './session'
import { createShells, type Shells } from './shells'
import { typeSlash, type SlashTo } from './slash'
import { BLOCKED_TOP, blockedBox, CODEX_KEYS, CODEX_TOP, isBusy as busy, mainPart, openRequest, OUT_OF_SIGHT, steady, surePart, TOP, wants } from './waiting'
import { as, because, FCC, whyOf } from './sent'
import { createMail } from './mail'
import { createPanels, cannotType, inOneLine, inputText, inTurnOf, lastTyped, notSure, PanelAsks, PanelBusy, PanelLeft, pause, plain, putBack, QUESTION, STOPPED, type MachineAgent, type PanelDeps } from '../../../blue-code/shared/panels'

export { hideSecrets }
export { agentsByProcess, cannotType, inputText, NotSure, notSure, PANE_FORMAT, PanelAsks, PanelBusy, PanelLeft, plain, QUESTION, rowsOf, standing, titleState, type MachineAgent, type Place } from '../../../blue-code/shared/panels'

export interface MachineDeps extends PanelDeps {
  /** With cue, Claude Code is opened with the folder's profile. */
  cue?: string | null
  /** Where the blue launcher finds the running app. */
  blueDir?: string
  /** Settings for a new Claude Code: it asks before a command that cannot be undone. Null: it starts without them. */
  guard?: () => string | null
  /** Bytes of memory that can still be had; available system memory unless a test says otherwise. */
  freeMemory?: () => number | null
  running?: () => Promise<number>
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
  open(o: { kind: 'claude' | 'codex'; folder: string; name: string; task: string; /** The owner approved Claude's folder trust on this start card. */ trustFolder?: string; /** Whose cue settings count, when the folder is a work tree made from it. */ from?: string; /** The owner started it, not BLUE: the panel gets no mark, so BLUE cannot close it. */ owners?: true; /** Claude only: it works on Haszno credits. */ credit?: AgentCredit; /** Right before the panel opens: throws when it may not any more. */ still?: () => void } & Setup, alive?: () => boolean, /** The new agent first asks its owner something. With this it is waited for, up to an hour, and the task goes in after the answer; without it that is a failed start. */ asks?: () => void): Promise<MachineAgent>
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
/** choose() throws this when the keys went out, but the question did not go away or could not be looked at any more. */
export class NotTaken extends Error {}

export const MIN_FREE_MEMORY = RESERVE_BYTES
export const MAX_OWN_PANELS = 8
const OPEN_WAIT = 60_000
/** So long a new agent's own first question waits for the owner, as long as a card does. */
const ASKED_WAIT = 60 * 60_000
const ANSWER_WAIT = 3000
/** Printed after the new panel's program has left; a shell stays, so that what it said can still be read. */
const ENDED = '[haszno: program ended]'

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

export function parseWorkers(status: string): MachineAgent[] {
  return status.split('\n').flatMap((line): MachineAgent[] => {
    const m = /^([\w.-]+)\s+(running|queued|done|failed|timeout|stopped|no-memory|denied|check-failed|no-shots)\b\s*(.*)$/.exec(line)
    return m ? [{ id: `fcc:${m[1]}`, kind: 'worker', title: cleanText(m[3], 160), where: 'fcc-worker', state: m[2] }] : []
  })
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

/** Only the complete startup dialogs, including every choice and the scope of consent. */
// tmux 3.2a pads joined lines, while plain capture strips trailing spaces. Refuse
// ambiguous filesystem names as well as requiring the exact pane cwd and dialog.
function distinctPath(dir: string): boolean {
  const name = path.basename(dir)
  try { return !readdirSync(path.dirname(dir)).some(other => other !== name && other.trimEnd() === name) }
  catch { return false }
}
const trustLines = (screen: string): string[] => screen.split('\n').filter(l => l.trim()).map(l => l.trimStart())
export function trustKey(screen: string, cwd: string, approved: string): 'Down' | 'Enter' | '1' | 'drawing' | null {
  const lines = trustLines(screen)
  if (!TOP.test(lines.shift() ?? '') || [cwd, approved].some(p => !path.isAbsolute(p) || p.trimEnd() !== p || /[\r\n\t]/.test(p))) return null
  const body = lines.join('\n')
  const folder = `Trust this folder?\n${cwd}`
  const repo = `Trust this repository?\n${approved}\nOpened from ${cwd}`
  const intro = cwd !== approved ? repo : folder
  const header = intro + '\nFiles here can run code without asking. Learn more\n'
  const yes = intro === repo ? 'Yes, I trust this repository' : 'Yes, I trust this folder'
  const footer = '\nenter to confirm · esc to cancel'
  const no = header + '❯ No, exit\n' + yes + footer
  const confirm = header + 'No, exit\n❯ ' + yes + footer
  if (body === no) return 'Down'
  if (body === confirm) return 'Enter'
  if (body === header + 'No, exit\n' + yes + footer) return 'drawing'
  const older = `Accessing workspace:\n${cwd}\nQuick safety check: Is this a project you created or one you trust?\n❯ 1. Yes, I trust this folder\n2. No, exit\nEnter to confirm · Esc to cancel`
  if (cwd === approved && body === older) return '1'
  return body && (no.startsWith(body) || confirm.startsWith(body) || (cwd === approved && older.startsWith(body))) ? 'drawing' : null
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

/** A cue profile brings settings of its own, which may name another Claude: the credits do not go there. */
function paidFor(launch: Launch, credit: AgentCredit | undefined): Launch {
  if (credit && (launch.profile || launch.account)) throw because('payer', new Error('Nothing was started: the folder has a cue profile now, and with one an agent cannot work on Haszno credits. Call the tool again, and the owner is asked.'))
  return launch
}

export function createMachine(deps: MachineDeps): Machine {
  const programs = createPrograms({ gx: null, cue: deps.cue ?? null, env: deps.env })
  const mail = deps.cue ? createMail(deps.cue, deps.env) : null
  const { run, dir, servers, tmux, panels, listFor, find, split, scrolling, inPanel, send, show } = createPanels(deps, workers, setupOfProcess, mail)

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
  /** Where a new agent may work: a real folder inside the owner's home, and none of the hidden ones there (keys, settings). */
  /** Hold the manual-answer lock. Move once, then wait for the same dialog to mark Yes. */
  function acceptFolder(id: string, first: string, cwd: string, approved: string, alive: () => boolean): Promise<boolean> {
    return inPanel(id, async () => {
      const { server, pane } = split(id)
      const read = () => tmux(server, ['capture-pane', '-p', '-t', pane])
      // Bind the reply to the first question seen by open, before waiting for this lock.
      const prefix = trustLines(first)[1]
      const headings = ['Trust this folder?', 'Accessing workspace:', ...(cwd !== approved ? ['Trust this repository?'] : [])]
      const matches = headings.filter(h => prefix && h.startsWith(prefix))
      if (matches.length !== 1) return false
      const heading = matches[0]
      // For a new tree the card names both paths. Bind the first question to one of them.
      const scope = heading === 'Trust this repository?' ? approved : cwd
      const initial = trustKey(first, cwd, scope)
      if (!initial || !heading) return false
      const repainting = (lines: string[]) => !lines.length || (TOP.test(lines[0]) &&
        (lines.length === 1 || (lines.length === 2 && heading.startsWith(lines[1]))))
      let moved = false
      for (const until = Date.now() + ANSWER_WAIT; Date.now() < until;) {
        const agent = await findPanel(id)
        if (!agent.own || agent.kind !== 'claude' || agent.folder !== cwd || await scrolling(server, pane)) return false
        const shown = await read()
        const lines = trustLines(shown)
        if (repainting(lines)) {
          await new Promise(done => setTimeout(done, 100))
          continue
        }
        if (lines[1] !== heading) return false
        const key = trustKey(shown, cwd, scope)
        if (!key || !alive() || workFolder(cwd) !== cwd || workFolder(approved) !== approved) return false
        // Every complete match has the same exact wording and paths. A partial redraw sends nothing.
        if (key === 'drawing') { await new Promise(done => setTimeout(done, 100)); continue }
        if (!distinctPath(cwd) || (approved !== cwd && !distinctPath(approved))) return false
        if (key === 'Down' && !moved) {
          await tmux(server, ['send-keys', '-t', pane, 'Down'])
          moved = true
        } else if (key === 'Enter' || key === '1') {
          await tmux(server, ['send-keys', '-t', pane, key])
          // Claude may keep the old question visible while it saves the answer.
          const deadline = Date.now() + ANSWER_WAIT
          while (alive() && Date.now() < deadline) {
            await new Promise(done => setTimeout(done, 100))
            const next = await read()
            const frame = trustLines(next)
            if (repainting(frame)) continue
            if (frame[1] !== heading || !trustKey(next, cwd, scope)) break
          }
          return true
        }
        await new Promise(done => setTimeout(done, 100))
      }
      return false
    })
  }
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
    show,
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
    async open({ kind, folder, name, task, trustFolder, from, owners, profile, account, credit, still }, alive = () => true, asks) {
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
        const count = (await Promise.all(servers().map(ownPanels))).flat().length
        const bytes = await (deps.freeMemory ?? systemFreeMemory)()
        if (bytes !== null && bytes < SINGLE_WORKER_BELOW) {
          const reason = memoryRefusal(bytes, bytes < MIN_FREE_MEMORY ? 0 : await deps.running?.() ?? count)
          if (reason) throw because('room', new Error(reason))
        }
        if (count >= MAX_OWN_PANELS) throw because('many', new Error(`${MAX_OWN_PANELS} panels opened by BLUE are open already. Close one first.`))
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
      const screen = (): Promise<string | null> => tmux(server, ['capture-pane', '-p', ...(trustFolder ? [] : ['-e']), '-t', pane]).catch(() => null)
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
          if (problem === QUESTION) {
            if (trustFolder && !asked && kind === 'claude') {
              const approved = trustFolder
              trustFolder = undefined
              if ((approved === cwd || from === approved) && await acceptFolder(id, now, cwd, approved, alive)) continue
            }
            await waits()
          }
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
