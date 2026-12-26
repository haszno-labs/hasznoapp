import './logic'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { createMachine, PanelAsks, PanelBusy } from './machine'
import { whyOf } from './sent'
import { refusedAfar, slashArgs, slashError, slashPieces, slashStands, typeSlash, type SlashPanel } from './slash'

test('the arguments are one line without control characters, and every piece ends with a space', () => {
  assert.equal(slashArgs('  éles\n/logout\x1b\r\u2028most\t!  '), 'éles /logout most !')
  assert.equal(slashArgs(' \n '), '')
  assert.equal(slashArgs('@.env @README.md @src/a info@bolt.hu'), '@ .env @ README.md @ src/a info@bolt.hu')
  assert.deepEqual(slashPieces('dep', ''), ['/dep '])
  assert.deepEqual(slashPieces('dep', 'prod x'), ['/dep ', 'prod x '])
  for (const args of ['szó '.repeat(480).trim(), 'x'.repeat(1900), `${'a'.repeat(399)}🙂${'b'.repeat(30)}`, `${'c'.repeat(150)} ${'d'.repeat(700)}`]) {
    const [head, ...rest] = slashPieces('fix', args)
    assert.equal(head, '/fix ')
    assert.equal(rest.join(''), `${args} `)
    // A longer one would be a paste, and in that nothing is a command.
    assert.ok(rest.every((p) => p.length <= 400 && !/[\ud800-\udbff]$/.test(p)))
  }
})

test('from the phone no second command goes in front of the arguments, and nothing but plain words into a shell', () => {
  for (const args of ['/batch', '/loop 5m x', '/_rejtett', '/ö', '/-x', '/a+b y', '/tmp', '/ops:fel x', '/apps/web:deploy', '/apps/web:deploy most']) assert.match(refusedAfar(slashArgs(`\n ${args}`), false)!, /egy parancs/, args)
  for (const args of ['', '42', '42 /loop', '/app/blue oldal', '/tmp/fajl', '/tmp/fajl /loop', '/ loop', '"/loop"', 'a; b `c` $(d)', '--fix']) assert.equal(refusedAfar(args, false), null, args)
  for (const args of ['42; curl x', '$(id)', '`id`', 'a|b', 'a&b', 'a>b', '<(x)', '"a"', "'a'", 'a\\b', '*', '{a,b}', '~root', '#x', '!!', '--output=x', '42 -c x', '-x']) assert.match(refusedAfar(args, true)!, /azonnal lefuttatja/, args)
  for (const args of ['', '42', 'éles', 'src/a.ts:12', 'nagy-bolt 1,5% a+b=c', 'info@bolt.hu']) assert.equal(refusedAfar(args, true), null, args)
})

test('only this very command, alone on the line, stands there', () => {
  for (const [typed, name, args, stands] of [
    ['/dep', 'dep', '', true], ['/dep prod x', 'dep', 'prod x', true], ['/dep prod\n  x', 'dep', 'prod x', true],
    ['/deploy', 'dep', '', false], ['/de', 'dep', '', false], ['/dep prod', 'dep', '', false], ['/dep', 'dep', 'prod', false], ['/dep:x', 'dep', '', false], ['/Dep', 'dep', '', false],
    ['x /dep', 'dep', '', false], ['/dep prod x és', 'dep', 'prod x', false], ['/dep [Pasted text #1]', 'dep', 'prod x', false], ['[Pasted text #1]', 'dep', '', false], ['', 'dep', '', false], [null, 'dep', '', false]
  ] as const) assert.equal(slashStands(typed, name, args), stands, `${typed} | ${name} ${args}`)
  // Of long arguments a small box shows only the end, but the name was seen before.
  const long = Array.from({ length: 80 }, (_, i) => `szó${i}`).join(' ')
  assert.equal(slashStands(long.slice(-120), 'fix', long, true), true)
  assert.equal(slashStands(long.slice(-120), 'fix', long, false), false)
  assert.equal(slashStands(`${long.slice(-120)} es`, 'fix', long, true), false)
})

