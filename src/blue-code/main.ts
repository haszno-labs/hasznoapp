// BLUE Code: `blue` typed into a terminal. It shows the work of the BLUE that runs in the Haszno app and passes on what is typed,
// through the same socket as the one-line commands (assets/blue-cli.sh), and so with no more rights than they have: a yes to
// BLUE's requests is given in the app or on the phone, because any program of this user could type here as well.
import { execFile, spawn } from 'node:child_process'
import { request } from 'node:http'
import { homedir } from 'node:os'
import * as path from 'node:path'
import type { CodeScreen } from '../workspace/main/blue/control'
import { createEditor, createKeys, type Key } from './editor'
import { amber, blue, bold, dim, fit, oneLine, plain, red, width } from './text'
import { agentRows, askRows, head, helpRows, itemsOf, settled, withFolder, workRow, type Item } from './view'

// Set only to run this file; the programs started from here must not get it.
delete process.env.ELECTRON_RUN_AS_NODE
// An AppImage starts this through its AppRun, which puts its own mount into the paths.
const mount = process.env.APPDIR
if (mount && process.execPath.startsWith(`${mount}/`)) {
  for (const name of ['PATH', 'LD_LIBRARY_PATH', 'XDG_DATA_DIRS', 'GSETTINGS_SCHEMA_DIR']) {
    const rest = (process.env[name] ?? '').split(':').filter((d) => d && d !== mount && !d.startsWith(`${mount}/`)).join(':')
    if (rest) process.env[name] = rest
    else delete process.env[name]
  }
  for (const name of ['APPDIR', 'APPIMAGE', 'ARGV0', 'OWD']) delete process.env[name]
}

const socketPath = process.env.HASZNO_BLUE_SOCKET ?? ''
const out = process.stdout, input = process.stdin
const LOOK_MS = 700, REST_MS = 2000, SPIN_MS = 150
/** BLUE takes 4000 characters of a message, with the folder. */
const TEXT_MAX = 3800
/** Of the conversation as it stands at the start; the rest is in the app. */
const FIRST = 20

