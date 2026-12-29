import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readdirSync } from 'node:fs'
import * as path from 'node:path'
import { NO_SERVER } from './protocol'
import { bringToFront } from './front'
import { cleanText, noFiles, notView, TMUX_SEP, tmuxFields, visible } from './logic'
import { as, because, whyOf } from './sent'
import { wants } from './waiting'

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

/** The message may have reached the agent or not, and it cannot be found out: it is not sent again by itself. */
export class NotSure extends Error {
  /** why: as sent.ts has it. */
  constructor(message: string, readonly why: 'unsure' | 'mailed' = 'unsure') { super(message) }
}
/** True: the agent's Claude Code has it. False: it has not, and will not get it either, so it may be sent another way. */
export type Mail = (pid: number, text: string, alive?: () => boolean) => Promise<boolean>

/** send() throws this while the owner is typing or scrolling there, or the input line is not visible: worth trying again later. */
export class PanelBusy extends Error {}

/** send() throws this while a question stands on the screen: the Enter would be its answer. */
export class PanelAsks extends Error {}

/** open() throws this for every failure after the new panel was opened: its agent may still run there. */
export class PanelLeft extends Error {
  /** `unsure`: its agent may have the task all the same. */
  constructor(message: string, readonly id: string, readonly unsure = false) { super(message) }
}
/** Nobody can say whether the words arrived; anything else that send() and open() throw means they did not. */
export const notSure = (err: unknown): boolean => ['unsure', 'mailed', 'blind'].includes(whyOf(err) ?? '') || err instanceof NotSure || (err instanceof PanelLeft && err.unsure)

/** How often the screen is looked at while a text goes in; a look is one short tmux call. */
const LOOK = 40
/** This long the text may take to stand in the input line, and this long to leave it after the Enter. */
const TYPE_WAIT = 2500, TAKE_WAIT = 5000
/** Codex says nothing of whether an Enter came too soon, so it gets the text and then this pause. */
const CODEX_WAIT = 400
export const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))
export const STOPPED = 'Stopped before the task was given.'
export const QUESTION = 'It is asking its owner a question; only the owner may answer that.'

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

/** What was typed last into each panel, to which process, and how many rows its box had: a text as it is, a long one as the line
 *  the program shows for it. Of all machines together: the window and the phone write into the same panels. */
export const lastTyped = new Map<string, { pid?: number; line: string; rows: number }>()
/** An input line without what only its box adds: the breaks at the edge, and the border inputText takes away. */
export const inOneLine = (t: string): string => t.replace(/[\s│|]+/g, '')
const PASTED = /^\[Pastedtext#(\d+)\]$/
/** Stands exactly that text in the input line of this screen again? A long one is counted anew when Claude Code puts it back, so
 *  it has the next number then; with any other number it is one the owner has pasted since. Of one that is higher than its box
 *  the end is shown: then it has to be as high as before. */
export function putBack(screen: string, typed: { line: string; rows: number }): boolean {
  const now = inOneLine(inputText('claude', screen) ?? ''), was = PASTED.exec(typed.line), is = PASTED.exec(now)
  if (!now) return false
  if (inputBox('claude', screen)?.hidden) return rowsOf('claude', screen) === typed.rows && typed.line.endsWith(now)
  return now === typed.line || (!!was && !!is && Number(is[1]) === Number(was[1]) + 1)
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
export function inTurnOf<T>(key: string, work: () => Promise<T>): Promise<T> {
  const job = (turns.get(key) ?? Promise.resolve()).then(work)
  const over = job.catch(() => undefined).then(() => { if (turns.get(key) === over) turns.delete(key) })
  turns.set(key, over)
  return job
}

export interface PanelDeps {
  tmux: string | null
  fcc: string | null
  env: Record<string, string>
  /** BLUE's own tmux server: its team has its own tools. */
  ownSocket: string
  socketDir?: string
}

export function createPanels(deps: PanelDeps, workers: () => Promise<MachineAgent[]> = async () => [],
  setupOfProcess: (pid: number) => Pick<MachineAgent, 'profile' | 'account'> = () => ({}), mail?: Mail | null) {
  const run = (file: string, args: string[], input?: string): Promise<string> => new Promise((resolve, reject) => {
    const child = execFile(file, args, { env: deps.env, timeout: 8000, maxBuffer: 4_000_000, windowsHide: true }, (err, out) => err ? reject(err) : resolve(out))
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(input ?? '')
  })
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
  const scrolling = async (server: string, pane: string): Promise<boolean> => (await tmux(server, ['display-message', '-p', '-t', pane, '#{pane_in_mode}'])).trim() !== '0'
  /** `id` as the list has it, so one panel has one turn. */
  const inPanel = <T>(id: string, work: () => Promise<T>): Promise<T> => inTurnOf(`${dir} ${id}`, work)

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

  async function show(id: string): Promise<void> {
    if ((await find(id)).kind === 'worker') return
    const { server, pane } = split(id)
    const client = (await tmux(server, ['list-clients', '-F', '#{client_activity} #{client_pid} #{client_name}'])).split('\n').filter(Boolean).sort().at(-1)?.match(/^\d+ (\d+) (.+)$/)
    if (!client) throw new Error('No terminal shows this tmux server.')
    await tmux(server, ['switch-client', '-c', client[2], '-t', pane])
    await tmux(server, ['select-window', '-t', pane])
    await tmux(server, ['select-pane', '-t', pane])
    await bringToFront(Number(client[1]), deps.env)
  }

  return { run, dir, servers, tmux, panels, listFor, find, split, scrolling, inPanel, send, show }
}
