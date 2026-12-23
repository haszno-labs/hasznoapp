import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { agentsByProcess, cannotType, createMachine, hideSecrets, inputText, parseWorkers, titleState } from './machine'

test('an agent counts only while it has the terminal', () => {
  const kindOf = agentsByProcess([' 10 1 Ss -fish', ' 11 10 Sl+ node /x/bin/authmux parallel --run claude4', ' 12 11 Sl+ /home/u/.local/bin/claude --resume', ' 20 1 Ss bash', ' 21 20 S+ vim claude', ' 30 1 Ss zsh', ' 31 30 Sl+ node /usr/lib/bin/codex',
    ' 40 1 Ss+ zsh', ' 41 40 SN codex exec munka', ' 50 1 Ss+ bash', ' 51 50 Tl claude', ' 60 1 Ss bash', ' 61 60 S+ tail -f codex.log'].join('\n'))
  assert.deepEqual([10, 20, 30, 40, 50, 60, 99].map(kindOf), ['claude', null, 'codex', null, null, null, null])
})

test('the title says who waits', () => assert.deepEqual(['✳ Kész', '⠐ Dolgozik', 'bash'].map(titleState), ['idle', 'working', 'unknown']))

test('fcc-worker status', () => {
  const list = parseWorkers('1223-165558-blue-ikon-1  queued (low memory: 1907 MiB free) [claude5] Rajz\n1223-1-a  running     [kimi] Szöveg\nno workers\n')
  assert.deepEqual(list.map((w) => [w.id, w.state]), [['fcc:1223-165558-blue-ikon-1', 'queued'], ['fcc:1223-1-a', 'running']])
})

const BOX = '─'.repeat(40)
const claude = (line: string, more = ''): string => `● Kész.\n\x1b[2m${BOX}\x1b[0m\n${line}\n${more}${BOX}\n  ⏵⏵ auto mode on`

test('only an empty input box takes a message', () => {
  for (const free of [claude('\x1b[39m❯\u00a0'), claude('❯ \x1b[7m \x1b[27m'), claude('❯ \x1b[7mT\x1b[27m\x1b[2mry "fix the tests"\x1b[22m')]) assert.equal(cannotType('claude', free), null)
  assert.equal(cannotType('codex', '• Kész.\n\n› \x1b[2mAsk Codex to do anything\x1b[0m\n\n  gpt · 80% left'), null)
  for (const busy of [claude('❯ félbehagyott mon'), claude('❯ a\x1b[7m \x1b[27m'), claude('❯ \x1b[7ma\x1b[27m'), claude('❯ ', '  második sor\n')]) assert.match(cannotType('claude', busy)!, /begun to type/)
  assert.match(cannotType('claude', 'Do you want to proceed?\n❯ 1. Yes\n  2. No')!, /question/)
  assert.match(cannotType('claude', `Futtassam? (y/n)\n${claude('❯ ')}`)!, /question/)
})

test('a shell with the same prompt sign is no input box', () => {
  for (const shell of ['~/bolt\n❯ ', '$ ls', `${BOX}\n❯ `, `${claude('❯ ')}\n[1]+  Stopped  claude\n~/bolt\n❯ `]) assert.equal(inputText('claude', shell), null)
})

test('keys and passwords are left out', () => {
  assert.equal(hideSecrets('API_KEY=abc123 és token: "xyz" Bearer q.w.e'), 'API_KEY=[elrejtve] és token: [elrejtve] Bearer [elrejtve]')
  assert.equal(hideSecrets('sk-ant-0123456789abcdefghijklmnopqrstuv kész'), '[elrejtve] kész')
  assert.equal(hideSecrets('postgres://bolt:titok@db/x Basic YWJj'), 'postgres://[elrejtve]@db/x Basic [elrejtve]')
  assert.equal(hideSecrets('src/workspace/main/blue/index.ts:120 rendben'), 'src/workspace/main/blue/index.ts:120 rendben')
})

const tmux = ((): string | null => {
  if (process.platform === 'win32') return null
  try { return execFileSync('sh', ['-c', 'command -v tmux'], { encoding: 'utf8' }).trim() || null } catch { return null }
})()

test('BLUE sees and messages an agent in a real panel, and never a plain shell', { skip: tmux ? false : 'no tmux here' }, async () => {
  const box = mkdtempSync(path.join(tmpdir(), 'hm-'))
  const sockets = path.join(box, 's')
  mkdirSync(sockets, { mode: 0o700 })
  const program = (name: string, body: string): string => { const f = path.join(box, name); writeFileSync(f, `#!/bin/sh\n${body}\n`); chmodSync(f, 0o755); return f }
  // Stand-ins: "claude" shows an empty input line and prints what it is sent; fcc-worker notes its arguments.
  const rule = '─'.repeat(20)
  const claude = program('claude', `box() { printf '${rule}\\n❯ \\n${rule}\\n\\033[2A\\033[2C'; }\nbox\nwhile read -r l; do printf '\\033[JKAPTAM:%s\\n' "$l"; box; done`)
  const fcc = program('fcc-worker', `if [ "$1" = status ]; then echo "w-1  running  [kimi] Feladat"; else printf '%s|' "$@" >> "${box}/fcc.log"; fi`)
  const on = (...args: string[]): string => execFileSync(tmux!, ['-u', '-S', path.join(sockets, 'default'), ...args], { encoding: 'utf8' })
  try {
    on('-f', '/dev/null', 'new-session', '-d', '-s', 'a', '-x', '120', '-y', '20', claude)
    on('split-window', '-d', '-t', 'a', 'cat')
    // An agent in the background of a shell: the shell has the terminal.
    on('split-window', '-d', '-t', 'a', `sh -c '${claude} & exec cat'`)
    await new Promise((done) => setTimeout(done, 500))
    const m = createMachine({ tmux, fcc, env: { PATH: process.env.PATH ?? '' }, ownSocket: 'haszno-blue', socketDir: sockets })
    const list = await m.list()
    assert.deepEqual(list.map((a) => a.kind), ['claude', 'worker'])
    assert.deepEqual(await m.waiting(), [])
    // Nobody is attached here, so there is no terminal to bring it to.
    await assert.rejects(m.show(list[0].id), /No terminal/)
    await assert.rejects(m.show('tmux:default:%99'))
    await m.send(list[0].id, 'Szia;\n$(touch x)')
    await new Promise((done) => setTimeout(done, 400))
    assert.match(await m.read(list[0].id), /KAPTAM:Szia; \$\(touch x\)/)
    await m.send('fcc:w-1', 'Állj meg')
    assert.equal(readFileSync(path.join(box, 'fcc.log'), 'utf8'), 'msg|w-1|Állj meg|')
    for (const id of ['tmux:default:%1', 'fcc:all', 'tmux:../x:%0', 'fcc:--help']) await assert.rejects(m.send(id, 'x'), /no such agent/)
  } finally {
    try { on('kill-server') } catch { /* already gone */ }
    rmSync(box, { recursive: true, force: true })
  }
})
