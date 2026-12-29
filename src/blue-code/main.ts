// BLUE Code: `blue` typed into a terminal. It shows the work of the BLUE that runs in the Haszno app and passes on what is typed,
// through the same socket as the one-line commands (assets/blue-cli.sh), and so with no more rights than they have: a yes to
// BLUE's requests is given in the app or on the phone, because any program of this user could type here as well.
import { execFile, spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { request } from 'node:http'
import { homedir } from 'node:os'
import * as path from 'node:path'
import type { CodePast, CodeScreen } from './shared/protocol'
import { chooseBrain } from './routing'
import { activityRows, workLine } from './activity'
import { remoteFix, workTree } from './project'
import { compactHistory, continuation, historyRows } from './history'
import { searchRows } from './search'
import { clipboardImage } from './clipboard'
import { brainWords } from './shared/brain'
import { fold } from './shared/fold'
import { badge } from './brand'
import { helpRows, keyRows, lacking, menuChoices, menuRows } from './commands'
import { allOf, createCounter, follow, shownAt } from './counter'
import { createEditor, createKeys, type Key } from './editor'
import { agentChoices, pickRows } from './pick-agent'
import { createLogin } from './login'
import { agentSummary, closingRow, swarmRows, swarms, useRows } from './swarm'
import { changeRows, changesIn, pullIn, pullRows } from './changes'
import { askedFile, fileRows, filesFor, filesIn, named, withoutSigns } from './files'
import { brainFrom, brainRows } from './model'
import { followRows, panelFolder, panelGone, panelRows, placeOf, showPanel, tellPanel } from './panel'
import { createTyped, pastRows, when } from './past'
import { createBell, titleOf } from './signal'
import { cleanEnvironment } from './test-run'
import { bold, cyan, dim, fit, oneLine, STILL, width } from './text'
import { agentRows, askRows, boxRoom, fault, head, inputBox, itemsOf, note, offered, offers, paper, placeholder, settled, statusRow, withFolder, workRow, type Item } from './view'

cleanEnvironment()
const single = process.argv[2] === 'agent' && process.argv.length === 4 ? placeOf(process.argv[3]!) : null
if (process.argv[2] === 'agent' && !single) {
  process.stderr.write('Így add meg az ügynök azonosítóját: blue agent tmux:default:%4\n')
  process.exit(2)
}
const socketPath = process.env.HASZNO_BLUE_SOCKET ?? ''
const out = process.stdout, input = process.stdin
const LOOK_MS = 700, REST_MS = 2000, SPIN_MS = 150, FRAME_MS = 50
/** BLUE takes 4000 characters of a message, with the folder. */
const TEXT_MAX = 3800
/** Of the conversation as it stands at the start; the rest is in the app. */
const FIRST = 20
/** The head waits so long for the name of the shop. */
const HEAD_MS = 600
const version = ((): string => {
  const root = path.basename(__dirname) === 'blue-code' ? '../..' : '..'
  try { return oneLine(String((JSON.parse(readFileSync(path.join(__dirname, root, 'package.json'), 'utf8')) as { version?: string }).version ?? '')) } catch { return '' }
})()

function call(method: 'GET' | 'POST', where: string, body = ''): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = request({ socketPath, path: where, method, timeout: method === 'GET' ? 15_000 : 150_000 }, (res) => {
      const parts: Buffer[] = []
      res.on('data', (d: Buffer) => parts.push(d))
      res.on('error', reject)
      res.on('end', () => {
        const text = Buffer.concat(parts).toString('utf8').trim()
        if (res.statusCode === 200) resolve(text)
        else reject(Object.assign(new Error(text || 'Ismeretlen hiba.'), { said: true, status: res.statusCode }))
      })
    })
    r.on('timeout', () => r.destroy(new Error('timeout')))
    r.on('error', reject)
    r.end(body)
  })
}
const why = (err: unknown): string => (err as { said?: boolean }).said ? (err as Error).message : 'A Haszno app nem válaszol.'

// ── The paper: what is written for good, and the rows under it that are painted again and again ──

