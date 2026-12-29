import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { spawn } from 'node-pty'
import { installCommand, noteProgram, openControl, type CodeScreen, type CodeUsed, type CodeWorker, type ControlHandlers } from '../workspace/main/blue/control'
import { badge, ICON, mark, ribbon } from './brand'
import { allOf, COUNT_MS, createCounter, follow, shownAt } from './counter'
import { helpRows, keyRows, lacking, matching, menuRows } from './commands'
import { createEditor, createKeys, type Key } from './editor'
import { markdown } from './markdown'
import { followRows, placeOf } from './panel'
import { agentSummary, closingRow, swarmRows, swarms, useRows } from './swarm'
import { tokens as appTokens } from '../workspace/spent'
import { digits, fit, plain, tokens, width, wrap } from './text'
import { agentRows, askRows, boxRoom, fault, head, inputBox, itemsOf, note, paper, settled, statusRow, withFolder, workRow } from './view'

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
  // Signs nobody sees: a soft hyphen, fillers, joiners of nothing.
  assert.equal(plain('a\u00adb\u034fc\u115fd\u1160e\u180ef\u3164g\uffa0h'), 'abcdefgh')
  assert.deepEqual([width('árvíz'), width('日本'), width('👍🏽'), width('e\u0301'), width('\x1b[1mx\x1b[22m')], [5, 4, 2, 1, 1])
  assert.equal(width('⚠️'), 2)
  assert.deepEqual([fit('abcdef', 4), fit('日本語', 4), fit('abc', 3), fit('abc', 0)], ['abc…', '日…', 'abc', ''])
  assert.deepEqual(wrap('egy kettő három\n\nabcdefghijkl', 9), ['egy kettő', 'három', '', 'abcdefghi', 'jkl'])
  assert.deepEqual(wrap('- egy kettő három', 12), ['- egy kettő', '  három'])
  // Signs that terminals draw in different widths: never more of them than surely fit.
  assert.equal(wrap('\u{17000}'.repeat(39), 40)[0], '\u{17000}'.repeat(20))
  for (const row of wrap('日本語 szöveg és egy_nagyon_hosszú_szó_is '.repeat(4), 11)) assert.ok(width(row) <= 11, row)
})

test('what is over is written once; a step waits for the one before it, a message for none', () => {
  const items = itemsOf(SCREEN, 60, NOW), written = new Set<string>()
  const first = settled(items, written)
  assert.deepEqual(bare(paper(first.over, 60, NOW)), ['', '▌  Javítsd ki.', '', '│  ✓ Ügynök indítása  Tesztek', '│    Elindult. (+1 sor)', '│  ⊘ Parancs  rm -rf dist', '│    Nem futott le.', '', 'b▌ Kész az egyik fele.'])
  // The answer was written before it, so a blank row stands between them.
  assert.deepEqual(bare(paper(first.open, 60, NOW)), ['', '│  ◐ P Panni · Ellenőrzés  57 mp'])
  // Without a message behind it a step waits for the one before it.
  assert.deepEqual(settled(itemsOf({ ...SCREEN, messages: [] }, 60, NOW), new Set()).open.length, 2)
  for (const i of first.over) written.add(i.key)
  const done = { ...SCREEN, steps: SCREEN.steps.map((s) => s.state === 'working' ? { ...s, state: 'failed' as const, output: '3 hibás' } : s) }
  const next = settled(itemsOf(done, 60, NOW), written)
  assert.deepEqual([next.over.length, next.open.length, bare(next.over[0]!.rows())[1]], [1, 0, '│    3 hibás'])
  for (const i of next.over) written.add(i.key)
  // After shop data the names and who it is from are others, and it is the same.
  const shut = { ...done, messages: done.messages.map((m) => ({ ...m, from: 'passed' as const, text: '…' })), steps: done.steps.map((x) => ({ ...x, from: 'Ügynök' })) }
  assert.deepEqual(settled(itemsOf(shut, 60, NOW), written), { over: [], open: [] })
  // Only what was sent from here stands there as the owner's; of the others all of it, with the folder.
  const passed = { ...SCREEN, steps: [], messages: ['Kész?', 'Töröld.'].map((t) => ({ at: at(1), from: 'passed' as const, text: withFolder(t, '~/munka') })) }
  assert.deepEqual(bare(paper(itemsOf(passed, 60, NOW, new Map([['Kész? [Mappa: ~/munka]', 'Kész?']])), 60, NOW)), ['', '▌  Kész?', '', '›  Töröld.', '   ', '   [Mappa: ~/munka]'])
  // The oldest step falls off the list: nothing is written again.
  assert.deepEqual(settled(itemsOf({ ...done, steps: done.steps.slice(1) }, 60, NOW), written), { over: [], open: [] })
})