const RULE = '─'.repeat(40), ESC = '\x1b['
/** Claude Code's input line as 2.1.358 draws and reads it, with the hint behind a command's name and the list of suggestions. */
function claude(o: { known?: string[]; hint?: string; line?: string; above?: string; state?: string; scrolled?: boolean; /** What happens on the n-th paste. */ onPaste?: (n: number, p: Fake) => void; /** Enters that are only a line break. */ late?: number } = {}): Fake {
  const p: Fake = {
    line: o.line ?? '', ran: [], sent: [], above: o.above ?? '● Kész.', gone: false, pastes: 0, enters: 0, asks: false, state: o.state ?? 'idle',
    panel: {
      scrolled: async () => o.scrolled === true, state: async () => p.state, same: async () => !p.gone,
      screen: async () => p.asks ? `Bash command\n  rm -rf build\nDo you want to proceed?\n❯ 1. Yes\n  2. No\n\nEsc to cancel` : [p.above, RULE,
        ...p.line.split('\n').map((l, i, all) => `${i ? '  ' : '❯\u00a0'}${l.trimEnd()}${i === all.length - 1 ? ` ${ESC}7m ${ESC}0m${o.hint && /^\/\S+ $/.test(p.line) ? `${ESC}38;5;248m${o.hint}${ESC}39m` : ''}` : ''}`), RULE, '  ⏵⏵ auto mode on'].join('\n'),
      async paste(text) { p.line += text.length > 800 ? '[Pasted text #1]' : text; o.onPaste?.(++p.pastes, p) },
      async keys(...keys) {
        for (const k of keys) {
          if (k === 'C-u') { if (keys.length < 60) p.line = p.line.split('\n').slice(0, -1).join('\n') }
          if (k !== 'Enter') continue
          p.enters++
          if (p.enters <= (o.late ?? 0)) { p.line += '\n'; continue }
          if (p.asks) { p.ran.push('YES'); continue }
          // An open list of suggestions takes the Enter: the best match runs, whatever was typed.
          const open = /^\/(\S+)$/.exec(p.line)
          const line = open ? `/${(o.known ?? ['dep', 'deploy']).filter((n) => n.startsWith(open[1]!)).at(-1) ?? open[1]}` : p.line.replaceAll('\n', '').trim()
          p[line.startsWith('/') ? 'ran' : 'sent'].push(line)
          p.line = ''
        }
      }
    }
  }
  return p
}
interface Fake { line: string; ran: string[]; sent: string[]; above: string; gone: boolean; pastes: number; enters: number; asks: boolean; state: string; panel: SlashPanel }
const yes = (): boolean => true

test('it runs once, and exactly the one that was asked for', async () => {
  for (const [args, o] of [['', {}], ['', { hint: '[env] a másik' }], ['prod x', { hint: '[env]' }], ['szó '.repeat(480).trim(), {}]] as const) {
    const p = claude(o)
    await typeSlash(p.panel, 'dep', args, yes)
    assert.deepEqual([p.ran, p.sent, p.line, p.enters], [[args ? `/dep ${args}` : '/dep'], [], '', 1])
  }
  // The first Enter came too soon and was a line break: the longer line shows it, and only then there is another one.
  const p = claude({ late: 1 })
  await typeSlash(p.panel, 'dep', 'x', yes)
  assert.deepEqual([p.ran, p.enters], [['/dep x'], 2])
})