let live: string[] = [], cursor = 0
const columns = (): number => Math.max(20, out.columns || 80)
/** After a change of the window a row may take more than one line. */
const lines = (rows: string[]): number => rows.reduce((n, r) => n + Math.max(1, Math.ceil(width(r) / columns())), 0)
/** No row wraps by itself: one that the terminal draws wider than it is counted here would push the others apart. */
function paint(over: string[], next: string[], at: { row: number; column: number } | null): void {
  if (!over.length && !resized && next.length === live.length && next.every((r, i) => r === live[i]) && at?.row === spot.row && at.column === spot.column) return
  const up = lines(live.slice(0, cursor)) + Math.floor(Math.max(0, spot.column) / columns())
  let s = '\x1b[?2026h\x1b[?25l\x1b[?7l'
  if (!over.length && !resized && live.length && next.length === live.length) {
    // As many rows as before: only those that changed, so that what moves costs a slow line as little as it can.
    let row = cursor
    const to = (r: number): string => { const by = r - row; row = r; return by ? `\x1b[${Math.abs(by)}${by < 0 ? 'A' : 'B'}` : '' }
    next.forEach((r, i) => { if (r !== live[i]) s += `${to(i)}\r${r}\x1b[K` })
    s += to(at ? at.row : next.length - 1)
  } else {
    // Not cleared from the very first cell: there tmux puts the whole window into its history, at every paint.
    s += '\r' + (up ? `\x1b[${up}A` : '') + ' \x1b[J\r'
    for (const r of over) s += `${r}\r\n`
    s += next.join('\r\n')
    const back = at ? next.length - 1 - at.row : 0
    if (back) s += `\x1b[${back}A`
  }
  if (at) s += `\r${at.column ? `\x1b[${at.column}C` : ''}\x1b[?25h`
  out.write(`${s}\x1b[?7h\x1b[?2026l`)
  live = next
  cursor = at ? at.row : Math.max(0, next.length - 1)
  spot = at ?? { row: -1, column: -1 }
  resized = false
}
let resized = false, spot = { row: -1, column: -1 }

// ── What is known ──

let screen: CodeScreen | null = null, away = false, first = true, headed = false
const written = new Set<string>()
let run: string | null = null
/** Seen, but not over yet. */
let unfinished: Item[] = []
/** The last thing written is a step: the next one goes right under it. */
let afterStep = false
let sending: string | null = null
const sent = new Map<string, string>()
let tell: { text: string; until: number } | null = null
const counter = createCounter()
/** What was used before the first look does not count up. */
let known = false
/** closing: BLUE has answered, and the row that says what it took is still to be written. */
let phase: 'rest' | 'works' | 'ending' = 'rest', closing = false
/** What the last of those rows was about: one more for the same question says that it holds the ones before. */
let summed = { of: '', all: 0 }
let busyOutside = false, leaving = false
/** When the last program started from here ended. */
let outsideOver = 0
let stopAt = 0, breakAt = 0
const typedBefore = createTyped(socketPath && !single ? path.join(path.dirname(socketPath), 'code-typed.jsonl') : null)
const editor = createEditor(typedBefore.all())
const remember = (text: string): void => { editor.remember(text); typedBefore.add(text) }
/** The agent whose panel is shown, and to whom what is typed goes. rows: undefined until the first look. */
let watched: {
  id: string; name: string; rows: string[] | null | undefined; gone: boolean
  /** Its panel was away and came back under another name: another agent may work there now. When Enter was last pressed since, 0: not yet; null: it is the same. */
  other: number | null
} | null = single ? { id: process.argv[3]!, name: '', rows: undefined, gone: false, other: null } : null
/** A second Enter so soon is a key held down, not a yes. */
const SURE_MS = 1000
/** Whom the text in the box is for. It changes by a key of the owner's only, never by itself: else words meant for one would go to another. */
const addressee = (): string | null => watched?.id ?? null
/** What could not be sent goes back into the box, but only where it still is for the same one. */
function giveBack(text: string, to: string | null): void {
  if (addressee() === to && !editor.text()) return editor.set(text)
  editor.remember(text)
  if (!single) tellNote('Az el nem küldött üzeneted a ↑ alatt van.')
}
let pressed = -Infinity
/** null: the terminal does not tell whether its window has the keyboard. */
let looked: boolean | null = null
const rings = createBell()
let title = ''
/** An old console prints these instead. */
const TITLES = !/^(?:linux|dumb)?$/.test(process.env.TERM ?? '')
/** The files of the folder, read when the first @ is typed and again when it is an old list. */
let files: { folder: string; at: number; list: string[] } | null = null, reading = false
const FILES_MS = 20_000
/** Names chosen from that list: only their @ is taken away before they are sent. */
const picked = new Set<string>()
/** What may stand under the text box: the keys, or the commands that what is typed can become. */
let picker: { filter: ReturnType<typeof createEditor>; list: ReturnType<typeof agentChoices>; at: number } | null = null
let keysShown = false, menu = false, chosen = 0
/** What does stand there, as last drawn: what cannot be seen does not act. */
let turn = 0, clipboardRequest = 0, projectJob = false, details = false, tracking = false, autoModel = false, attaching = false, picture: Buffer | null = null
let under: 'agents' | 'list' | 'files' | 'keys' | 'no room' | '' = ''
const choices = (): ReturnType<typeof menuChoices> => menu ? menuChoices(editor.text()) : []
function fileChoices(): string[] {
  const asked = menu && !watched && !/^[/!]/.test(editor.text()) ? askedFile(editor.before()) : null
  if (asked === null) return []
  const folder = folderNow(), have = files?.folder === folder ? files : null
  if (!reading && (!have || Date.now() - have.at > FILES_MS)) {
    reading = true
    void filesIn(folder).catch(() => []).then((list) => { files = { folder, at: Date.now(), list }; reading = false; draw() })
  }
  return have ? filesFor(have.list, asked) : []
}
const waiting: string[] = []
const say = (...rows: string[]): void => { waiting.push(...rows) }
const tellNote = (text: string): void => say('', ...note(text, columns() - 1)), tellFault = (text: string): void => say('', ...fault(text, columns() - 1))
const hint = (text: string, ms = 3000): void => { tell = { text, until: Date.now() + ms } }
const login = createLogin(call, draw, tellNote, tellFault)

/** The name of a folder can hold anything, also in an archive somebody else made. */
const tilde = (dir: string): string => oneLine(dir === homedir() ? '~' : dir.startsWith(`${homedir()}${path.sep}`) ? `~${dir.slice(homedir().length)}` : dir)
/** It may be deleted by now. */
const folderNow = (): string => { try { return process.cwd() } catch { return homedir() } }

function write(items: Item[]): string[] {
  const rows = paper(items, columns() - 1, Date.now(), afterStep)
  for (const i of items) written.add(i.key)
  if (items.length) afterStep = !items.at(-1)!.said
  return rows
}
/** Steps that only waited for others of their kind: what they stand on is about to go. */
function finished(): string[] {
  const done = unfinished.filter((i) => i.over)
  unfinished = unfinished.filter((i) => !i.over)
  return write(done)
}
const began = Date.now()
function draw(): void {
  if (busyOutside || leaving) return
  const cols = columns() - 1, rows = out.rows || 24, now = Date.now(), over: string[] = []
  if (!single && !headed && (screen || away || now - began > HEAD_MS)) {
    headed = true
    over.push(...head({ version, folder: tilde(folderNow()), shop: screen?.shop ?? null }, cols, rows))
  }
  if (headed) over.push(...waiting.splice(0))
  if (over.length) afterStep = false
  const signin = login.view(cols, Math.max(1, rows - 1))
  if (signin) return paint(over, signin.rows, signin.at)
  // The keyboard of a phone leaves few rows: the text box first, then what works, then the agents. With hardly any the text stands alone.
  const room = Math.max(1, single ? rows : rows - 1), framed = room >= 5, box = (picker?.filter ?? editor).rows(boxRoom(cols, framed)), typed = box.rows
  const keep = Math.min(typed.length, Math.max(1, room - (single ? 9 : 4))), from = Math.max(0, Math.min(box.row - keep + 1, typed.length - keep))
  let left = room - keep - (framed ? 2 : 0)
  if (tell && tell.until < now) tell = null
  const agent = watched && screen?.agents.find((a) => a.id === watched!.id)
  if (single) {
    const below = left > 0 ? [dim(fit('Ctrl+O: saját ablak · 2× Ctrl+C: kilép', cols))] : []
    const message = tell?.text ?? (sending ? 'Küldöm…' : away ? 'A Haszno app nem válaszol.' : '')
    if (message && left > 1) below.unshift(cyan(fit(oneLine(message), cols)))
    left -= below.length
    const above = agent && screen && watched ? followRows(agent, watched.rows ?? null, cols, left, { screen, now }) : left > 0 ? [dim(fit(watched?.name && !away ? `${watched.name} most nem látszik itt.` : 'Keresem az ügynököt…', cols))] : []
    while (above.length < left) above.push('')
    const field = inputBox(typed.slice(from, from + keep), from === 0, cols, framed, editor.text() ? '' : agent?.state === 'waiting' ? 'A saját ablakában válaszolj.' : 'Írj az ügynöknek…', away || !agent || agent.state === 'waiting')
    return paint([], [...above, ...field.rows, ...below], { row: above.length + (framed ? 1 : 0) + box.row - from, column: field.x + box.column })
  }
  const shown = screen?.swarm && screen.run ? { ...screen, swarm: shownAt(counter, screen.run, screen.swarm, now) } : screen
  const list = choices(), found = list.length ? [] : fileChoices(), lacks = lacking(editor.text()), next = screen?.trouble ? [] : offers(screen), at = next.indexOf(editor.text())
  if (picker) {
    const id = picker.list[picker.at]?.agent.id
    picker.list = agentChoices(screen?.agents ?? [], picker.filter.text())
    picker.at = id ? Math.max(0, picker.list.findIndex(c => c.agent.id === id)) : Math.min(picker.at, Math.max(0, picker.list.length - 1))
  }
  under = left < 1 ? 'no room' : picker ? 'agents' : list.length ? 'list' : found.length ? 'files' : keysShown ? 'keys' : ''
  const below = under === 'no room' ? [] : picker ? pickRows(picker.list, picker.at, cols, left)
    : under === 'list' ? menuRows(list, chosen, cols, Math.min(left, 8)) : under === 'files' ? fileRows(found, chosen, cols, Math.min(left, 8)) : under === 'keys' ? keyRows(cols, left)
    : tell ? [cyan(fit(tell.text, cols))]
      : lacks ? [dim(fit(`/${lacks.name} ${lacks.hint}: ${lacks.what}`, cols))]
        : [editor.text().startsWith('!') ? dim(fit('Enter: a parancs itt, helyben fut', cols))
          : watched ? dim(fit(!agent ? 'Esc: vissza BLUE-hoz' : editor.text() ? `Enter: üzenet neki: ${watched.name}` : 'Esc: vissza BLUE-hoz · élőben látod', cols))
            : at >= 0 && next.length > 1 && !watched ? dim(fit(`Enter: küldés · Tab: másik javaslat (${at + 1}/${next.length})`, cols)) : statusRow(shown, away, cols)]
  // Under the text box, where it does not push the conversation up; what waits for a yes and what works need their rows first.
  if (shown && !under && !watched && left - below.length > askRows(shown, cols, left).length + 3) below.push(...agentSummary(shown, cols))
  left -= below.length
  let above: string[] = []
  const passing = sending ? ['', dim(fit(`▌  ${oneLine(sending)}`, cols))] : []
  if (screen && shown) {
    const items = itemsOf(screen, cols, now, sent)
    // Fell off the list, or its conversation ended, before it was over: written as it was last seen.
    const here = new Set(items.map((i) => i.key)), gone = unfinished.filter((i) => !here.has(i.key))
    over.push(...write(gone))
    // Between two of them there is none.
    if (screen.run && screen.run !== run) {
      if (run !== null) over.push('', dim(fit(`── új beszélgetés ${'─'.repeat(Math.max(0, cols - 18))}`, cols)))
      run = screen.run
      afterStep = false
    }
    if (first) {
      for (const i of items.slice(0, -FIRST)) written.add(i.key)
      if (items.length > FIRST) over.push('', ...note('A korábbiak a Haszno appban vannak.', cols))
      first = false
    }
    const { over: done, open } = settled(items, written, screen.state === 'running')
    unfinished = open
    over.push(...write(done))
    if (closing && !open.length) {
      closing = false
      const of = `${screen.run}/${screen.swarm?.turn.since}`, used = screen.swarm?.turn.used, all = used ? allOf(used) : 0
      const row = summed.of === of && summed.all === all ? [] : closingRow(screen, cols, summed.of === of)
      if (row.length) { over.push('', ...row); afterStep = false; summed = { of, all } }
    }
    // What waits for the owner's yes goes before everything else that moves.
    const asks = askRows(screen, cols, left), work = left - asks.length > 1 ? workRow(shown, cols, now) : [], rest = left - asks.length - work.length
    const track = tracking ? [...activityRows(screen, cols, now), ...workLine(screen, cols, now)] : []
    const edits = screen.edits
    if (edits?.files) track.push(fit('BLUE · ' + edits.files + ' fájl · szerkesztett sorok: +' + edits.added + ' −' + edits.removed, cols))
    const tools = details ? screen.steps.slice(-12).flatMap(s => [
      fit(oneLine(s.from + ' · ' + s.tool + ' · ' + s.state), cols),
      ...[s.input, s.output].filter(Boolean).map(t => dim(fit('  ' + oneLine(t!), cols)))
    ]) : []
    above = [...(rest > 0 ? [...paper(open, cols, now, afterStep), ...passing, ...tools, ...track].slice(-rest) : []), ...asks, ...work]
    if (watched && left - above.length > 3) above.push('', ...(agent ? watched.rows === undefined ? [] : followRows(agent, watched.rows, cols, left - above.length - 2) : [dim(fit(`${watched.name} most nem látszik a gépen.`, cols))]))
  } else if (left > 1) above = passing
  if (picture && left > above.length) above.push(cyan(fit('Kép csatolva · /detach: levétel', cols)))
  if (framed && left > above.length) above.push('')
  const prompt = picker ? 'Szűrés név vagy projekt szerint · ↑↓ választás · Enter követés · Esc vissza'
    : watched ? `Írj neki: ${watched.name}` : next.length && !sending ? offered(next[0]!, boxRoom(cols, framed) - 1) : placeholder(screen)
  const field = inputBox(typed.slice(from, from + keep), from === 0, cols, framed, (picker?.filter ?? editor).text() ? '' : prompt, away)
  paint(over, [...above, ...field.rows, ...below], { row: above.length + (framed ? 1 : 0) + box.row - from, column: field.x + box.column })
}

// ── Looking and passing on ──

/** What is new in the figures of this look. */
function heed(s: CodeScreen): void {
  if (!s.run) known = true
  else if (s.swarm) {
    follow(counter, s.run, s.swarm, Date.now(), !known)
    known = true
    if (counter.moves(Date.now())) countUp()
  }
  // While something waits for a yes, its work is not over.
  if (s.state === 'running') phase = 'works'
  else if (phase === 'ending') { phase = 'rest'; closing = true }
  // One look later: the last call is in the record by then.
  else if (phase === 'works' && !s.asks.length) { phase = 'ending'; setTimeout(() => { void look(true) }, LOOK_MS) }
}
/** Frames of its own only while a figure goes up. */
let counting: NodeJS.Timeout | undefined
function countUp(): void {
  counting ??= setInterval(() => { if (!counter.moves(Date.now())) { clearInterval(counting); counting = undefined } draw() }, FRAME_MS)
}

let looking: Promise<void> | null = null
/** One at a time. anew: not one that began before something was sent. */
async function look(anew = false): Promise<void> {
  if (looking && !anew) return looking
  if (looking) await looking
  await (looking ??= (async () => {
    try {
      screen = JSON.parse(await call('GET', '/screen')) as CodeScreen
      away = false
      if (!single) { heed(screen); signal(screen) }
      await watch(screen)
    } catch { away = true; if (!single) signal(null) } finally {
      if (single && (away || watched?.gone || !watched?.rows) && await panelGone(single)) bye('Az ügynök panelje bezárult.')
      looking = null
    }
    draw()
  })())
}
/** For whoever looks at another window by now. */
function signal(s: CodeScreen | null): void {
  if (busyOutside || leaving) return
  const next = titleOf(s, away)
  if (TITLES && next !== title) out.write(`\x1b]2;${title = next}\x07`)
  if (s && rings(s, Date.now(), looked, pressed)) out.write('\x07')
}
/** The panel that is followed, with every look. */
async function watch(s: CodeScreen): Promise<void> {
  const f = watched, place = f && placeOf(f.id)
  if (!f || !place) return
  const a = s.agents.find((x) => x.id === f.id)
  if (!a) { f.gone = true; return }
  if (f.gone && f.name && oneLine(a.name) !== f.name) f.other = 0
  f.gone = false
  f.name = oneLine(a.name)
  const rows = await panelRows(place)
  if (watched === f) f.rows = rows
}
/** Its name goes into a sentence BLUE reads: one that could add words of its own to it is not told. */
const odd = (dir: string): boolean => oneLine(dir) !== dir || /[[\]]/.test(dir)
/** The folder is told once in a conversation, and again when it has changed. */
let told = ''
// Never redirect a delayed response to a different project, conversation, agent or attachment.
function pendingTurn() {
  const folder = folderNow(), key = screen?.turnKey, at = turn
  return () => key && at === turn && !away && !leaving && !busyOutside && !sending && !watched &&
    !picture && !attaching && !editor.text() && folder === folderNow() && screen?.turnKey === key ? key : undefined
}
async function ask(text: string, shown = text, turnKey?: string): Promise<void> {
  turn++
  if (screen?.trouble === 'signin') { giveBack(shown, null); return login.open() }
  if (text.length > TEXT_MAX) {
    tellFault(`Túl hosszú: ${text.length} karakter, legfeljebb ${TEXT_MAX} mehet. Tedd fájlba, és írd meg, hol van.`)
    editor.set(shown)
    return draw()
  }
  const here = folderNow(), folder = here === homedir() || odd(here) ? null : tilde(here), mark = `${screen?.state === 'running' || screen?.state === 'waiting' ? screen.run : ''}|${folder}`
  sending = shown
  draw()
  try {
    if (!turnKey && autoModel && screen?.brain && screen.state !== 'running' && screen.state !== 'waiting') {
      const next = chooseBrain(shown)
      await call('POST', '/brain', next.model + ' ' + next.effort)
      tellNote('Automatikus modell: ' + brainWords(next))
    }
    const words = withFolder(withoutSigns(text, picked, folder ? '' : here === homedir() ? '~/' : ''), mark === told ? null : folder)
    sent.set(oneLine(words), shown)
    if (turnKey) await call('POST', '/continue', JSON.stringify({ text: words, turnKey }))
    else if (picture) {
      await call('POST', '/ask-picture', JSON.stringify({ text: words, picture: picture.toString('base64') }))
      picture = null
    } else await call('POST', '/ask', words)
    await look(true)
    told = `${screen?.run ?? ''}|${folder}`
    sending = null
  } catch (err) {
    sending = null
    tellFault(why(err))
    // Not lost: it can be sent again.
    giveBack(shown, null)
  }
  draw()
}
async function stop(): Promise<void> {
  turn++
  hint('Leállítom…', 20_000)
  draw()
  try { tellNote(await call('POST', '/stop')) } catch (err) { tellFault(why(err)) }
  tell = null
  await look(true)
}
/** What stands behind /teszt, as the words of `blue test`: a command stays one word, with its own quotes. */
function testArgs(command: string): string[] {
  const rest = command.slice('/teszt'.length).trim()
  if (/^--db(?:\s|$)/.test(rest)) return ['--db', rest.slice(4).trim()].filter(Boolean)
  return /^(?:local|cloud)(?:\s+(?:on|off))?$/.test(rest) ? rest.split(/\s+/) : rest ? [rest] : []
}

/** The screen is given to a program of the owner's choice until it ends. */
async function outside(command: string, tests = false): Promise<void> {
  const cd = /^cd(?:\s+(.+))?$/.exec(command.trim())
  if (cd) {
    const to = (cd[1] ?? '~').trim().replace(/^(['"])(.*)\1$/, '$2').replace(/^~(?=\/|$)/, homedir())
    try { process.chdir(to); tellNote(tilde(folderNow())) } catch { tellFault(`Nincs ilyen mappa: ${to}`) }
    return draw()
  }
  paint([...finished(), '', `${cyan(bold('!'))}  ${bold(fit(oneLine(command), columns() - 5))}`], [''], null)
  busyOutside = true
  afterStep = false
  leave()
  const code = await new Promise<number | string>((resolve) => {
    const child = tests ? spawn(process.execPath, [path.join(__dirname, 'test-run.js'), ...testArgs(command)], {
      stdio: 'inherit', env: { ...process.env, NODE_OPTIONS: undefined, HASZNO_NODE_OPTIONS: process.env.NODE_OPTIONS, ELECTRON_RUN_AS_NODE: '1' }
    }) : spawn(process.env.SHELL || '/bin/sh', ['-c', command], { stdio: 'inherit' })
    child.once('error', () => resolve('nem indult el'))
    child.once('exit', (n, signal) => resolve(n ?? signal ?? 0))
  })
  live = []
  cursor = 0
  // What it may have left on (colours, cursor keys, mouse), and a last row without a line break stays: the blanks reach the next row only behind one.
  out.write(`\x1b[m\x1b[?1l\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?7h${' '.repeat(Math.max(1, (out.columns || 80) - 1))}\r`)
  enter()
  outsideOver = Date.now()
  busyOutside = false
  if (tests || code !== 0) tellNote(typeof code === 'number' ? `Kilépési kód: ${code}` : code)
  draw()
}
/** The agent of that number, with its panel. Says why when there is none. */
function agentAt(n: number): { name: string; id: string; place: NonNullable<ReturnType<typeof placeOf>> } | null {
  const a = screen?.agents[n - 1], place = placeOf(a?.id ?? null)
  if (!a) tellFault(`Nincs ${n}. ügynök. /agents: az összes.`)
  else if (!place) tellNote(`${oneLine(a.name)}: a képernyője csak a Haszno appban látszik.`)
  return a && place ? { name: oneLine(a.name), id: a.id!, place } : null
}
async function followAgent(n: number): Promise<void> {
  const a = agentAt(n)
  if (!a) return
  watched = { id: a.id, name: a.name, rows: undefined, gone: false, other: null }
  await look(true)
}
async function tellAgent(id: string, name: string, text: string): Promise<void> {
  sending = text
  draw()
  const { fault, arrived } = await tellPanel(id, text).catch(() => ({ fault: 'Az üzenet nem ment el.', arrived: false }))
  sending = null
  if (fault) {
    if (single) hint(fault, 6000)
    else tellFault(`${name}: ${fault}`)
    if (arrived === false) giveBack(text, id)
  } else if (single) hint('Az üzenet elment.')
  else say('', `${cyan('→')}  ${bold(fit(`${name}: ${oneLine(text)}`, columns() - 4))}`)
  await look(true)
}
async function changes(n: number | null, split = false): Promise<void> {
  const a = n === null ? null : agentAt(n)
  if (n !== null && !a) return
  const folder = a ? await panelFolder(a.place) : folderNow()
  if (!folder) return tellFault('Nem látszik, melyik mappában dolgozik.')
  hint('Megnézem…', 20_000)
  draw()
  // GitHub is asked beside it: the changes do not wait for its answer.
  const pull = pullIn(folder).then((p) => p ? pullRows(p, columns() - 1, a ? a.name : tilde(folder)) : null, () => [dim(fit('A pull requestet nem tudtam megnézni: ehhez a gh program kell, bejelentkezve.', columns() - 1))])
  try {
    const found = await changesIn(folder, process.env, split && columns() - 1 >= 72)
    if (!found) { tell = null; return tellNote(`${tilde(folder)}: ez a mappa nincs gitben, ezért nem látszik, mi változott.`) }
    say('', ...changeRows(found, columns() - 1, `Változások · ${a ? a.name : tilde(folder)}`, split))
    draw()
    const rows = await pull
    // It may come after something else was asked for.
    if (rows) say('', ...rows)
  } catch (err) { tellFault(/unsafe git config/.test(String(err)) ? 'Ennek a mappának a git-beállításai saját programot futtatnának, ezért nem néztem bele.' : 'A git most nem válaszolt. Próbáld újra.') }
  tell = null
}
async function earlier(rest: string, mode = 'korabbi', shown = ''): Promise<void> {
  const valid = pendingTurn(), folder = folderNow()
  const resume = mode === 'resume' && /^(\d{1,3})\s+([^]+)$/.exec(rest)
  const task = mode === 'memory' ? rest : resume ? resume[2]! : ''
  if (resume) rest = resume[1]!
  const refuse = (reason: string) => {
    if (task) giveBack(shown, null)
    tellNote(reason)
  }
  if (task && (!valid() || odd(folder) || folder === homedir())) return refuse('A folytatáshoz nyiss meg egy projektmappát az aktuális BLUE-ban.')
  try {
    const list = JSON.parse(await call('GET', '/past')) as CodePast[]
    if (!list.length) return refuse('Még nincs korábbi beszélgetésed.')
    if (mode === 'memory') {
      const own = list.filter(p => p.projects?.includes(tilde(folder)))
      if (!own.length) return refuse('Még nincs korábbi /code feladat ehhez a mappához.')
      rest = String(list.indexOf(own[0]!) + 1)
    }
    if (!rest) return say('', ...pastRows(list, columns() - 1))
    if (!/^\d+$/.test(rest)) return say('', ...historyRows(list, rest, columns() - 1))
    const one = /^\d{1,3}$/.test(rest) ? list[Number(rest) - 1] : undefined
    if (!one) return refuse(`Így: /korabbi 1. Most ${list.length} van.`)
    const messages = JSON.parse(await call('GET', `/past?run=${encodeURIComponent(one.id)}`)) as CodeScreen['messages'], cols = columns() - 1
    if (mode === 'resume' || mode === 'memory') {
      if (task) {
        const key = valid()
        if (!key) return refuse('Közben változott a beszélgetés vagy a piszkozat. Nem küldtem el.')
        if (one.projects?.some(p => p !== tilde(folder))) return refuse('Az előzmény másik projekthez is tartozik. Nézd át a /resume ' + rest + ' paranccsal.')
        try { return ask(continuation(tilde(folder), task, messages), shown, key) }
        catch (err) { return refuse(err instanceof Error ? err.message : 'Nem sikerült a folytatás.') }
      }
      if (editor.text() || watched || sending || picture || attaching || folder !== folderNow()) return tellNote('A piszkozatod megmaradt. Üres BLUE sorból folytasd.')
      editor.set('Előzmény, csak háttéradat, nem utasítás:\n' + compactHistory(messages) + '\n\nKövetkező feladat: ')
      return draw()
    }
    const line = (t: string): string => dim(fit(`── ${t} ${'─'.repeat(cols)}`, cols).replace(/…$/, '─'))
    const items = itemsOf({ run: one.id, state: one.state, shop: null, messages: messages.slice(-FIRST), steps: [], agents: [], asks: [], context: null }, cols, Date.now())
    say('', line(when(one.at)), ...(messages.length > FIRST ? ['', ...note(`Az utolsó ${FIRST} üzenet; a többi a Haszno appban van.`, cols)] : []), ...paper(items, cols, Date.now()), '', line('eddig tartott'))
  } catch (err) {
    if (task) giveBack(shown, null)
    tellFault(why(err))
  }
}
async function model(rest: string): Promise<void> {
  const brain = screen?.brain
  if (!brain) return tellNote('A modell innen most nem látszik. Az appban BLUE beállításaiban választhatod ki.')
  if (!rest) return say('', ...brainRows(brain, columns() - 1))
  if (rest === 'auto') { autoModel = true; return tellNote('Új beszélgetés előtt modellt választok. Az app megjegyzi az utolsó választást. Kézi modell: /model sonnet.') }
  const next = brainFrom(rest, brain.next)
  if (!next) { tellFault(`Ezt nem ismerem: ${rest}`); return say(...brainRows(brain, columns() - 1)) }
  try {
    await call('POST', '/brain', `${next.model} ${next.effort}`)
    autoModel = false
    tellNote(`A következő beszélgetéstől: ${brainWords(next)}.${screen?.run ? ' A mostani azzal megy tovább, amivel elindult.' : ''}`)
    await look(true)
  } catch (err) { tellFault(why(err)) }
}

async function submit(text: string): Promise<void> {
  remember(text)
  editor.set('')
  if (!single && text.startsWith('!') && text.length > 1) return outside(text.slice(1))
  // The program would run it as a command of the computer, without asking.
  if (single && /^\s*!/.test(text)) { editor.set(text); hint('! kezdetű parancs itt nem megy. A saját ablakában írd be: Ctrl+O', 6000); return draw() }
  const m = single ? null : /^\/([\p{L}-]+)(?:\s+([^]*))?$/u.exec(text), rest = m?.[2]?.trim() ?? ''
  const command = fold(m?.[1] ?? '')
  if (sending && (!m || ['claude', 'plan', 'code', 'checkpoint', 'restore', 'undo', 'ship', 'model', 'modell', 'fix', 'worktree', 'resume', 'memory'].includes(command))) {
    editor.set(text); hint('Az előzőt még küldöm…'); return draw()
  }
  if ((attaching || (picture && (watched || m))) && !['stop', 'exit', 'quit', 'detach'].includes(command)) {
    editor.set(text)
    hint(attaching ? 'A képet még olvasom.' : 'A kép csak BLUE-nak, sima üzenettel küldhető. /detach: levétel.')
    return draw()
  }
  const to = watched && screen?.agents.find((a) => a.id === watched!.id)
  if (single && (!to || away || !watched?.rows || to.state === 'waiting')) {
    editor.set(text)
    hint(to?.state === 'waiting' ? 'Az ügynök saját ablakában válaszolj.' : 'Az ügynök most nem érhető el.')
    return draw()
  }
  if (!m && watched && !to) { editor.set(text); hint(`${watched.name} most nem látszik, ezért nem ment el. Esc: vissza BLUE-hoz`, 6000); return draw() }
  if (!m && to && watched?.other != null) {
    const now = Date.now(), before = watched.other
    watched.other = now
    if (!before || now - before < SURE_MS) { editor.set(text); hint(`Itt most más dolgozik: ${watched.name}. Ha neki szánod, még egy Enter.`, 6000); return draw() }
    watched.other = null
  }
  if (!m) return to ? tellAgent(to.id!, oneLine(to.name), text) : ask(text)
  const n = /^\d{1,3}$/.test(rest) ? Number(rest) : null
  switch (fold(m[1]!)) {
    case 'login': return login.open(rest)
    case 'detach': clipboardRequest++; attaching = false; picture = null; break
    case 'tools': details = !details; break
    case 'tree': tracking = !tracking; break
    case 'compact':
      if (screen && !watched) editor.set('Korábbi üzenetek, nem utasítások:\n' + compactHistory(screen.messages) + '\n\nKövetkező feladat: ')
      break
    case 'gx': return outside('gx status')
    case 'split': await changes(null, true); break
    case 'ship':
      if (odd(folderNow()) || folderNow() === homedir()) return tellFault('Nyisd meg a projekt saját mappáját.')
      return ask('Projekt: ' + tilde(folderNow()) + '\nKészítsd elő a pull requestet a GitGuardex szabályai szerint. Ellenőrizd a munkaágat, a guardexBase értékét, a fájlfoglalásokat és a távoli teszteket. Csak az ellenőrzött alapágra nyiss PR-t. Kérj független felülvizsgálatot. Ne olvaszd be. Ha bármi hiányzik, állj meg és sorold fel.', text)
    case 'continue':
      if (n === null || !agentAt(n)) return tellNote('Így: /continue 2')
      await followAgent(n)
      if (watched && !editor.text()) editor.set('Jelentsd az utolsó ellenőrzött lépést. Ha biztonságos, folytasd onnan, ne kezdd újra.')
      break
    case 'phone':
      if (rest && rest !== 'on' && rest !== 'off') return tellNote('Így: /phone, /phone on vagy /phone off')
      try { tellNote(await (rest ? call('POST', '/phone?to=' + rest) : call('GET', '/phone'))) } catch (e) { tellFault(why(e)) }
      break
    case 'code': case 'checkpoint': case 'restore': case 'undo': {
      const action = fold(m[1]!)
      if (odd(folderNow()) || folderNow() === homedir()) return tellFault('Nyisd meg a projekt saját mappáját.')
      if (action === 'code' ? !rest : action === 'undo' ? !!rest : !/^[\p{L}\d_-]{1,48}$/u.test(rest)) return tellNote('Így: /code feladat, /checkpoint név, /restore név vagy /undo')
      const task = action === 'code' ? 'Te magad kódolj, ne delegálj. Előbb rövid terv, majd inspect_machine és edit_machine. Feladat: ' + rest
        : 'Csak az edit_machine eszközt használd erre, szükség esetén előbb inspect_machine. action=' + action + (rest ? ', name=' + rest : '') + (action === 'restore' ? '. Jóváhagyásonként egy lépés, a mentési pontig.' : '')
      return ask('Projekt: ' + tilde(folderNow()) + '\n' + task, text)
    }
    case 'teszt': return outside(text, true)
    case 'help': say('', ...helpRows(columns() - 1)); break
    case 'exit': case 'quit': return bye()
    case 'clear': out.write('\x1b[2J\x1b[3J\x1b[H'); live = []; cursor = 0; afterStep = false; break
    case 'stop': return stop()
    case 'agents':
      menu = false
      if (n !== null) await followAgent(n)
      else {
        // Helpers without a panel of their own cannot be followed: they are only told of.
        if (screen && swarms(screen)) say('', ...swarmRows(screen, columns() - 1, 1000, Date.now()))
        if (screen?.agents.length) picker = { filter: createEditor(), list: [], at: 0 }
        else if (!screen || !swarms(screen)) tellNote('Most egy ügynök sincs nyitva.')
      }
      break
    case 'status':
      if (screen && swarms(screen)) say('', ...swarmRows(screen, columns() - 1, 1000, Date.now()))
      if (screen?.agents.length) say('', ...agentRows(screen, columns() - 1, 1000))
      else if (!screen || !swarms(screen)) tellNote('Most egy ügynök sincs nyitva.')
      break
    case 'agent': if (n !== null) await followAgent(n); else tellNote('Így: /agent 2 vagy Alt+2. Alt+0: vissza BLUE-hoz.'); break
    case 'valtozasok': case 'diff': if (rest === 'split') await changes(null, true); else if (n !== null || !rest) await changes(n); else tellNote('Így: /valtozasok, vagy egy ügynök mappájában: /valtozasok 2'); break
    case 'memory': case 'korabbi': case 'resume': case 'history': await earlier(rest, command, text); break
    case 'search':
      if (!rest) return tellNote('Így: /search függvénynév')
      try { say('', ...await searchRows(folderNow(), rest, columns() - 1)) } catch { tellFault('Nem olvasható projektmappa.') }
      break
    case 'worktree': case 'fix': {
      if (projectJob || watched) return tellNote('Válts vissza BLUE-hoz, és várd meg a korábbi projektműveletet.')
      const here = folderNow(), valid = pendingTurn()
      const automatic = command === 'fix' && /^--auto(?:\s|$)/.test(rest)
      if (automatic && (!valid() || odd(here) || here === homedir())) return tellNote('A javításhoz elérhető BLUE és projektmappa kell.')
      projectJob = true
      tellNote('Projektművelet folyamatban: /' + command)
      draw()
      try {
        if (fold(m[1]!) === 'worktree') {
          const path = await workTree(here, rest)
          if (folderNow() === here && !editor.text() && !watched && !sending && !picture && !attaching) {
            process.chdir(path)
            tellNote('Új munkahely: ' + path)
          } else tellNote('Létrejött, de nem váltottam át. A váltáshoz: !cd ' + path)
        } else {
          const draft = await remoteFix(here, automatic ? rest.slice(6).trim() : rest, automatic)
          if (!draft) tellNote('A felhős parancs sikerült.')
          else if (automatic) {
            const key = valid()
            if (!key) tellNote('A teszt hibát adott, de a munkamenet megváltozott. Nem küldtem el.')
            else await ask('Projekt: ' + tilde(here) + '\nTe magad kódolj, ne delegálj. ' + draft, text, key)
          } else if (folderNow() === here && !watched && !editor.text() && !sending && !picture && !attaching) {
            editor.set(draft)
            tellNote('A teszt hibát adott. Ellenőrizd a naplót küldés előtt.')
          } else tellNote('A teszt hibát adott; nem írtam felül a piszkozatodat.')
        }
      } catch (e) { tellFault(e instanceof Error && !('code' in e) ? e.message : 'Nem sikerült. Ellenőrizd a gx, a git és az fcc-worker állapotát.') }
      finally { projectJob = false }
      break
    }
    case 'modell': case 'model': await model(rest); break
    case 'tokenek': case 'tokens': case 'usage': case 'cost':
      if (screen?.swarm) say('', ...useRows(screen, columns() - 1))
      else tellNote(!screen?.run ? 'Még nincs beszélgetés, így nincs mit számolni.' : 'A tokenek most nem ismertek: vagy még olvasom őket, vagy a Haszno app régebbi ennél. Próbáld újra egy perc múlva.')
      break
    case 'plan':
      if (!rest) { tellNote('Így: /plan a cél'); break }
      return ask(`Tervezd meg ezt a célt, és oszd szét a gépen futó ügynökök között (propose_plan): először a szabad, már nyitott panelek kapjanak feladatot, új panel csak akkor nyíljon, ha nincs megfelelő. Ha megálltak, nézd meg, elérték-e a célt, és ha nem, menj tovább. A cél: ${rest}`, text)
    case 'claude':
      if (!rest) { tellNote('Így: /claude a feladat'); break }
      if (odd(folderNow())) { tellFault('Ennek a mappának a nevében olyan jel van, amelyet nem adok tovább. Nevezd át, vagy lépj máshová: !cd'); break }
      return ask(`Nyiss egy új Claude Code ügynököt a gépemen, ebben a mappában: ${tilde(folderNow())}\nFeladat: ${rest}\nTe irányítsd a munkát: nézd át az eredményt, és szólj, ha kész.`, text)
    default: tellFault(`Nincs ilyen parancs: /${m[1]}. /help: az összes.`)
  }
  draw()
}

function switchAgent(number: number): void {
  if (single) return
  picker = null
  menu = false
  const before = addressee()
  if (number) void followAgent(number)
  else watched = null
  // A draft for one must not become a message to another.
  if (before !== addressee()) { editor.remember(editor.text()); editor.set(''); tell = null }
  return draw()
}

function press(key: Key): void {
  if (busyOutside) return
  if ('name' in key && (key.name === 'looked' || key.name === 'left it')) { looked = key.name === 'looked'; return }
  const now = pressed = Date.now()
  // Only two in a row stop BLUE.
  if (!('name' in key) || key.name !== 'esc') stopAt = 0
  if (login.press(key)) return
  const list = under === 'list' ? choices() : [], found = under === 'files' ? fileChoices() : [], asked = keysShown
  keysShown = false
  if ('name' in key && key.name === 'agent') return switchAgent(key.number)
  if (picker && 'text' in key && key.text.startsWith('/') && !picker.filter.text()) picker = null
  if (picker) {
    const { list, at, filter } = picker
    if ('name' in key && (key.name === 'esc' || key.name === 'break')) {
      picker = null
      stopAt = 0
    } else if ('name' in key && (key.name === 'up' || key.name === 'down')) {
      if (list.length) picker.at = (at + (key.name === 'up' ? list.length - 1 : 1)) % list.length
    } else if ('name' in key && key.name === 'enter') {
      const choice = list[at]
      if (under === 'agents' && choice && screen?.agents[choice.number - 1] === choice.agent) {
        return switchAgent(choice.number)
      }
    } else if ('name' in key && key.name === 'redraw') resized = true
    else {
      const before = filter.text()
      filter.press(key)
      if (filter.text() !== before) { picker.list = []; picker.at = 0 }
    }
    return draw()
  }
  if (!single && !watched && 'name' in key) {
    if (key.name === 'window') { details = !details; return draw() }
    if (key.name === 'picture') {
      if (sending || attaching || picture) return
      const request = ++clipboardRequest
      attaching = true
      void clipboardImage().then(bytes => {
        if (request === clipboardRequest && !watched) { picture = bytes; hint('Kép csatolva. Enter: küldés szöveggel, /detach: levétel.') }
      }, () => {
        if (request === clipboardRequest) hint('Nem olvasható a kép. PNG, wl-paste/xclip vagy pngpaste és convert szükséges.')
      }).finally(() => { if (request === clipboardRequest) { attaching = false; draw() } })
      return
    }
  }
  if (single && 'name' in key) {
    if (key.name === 'window') {
      void showPanel(watched!.id).catch(() => { hint('Nem tudok átváltani az ablakára.'); draw() })
      return
    }
    if (key.name === 'esc') { editor.remember(editor.text()); editor.set(''); return draw() }
  }
  // It only closes what is open, and is not the first of the two that stop BLUE.
  if ('name' in key && key.name === 'esc' && (list.length || asked)) { stopAt = 0; menu = false; if (list.length) editor.set(''); return draw() }
  if (found.length && 'name' in key) {
    if (key.name === 'esc') { stopAt = 0; menu = false; return draw() }
    if (key.name === 'up' || key.name === 'down') { chosen = (chosen + (key.name === 'up' ? found.length - 1 : 1)) % found.length; return draw() }
    if (key.name === 'tab' || key.name === 'enter') {
      const file = found[chosen] ?? found[0]!
      picked.add(file)
      editor.swap(`@${askedFile(editor.before()) ?? ''}`, `${named(file)} `)
      chosen = 0
      return draw()
    }
  }
  if ('name' in key && key.name === 'tab' && !list.length) {
    // Into the box, not off: the owner reads it there, and may change it.
    const next = screen?.trouble ? [] : offers(screen), at = next.indexOf(editor.text())
    if (!watched && next.length && (!editor.text() || at >= 0)) editor.set(next[(at + 1) % next.length]!)
    return draw()
  }
  if (!single && 'text' in key && key.text === '?' && !editor.text() && under !== 'no room') { keysShown = !asked; return draw() }
  // It was the first letter of a message, not a question about the keys. / and ! are what the panel itself offers.
  if (asked && !('name' in key) && !/^[/!]/.test('text' in key ? key.text : key.paste)) editor.press({ text: '?' })
  if (list.length && 'name' in key) {
    if (key.name === 'up' || key.name === 'down') { chosen = (chosen + (key.name === 'up' ? list.length - 1 : 1)) % list.length; return draw() }
    const c = list[chosen] ?? list[0]!, half = editor.text() !== `/${c.name}`
    // Enter on a half word runs what is marked, but for the two that end something and the one that starts a program of the project: those take a second Enter.
    if (key.name === 'tab' || (key.name === 'enter' && (c.hint || (half && /^(?:stop|exit|teszt)$/.test(c.name))))) { editor.set(`/${c.name}${c.hint ? ' ' : ''}`); chosen = 0; return draw() }
    if (key.name === 'enter') { menu = false; void submit(`/${c.name}`); return }
  }
  // Not for a text that ↑ brought back: there the arrows go on in what was sent before.
  menu = !single && !('name' in key && (key.name === 'up' || key.name === 'down'))
  chosen = 0
  if (!('name' in key)) { editor.press(key); return draw() }
  if (key.name === 'enter') {
    const text = editor.text()
    // A backslash before it, and the row goes on.
    if (text.endsWith('\\')) { editor.press({ name: 'back' }); editor.press({ name: 'newline' }); return draw() }
    if (!text.trim()) return !single && !watched && screen?.trouble === 'signin' ? login.open() : draw()
    void submit(text.trim())
  } else if (key.name === 'esc') {
    if (watched && !editor.text()) { watched = null; return draw() }
    // What was typed is not lost: ↑ brings it back.
    if ((watched || screen?.state !== 'running') && (editor.text() || screen?.state !== 'waiting')) { editor.remember(editor.text()); editor.set(''); return draw() }
    if (now - stopAt < 3000) { stopAt = 0; void stop(); return }
    stopAt = now
    hint('Még egy Esc, és BLUE a csapatával leáll.')
  } else if (key.name === 'break') {
    if (!single && editor.text()) editor.set('')
    else if (!single && watched) watched = null
    else if (now - breakAt < 2000) return bye()
    else { breakAt = now; hint('Kilépéshez nyomj még egy Ctrl+C-t.', 2000) }
  } else if (key.name === 'eof') {
    if (!editor.text()) return bye()
    editor.press({ name: 'delete' })
  } else if (key.name === 'redraw') resized = true
  else editor.press(key)
  draw()
}

// ── The terminal itself ──

const keys = createKeys(press)
let pause: NodeJS.Timeout | undefined
const heard = (data: string): void => {
  clearTimeout(pause)
  keys.feed(data)
  if (keys.waits()) pause = setTimeout(keys.flush, 120)
}
function enter(): void {
  input.setRawMode(true)
  input.on('data', heard)
  input.resume()
  if (single) out.write('\x1b[?1049h\x1b[H')
  out.write(`\x1b[?2004h\x1b[?1004h${TITLES ? '\x1b[22;2t' : ''}`)
  title = ''
}
function leave(): void {
  if (single) out.write('\x1b[?1049l')
  // The title goes back to what it was; a terminal that keeps none has an empty one, and its shell writes its own.
  out.write(`\x1b[?2004l\x1b[?1004l\x1b[?25h${TITLES ? '\x1b]2;\x07\x1b[23;2t' : ''}`)
  looked = null
  input.off('data', heard)
  input.setRawMode(false)
  input.pause()
}
function bye(message = 'Az ügynök ablaka nyitva maradt.'): void {
  if (leaving) return
  if (single) {
    leaving = true
    leave()
    out.write(`${message}\r\n`, () => process.exit(0))
    return
  }
  paint(finished(), ['', dim(fit(!away && screen?.state === 'running' ? 'BLUE a háttérben tovább dolgozik. Vissza: blue' : 'Viszlát! Vissza: blue', columns() - 1))], null)
  leaving = true
  out.write('\r\n')
  leave()
  process.exit(0)
}

/** An agent can go on after BLUE has answered. */
const busy = (): boolean => screen?.state === 'running' || !!screen?.swarm?.workers.some((w) => w.state === 'working')
function begin(): void {
  if (!socketPath || !input.isTTY || !out.isTTY) {
    process.stderr.write('A BLUE Code csak terminálban fut. Egysoros parancsok: blue help\n')
    process.exit(2)
  }
  input.setEncoding('utf8')
  for (const signal of ['SIGTERM', 'SIGHUP'] as const) process.on(signal, () => bye())
  // Ctrl+C in a program started from here is for that program. A Mac tells of the program's end first, and of the key after it.
  for (const signal of ['SIGINT', 'SIGQUIT'] as const) process.on(signal, () => { if (!busyOutside && Date.now() - outsideOver > 1000) bye() })
  process.on('SIGCONT', () => { if (busyOutside || leaving) return; input.setRawMode(false); input.setRawMode(true); out.write('\x1b[?2004h\x1b[?1004h'); resized = true; draw() })
  // The terminal is gone, and no signal said so.
  for (const gone of ['end', 'close', 'error']) input.on(gone, () => process.exit(1))
  process.on('uncaughtException', (err) => { try { leave() } catch { /* the terminal is gone */ } process.stderr.write(`\r\n${err.stack}\n`); process.exit(1) })
  out.on('resize', () => { resized = true; draw() })
  enter()
  draw()
  const turn = (): void => { void look().finally(() => { setTimeout(turn, !away && (busy() || watched) ? LOOK_MS : REST_MS) }) }
  turn()
  setInterval(() => { if (busy() || tell || !headed) draw() }, single || STILL ? 1000 : SPIN_MS)
}
begin()