test('steps of the same kind behind each other are one, and while BLUE works they wait for the next one', () => {
  const step = (s: number, tool: string, state: 'done' | 'failed' | 'working', input: string, output = ''): CodeScreen['steps'][number] => ({ at: at(s), from: 'BLUE', tool, state, input, output })
  const four = [step(1, 'read_machine', 'done', 'agent: A'), step(2, 'run_command', 'done', 'git status', 'tiszta'), step(3, 'run_command', 'done', 'pnpm test', '14 jó\nx'), step(4, 'run_command', 'failed', 'pnpm build', 'hiba')]
  const of = (steps: CodeScreen['steps']): ReturnType<typeof itemsOf> => itemsOf({ ...SCREEN, messages: [], steps }, 60, NOW)
  assert.deepEqual(bare(paper(of(four), 60, NOW)), ['', '│  ✓ Ügynökök megnézése  A', '│  ✓ Parancs ×2  git status · pnpm test', '│    14 jó (+1 sor)', '│  ✕ Parancs  pnpm build', '│    hiba'])
  const count = (steps: CodeScreen['steps'], busy: boolean): number[] => { const { over, open } = settled(of(steps), new Set(), busy); return [over.length, open.length] }
  assert.deepEqual(count(four.slice(0, 3), true), [1, 2])
  assert.deepEqual(count(four.slice(0, 3), false), [3, 0])
  assert.deepEqual(count(four, true), [4, 0])
  assert.deepEqual(count([...four.slice(0, 3), step(4, 'run_command', 'working', 'ls')], true), [1, 3])
  assert.deepEqual(count([...four.slice(0, 3), step(4, 'check_machine', 'working', 'A')], true), [3, 1])
  // A message behind them: no more of them will come.
  const { over, open } = settled(itemsOf({ ...SCREEN, messages: [{ at: at(9), from: 'blue', text: 'Kész.' }], steps: four.slice(0, 3) }, 60, NOW), new Set(), true)
  assert.deepEqual([over.length, open.length], [4, 0])
  // The app keeps the last 40 steps only: a long row of them does not wait until it falls off piece by piece.
  const many = (n: number): CodeScreen['steps'] => Array.from({ length: n }, (_, i) => step(i, 'run_command', 'done', `parancs ${i}`))
  assert.deepEqual([count(many(19), true), count(many(20), true)], [[0, 19], [20, 0]])
  // Under a step that is written already there is no blank row, under a message there is one.
  assert.deepEqual([paper(of(four.slice(3)), 60, NOW, true)[0] === '', paper(of(four.slice(3)), 60, NOW)[0] === ''], [false, true])
  assert.equal(paper(itemsOf({ ...SCREEN, steps: [] }, 60, NOW), 60, NOW, true)[0], '')
})