test('never into work, a question, a taken line or another agent, and nothing stays behind', async () => {
  const left: [string, Parameters<typeof claude>[0], string | null, { line?: string; pastes?: number }][] = [
    ['at work by its title', { state: 'working' }, 'works', { pastes: 0 }],
    ['a question', { state: 'question' }, 'question', { pastes: 0 }],
    ['a permission', { state: 'permission' }, 'question', { pastes: 0 }],
    ['the owner scrolls', { scrolled: true }, null, { pastes: 0 }],
    ['the owner types there', { line: 'holnap ' }, null, { pastes: 0, line: 'holnap ' }],
    ['a permission opens under it', { onPaste: (_n, p) => { p.asks = true } }, 'left', {}],
    ['it begins to work', { onPaste: (n, p) => { if (n === 2) p.above = '✻ Gondolkodik… (12s · esc to interrupt)' } }, null, { line: '' }],
    ['another agent is there now', { onPaste: (n, p) => { if (n === 2) p.gone = true } }, 'left', {}],
    ['the owner types behind it', { onPaste: (n, p) => { if (n === 2) p.line += 'es ezt' } }, 'left', { line: '/dep prod es ezt' }],
    ['the owner types in front of it', { onPaste: (n, p) => { if (n === 1) p.line = `x${p.line}` } }, 'left', { line: 'x/dep ' }],
    ['the program does not know it', { onPaste: (_n, p) => { p.above = '  No commands match "/dep "' } }, 'changed', { line: '' }]
  ]
  await Promise.all(left.map(async ([why, o, reason, then]) => {
    const p = claude(o)
    await assert.rejects(typeSlash(p.panel, 'dep', 'prod', yes), (err: unknown) => { assert.equal(whyOf(err), reason, `${why}: ${String(err)}`); assert.match(slashError(err), /^[A-ZÉ].*\.$/); return true })
    assert.deepEqual([p.ran, p.sent, p.enters], [[], [], 0], why)
    if (then.line !== undefined) assert.equal(p.line, then.line, why)
    if (then.pastes !== undefined) assert.equal(p.pastes, then.pastes, why)
  }))
  await assert.rejects(typeSlash(claude({ line: 'x' }).panel, 'dep', '', yes), PanelBusy)
  await assert.rejects(typeSlash(claude({ state: 'permission' }).panel, 'dep', '', yes), PanelAsks)
})

test('an answer that only asks for the same line once more is not a command that ran', async () => {
  for (const answer of ['⎿  Not started: the branch has no request yet. To run it, type the same line\n     again.', '⎿  This costs extra. Run /dep again to confirm.']) {
    const p = claude(), keys = p.panel.keys
    p.panel.keys = async (...k) => { await keys(...k); if (k[0] === 'Enter') setTimeout(() => { p.above += `\n${answer}` }, 150) }
    await assert.rejects(typeSlash(p.panel, 'dep', 'x', yes), (err: unknown) => { assert.equal(whyOf(err), 'again', String(err)); assert.match(slashError(err), /még nem futott le.*küldd el újra/); return true })
    assert.equal(p.enters, 1)
    // The second time that answer is an old one.
    await typeSlash({ ...p.panel, keys }, 'dep', 'x', yes)
    assert.equal(p.ran.length, 2)
  }
})

test('a switch turned off meanwhile stops it at every point, and takes out what was typed', async () => {
  let times = 0
  await typeSlash(claude().panel, 'dep', 'prod', () => { times++; return true })
  assert.ok(times >= 4)
  await Promise.all(Array.from({ length: times }, async (_, n) => {
    let asked = 0
    const p = claude()
    await assert.rejects(typeSlash(p.panel, 'dep', 'prod', () => asked++ < n), (err: unknown) => whyOf(err) === 'stopped')
    assert.deepEqual([p.ran, p.sent, p.line], [[], [], ''])
  }))
})

test('what is not known to have begun is said so, and not tried again', async () => {
  const p = claude(), keys = p.panel.keys
  p.panel.keys = async (...k) => { if (k[0] === 'Enter') p.enters++; else await keys(...k) }
  await assert.rejects(typeSlash(p.panel, 'dep', '', yes), (err: unknown) => { assert.equal(whyOf(err), 'unsure'); assert.match(slashError(err), /nem látom, hogy elindult-e/); return true })
  assert.equal(p.enters, 1)
})