function call(method: 'GET' | 'POST', where: string, body = ''): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = request({ socketPath, path: where, method, timeout: method === 'GET' ? 15_000 : 150_000 }, (res) => {
      const parts: Buffer[] = []
      res.on('data', (d: Buffer) => parts.push(d))
      res.on('error', reject)
      res.on('end', () => {
        const text = Buffer.concat(parts).toString('utf8').trim()
        if (res.statusCode === 200) resolve(text)
        else reject(Object.assign(new Error(text || 'Ismeretlen hiba.'), { said: true }))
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
  // Not cleared from the very first cell: there tmux puts the whole window into its history, at every paint.
  let s = '\x1b[?2026h\x1b[?25l\x1b[?7l\r' + (up ? `\x1b[${up}A` : '') + ' \x1b[J\r'
  for (const r of over) s += `${r}\r\n`
  s += next.join('\r\n')
  if (at) {
    const back = next.length - 1 - at.row
    s += `\r${back ? `\x1b[${back}A` : ''}${at.column ? `\x1b[${at.column}C` : ''}\x1b[?25h`
  }
  out.write(`${s}\x1b[?7h\x1b[?2026l`)
  live = next
  cursor = at ? at.row : Math.max(0, next.length - 1)
  spot = at ?? { row: -1, column: -1 }
  resized = false
}
let resized = false, spot = { row: -1, column: -1 }

// ── What is known ──

let screen: CodeScreen | null = null, away = false, first = true
const written = new Set<string>()
let run: string | null = null
/** Seen, but not over yet. */
let unfinished: Item[] = []
let sending: string | null = null
const sent = new Map<string, string>()
let tell: { text: string; until: number } | null = null
let busyOutside = false, leaving = false
/** When the last program started from here ended. */
let outsideOver = 0
let stopAt = 0, breakAt = 0
const editor = createEditor()
const waiting: string[] = []
const say = (...rows: string[]): void => { waiting.push(...rows) }
const hint = (text: string, ms = 3000): void => { tell = { text, until: Date.now() + ms } }

/** The name of a folder can hold anything, also in an archive somebody else made. */
const tilde = (dir: string): string => oneLine(dir === homedir() ? '~' : dir.startsWith(`${homedir()}${path.sep}`) ? `~${dir.slice(homedir().length)}` : dir)
/** It may be deleted by now. */
const folderNow = (): string => { try { return process.cwd() } catch { return homedir() } }

function draw(): void {
  if (busyOutside || leaving) return
  const cols = columns() - 1, now = Date.now(), over: string[] = waiting.splice(0)
  let moving: string[] = [], agents: string[] = []
  const box = editor.rows(cols - 2), typed = box.rows.map((r, i) => `${i ? ' ' : blue('❯')} ${r}`)
  // The keyboard of a phone leaves few rows: the text box first, then what works, then the agents.
  const room = Math.max(1, (out.rows || 24) - 1)
  const keep = Math.min(typed.length, Math.max(1, room - 4)), from = Math.max(0, Math.min(box.row - keep + 1, typed.length - keep))
  let left = room - keep - 3
  if (screen) {
    const items = itemsOf(screen, cols, now, sent)
    // Fell off the list, or its conversation ended, before it was over: written as it was last seen.
    const here = new Set(items.map((i) => i.key))
    for (const i of unfinished) if (!here.has(i.key)) { written.add(i.key); over.push(...i.rows()) }
    // Between two of them there is none.
    if (screen.run && screen.run !== run) {
      if (run !== null) over.push('', dim(`── új beszélgetés ${'─'.repeat(Math.max(0, cols - 18))}`))
      run = screen.run
    }
    if (first) {
      for (const i of items.slice(0, -FIRST)) written.add(i.key)
      if (items.length > FIRST) over.push('', dim('… a korábbiak a Haszno appban vannak'))
      first = false
    }
    const { over: done, open } = settled(items, written)
    unfinished = open
    for (const i of done) { written.add(i.key); over.push(...i.rows()) }
    moving = [...open.flatMap((i) => i.rows()), ...(sending ? ['', dim(fit(`❯ ${oneLine(sending)}`, cols))] : []), ...askRows(screen, cols), ...workRow(screen, cols, now)]
    moving = left > 0 ? moving.slice(-left) : []
    left -= moving.length
    agents = agentRows(screen, cols, Math.min(left - 1, 10))
  } else if (sending) moving = ['', dim(fit(`❯ ${oneLine(sending)}`, cols))]
  if (tell && tell.until < now) tell = null
  const working = screen?.agents.filter((a) => a.state === 'working').length ?? 0
  const state = away ? 'nincs kapcsolat a Haszno appal' : !screen ? 'kapcsolódás…' : screen.state === 'running' ? 'esc: leállítás' : { none: 'írd le, mit szeretnél', waiting: 'BLUE rád vár', finished: 'BLUE elkészült', stopped: 'BLUE leállt' }[screen.state]
  const status = tell ? amber(fit(tell.text, cols)) : (away ? red : dim)(fit(`►► ${state}${working ? ` · ${working} ügynök dolgozik` : ''}${screen?.shop ? ` · ${oneLine(screen.shop)}` : ''} · /help`, cols))
  // Hardly any room, as over the keyboard of a phone: the text box alone.
  const line = room < 5 ? [] : [dim('─'.repeat(cols))]
  const next = [...moving, ...(agents.length ? ['', ...agents] : []), ...line, ...typed.slice(from, from + keep), ...line, ...(room > keep ? [status] : [])]
  paint(over, next, { row: next.length - (room > keep ? 1 : 0) - line.length - keep + box.row - from, column: 2 + box.column })
}

// ── Looking and passing on ──

let looking: Promise<void> | null = null
/** One at a time. anew: not one that began before something was sent. */
async function look(anew = false): Promise<void> {
  if (looking && !anew) return looking
  if (looking) await looking
  await (looking ??= (async () => {
    try {
      screen = JSON.parse(await call('GET', '/screen')) as CodeScreen
      away = false
    } catch { away = true } finally { looking = null }
    draw()
  })())
}
/** Its name goes into a sentence BLUE reads: one that could add words of its own to it is not told. */
const odd = (dir: string): boolean => oneLine(dir) !== dir || /[[\]]/.test(dir)
/** The folder is told once in a conversation, and again when it has changed. */
let told = ''
async function ask(text: string, shown = text): Promise<void> {
  if (text.length > TEXT_MAX) {
    say(red(`● Túl hosszú: ${text.length} karakter, legfeljebb ${TEXT_MAX} mehet. Tedd fájlba, és írd meg, hol van.`))
    editor.set(shown)
    return draw()
  }
  const here = folderNow(), folder = here === homedir() || odd(here) ? null : tilde(here), mark = `${screen?.state === 'running' || screen?.state === 'waiting' ? screen.run : ''}|${folder}`
  sending = shown
  draw()
  try {
    const words = withFolder(text, mark === told ? null : folder)
    sent.set(oneLine(words), shown)
    await call('POST', '/ask', words)
    await look(true)
    told = `${screen?.run ?? ''}|${folder}`
    sending = null
  } catch (err) {
    sending = null
    say(red(`● ${oneLine(why(err))}`))
    // Not lost: it can be sent again.
    if (!editor.text()) editor.set(shown)
  }
  draw()
}
async function stop(): Promise<void> {
  hint('Leállítom…', 20_000)
  draw()
  try { say(dim(`● ${oneLine(await call('POST', '/stop'))}`)) } catch (err) { say(red(`● ${oneLine(why(err))}`)) }
  tell = null
  await look(true)
}
/** The screen is given to a program of the owner's choice until it ends. */
async function outside(command: string): Promise<void> {
  const cd = /^cd(?:\s+(.+))?$/.exec(command.trim())
  if (cd) {
    const to = (cd[1] ?? '~').trim().replace(/^(['"])(.*)\1$/, '$2').replace(/^~(?=\/|$)/, homedir())
    try { process.chdir(to); say(dim(`● ${tilde(folderNow())}`)) } catch { say(red(`● Nincs ilyen mappa: ${oneLine(to)}`)) }
    return draw()
  }
  paint([`${amber('!')} ${bold(oneLine(command))}`], [''], null)
  busyOutside = true
  leave()
  const code = await new Promise<number | string>((resolve) => {
    const child = spawn(process.env.SHELL || '/bin/sh', ['-c', command], { stdio: 'inherit' })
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
  if (code !== 0) say(dim(`  ⎿ ${typeof code === 'number' ? `kilépési kód: ${code}` : code}`))
  say('')
  draw()
}
/** The end of what stands on the panel of an agent; tmux is asked here, with the owner's own rights. */
async function agentScreen(n: number): Promise<void> {
  const a = screen?.agents[n - 1], m = /^tmux:([\w.-]{1,80}):(%\d{1,9})$/.exec(a?.id ?? '')
  if (!a) return void say(red(`● Nincs ${n}. ügynök. /agents: az összes.`))
  if (!m) return void say(dim(`● ${oneLine(a.name)}: a képernyője csak a Haszno appban látszik.`))
  const text = await new Promise<string | null>((done) => { execFile('tmux', ['-L', m[1]!, 'capture-pane', '-p', '-J', '-t', m[2]!], { timeout: 5000, maxBuffer: 1 << 20 }, (err, s) => done(err ? null : s)) })
  if (text === null) return void say(red('● Az ügynök képernyője most nem olvasható.'))
  const rows = plain(text).trimEnd().split('\n').slice(-Math.max(8, (out.rows || 24) - 8))
  say('', `${blue('◆')} ${bold(oneLine(a.name))}`, ...rows.map((r) => dim(fit(`│ ${r}`, columns() - 1))), '')
}

async function submit(text: string): Promise<void> {
  editor.remember(text)
  editor.set('')
  if (text.startsWith('!') && text.length > 1) return outside(text.slice(1))
  if (sending && !/^\/(?!claude|plan)/.test(text)) { editor.set(text); hint('Az előzőt még küldöm…'); return draw() }
  const m = /^\/([\p{L}-]+)(?:\s+([^]*))?$/u.exec(text), rest = m?.[2]?.trim() ?? ''
  if (!m) return ask(text)
  switch (m[1]) {
    case 'help': say('', ...helpRows(columns() - 1), ''); break
    case 'exit': case 'quit': return bye()
    case 'clear': out.write('\x1b[2J\x1b[3J\x1b[H'); live = []; cursor = 0; break
    case 'stop': return stop()
    case 'status': case 'agents': say('', ...(screen?.agents.length ? agentRows(screen, columns() - 1, 1000) : [dim('● Most egy ügynök sincs nyitva.')]), ''); break
    case 'agent': if (/^\d{1,3}$/.test(rest)) await agentScreen(Number(rest)); else say(dim('● Így: /agent 2')); break
    case 'plan':
      if (!rest) { say(dim('● Így: /plan a cél')); break }
      return ask(`Tervezd meg ezt a célt, és oszd szét a gépen futó ügynökök között (propose_plan): először a szabad, már nyitott panelek kapjanak feladatot, új panel csak akkor nyíljon, ha nincs megfelelő. Ha megálltak, nézd meg, elérték-e a célt, és ha nem, menj tovább. A cél: ${rest}`, text)
    case 'claude':
      if (!rest) { say(dim('● Így: /claude a feladat')); break }
      if (odd(folderNow())) { say(red('● Ennek a mappának a nevében olyan jel van, amelyet nem adok tovább. Nevezd át, vagy lépj máshová: !cd')); break }
      return ask(`Nyiss egy új Claude Code ügynököt a gépemen, ebben a mappában: ${tilde(folderNow())}\nFeladat: ${rest}\nTe irányítsd a munkát: nézd át az eredményt, és szólj, ha kész.`, text)
    default: say(red(`● Nincs ilyen parancs: /${m[1]}. /help: az összes.`))
  }
  draw()
}

function press(key: Key): void {
  if (busyOutside) return
  const now = Date.now()
  // Only two in a row stop BLUE.
  if (!('name' in key) || key.name !== 'esc') stopAt = 0
  if (!('name' in key)) { editor.press(key); return draw() }
  if (key.name === 'enter') {
    const text = editor.text()
    // As in Claude Code: a backslash before it, and the row goes on.
    if (text.endsWith('\\')) { editor.press({ name: 'back' }); editor.press({ name: 'newline' }); return draw() }
    if (!text.trim()) return
    void submit(text.trim())
  } else if (key.name === 'esc') {
    // What was typed is not lost: ↑ brings it back.
    if (screen?.state !== 'running' && (editor.text() || screen?.state !== 'waiting')) { editor.remember(editor.text()); editor.set(''); return draw() }
    if (now - stopAt < 3000) { stopAt = 0; void stop(); return }
    stopAt = now
    hint('Még egy Esc, és BLUE a csapatával leáll.')
  } else if (key.name === 'break') {
    if (editor.text()) editor.set('')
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
  out.write('\x1b[?2004h')
}
function leave(): void {
  out.write('\x1b[?2004l\x1b[?25h')
  input.off('data', heard)
  input.setRawMode(false)
  input.pause()
}
function bye(): void {
  if (leaving) return
  const busy = !away && screen?.state === 'running'
  paint([], [dim(busy ? 'BLUE a háttérben tovább dolgozik. Vissza: blue' : 'Viszlát! Vissza: blue')], null)
  leaving = true
  out.write('\r\n')
  leave()
  process.exit(0)
}

function begin(): void {
  if (!socketPath || !input.isTTY || !out.isTTY) {
    process.stderr.write('A BLUE Code csak terminálban fut. Egysoros parancsok: blue help\n')
    process.exit(2)
  }
  input.setEncoding('utf8')
  for (const signal of ['SIGTERM', 'SIGHUP'] as const) process.on(signal, bye)
  // Ctrl+C in a program started from here is for that program. A Mac tells of the program's end first, and of the key after it.
  for (const signal of ['SIGINT', 'SIGQUIT'] as const) process.on(signal, () => { if (!busyOutside && Date.now() - outsideOver > 1000) bye() })
  process.on('SIGCONT', () => { if (busyOutside || leaving) return; input.setRawMode(false); input.setRawMode(true); out.write('\x1b[?2004h'); resized = true; draw() })
  // The terminal is gone, and no signal said so.
  for (const gone of ['end', 'close', 'error']) input.on(gone, () => process.exit(1))
  process.on('uncaughtException', (err) => { try { leave() } catch { /* the terminal is gone */ } process.stderr.write(`\r\n${err.stack}\n`); process.exit(1) })
  out.on('resize', () => { resized = true; draw() })
  enter()
  say(...head(tilde(folderNow()), columns() - 1))
  draw()
  const turn = (): void => { void look().finally(() => { setTimeout(turn, !away && screen?.state === 'running' ? LOOK_MS : REST_MS) }) }
  turn()
  setInterval(() => { if (screen?.state === 'running' || tell) draw() }, SPIN_MS)
}
begin()
