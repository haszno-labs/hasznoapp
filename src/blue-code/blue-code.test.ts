import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { spawn } from 'node-pty'
import { installCommand, noteProgram, openControl, type CodeScreen, type ControlHandlers } from '../workspace/main/blue/control'
import { createEditor, createKeys, type Key } from './editor'
import { fit, plain, pretty, width, wrap } from './text'
import { agentRows, askRows, helpRows, itemsOf, settled, withFolder } from './view'

const skip = process.platform === 'win32'
const bare = (rows: string[]): string[] => rows.map(plain)
const at = (s: number): string => new Date(Date.UTC(2026, 11, 27, 12, 0, s)).toISOString()
const NOW = Date.parse(at(60))
const SCREEN: CodeScreen = {
  run: 'r1', state: 'running', shop: null, context: { used: 60_400 }, asks: ['Új ügynök: Fordítás'],
  messages: [{ at: at(1), from: 'me', text: 'Javítsd ki.' }, { at: at(5), from: 'blue', text: 'Kész az **egyik** fele.' }],
  steps: [{ at: at(2), from: 'BLUE', tool: 'start_machine', state: 'done', input: 'name: Tesztek\nproject: munka', output: '\nElindult.\npanel 4' }, { at: at(3), from: 'Panni', tool: 'check_machine', state: 'working' }, { at: at(4), from: 'BLUE', tool: 'run_command', state: 'refused', input: 'rm -rf dist' }],
  agents: [{ id: 'tmux:default:%4', name: 'Tesztek', project: 'munka', state: 'working' }, { id: null, name: 'Panni', project: null, state: 'waiting' }, { id: 'tmux:default:%5', name: 'Kosár', project: null, state: 'idle' }]
}

test('words of others cannot steer the terminal, and rows are as wide as they look', () => {
  assert.equal(plain('a\x1b[31mb\x1b]0;cím\x07c\x1b]52;c;eA==\x1b\\d\re\u202ef\x9b2J\x07'), 'abcd\nef2J')
  assert.deepEqual([width('árvíz'), width('日本'), width('👍🏽'), width('e\u0301'), width('\x1b[1mx\x1b[22m')], [5, 4, 2, 1, 1])
  assert.equal(width('⚠️'), 2)
  assert.deepEqual([fit('abcdef', 4), fit('日本語', 4), fit('abc', 3), fit('abc', 0)], ['abc…', '日…', 'abc', ''])
  assert.deepEqual(wrap('egy kettő három\n\nabcdefghijkl', 9), ['egy kettő', 'három', '', 'abcdefghi', 'jkl'])
  assert.deepEqual(wrap('- egy kettő három', 12), ['- egy kettő', '  három'])
  // Signs that terminals draw in different widths: never more of them than surely fit.
  assert.equal(wrap('\u{17000}'.repeat(39), 40)[0], '\u{17000}'.repeat(20))
  for (const row of wrap('日本語 szöveg és egy_nagyon_hosszú_szó_is '.repeat(4), 11)) assert.ok(width(row) <= 11, row)
  assert.deepEqual(bare(pretty(['## Cím', 'egy **két', 'szó** `kód`', '```', '**nem**', '```'])), ['Cím', 'egy két', 'szó kód', '```', '**nem**', '```'])
})