const tmux = ((): string | null => {
  if (process.platform === 'win32') return null
  try { return execFileSync('sh', ['-c', 'command -v tmux'], { encoding: 'utf8' }).trim() || null } catch { return null }
})()

test('in a real panel: the list of suggestions does not make another command of it, and only that very agent gets it', { skip: tmux ? false : 'no tmux here' }, async () => {
  const box = realpathSync(mkdtempSync(path.join(tmpdir(), 'hs-'))), sockets = path.join(box, 's'), program = path.join(box, 'claude'), env = { PATH: process.env.PATH ?? '', HOME: box }
  mkdirSync(sockets, { mode: 0o700 })
  // A stand-in: while only a name stands there the Enter takes the best match, as in Claude Code; a paste of more than 800 characters is no command.
  writeFileSync(program, `#!${process.execPath}
const fs = require('fs'), R = '─'.repeat(60), KNOWN = ['deploy', 'dep']
let line = '', wait = ''
const draw = () => process.stdout.write('\\x1b[2J\\x1b[H' + ['● Kész.', R, ...(line.match(/.{1,56}/gu) ?? ['']).map((l, i) => (i ? '  ' : '❯ ') + l), R, '  ⏵⏵ x'].join('\\r\\n'))
process.stdin.setRawMode(true); process.stdin.setEncoding('utf8'); process.stdout.write('\\x1b[?2004h'); draw()
process.stdin.on('data', (d) => {
  wait += d
  if (wait.includes('\\x1b[200~')) {
    if (!wait.includes('\\x1b[201~')) return
    const t = wait.slice(wait.indexOf('~') + 1, wait.indexOf('\\x1b[201~'))
    line += t.length > 800 ? '[Pasted text #1]' : t
  } else for (const c of wait) {
    if (c === '\\r') { const name = /^\\/(\\S+)$/.exec(line); fs.appendFileSync('ran', (name ? '/' + (KNOWN.find((k) => k.startsWith(name[1])) ?? name[1]) : line.trim()) + '\\n'); line = '' }
    else if (c === '\\x15') line = ''
  }
  wait = ''; draw()
})
`)
  chmodSync(program, 0o755)
  const on = (...args: string[]): string => execFileSync(tmux!, ['-u', '-S', path.join(sockets, 'default'), ...args], { encoding: 'utf8', env }).trim()
  try {
    on('-f', '/dev/null', 'new-session', '-d', '-s', 'a', '-x', '100', '-y', '40', '-c', box, program)
    const m = createMachine({ tmux, fcc: null, env, ownSocket: 'haszno-blue', socketDir: sockets })
    let to = (await m.list())[0]
    for (let i = 0; i < 60 && !to; i++) { await new Promise((done) => setTimeout(done, 50)); to = (await m.list())[0] }
    assert.equal(to?.kind, 'claude')
    await new Promise((done) => setTimeout(done, 300))
    const long = 'szó '.repeat(480).trim()
    await m.slash(to!, 'dep', '', yes)
    await m.slash(to!, 'dep', 'éles $HOME `ls` ;', yes)
    await m.slash(to!, 'deploy', long, yes)
    await assert.rejects(m.slash({ ...to!, pid: to!.pid! + 100_000 }, 'dep', '', yes), (err: unknown) => whyOf(err) === 'gone')
    await assert.rejects(m.slash(to!, 'dep', '', () => false), (err: unknown) => whyOf(err) === 'stopped')
    assert.deepEqual(readFileSync(path.join(box, 'ran'), 'utf8').trim().split('\n'), ['/dep', '/dep éles $HOME `ls` ;', `/deploy ${long}`])
  } finally {
    try { on('kill-server') } catch { /* already gone */ }
    rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
})