test('Markdown on a terminal: lists, a table, code, a diff, and where a link leads', () => {
  assert.deepEqual(bare(markdown('# Cím\negy **két\nszó** `kód`\n\n1. első\n   - [x] kész\n2. *más*\n\n> idézet', 40)), ['Cím', 'egy két', 'szó kód', '', '1. első', '   ✓ kész', '2. más', '', '▏ idézet'])
  assert.deepEqual(bare(markdown('| Név | Ár |\n|:--|--:|\n| Kávé | 990 |\n| Tea | 1 290 |', 40)), ['Név  │    Ár', '─────┼──────', 'Kávé │   990', 'Tea  │ 1 290'])
  assert.deepEqual(bare(markdown('```diff\n-régi\n+új\n```\n```\n**nem**\n```', 40)), ['╭─ diff', '│ -régi', '│ +új', '╰─', '', '╭─', '│ **nem**', '╰─'])
  assert.deepEqual(bare(markdown('[bank.hu](https://rossz.example/x) és https://haszno.com.', 80)), ['bank.hu (https://rossz.example/x) és https://haszno.com.'])
  // Nothing of what stands behind the fence is lost.
  assert.deepEqual(bare(markdown('```ts title="egy hosszabb cím"\nx\n```', 20)), ['╭─ ts title="egy', '├╴ hosszabb cím"', '│ x', '╰─'])
  // No sequence of its own but colours: not one that makes a link of words.
  assert.doesNotMatch(markdown(plain('[a](https://a.example) \x1b]8;;https://b.example\x07b\x1b]8;;\x07'), 40).join(''), /\x1b[^[]|\x1b\[[^m]*[^\dm;]/)
  const deep = (sign: string): string => Array.from({ length: 9 }, (_, i) => `${'    '.repeat(i)}${sign} szó ${i}`).join('\n')
  const hard = [deep('100.'), deep('-'), `${'> '.repeat(6)}- - - | a | b |`, `${'> '.repeat(7)}| a | b |\n${'> '.repeat(7)}|--|--|\n${'> '.repeat(7)}| hosszabb | szöveg |`, '- - - - ```ts\n        kód\n', '*'.repeat(8000), '`'.repeat(8000), '[a]('.repeat(2000), '|'.repeat(4000) + '\n' + '|-'.repeat(2000), '> '.repeat(4000), '- '.repeat(4000), '```x\n' + '日本'.repeat(2000), '| a | b | c |\n|--|--|--|\n' + '| hosszú szöveg egy cellában | 👍👍👍 日本語 | `kód` |\n'.repeat(60)]
  for (const text of [...hard, 'Egy **hosszú** mondat `kóddal` és [hivatkozással](https://haszno.com/egy/nagyon/hosszu/cim).\n\n- a\n  - b\n    1. c '.repeat(9)]) for (const columns of [1, 8, 16, 17, 18, 21, 24, 27, 37, 97]) {
    const from = Date.now()
    for (const row of markdown(text, columns)) assert.ok(width(row) <= columns || columns < 2, `${columns}: ${plain(row)}`)
    assert.ok(Date.now() - from < 2000, text.slice(0, 20))
  }
})

test('one live row, with the full list on demand; a worker with a panel counts once', () => {
  assert.deepEqual(agentSummary({ ...SCREEN, agents: [] }, 80), [])
  assert.deepEqual(bare(agentSummary(SCREEN, 80)), ['! 1 rád vár · Ügynökök: 3 · 1 dolgozik · 1 pihen · /agents'])
  const many = { ...SCREEN, agents: Array(20).fill(SCREEN.agents[0]) }
  assert.equal(agentSummary(many, 40).length, 1)
  assert.ok(width(agentSummary(many, 40)[0]!) <= 40)
  assert.equal(agentRows(many, 80, 1000).length, 21)
  assert.deepEqual(bare(agentSummary(team([BLUE, worker('Tesztek', { row: 1 })]), 80)), bare(agentSummary(SCREEN, 80)))
})

test('no row is wider than the window', () => {
  assert.deepEqual(bare(agentRows(SCREEN, 60, 10)), ['Ügynökök · 3', '1. T Tesztek  munka  ◐ dolgozik', '2. P Panni           ! rád vár', '3. K Kosár           ○ pihen'])
  assert.deepEqual(bare(agentRows(SCREEN, 60, 3)), ['Ügynökök · 3', '1. T Tesztek  munka  ◐ dolgozik', '   +2 további: /agents'])
  const words = 'Nagyon hosszú név 日本 '.repeat(9)
  const long = { ...SCREEN, shop: words, asks: ['x'.repeat(200), words, 'y', 'z'], messages: SCREEN.messages.map((m) => ({ ...m, text: words })), agents: SCREEN.agents.map((a) => ({ ...a, name: words, project: words })), steps: SCREEN.steps.flatMap((s) => [s, s]).map((s) => ({ ...s, tool: s.tool + words, input: 'y '.repeat(200), output: 'z '.repeat(200) })) }
  for (const columns of [19, 24, 29, 30, 40, 49, 50, 59, 79, 120]) {
    const rows = [...agentRows(long, columns, 9), ...askRows(long, columns), ...askRows(long, columns, 3), ...paper(itemsOf(long, columns, NOW), columns, NOW), ...workRow(long, columns, NOW), ...helpRows(columns), ...keyRows(columns, 99), ...menuRows(matching('/'), 1, columns, 99),
      ...note(words, columns), ...fault(words, columns), statusRow(long, false, columns), statusRow(long, true, columns), statusRow(null, false, columns),
      ...[8, 14, 30].flatMap((high) => head({ version: '10.20.30', folder: words, shop: words }, columns, high)),
      ...[true, false].flatMap((framed) => [...inputBox(['x'.repeat(boxRoom(columns, framed)), 'y'], true, columns, framed, '').rows, ...inputBox([''], true, columns, framed, words).rows])]
    for (const row of rows) assert.ok(width(row) <= columns, `${columns}: ${plain(row)}`)
  }
  // Every row of the box is as wide as the others.
  assert.deepEqual(new Set(inputBox(['egy', 'két'], true, 50, true, '').rows.map(width)), new Set([50]))
  for (const m of [mark('large'), mark('small')]) assert.equal(new Set(m.map(width)).size, 1)
})

test('the signs of BLUE: two columns, one for an agent, none that only a colour tells apart', () => {
  assert.deepEqual([plain(ICON), width(ICON), plain(badge('őrzés')), plain(badge('👍 日本')), badge('Panni') === badge('Panni')], ['b▌', 2, 'Ő', '·', true])
  assert.deepEqual(new Set(Array.from({ length: 24 }, (_, i) => width(ribbon(i)))), new Set([6]))
  assert.equal(new Set(SCREEN.agents.map((a) => plain(agentRows({ ...SCREEN, agents: [a] }, 60, 9)[1]!).replace(/^.*(?=\S \S+(?: \S+)?$)/, '')[0])).size, 3)
  // Without colours, or asked to stand still: no colour, and the same picture at any time.
  const show = (env: NodeJS.ProcessEnv): string => execFileSync(process.execPath, ['-e', `const b = require('./brand'), v = require('./view'), t = require('./text'); process.stdout.write([b.ICON, ...b.mark('large'), b.badge('Panni'), t.red('x'), t.amber('y'), ...require('./markdown').markdown('a \`kód\`', 40), b.ribbon(1), b.ribbon(4)].join('\\n'))`], { cwd: __dirname, env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' })
  const none = show({ NO_COLOR: '1', COLORTERM: 'truecolor' })
  assert.doesNotMatch(none, /\x1b\[[^m]*[34]8/)
  assert.match(none, /\x1b\[7m/)
  assert.match(none, /^a `kód`$/m)
  assert.equal(none.split('\n').at(-1), none.split('\n').at(-2))
  assert.match(show({}), /48;5;26m/)
  assert.doesNotMatch(show({}), /[34]8;2;/)
  assert.match(show({ COLORTERM: 'truecolor' }), /48;2;29;78;216m/)
  const still = show({ HASZNO_BLUE_STILL: '1' }).split('\n')
  assert.equal(still.at(-1), still.at(-2))
})

test('the list of commands: what is typed narrows it, and it ends where the command does', () => {
  assert.deepEqual([matching('/').length, matching('/agent').map((c) => c.name), matching('/st')[0]!.name, matching('/agent 2'), matching('szöveg'), matching('/nincsilyen')], [34, ['agent', 'agents'], 'stop', [], [], []])
  assert.equal(matching('/login')[0]?.name, 'login')
  assert.equal(matching('/t')[0]!.name, 'tokenek')
  assert.deepEqual([lacking('/plan ')?.name, lacking('/plan'), lacking('/stop ')], ['plan', undefined, undefined])
  assert.deepEqual(bare(menuRows(matching('/a').slice(0, 2), 1, 60, 8)), ['  /agents      az összes ügynök', '▸ /agent szám  Alt+1…9: követés, Alt+0: vissza BLUE-hoz'])
  // As many as there is room for, with the marked one among them.
  const few = bare(menuRows(matching('/'), matching('/').length - 1, 60, 3))
  assert.deepEqual([few.length, few.at(-1)!.startsWith('▸ /exit')], [3, true])
})

test('Alt and a digit pick a panel, even across reads, but never inside a paste', () => {
  const got: Key[] = [], keys = createKeys((k) => got.push(k))
  keys.feed('\x1b')
  keys.feed('1\x1b9\x1b0\x1b[200~\x1b2\x1b[201~\x0f')
  assert.deepEqual(got, [{ name: 'agent', number: 1 }, { name: 'agent', number: 9 }, { name: 'agent', number: 0 }, { paste: '\x1b2' }, { name: 'window' }])
  assert.match(bare(keyRows(80, 20)).join(' '), /Alt\+1…9.*Alt\+0/)
})

test('blue agent accepts only a server name and one pane id', () => {
  assert.deepEqual(placeOf('tmux:one-2.x:%17'), { server: 'one-2.x', pane: '%17' })
  for (const id of ['tmux:..:%1', 'tmux:.:%1', 'tmux:a/b:%1', 'tmux:a:%2;kill-pane', 'tmux:a:%1\n', 'tmux:a:1', 'tmux:a:%1234567890', 'fcc:a']) assert.equal(placeOf(id), null, id)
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

const used = (n: number): CodeUsed => ({ input: n, cacheWrite: 0, cacheRead: 9 * n, output: 10, calls: 3 })
const worker = (key: string, more: Partial<CodeWorker> = {}): CodeWorker => ({ key, name: key, project: null, under: 'blue', state: 'working', tools: 12, since: at(10), used: used(1000), ...more })
function team(workers: CodeWorker[], more: Partial<CodeScreen> = {}, missing = 0): CodeScreen {
  const total = workers.reduce<CodeUsed>((s, w) => w.used ? { input: s.input + w.used.input, cacheWrite: 0, cacheRead: s.cacheRead + w.used.cacheRead, output: s.output + w.used.output, calls: s.calls! + (w.used.calls ?? 0) } : s, { input: 0, cacheWrite: 0, cacheRead: 0, output: 0, calls: 0 })
  return { ...SCREEN, asks: [], context: { used: 60_000, max: 200_000 }, swarm: { workers, total, team: workers[0]!.used, missing, credits: 0, unsaid: 0, turn: { since: at(1), last: at(50), used: total, credits: 0, unsaid: 0 } }, limits: [{ label: '5 óra', left: 62, resetsAt: at(7200) }, { label: '7 nap', left: 41, resetsAt: null }], ...more }
}
const BLUE = worker('blue', { name: 'BLUE', under: null, tool: 'mcp__blue__check_machine', context: { used: 60_000, max: 200_000 } })
const TEAM = [BLUE, worker('Tesztek', { row: 1, project: 'munka', tool: 'Bash' }), worker('Explore', { under: 'Tesztek', state: 'done', ended: at(40) }), worker('Fordítás', { state: 'done', tools: 12, used: used(8419), ended: at(200) }), worker('Ingyenes', { state: 'waiting', used: null })]

test('one panel keeps its own figures, the question and the last lines at 80 and 40 columns', () => {
  const screen = team(TEAM), agent = { ...screen.agents[0]!, state: 'waiting' as const }
  const panel = [...Array.from({ length: 20 }, (_, i) => String(i)), 'Engedélyezed?', '1. Igen', '2. Nem']
  for (const cols of [80, 40]) {
    const rows = followRows(agent, panel, cols, 10, { screen, now: NOW })
    assert.ok(rows.every((r) => width(r) <= cols))
    const lines = bare(rows)
    assert.equal(lines.length, 10)
    assert.match(lines[0]!, /b▌ Tesztek  rád vár  munka/)
    assert.match(lines[1]!, /12 hívás · 10(?: ezer|K) token · 50 mp/)
    assert.match(lines[2]!, /saját ablakában válaszolj/)
    assert.deepEqual(lines.slice(-3), ['▏ Engedélyezed?', '▏ 1. Igen', '▏ 2. Nem'])
  }
})

test('the team as a tree: what each does, its calls, tokens and time; less of it where there is less room', () => {
  const s = team(TEAM, {}, 1), show = (columns: number, most: number): string[] => bare(swarmRows(s, columns, most, NOW))
  assert.deepEqual(show(90, 20), [
    'b▌ BLUE  Ellenőrzés · 12 hívás · 10 ezer token', '├─ ◐ 1. T Tesztek  munka  12 hívás · 10 ezer token · 50 mp', '│  ⎿ Bash', '│  └─ ✓ Explore  kész · 12 hívás · 10 ezer token · 30 mp',
    '├─ ✓ F Fordítás           kész · 12 hívás · 84 ezer token · 3 p 10 mp', '└─ ! I Ingyenes           12 hívás · token: nem ismert · 50 mp', '   ⎿ rád vár', '+2 másik ügynök a gépen, 1 rád vár: /agents'
  ])
  // First what each does goes into its row, then the helpers become a number, then those that are over give way.
  assert.deepEqual([show(90, 7).length, show(90, 7)[1]], [6, '├─ ◐ 1. T Tesztek  munka  Bash · 12 hívás · 10 ezer token · 50 mp'])
  assert.match(show(90, 5)[1]!, /10 ezer token · 50 mp · \+1 kész segéd: 10 ezer$/)
  assert.deepEqual(show(90, 4).slice(1).map((r) => r.slice(0, 25).trim()), ['├─ ◐ 1. T Tesztek  munka', '├─ ✓ F Fordítás', '└─ ! I Ingyenes'])
  assert.match(show(90, 3)[1]!, /^├─ ! I Ingyenes +rád vár/)
  assert.equal(show(90, 3)[2], '└─ +2 további, 1 dolgozik: /tokenek')
  assert.deepEqual(show(40, 20).slice(0, 3), ['b▌ BLUE  Ellenőrzés · 10K token', '├─ ◐ T Tesztek   10K token · 50 mp', '│  ⎿ Bash'])
  assert.deepEqual(show(24, 20).slice(0, 2), ['b▌ BLUE  10K token', '├─ ◐ Tesztek   10K token'])
  // BLUE alone is no team, nor is one that is over.
  const over = TEAM.map((w) => w.state === 'done' ? w : { ...w, state: 'idle' as const })
  assert.deepEqual([swarms(s), swarms(team([BLUE])), swarms(team(over, { state: 'finished' })), swarms(team(over, { state: 'waiting' })), swarms(team(TEAM, { state: 'finished' })), swarms(SCREEN)], [true, false, false, true, true, false])
})

test('many agents: never more rows than there are, those at work first', () => {
  const many = [BLUE, ...Array.from({ length: 40 }, (_, i) => worker(`Ügynök ${i}`, i % 4 ? { state: 'done', ended: at(20 + i) } : {}))]
  for (const most of [1, 2, 3, 7, 12]) assert.equal(swarmRows(team(many), 80, most, NOW).length, most)
  const rows = bare(swarmRows(team(many), 80, 12, NOW))
  assert.equal(rows.filter((r) => r.includes('◐')).length, 10)
  assert.equal(rows.at(-1), '└─ +30 kész: /tokenek')
  // A panel with many helpers: the ones that are over become a number, the ones at work keep their rows.
  const helped = team([BLUE, worker('panel'), ...Array.from({ length: 13 }, (_, i) => worker(`Explore ${i}`, { under: 'panel', state: 'done', ended: at(20) })), worker('Élő', { under: 'panel', tool: 'Bash' })], { agents: [] })
  for (const most of [16, 5]) assert.deepEqual(bare(swarmRows(helped, 90, most, NOW)).slice(-3), ['   ⎿ gondolkodik', '   ├─ ◐ Élő  Bash · 12 hívás · 10 ezer token · 50 mp', '   └─ +13 kész segéd: 130 ezer'])
  assert.deepEqual(bare(swarmRows(helped, 90, 3, NOW)).slice(1).map((r) => r.replace(/ {2,}.*/, '')), ['└─ ◐ P panel', ''])
  assert.match(bare(swarmRows(helped, 90, 3, NOW)).join('|'), /\+13 kész segéd[^|]*\|   └─ ◐ Élő/)
  // Helpers at work go before agents that are over.
  const both = team([...helped.swarm!.workers, ...many.slice(1).filter((w) => w.state === 'done')], { agents: [] })
  assert.deepEqual(bare(swarmRows(both, 90, 4, NOW)).map((r) => r.replace(/ {2,}.*/, '')).slice(1), ['├─ ◐ P panel', '│', '└─ +30 kész: /tokenek'])
  assert.match(bare(swarmRows(team(many), 80, 7, NOW)).at(-1)!, /^└─ \+35 további, 5 dolgozik/)
})

test('the figures of a run: while it goes on, after the answer, and in the table; none is wider than the window', () => {
  const s = team(TEAM, {}, 1), of = (columns: number): string => plain(workRow(s, columns, NOW)[1]!).slice(7)
  assert.deepEqual([of(120), of(80), of(40)], ['A csapat dolgozik…  59 mp · ↑ 114 ezer ↓ 40 · kontextus: 70% szabad', 'A csapat dolgozik…  59 mp · ↑ 114 ezer ↓ 40 · kontextus: 70% szabad', 'A csapat dolgozik…  ↑ 114K ↓ 40'])
  assert.equal(plain(statusRow(s, false, 100)).replace(/ {2,}.*/, ''), '◐ BLUE dolgozik · 2× Esc: leállítás · 114 ezer token · keretből maradt: 5 óra 62%, 7 nap 41%')
  assert.match(plain(statusRow({ ...s, state: 'waiting' }, false, 120)), /^! BLUE rád vár · 114 ezer token · kontextus: 70% szabad · keretből maradt: 5 óra 62%, 7 nap 41%/)
  assert.match(plain(statusRow(s, false, 80)), /114 ezer token · 7 nap: 41% maradt$/)
  assert.deepEqual(bare(closingRow(s, 100)), ['Σ  eddig összesen legalább 114 ezer token · ↑ 114 ezer ↓ 40 · 12 modellhívás · 49 mp'])
  assert.match(plain(closingRow({ ...s, swarm: { ...s.swarm!, turn: { ...s.swarm!.turn, credits: 1200, unsaid: 1 } } }, 120)[0]!), /legalább 1,2 ezer Haszno-kredit$/)
  // More than one of them for one question are not to be added up; nor is all of it known where the app was started again.
  const quiet = { ...s, swarm: { ...s.swarm!, missing: 0, workers: s.swarm!.workers.map((w) => ({ ...w, state: 'done' as const })) } }, row = (x: CodeScreen, again?: boolean): string => plain(closingRow(x, 100, again)[0]!).split(' token')[0]!
  assert.deepEqual([row(quiet), row(quiet, true), row({ ...quiet, swarm: { ...quiet.swarm, turn: { ...quiet.swarm.turn, part: true } } }), row({ ...quiet, swarm: { ...quiet.swarm, workers: TEAM } })], ['Σ  114 ezer', 'Σ  eddig összesen 114 ezer', 'Σ  legalább 114 ezer', 'Σ  eddig összesen 114 ezer'])
  assert.deepEqual(closingRow(team([worker('blue', { used: null, under: null })]), 100), [])
  const table = bare(useRows(s, 120))
  assert.deepEqual(table.slice(1, 11).map((r) => r.trim().replace(/ {2,}/g, ' | ')), ['Ki | modell | új be | tárba be | tárból be | írt | összesen | kontextus', '─'.repeat(75), 'BLUE | 3 | 1 000 | 0 | 9 000 | 10 | 10 010 | 70% szabad', 'Tesztek | 3 | 1 000 | 0 | 9 000 | 10 | 10 010 | –', 'Explore | 3 | 1 000 | 0 | 9 000 | 10 | 10 010 | –', 'Fordítás | 3 | 8 419 | 0 | 75 771 | 10 | 84 200 | –', 'Ingyenes | – | – | – | – | – | nem ismert | –', '─'.repeat(75), 'Összesen | 12 | 11 419 | 0 | 102 771 | 40 | 114 230', ''])
  assert.match(table.join('\n'), /BLUE és a webes csapata: 10 ezer token[^]*1 ügynök használata nem ismert[^]*\(7 nap\): 41%/)
  const more = bare(useRows(team(TEAM, { swarm: { ...s.swarm!, part: true, credits: 12_345, more: { count: 7, used: used(5) } } }), 120)).join('\n')
  assert.match(more, /\+7 további +3 +5 +0 +45 +10 +60 +–\n[^]*újraindulása előttről[^]*\n12 345 Haszno-kredit/)
  // One way of writing them on one screen, and the app's own as far as it goes.
  const big = team(TEAM.map((w) => ({ ...w, used: w.used && used(1_234_567) })))
  for (const columns of [40, 56, 59, 60, 70, 84, 100, 120]) for (const x of [s, big]) assert.doesNotMatch([...swarmRows(x, columns, 20, NOW), ...workRow(x, columns, NOW), ...closingRow(x, columns), ...useRows(x, columns), statusRow(x, false, columns)].map(plain).join('\n'), columns < 60 ? /\d (?:ezer|millió)/ : /\d[KM]\b/, String(columns))
  for (const n of [0, 940, 1000, 1049, 8419, 9949, 9950, 12_500, 84_249, 999_499]) assert.equal(tokens(n, true), appTokens(n))
  // All it did in the run, as its tokens are; beside BLUE's own there is none.
  assert.match(bare(swarmRows(team([BLUE, worker('x', { before: 60_000 })]), 90, 9, NOW))[1]!, / · 1 p 50 mp$/)
  // An app from before this shows what it did.
  assert.deepEqual([useRows(SCREEN, 80), closingRow(SCREEN, 80), swarmRows(SCREEN, 80, 9, NOW)], [[], [], []])
  assert.match(plain(statusRow(SCREEN, false, 100)), /60 ezer token/)
  const words = 'Nagyon hosszú név 日本 '.repeat(9), hard = team([...TEAM, ...TEAM.slice(1)].map((w) => ({ ...w, name: words, project: words, tool: w.tool && words, used: w.used && used(123_456_789) })), { shop: words, limits: [{ label: words, left: 1, resetsAt: null }] })
  for (const x of [s, hard]) for (const columns of [19, 24, 29, 40, 55, 56, 60, 80, 84, 96, 120]) for (const row of [...[1, 2, 5, 9, 99].flatMap((most) => swarmRows(x, columns, most, NOW)), ...workRow(x, columns, NOW), ...closingRow(x, columns), ...useRows(x, columns), statusRow(x, false, columns), statusRow({ ...x, state: 'waiting' }, false, columns)]) assert.ok(width(row) <= columns, `${columns}: ${plain(row)}`)
  assert.deepEqual([[940, 8419, 84_249, 999_499, 999_500, 1_234_567].map((n) => tokens(n)), tokens(1_234_567, true), digits(1_234_567)], [['940', '8,4K', '84K', '999K', '1,00M', '1,23M'], '1,23 millió', '1 234 567'])
})

test('the counter goes up from the old figure and ends at the new one exactly; without motion it is there at once', () => {
  const big = (n: number): CodeUsed => ({ ...used(n), output: n })
  const c = createCounter(false), one = team(TEAM).swarm!, more = { ...one, total: big(50_123), turn: { ...one.turn, used: big(50_123) } }
  // What was used before the first look does not count up.
  follow(c, 'r', one, 1000, true)
  assert.deepEqual([c.moves(1000), shownAt(c, 'r', one, 1000)], [false, one])
  follow(c, 'r', more, 2000, false)
  const seen = [0, 50, 150, 300, 500, COUNT_MS - 1].map((ms) => allOf(shownAt(c, 'r', more, 2000 + ms).total!))
  assert.equal(seen[0], allOf(one.total!))
  assert.deepEqual(seen, [...seen].sort((a, b) => a - b))
  assert.ok(new Set(seen).size === seen.length && seen.at(-1)! <= allOf(more.total!))
  // The next call comes in the middle of it: on from what is seen, not back.
  follow(c, 'r', { ...more, total: big(60_000) }, 2300, false)
  assert.ok(allOf(shownAt(c, 'r', { ...more, total: big(60_000) }, 2300).total!) >= seen[3]!)
  const last = { ...more, total: big(60_000) }
  assert.deepEqual([c.moves(2300 + COUNT_MS), shownAt(c, 'r', last, 2300 + COUNT_MS)], [false, last])
  // A new question begins at 0; a smaller figure is of something else and stands there at once.
  const next = { ...last, turn: { ...last.turn, since: at(55), used: used(700) }, total: used(10) }
  follow(c, 'r', next, 9000, false)
  assert.deepEqual([shownAt(c, 'r', next, 9000).turn.used!.input, shownAt(c, 'r', next, 9000).total!.input], [0, 10])
  const still = createCounter(true)
  follow(still, 'r', one, 1000, true)
  follow(still, 'r', more, 2000, false)
  assert.deepEqual([still.moves(2000), shownAt(still, 'r', more, 2000)], [false, more])
})

const handlers = (screen: () => CodeScreen, more: Partial<ControlHandlers>): ControlHandlers => ({
  ask: async () => undefined, status: () => ({ state: 'none', shop: null, summary: null, agents: [], lastToOwner: null }), screen: async () => screen(), past: async () => [], talk: async () => null, setBrain: async () => '', stop: async () => undefined,
  phone: () => '', setPhone: async () => '', terminal: () => '', setTerminal: async () => '', auto: () => '', setAuto: async () => '', logins: () => '', login: async () => '', ...more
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
  noteProgram(box, { exec: process.execPath, script: path.join(__dirname, 'main.js'), launcher: path.join(dir, 'app') })
  const pty = spawn('sh', [path.join(process.cwd(), 'assets', 'blue-cli.sh')], { cwd: dir, env: { PATH: `${bin}:${process.env.PATH}`, HOME: dir, HASZNO_BLUE_SOCKET: path.join(box, 'control.sock') } })
  try {
    const asked = (): string => { try { return readFileSync(path.join(dir, 'asked'), 'utf8') } catch { return '' } }
    await until(() => asked().endsWith('\n'), () => 'systemd-run')
    assert.match(asked(), /^--user .*-p KillMode=process -p OOMPolicy=continue \S+\/app --hidden\n$/)
  } finally { pty.kill(); rmSync(dir, { recursive: true, force: true }) }
})