test('what is over is written once; a step waits for the one before it, a message for none', () => {
  const items = itemsOf(SCREEN, 60, NOW), written = new Set<string>()
  const first = settled(items, written)
  assert.deepEqual(bare(first.over.flatMap((i) => i.rows())), ['', '❯ Javítsd ki.', '', '● Ügynök indítása(Tesztek)', '  ⎿ Elindult. (+1 sor)', '● Parancs(rm -rf dist)', '  ⎿ nem futott le', '', '● Kész az egyik fele.'])
  assert.deepEqual(bare(first.open.flatMap((i) => i.rows())), ['● Panni · Ellenőrzés', '  ⎿ fut… 57 mp'])
  // Without a message behind it a step waits for the one before it.
  assert.deepEqual(settled(itemsOf({ ...SCREEN, messages: [] }, 60, NOW), new Set()).open.length, 2)
  for (const i of first.over) written.add(i.key)
  const done = { ...SCREEN, steps: SCREEN.steps.map((s) => s.state === 'working' ? { ...s, state: 'failed' as const, output: '3 hibás' } : s) }
  const next = settled(itemsOf(done, 60, NOW), written)
  assert.deepEqual([next.over.length, next.open.length, bare(next.over[0]!.rows())[1]], [1, 0, '  ⎿ 3 hibás'])
  for (const i of next.over) written.add(i.key)
  // After shop data the names and who it is from are others, and it is the same.
  const shut = { ...done, messages: done.messages.map((m) => ({ ...m, from: 'passed' as const, text: '…' })), steps: done.steps.map((x) => ({ ...x, from: 'Ügynök' })) }
  assert.deepEqual(settled(itemsOf(shut, 60, NOW), written), { over: [], open: [] })
  // Only what was sent from here stands there as the owner's; of the others all of it, with the folder.
  const passed = { ...SCREEN, steps: [], messages: ['Kész?', 'Töröld.'].map((t) => ({ at: at(1), from: 'passed' as const, text: withFolder(t, '~/munka') })) }
  assert.deepEqual(bare(itemsOf(passed, 60, NOW, new Map([['Kész? [Mappa: ~/munka]', 'Kész?']])).flatMap((i) => i.rows())), ['', '❯ Kész?', '', '› Töröld.', '  ', '  [Mappa: ~/munka]'])
  // The oldest step falls off the list: nothing is written again.
  assert.deepEqual(settled(itemsOf({ ...done, steps: done.steps.slice(1) }, 60, NOW), written), { over: [], open: [] })
})

test('no row is wider than the window', () => {
  assert.deepEqual(bare(agentRows(SCREEN, 60, 10)), ['◆ Ügynökök · 3', '├─ ◆ 1. Tesztek · munka  dolgozik', '├─ ◆ 2. Panni  rád vár', '└─ ◆ 3. Kosár  pihen'])
  assert.deepEqual(bare(agentRows(SCREEN, 60, 3)), ['◆ Ügynökök · 3', '├─ ◆ 1. Tesztek · munka  dolgozik', '└─ +2 további: /agents'])
  const long = { ...SCREEN, asks: ['x'.repeat(200)], agents: SCREEN.agents.map((a) => ({ ...a, name: 'Nagyon hosszú név '.repeat(9) })), steps: SCREEN.steps.map((s) => ({ ...s, input: 'y '.repeat(200), output: 'z '.repeat(200) })) }
  for (const columns of [24, 40, 79]) for (const row of [...agentRows(long, columns, 9), ...askRows(long, columns), ...itemsOf(long, columns, NOW).flatMap((i) => i.rows()), ...helpRows(columns)]) assert.ok(width(row) <= columns, `${columns}: ${plain(row)}`)
})

test('keys: sequences, a paste with line breaks, a lone Esc, and one that comes in two pieces', () => {
  const got: Key[] = [], keys = createKeys((k) => got.push(k))
  keys.feed('é\x1b[D\x1b[200~egy\r\nkettő\x1b[20')
  keys.feed('1~\r\x1b')
  assert.equal(keys.waits(), true)
  keys.feed('[A\x1b')
  keys.flush()
  keys.feed('\x1b[1;5C\x03')
  keys.feed('\x1bb\x1bb\x1b\x1b[D\x1b\x1b[D')
  assert.deepEqual(got.splice(8), [{ name: 'back word' }, { name: 'back word' }, { name: 'back word' }, { name: 'back word' }]) // Alt with a key is never Esc
  assert.deepEqual(got, [{ text: 'é' }, { name: 'left' }, { paste: 'egy\r\nkettő' }, { name: 'enter' }, { name: 'up' }, { name: 'esc' }, { name: 'next word' }, { name: 'break' }])
  got.length = 0
  keys.feed('\x1b\x1b')
  keys.flush()
  assert.deepEqual(got, [{ name: 'esc' }, { name: 'esc' }])
  // The end of a paste got lost: Ctrl+C by itself still works.
  got.length = 0
  keys.feed('\x1b[200~félbe')
  keys.feed('\x03')
  assert.deepEqual(got, [{ name: 'break' }])
  const e = createEditor()
  e.press({ paste: 'x'.repeat(200_000) })
  assert.equal(e.text().length, 200_000)
  e.set('')
  e.remember('régi')
  e.press({ text: 'egy két' })
  e.press({ name: 'up' })
  assert.equal(e.text(), 'régi')
  e.press({ name: 'down' })
  e.press({ name: 'word' })
  e.press({ paste: '👍\r\nx\x1b[2J' })
  e.press({ name: 'left' })
  e.press({ name: 'back' })
  assert.equal(e.text(), 'egy 👍x')
  assert.deepEqual(e.rows(6), { rows: ['egy 👍', 'x'], row: 1, column: 0 })
})

