import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { spawn } from 'node-pty'
import { installCommand, noteProgram, openControl, type CodeScreen, type ControlHandlers } from './control'
import { tokens as appTokens } from '../../spent'
import { plain, tokens } from '../../../blue-code/text'

const skip = process.platform === 'win32'
const at = (s: number): string => new Date(Date.UTC(2026, 11, 27, 12, 0, s)).toISOString()
const SCREEN: CodeScreen = {
  run: 'r1', state: 'running', shop: null, context: { used: 60_400 }, asks: ['Új ügynök: Fordítás'],
  messages: [{ at: at(1), from: 'me', text: 'Javítsd ki.' }, { at: at(5), from: 'blue', text: 'Kész az **egyik** fele.' }],
  steps: [{ at: at(2), from: 'BLUE', tool: 'start_machine', state: 'done', input: 'name: Tesztek\nproject: munka', output: '\nElindult.\npanel 4' }, { at: at(3), from: 'Panni', tool: 'check_machine', state: 'working' }, { at: at(4), from: 'BLUE', tool: 'run_command', state: 'refused', input: 'rm -rf dist' }],
  agents: [{ id: 'tmux:default:%4', name: 'Tesztek', project: 'munka', state: 'working' }, { id: null, name: 'Panni', project: null, state: 'waiting' }, { id: 'tmux:default:%5', name: 'Kosár', project: null, state: 'idle' }]
}

test('long counts agree with the app', () => {
  for (const n of [0, 940, 1000, 1049, 8419, 9949, 9950, 12_500, 84_249, 999_499]) assert.equal(tokens(n, true), appTokens(n))
})

const handlers = (screen: () => CodeScreen, more: Partial<ControlHandlers>): ControlHandlers => ({
  ask: async () => undefined, status: () => ({ state: 'none', shop: null, summary: null, agents: [], lastToOwner: null }), screen: async () => screen(), past: async () => [], talk: async () => null, setBrain: async () => '', stop: async () => undefined,
  phone: () => '', setPhone: async () => '', terminal: () => '', setTerminal: async () => '', auto: () => '', setAuto: async () => '', cloud: async () => '', logins: () => '', login: async () => '', ...more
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
  noteProgram(box, { exec: process.execPath, script: path.join(__dirname, '../../../blue-code/main.js'), launcher })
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
    await shows('1 rád vár · Ügynökök: 3')
    // Under the text box, behind how BLUE stands.
    assert.match(plain(seen), /╰─+╯[^╭]*BLUE[^╭]*1 rád vár · Ügynökök: 3/)
    assert.doesNotMatch(plain(seen), /Ügynökök: 3[^╰]*╭/)
    assert.ok(!plain(seen).includes('1. T Tesztek  munka'))
    pty.write('/agents\r')
    await shows('1. T Tesztek  munka')
    assert.match(plain(seen), /BLUE Code {2}\d+\.\d+/)
    // The list of commands: ↓ marks the next one, Enter puts it there with room for what it needs, and nothing has gone yet.
    pty.write('/')
    await shows('▸ /claude feladat')
    pty.write('\x1b[B\r')
    await shows('/plan cél: terv')
    pty.write('\x15/st')
    await shows('▸ /stop')
    pty.write('\r')
    await new Promise((next) => setTimeout(next, 300))
    assert.equal(stops, 0)
    pty.write('\x15?')
    await shows('korábbi üzeneteid')
    // Esc closes the keys, and the list too: neither is the first of the two that stop BLUE.
    pty.write('\x1b')
    await new Promise((next) => setTimeout(next, 300))
    pty.write('/')
    await new Promise((next) => setTimeout(next, 300))
    for (let i = 0; i < 2; i++) { pty.write('\x1b'); await new Promise((next) => setTimeout(next, 300)) }
    await shows('Még egy Esc')
    await new Promise((next) => setTimeout(next, 300))
    assert.equal(stops, 0)
    // While that hint stands there the list is seen, and what is seen is what acts. A ? before words is a letter.
    pty.write('/')
    seen = ''
    pty.write('\x1b[B')
    await shows('▸ /plan cél')
    pty.write('\x15')
    await new Promise((next) => setTimeout(next, 100))
    pty.write('?')
    await new Promise((next) => setTimeout(next, 100))
    pty.write('mi ez')
    await shows('› ?mi ez')
    pty.write('\x15')
    assert.deepEqual(asked, [])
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
    pty.write('/teszt local\r')
    await shows('Helyi futtatás bekapcsolva')
    await shows('Kilépési kód: 0')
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
  noteProgram(box, { exec: process.execPath, script: path.join(__dirname, '../../../blue-code/main.js'), launcher: path.join(dir, 'app') })
  const pty = spawn('sh', [path.join(process.cwd(), 'assets', 'blue-cli.sh')], { cwd: dir, env: { PATH: `${bin}:${process.env.PATH}`, HOME: dir, HASZNO_BLUE_SOCKET: path.join(box, 'control.sock') } })
  try {
    const asked = (): string => { try { return readFileSync(path.join(dir, 'asked'), 'utf8') } catch { return '' } }
    await until(() => asked().endsWith('\n'), () => 'systemd-run')
    assert.match(asked(), /^--user .*-p KillMode=process -p OOMPolicy=continue \S+\/app --hidden\n$/)
  } finally { pty.kill(); rmSync(dir, { recursive: true, force: true }) }
})
