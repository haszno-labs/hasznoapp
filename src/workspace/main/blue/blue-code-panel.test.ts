import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { spawn } from 'node-pty'
import { noteProgram, openControl, type CodeScreen } from './control'
import { git, project } from '../../../blue-code/project-fixture'
import { plain } from '../../../blue-code/text'

const skip = process.platform === 'win32'
const SCREEN: CodeScreen = { run: 'r1', state: 'running', shop: null, messages: [], steps: [], written: [], agents: [], asks: [], context: null }

const tmux = ((): boolean => { try { execFileSync('tmux', ['-V']); return true } catch { return false } })()
test('a day with BLUE Code: a file by its first letters, an offer, the changes, an agent that is followed and told, the past and the model', { skip: skip || !tmux }, async () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'bd-'))), box = path.join(dir, 'blue'), sockets = path.join(dir, 't')
  mkdirSync(box)
  mkdirSync(sockets, { mode: 0o700 })
  const at = project(dir), rule = '─'.repeat(20), claude = path.join(dir, 'claude'), bin = path.join(dir, 'bin')
  mkdirSync(bin)
  writeFileSync(path.join(bin, 'gh'), '#!/bin/sh\necho "[]"\n')
  chmodSync(path.join(bin, 'gh'), 0o755)
  // Stands for an agent: an empty input line, and it prints what it is sent.
  writeFileSync(claude, `#!/bin/sh\nbox() { printf '${rule}\\n❯ \\n${rule}\\n\\033[2A\\033[2C'; }\nbox\nwhile read -r l; do printf '\\033[JKAPTAM:%s\\n' "$l"; box; done\n`)
  chmodSync(claude, 0o755)
  const env = { PATH: `${bin}:${process.env.PATH}`, HOME: dir, SHELL: '/bin/sh', TERM: 'xterm-256color', TMUX_TMPDIR: sockets, HASZNO_BLUE_SOCKET: path.join(box, 'control.sock') }
  const on = (...args: string[]): string => execFileSync('tmux', args, { encoding: 'utf8', env })
  on('-f', '/dev/null', 'new-session', '-d', '-s', 'a', '-x', '80', '-y', '20', '-c', at, claude)
  const pane = on('list-panes', '-a', '-F', '#{pane_id}').trim(), asked: string[] = []
  let screen: CodeScreen = { ...SCREEN, turnKey: 'initial', state: 'finished', agents: [{ id: `tmux:default:${pane}`, name: 'Kosaras', project: null, state: 'idle' }], prompts: ['Nézd meg telefonon is', '!rm -rf .', 'Írj hozzá tesztet'], brain: { next: { model: 'opus', effort: 'medium' } } }
  const control = await openControl(box, {
    ask: async (t) => { if (t.startsWith('titok')) { await new Promise((next) => setTimeout(next, 900)); throw new Error('BLUE épp indul.') } asked.push(t); screen = { ...screen, prompts: undefined, state: 'running' } }, screen: async () => screen, stop: async () => { asked.push('STOP') },
    past: async () => [{ id: 'r0', at: '2026-12-27T12:00:00.000Z', state: 'finished', shop: null, first: 'Régi feladat', count: 2 }],
    talk: async (id) => id === 'r0' ? [{ at: '2026-12-27T12:00:00.000Z', from: 'me', text: 'Régi feladat' }, { at: '2026-12-27T12:01:00.000Z', from: 'blue', text: 'Régi **válasz**' }] : null,
    setBrain: async (t) => { asked.push(`brain ${t}`); return '' },
    status: () => ({ state: 'none', shop: null, summary: null, agents: [], lastToOwner: null }), phone: () => '', setPhone: async () => '', terminal: () => '', setTerminal: async () => '', auto: () => '', setAuto: async () => '', cloud: async () => '', logins: () => '', login: async () => ''
  }, () => undefined)
  let seen = ''
  const start = (): ReturnType<typeof spawn> => { const p = spawn(process.execPath, [path.join(__dirname, '../../../blue-code/main.js')], { cwd: at, env, cols: 80, rows: 30 }); p.onData((d) => { seen += d }); return p }
  let pty = start()
  const until = async (done: () => boolean, what: string): Promise<void> => { for (let i = 0; i < 120; i++) { if (done()) return; await new Promise((next) => setTimeout(next, 100)) } assert.fail(`did not happen: ${what}\n${plain(seen).slice(-1500)}`) }
  const shows = (words: string): Promise<void> => until(() => plain(seen).includes(words), words)
  const type = (s: string): void => { seen = ''; pty.write(s) }
  try {
    await shows('Nézd meg telefonon is  (Tab)')
    assert.match(seen, /\x1b\]2;✓ BLUE kész\x07/)
    // The offer goes into the box, not off; the next one after it, without the one that would be a command.
    type('\t')
    await shows('másik javaslat (1/2)')
    type('\t')
    await shows('› Írj hozzá tesztet')
    assert.deepEqual(asked, [])
    type('\x15')
    await shows('(Tab)')
    // Something is written: Tab does not write over it.
    type('saját szöveg\t')
    await shows('› saját szöveg')
    type('\x15nézd @kos')
    await shows('▸ src/kosar.ts')
    type('\r')
    await shows('@src/kosar.ts')
    assert.deepEqual(asked, [])
    type('hibáját\r')
    await until(() => asked.length === 1, 'the message')
    assert.equal(asked[0], 'nézd src/kosar.ts hibáját\n\n[Mappa: ~/bolt]')
    // Tab takes the marked command.
    type('/ag\t')
    await shows('› /agents')
    pty.write('\x15')
    // While BLUE works nothing is offered.
    type('/valtozasok\r')
    await shows('3 fájl, +5 −1 sor')
    assert.match(plain(seen), /claude\/kosar · origin\/main óta/)
    type('/változások 1\r')
    await shows('Változások · Kosaras')
    await shows('3 fájl, +5 −1 sor')
    type('\x1b1')
    await shows('élőben látod')
    await shows('▏ ❯')
    type('\x1b0')
    await shows('BLUE dolgozik')
    type('/agent 1\r')
    await shows('élőben látod')
    type('igazítsd meg\r')
    await shows('→  Kosaras: igazítsd meg')
    await shows('KAPTAM:igazítsd meg')
    assert.equal(asked.length, 1)
    // Its panel cannot be seen: what is written for it goes to nobody, however long that takes and however often Enter is pressed.
    const all = screen.agents
    screen = { ...screen, agents: [] }
    await shows('most nem látszik a gépen')
    type('töröld')
    for (let i = 0; i < 5; i++) { pty.write('\r'); await new Promise((next) => setTimeout(next, 700)) }
    await shows('ezért nem ment el')
    assert.equal(asked.length, 1)
    screen = { ...screen, agents: all }
    await shows('Enter: üzenet neki: Kosaras')
    type('\r')
    await shows('KAPTAM:töröld')
    assert.equal(asked.length, 1)
    // Another one has come into that panel meanwhile: it is named, and a key held down is no yes.
    screen = { ...screen, agents: [] }
    await shows('most nem látszik a gépen')
    screen = { ...screen, agents: [{ ...all[0]!, name: 'Másik' }] }
    type('igen')
    await shows('Enter: üzenet neki: Másik')
    for (let i = 0; i < 5; i++) { pty.write('\r'); await new Promise((next) => setTimeout(next, 200)) }
    await shows('Itt most más dolgozik: Másik')
    await new Promise((next) => setTimeout(next, 1200))
    assert.doesNotMatch(plain(seen), /KAPTAM:igen/)
    pty.write('\r')
    await shows('KAPTAM:igen')
    screen = { ...screen, agents: all }
    assert.equal(asked.length, 1)
    // What BLUE did not get does not wait in the box for the agent chosen meanwhile, nor the other way round.
    type('\x1b')
    await shows('BLUE dolgozik')
    type('titok BLUE-nak\r')
    await new Promise((next) => setTimeout(next, 200))
    pty.write('/agent 1\r')
    await shows('BLUE épp indul.')
    await shows('Az el nem küldött üzeneted')
    await shows('› Írj neki: Kosaras')
    pty.write('\r')
    await new Promise((next) => setTimeout(next, 400))
    assert.doesNotMatch(plain(seen), /KAPTAM:titok/)
    // One Esc goes back, and is not the first of the two that stop BLUE.
    type('\x1b')
    await new Promise((next) => setTimeout(next, 400))
    type('\x1b')
    await shows('Még egy Esc')
    assert.equal(asked.join('|').includes('STOP'), false)
    await new Promise((next) => setTimeout(next, 3200))
    type('/korabbi\r')
    await shows('Korábbi beszélgetések · 1')
    type('/korabbi 1\r')
    await shows('Régi válasz')
    type('/resume 1 Ellenőrizd a kosarat\r')
    await until(() => asked.join('|').includes('Ellenőrizd a kosarat'), 'direct continuation')
    assert.match(asked.at(-1)!, /Régi \*\*válasz\*\*/)
    type('/modell sonnet magas\r')
    await until(() => asked.at(-1) === 'brain sonnet high', 'the model')
    // A fake cloud check returns only a location to BLUE. A new draft wins over a delayed result.
    git(at, 'add', '.')
    git(at, 'commit', '-qm', 'harmadik')
    // GitHub as the loop asks for it: an open branch, and its git answers from this folder.
    writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\ncase "$*" in\n  *rules/branches*) echo '[]';;\n  *branches/*) echo '{"protected":false}';;\n  *'api repos/'*) echo '{"default_branch":"main"}';;\n  *) echo '[]';;\nesac\n`)
    writeFileSync(path.join(bin, 'ssh'), `#!/bin/sh\nfor last; do :; done\nexec "\${last%% *}" '${at}'\n`, { mode: 0o700 })
    git(at, 'remote', 'add', 'origin', 'git@github.com:pelda/bolt.git')
    git(at, 'update-ref', 'refs/remotes/origin/claude/kosar', 'HEAD')
    git(at, 'branch', '--set-upstream-to=origin/claude/kosar')
    writeFileSync(path.join(bin, 'fcc-worker'), '#!/bin/sh\nsleep 1\necho "src/kosar.ts(3,5): error TS2345: private-test-output"\nexit 1\n', { mode: 0o700 })
    const count = asked.length
    // The loop starts only once the terminal has seen that BLUE rests.
    const rests = async (turnKey: string): Promise<void> => { seen = ''; screen = { ...screen, state: 'finished', turnKey }; await shows('Írd le, mit szeretnél') }
    await rests('before the loop')
    type('/fix --auto check\r')
    // It asks before it may commit or push; nothing has gone to BLUE until then.
    await shows('pelda/bolt')
    assert.equal(asked.length, count)
    type('nem\r')
    await until(() => asked.join('|').includes('TS2345'), 'automatic repair')
    assert.doesNotMatch(asked.join('|'), /private-test-output/)
    type('\x1b')
    await shows('A javító kör leállt')
    await rests('after the loop')
    type('/fix --auto check\r')
    await shows('pelda/bolt')
    type('nem\rpiszkozat')
    await shows('nem ment el')
    assert.equal(asked.length, count + 1)
    type('\x15')
    // Work that is over rings; the window is not looked at.
    type('\x1b[O')
    screen = { ...screen, asks: ['Új ügynök'] }
    await until(() => seen.replace(/\x1b\][^\x07]*\x07/g, '').includes('\x07'), 'the bell')
    assert.match(seen, /\x1b\]2;! BLUE rád vár\x07/)
    const ended = new Promise((done) => pty.onExit(done))
    type('/exit\r')
    await ended
    assert.match(seen, /\x1b\[\?1004l[^]*\x1b\[23;2t/)
    // The next terminal knows what was typed in this one.
    pty = start()
    await shows('BLUE Code')
    type('\x1b[A')
    await shows('› /exit')
    for (let i = 0; i < 20 && !plain(seen).includes('› nézd @src'); i++) { type('\x1b[A'); await new Promise((next) => setTimeout(next, 250)) }
    await shows('› nézd @src/kosar.ts hibáját')
    const closed = new Promise((done) => pty.onExit(done))
    type('\x15\x03\x03')
    await closed

    // The single-agent command cannot switch addressees or run a command of BLUE's.
    noteProgram(box, { exec: process.execPath, script: path.join(__dirname, '../../../blue-code/main.js'), launcher: null })
    const single = (): void => {
      seen = ''
      pty = spawn('sh', [path.join(process.cwd(), 'assets', 'blue-cli.sh'), 'agent', all[0]!.id!], { cwd: at, env, cols: 40, rows: 18 })
      pty.onData((d) => { seen += d })
    }
    const before = [...asked]
    screen = { ...screen, agents: all }
    single()
    await shows('Ctrl+O')
    await shows('b▌ Kosaras')
    type('\x1b0/stop\r')
    await shows('KAPTAM:/stop')
    type('!touch tilos\r')
    await shows('! kezdetű parancs itt nem megy')
    type('\x15csak neked\r')
    await shows('KAPTAM:csak neked')
    screen = { ...screen, agents: [] }
    await shows('Kosaras most nem látszik itt')
    screen = { ...screen, agents: [{ ...all[0]!, state: 'waiting' }] }
    await shows('saját ablakában válaszolj')
    type('1\r')
    await shows('Az ügynök saját ablakában válaszolj.')
    assert.deepEqual(asked, before)
    const left = new Promise((done) => pty.onExit(done))
    type('\x03\x03')
    await left
    assert.doesNotMatch(on('capture-pane', '-p', '-t', pane), /KAPTAM:(?:1|!touch)/)
    single()
    await shows('b▌ Kosaras')
    const gone = new Promise((done) => pty.onExit(done))
    on('kill-pane', '-t', pane)
    await shows('Az ügynök panelje bezárult.')
    await gone
  } finally { control.close(); try { pty.kill() } catch { /* it has ended */ } try { on('kill-server') } catch { /* none */ } rmSync(dir, { recursive: true, force: true }) }
})