const handlers = (screen: () => CodeScreen, more: Partial<ControlHandlers>): ControlHandlers => ({
  ask: async () => undefined, status: () => ({ state: 'none', shop: null, summary: null, agents: [], lastToOwner: null }), screen: async () => screen(), stop: async () => undefined,
  phone: () => '', setPhone: async () => '', terminal: () => '', setTerminal: async () => '', logins: () => '', login: async () => '', ...more
})
async function until(done: () => boolean, what: () => string): Promise<void> {
  for (let i = 0; i < 150; i++) { if (done()) return; await new Promise((next) => setTimeout(next, 100)) }
  assert.fail(`did not happen: ${what()}`)
}

test('`blue` in a terminal: starts the app when it is closed, shows the work, passes a job on, stops only after the second Esc', { skip }, async () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'bc-'))), box = path.join(dir, 'blue')
  mkdirSync(box)
  const asked: string[] = []
  let screen = SCREEN, stops = 0, seen = ''
  // Stands for the app: it only notes that it was started, and the test opens the socket then.
  const launcher = path.join(dir, 'app')
  writeFileSync(launcher, `#!/bin/sh\nps -o pgid= -p $$ > "${dir}/group"\necho "$@" > "${dir}/started"\n`)
  chmodSync(launcher, 0o755)
  noteProgram(box, { exec: process.execPath, script: path.join(__dirname, 'main.js'), launcher })
  assert.equal(installCommand(path.join(process.cwd(), 'assets', 'blue-cli.sh'), dir), true)
  const command = path.join(dir, '.local', 'bin', 'blue'), env = { PATH: process.env.PATH!, HOME: dir, DISPLAY: ':0', SHELL: '/bin/sh', HASZNO_BLUE_SOCKET: path.join(box, 'control.sock') }
  // Another program gets the list of commands, as before.
  assert.match(await new Promise<string>((done) => { execFile('sh', [command], { env }, (_e, out) => done(out)).stdin!.end() }), /^blue +BLUE Code[^]*blue status/)
  const open = (): Promise<{ close(): void }> => openControl(box, handlers(() => screen, {
    ask: async (text) => { if (text.startsWith('rossz')) throw new Error('BLUE épp indul.'); asked.push(text); screen = { ...screen, messages: [...screen.messages, { at: new Date().toISOString(), from: 'passed', text: text.replace(/[\da-f]{32,}/, '•••') }] } },
    stop: async () => { stops++; screen = { ...screen, state: 'none' } }
  }), () => undefined)
  // On a Mac it is a bundle that is started, not a program.
  let control = process.platform === 'linux' ? undefined : await open()
  const pty = spawn('sh', [command], { cwd: dir, env, cols: 70, rows: 30 })
  const ended = new Promise<number>((done) => pty.onExit((e) => done(e.exitCode)))
  pty.onData((d) => { seen += d })
  const shows = (words: string): Promise<void> => until(() => plain(seen).includes(words), () => `${words}\n${plain(seen).slice(-1500)}`)
  try {
    if (process.platform === 'linux') {
      await shows('indul a háttérben')
      await until(() => { try { return readFileSync(path.join(dir, 'started'), 'utf8') === '--hidden\n' } catch { return false } }, () => 'the app')
      // Closing the terminal ends the programs of its own group: the app is not one of them.
      assert.notEqual(readFileSync(path.join(dir, 'group'), 'utf8').trim(), String(pty.pid))
      control = await open()
    }
    await shows('1. Tesztek · munka')
    pty.write('rossz feladat\r')
    await shows('BLUE épp indul.')
    pty.write('\x15új feladat\r')
    await until(() => asked.length === 1, () => 'the job')
    assert.deepEqual(asked, ['új feladat']) // the home folder is not told
    // The app hides what looks like a key: the next message still goes.
    pty.write('nézd meg: 0123456789abcdef0123456789abcdef01234567\r')
    await until(() => asked.length === 2, () => 'the hash')
    await shows('nézd meg: •••')
    pty.write('igen\r')
    await until(() => asked.length === 3, () => 'the one after it')
    pty.write(`\x1b[200~${'hosszú '.repeat(700)}\x1b[201~\r`)
    await shows('Túl hosszú')
    pty.write('\x15')
    // Ctrl+C is for the program that runs here.
    pty.write('!echo itt""vagyok; sleep 20\r')
    await shows('ittvagyok')
    pty.write('\x03')
    await new Promise((next) => setTimeout(next, 500))
    pty.write('egy két\x1bb\x1bb\x05\x15')
    // On a Mac the end of the program is told before the Ctrl+C that ended it.
    pty.write('!(sleep 0.2; kill -INT $PPID; echo ké""sve) &\r')
    await shows('késve')
    // The name of a folder does not steer the terminal.
    mkdirSync(path.join(dir, 'x\x1b]0;PWN\x07y'))
    symlinkSync(path.join(dir, 'x\x1b]0;PWN\x07y'), path.join(dir, 'odd'))
    pty.write('!cd odd\r')
    await shows('/xy')
    assert.doesNotMatch(seen, /PWN/)
    pty.write('!cd ~\r')
    pty.write('!echo hel""yben; cat blue/app | wc -l\r')
    await shows('helyben')
    assert.equal(stops, 0)
    // As low as over the keyboard of a phone: nothing is painted over and over into the scrollback.
    pty.resize(70, 4)
    await new Promise((next) => setTimeout(next, 500))
    seen = ''
    await new Promise((next) => setTimeout(next, 800))
    assert.ok(seen.split('\n').length < 6, JSON.stringify(seen))
    pty.resize(70, 30)
    pty.write('\x1b')
    await shows('Még egy Esc')
    assert.equal(stops, 0)
    pty.write('\x1b')
    await until(() => stops === 1, () => 'the stop')
    await new Promise((next) => setTimeout(next, 900))
    pty.write('\x03')
    await shows('Kilépéshez')
    pty.write('\x03')
    assert.equal(await ended, 0)
    noteProgram(box, undefined)
    assert.throws(() => readFileSync(path.join(box, 'app')))
  } finally { control?.close(); try { pty.kill() } catch { /* it has ended */ } rmSync(dir, { recursive: true, force: true }) }
})

