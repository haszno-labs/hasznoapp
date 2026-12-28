import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { createMachine } from './machine'
import { commandFolder, MAX_COMMANDS, wholeCommand } from './shells'
import { whyOf } from './sent'

const tmux = ['/usr/bin/tmux', '/usr/local/bin/tmux', '/opt/homebrew/bin/tmux'].find((p) => existsSync(p)) ?? null

test('a command is taken whole or not at all', () => {
  assert.equal(wholeCommand('  git status  '), 'git status')
  assert.equal(wholeCommand('cd a\nls; '), 'cd a\nls;')
  for (const bad of ['', ' ', 5, null, 'ls \u202e x', 'ls\u200b', 'ls\u0007', 'x'.repeat(2001)]) assert.equal(wholeCommand(bad), null)
})

test('a command starts in the home or a plain folder of it only', { skip: process.platform === 'win32' }, () => {
  const home = realpathSync(mkdtempSync(path.join(tmpdir(), 'sh-')))
  try {
    for (const d of ['bolt', '.ssh', 'bolt/.git']) mkdirSync(path.join(home, d))
    symlinkSync(path.join(home, 'bolt'), path.join(home, 'link'))
    assert.deepEqual([commandFolder('~', home), commandFolder('~/bolt', home), commandFolder(`${home}/bolt/`, home)], [home, `${home}/bolt`, `${home}/bolt`])
    for (const bad of ['bolt', '/', '~/..', '~/.ssh', '~/bolt/.git', '~/link', '~/nincs']) assert.throws(() => commandFolder(bad, home), (err) => whyOf(err) === 'folder', bad)
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('a command runs exactly as given in a panel of BLUE\'s own, and its end is known', { skip: tmux ? false : 'no tmux here' }, async () => {
  const home = realpathSync(mkdtempSync(path.join(tmpdir(), 'sh-')))
  const sockets = path.join(home, 's')
  mkdirSync(sockets, { mode: 0o700 })
  mkdirSync(path.join(home, 'bolt #1'))
  const shell = path.join(home, 'shell')
  writeFileSync(shell, '#!/bin/sh\nwhile [ "$1" = -l ] || [ "$1" = -i ]; do shift; done\nexec /bin/sh "$@"\n')
  chmodSync(shell, 0o755)
  const on = (...args: string[]): string => execFileSync(tmux!, ['-u', '-S', path.join(sockets, 'default'), ...args], { encoding: 'utf8' })
  const m = createMachine({ tmux, fcc: null, env: { PATH: process.env.PATH ?? '', HOME: home, SHELL: shell }, ownSocket: 'haszno-blue', socketDir: sockets })
  const ended = async (id: string): Promise<number | null> => {
    for (let i = 0; i < 100; i++) {
      const s = (await m.shells()).find((x) => x.id === id)
      if (s?.ended) return s.exit ?? null
      await new Promise((done) => setTimeout(done, 50))
    }
    throw new Error('did not end')
  }
  try {
    await assert.rejects(m.runCommand({ command: 'true', folder: '~' }), /No tmux/)
    on('-f', '/dev/null', 'new-session', '-d', '-s', 'a', '-x', '120', '-y', '20', '-c', home, '/bin/sh')
    await new Promise((done) => setTimeout(done, 200))
    const [mine] = await m.shells()
    assert.deepEqual([mine.program, mine.folder, mine.own], ['sh', home, undefined])

    const first = await m.runCommand({ command: `pwd; echo "a;b" '#{pane_id}' $((1+1)) password=titok; exit 3;`, folder: '~/bolt #1' })
    assert.equal(await ended(first), 3)
    const text = await m.readShell(first)
    assert.ok(text.includes(`${home}/bolt #1`) && text.includes('a;b #{pane_id} 2'), text)
    assert.ok(!text.includes('titok'))
    // The ended one is used again, without its old words; the owner's shell got nothing.
    const second = await m.runCommand({ command: 'printf "x\\n" > new.txt\ncat new.txt', folder: '~' })
    assert.deepEqual([second, await ended(second), readFileSync(path.join(home, 'new.txt'), 'utf8')], [first, 0, 'x\n'])
    assert.ok(!(await m.readShell(second)).includes('a;b'))
    assert.ok(!(await m.readShell(mine.id)).includes('new.txt'))

    // One that runs is left alone; too many are refused; only its own is closed.
    const long: string[] = []
    for (let i = 0; i < MAX_COMMANDS; i++) long.push(await m.runCommand({ command: 'sleep 30', folder: '~' }))
    assert.equal(new Set(long).size, MAX_COMMANDS)
    await assert.rejects(m.runCommand({ command: 'true', folder: '~' }), /running already/)
    assert.deepEqual((await m.shells()).filter((s) => s.own).map((s) => s.ended), long.map(() => false))
    // Stopped while it was being looked for: it runs on.
    await assert.rejects(m.closeShell(long[0]!, () => false), /Stopped/)
    assert.equal((await m.shells()).find((s) => s.id === long[0])?.ended, false)
    await m.closeShell(long[0])
    await assert.rejects(m.readShell(long[0]), /no such terminal/)
    await assert.rejects(m.closeShell(mine.id), /did not open/)
    for (const id of ['shell:../x:%0', 'shell:default:%0;kill-server', 'tmux:default:%0', '']) await assert.rejects(m.readShell(id), /no such terminal/)
    await assert.rejects(m.runCommand({ command: 'touch late', folder: '~' }, () => false), /Stopped/)
    assert.equal(existsSync(path.join(home, 'late')), false)
  } finally {
    try { on('kill-server') } catch { /* already gone */ }
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
})
