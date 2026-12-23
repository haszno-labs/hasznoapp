import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { agentsByProcess, canType, createMachine, parseWorkers, titleState } from './machine'

test('an agent is found anywhere below its panel, and only by its program', () => {
  const kindOf = agentsByProcess([' 10 1 -fish', ' 11 10 node /x/bin/authmux parallel --run claude4', ' 12 11 /home/u/.local/bin/claude --resume', ' 20 1 bash', ' 21 20 vim claude', ' 22 20 tail -f codex.log', ' 30 1 zsh', ' 31 30 node /usr/lib/bin/codex'].join('\n'))
  assert.deepEqual([kindOf(10), kindOf(20), kindOf(30), kindOf(99)], ['claude', null, 'codex', null])
  assert.equal(agentsByProcess(' 22 20 tail -f codex.log')(20), null)
})

test('the title says who waits', () => assert.deepEqual(['✳ Kész', '⠐ Dolgozik', 'bash'].map(titleState), ['idle', 'working', 'unknown']))

test('fcc-worker status', () => {
  const list = parseWorkers('1223-165558-blue-ikon-1  queued (low memory: 1907 MiB free) [claude5] Rajz\n1223-1-a  running     [kimi] Szöveg\nno workers\n')
  assert.deepEqual(list.map((w) => [w.id, w.state]), [['fcc:1223-165558-blue-ikon-1', 'queued'], ['fcc:1223-1-a', 'running']])
})

test('nothing is typed into a question or into the owner\'s own text', () => {
  assert.equal(canType('● Kész.\n\x1b[39m❯\u00a0\n  ⏵⏵ auto mode on'), null)
  assert.equal(canType('❯ \x1b[7mT\x1b[27m\x1b[2mry "fix the tests"\x1b[22m\n  ? for shortcuts'), null)
  assert.match(canType('Do you want to proceed?\n❯ 1. Yes\n  2. No')!, /question/)
  assert.match(canType('Futtassam? (y/n)\n❯ ')!, /question/)
  assert.match(canType('● Kész.\n❯ félbehagyott mon\n  ⏵⏵ auto mode on')!, /begun to type/)
  assert.match(canType('$ ls')!, /not visible/)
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
  const claude = program('claude', `printf '❯ '\nwhile read -r l; do printf 'KAPTAM:%s\\n❯ ' "$l"; done`)
  const fcc = program('fcc-worker', `if [ "$1" = status ]; then echo "w-1  running  [kimi] Feladat"; else printf '%s|' "$@" >> "${box}/fcc.log"; fi`)
  const on = (...args: string[]): string => execFileSync(tmux!, ['-u', '-S', path.join(sockets, 'default'), ...args], { encoding: 'utf8' })
  try {
    on('-f', '/dev/null', 'new-session', '-d', '-s', 'a', '-x', '120', '-y', '20', claude)
    on('split-window', '-d', '-t', 'a', 'cat')
    await new Promise((done) => setTimeout(done, 500))
    const m = createMachine({ tmux, fcc, env: { PATH: process.env.PATH ?? '' }, ownSocket: 'haszno-blue', socketDir: sockets })
    const list = await m.list()
    assert.deepEqual(list.map((a) => a.kind), ['claude', 'worker'])
    await m.send(list[0].id, 'Szia; $(touch x)')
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