test('where the user\'s own service manager starts the app, what the app leaves running outlives it', { skip: process.platform !== 'linux' }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bs-')), box = path.join(dir, 'blue'), bin = path.join(dir, 'bin')
  mkdirSync(box)
  mkdirSync(bin)
  const program = (file: string, line: string): void => { writeFileSync(file, `#!/bin/sh\n${line}\n`); chmodSync(file, 0o755) }
  program(path.join(bin, 'systemctl'), 'echo DISPLAY=:0')
  program(path.join(bin, 'systemd-run'), `echo "$@" > "${dir}/asked"`)
  program(path.join(dir, 'app'), 'exit 0')
  noteProgram(box, { exec: process.execPath, script: path.join(__dirname, 'main.js'), launcher: path.join(dir, 'app') })
  const pty = spawn('sh', [path.join(process.cwd(), 'assets', 'blue-cli.sh')], { cwd: dir, env: { PATH: `${bin}:${process.env.PATH}`, HOME: dir, HASZNO_BLUE_SOCKET: path.join(box, 'control.sock') } })
  try {
    const asked = (): string => { try { return readFileSync(path.join(dir, 'asked'), 'utf8') } catch { return '' } }
    await until(() => asked().endsWith('\n'), () => 'systemd-run')
    assert.match(asked(), /^--user .*-p KillMode=process -p OOMPolicy=continue \S+\/app --hidden\n$/)
  } finally { pty.kill(); rmSync(dir, { recursive: true, force: true }) }
})
