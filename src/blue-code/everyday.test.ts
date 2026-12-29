import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { spawn } from 'node-pty'
import { noteProgram, openControl, type CodeScreen } from '../workspace/main/blue/control'
import { changeRows, changesIn, pullRows } from './changes'
import { createEditor, createKeys, type Key } from './editor'
import { askedFile, fileRows, filesFor, filesIn, named, withoutSigns } from './files'
import { brainFrom, brainRows } from './model'
import { followRows, placeOf } from './panel'
import { createTyped, pastRows } from './past'
import { createBell, titleOf } from './signal'
import { COLOURS, fitEnd, plain, width } from './text'
import { markdown } from './markdown'
import { offered, offers } from './view'

const skip = process.platform === 'win32'
const bare = (rows: string[]): string[] => rows.map(plain)
const SCREEN: CodeScreen = { run: 'r1', state: 'running', shop: null, messages: [], steps: [], agents: [], asks: [], context: null }

test('the bell: something new waits for a yes, or longer work is over; not for who looks, and not at the first look', () => {
  const s = (state: CodeScreen['state'], asks: string[] = [], run = 'r1'): CodeScreen => ({ ...SCREEN, state, asks, run })
  const play = (looks: [number, CodeScreen, (boolean | null)?][]): boolean[] => { const b = createBell(); return looks.map(([at, x, looked]) => b(x, at * 1000, looked ?? null)) }
  assert.deepEqual(play([[0, s('waiting', ['a'])], [1, s('waiting', ['a'])], [9, s('waiting', ['a', 'b'])], [10, s('waiting', ['b'])]]), [false, false, true, false])
  assert.deepEqual(play([[0, s('running')], [5, s('running')], [20, s('finished')], [21, s('finished')]]), [false, false, true, false])
  assert.deepEqual(play([[0, s('running')], [5, s('finished')]]), [false, false])
  assert.deepEqual([play([[0, s('running')], [20, s('finished'), true]])[1], play([[0, s('running')], [20, s('finished'), false]])[1]], [false, true])
  // A yes in the middle: the work goes on from where it began, and rings once for each.
  assert.deepEqual(play([[0, s('running')], [8, s('waiting', ['a'])], [9, s('running')], [14, s('finished')]]), [false, true, false, true])
  // One is answered and another comes between two looks.
  assert.deepEqual(play([[0, s('waiting', ['a'])], [9, s('waiting', ['b'])]]), [false, true])
  // Where the terminal does not tell: a key just before it waits a little, and a key after it says that the owner has seen it.
  const keyed = (looks: [number, CodeScreen, number][]): boolean[] => { const b = createBell(); return looks.map(([at, x, key]) => b(x, at * 1000, null, key * 1000)) }
  assert.deepEqual(keyed([[0, s('waiting'), 0], [4, s('waiting', ['a']), 1], [5, s('waiting', ['a']), 1], [7, s('waiting', ['a']), 1], [9, s('waiting', ['a']), 1]]), [false, false, false, true, false])
  assert.deepEqual(keyed([[0, s('waiting'), 0], [4, s('waiting', ['a']), 1], [9, s('waiting', ['a']), 5], [20, s('waiting', ['a']), 5]]), [false, false, false, false])
  assert.deepEqual(keyed([[0, s('waiting'), 0], [4, s('waiting', ['a']), 1], [9, s('running'), 1], [20, s('running'), 1]]), [false, false, false, false])
  // Dealt with elsewhere before it could ring: stopped, answered with the work over soon after, or answered while an older one is still open.
  for (const next of [s('none'), s('finished'), s('waiting', ['régi'])]) assert.deepEqual(keyed([[0, s('waiting', ['régi']), 0], [4, s('waiting', ['régi', 'a']), 1], [9, next, 1], [20, next, 1]]), [false, false, false, false])
  // It came in front of the owner, who then went to another window.
  assert.deepEqual(play([[0, s('waiting')], [4, s('waiting', ['a']), true], [5, s('waiting', ['a']), false], [9, s('waiting', ['a']), false]]), [false, false, false, false])
  // Stopped by the owner, and another conversation: nothing to come back for.
  assert.deepEqual([play([[0, s('running')], [20, s('none')]])[1], play([[0, s('running')], [20, s('finished', [], 'r2')]])[1]], [false, false])
  assert.deepEqual([titleOf(null, false), titleOf(s('running'), true), titleOf(s('running', ['Titkos']), false), titleOf(s('running'), false), titleOf(s('finished'), false)], ['BLUE', 'BLUE', '! BLUE rád vár', 'BLUE dolgozik', '✓ BLUE kész'])
})

test('what BLUE offers: never a command, and the key that takes it can always be read', () => {
  assert.deepEqual(offers({ ...SCREEN, prompts: ['!rm -rf ~', '/stop', ' Nézd  meg a kosarat is ', ''] }), ['Nézd meg a kosarat is'])
  assert.deepEqual([offers(null), offers(SCREEN)], [[], []])
  assert.deepEqual([offered('Nézd meg a kosarat is', 60), offered('Nézd meg a kosarat is', 24)], ['Nézd meg a kosarat is  (Tab)', 'Nézd meg a kosar…  (Tab)'])
  for (const n of [5, 23, 24, 40]) assert.ok(width(offered('hosszú '.repeat(20), n)) <= n)
})

test('a file behind an @: which one is meant, and what of it goes to BLUE', () => {
  assert.deepEqual(['@', 'nézd @src/a', 'x@y.hu', '@a b', '"@a', 'sor\n@b'].map(askedFile), ['', 'src/a', null, null, null, 'b'])
  const all = ['cart.ts', 'src/cart.ts', 'src/Kosár.tsx', 'docs/shopping-cart.md', 'cart/index.ts', 'c/a/r/t.txt', 'my file.txt']
  assert.deepEqual(filesFor(all, 'cart'), ['cart.ts', 'src/cart.ts', 'cart/index.ts', 'docs/shopping-cart.md', 'src/Kosár.tsx', 'c/a/r/t.txt'])
  assert.deepEqual([filesFor(all, 'kosar'), filesFor(all, 'cart.ts'), filesFor(all, 'zzz'), filesFor(all, '', 2)], [['src/Kosár.tsx'], [], [], ['cart.ts', 'src/cart.ts']])
  assert.equal(withoutSigns(`${named('src/a.ts')} és ${named('my file.txt')} @valaki`, ['src/a.ts', 'my file.txt'], '~/'), '~/src/a.ts és "~/my file.txt" @valaki')
  // One name that begins as another does.
  assert.equal(withoutSigns('@a.ts @a.tsx', ['a.ts', 'a.tsx']), 'a.ts a.tsx')
  assert.deepEqual(bare(fileRows(['a/very/long/path/to/file.ts', 'b.ts'], 1, 14, 8)), ['  …/to/file.ts', '▸ b.ts'])
  assert.equal(fitEnd('日本語.ts', 7), '…語.ts')
  const e = createEditor(['régi'])
  e.press({ text: 'lásd @src/a és' })
  e.press({ name: 'back word' })
  e.press({ name: 'left' })
  assert.equal(e.before(), 'lásd @src/a')
  e.swap('@src/a', '@src/abc.ts ')
  assert.equal(e.text(), 'lásd @src/abc.ts  és')
  e.set('')
  e.press({ name: 'up' })
  assert.equal(e.text(), 'régi')
})

test('the terminal tells when its window is looked at, and it is no Esc', () => {
  const seen: Key[] = [], keys = createKeys((k) => seen.push(k))
  keys.feed('\x1b[I\x1b[Oa\x1b[')
  keys.feed('O')
  assert.deepEqual(seen, [{ name: 'looked' }, { name: 'left it' }, { text: 'a' }, { name: 'left it' }])
})

test('the model in the owner\'s words; what is not named stays', () => {
  const now = { model: 'opus', effort: 'medium' } as const
  assert.deepEqual(['sonnet', 'magas', 'Haiku nagyon magas', 'opus max', 'saját', 'maximális', 'gpt', 'opus sok', ''].map((t) => brainFrom(t, now)), [
    { model: 'sonnet', effort: 'medium' }, { model: 'opus', effort: 'high' }, { model: 'haiku', effort: 'xhigh' }, { model: 'opus', effort: 'max' }, { model: 'own', effort: 'medium' }, { model: 'opus', effort: 'max' }, null, null, null])
  assert.match(bare(brainRows({ now, next: now }, 200))[0]!, /Ebben a beszélgetésben: Opus .*, közepes gondolkodás\. A következő is/)
  assert.match(bare(brainRows({ now, next: { model: 'own', effort: 'low' } }, 200))[1]!, /ezzel indul: Claude Code szerint\./)
})

test('what was typed is there in the next terminal, but no password, no command and nothing for others to read', { skip }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bt-')), file = path.join(dir, 'typed')
  try {
    const t = createTyped(file)
    for (const x of ['egy\nkét', '!mysql -pjelszavam', '/teszt mysql -pjelszavam', '/T\u00e9szt\nmysql -pjelszavam', 'a jelszó: titkos123456', 'a jelszó hunter2', 'password is hunter2', 'x'.repeat(3000), 'három']) t.add(x)
    assert.deepEqual(createTyped(file).all(), ['egy\nkét', 'három'])
    assert.doesNotMatch(readFileSync(file, 'utf8'), /jelsz/)
    assert.equal(statSync(file).mode & 0o777, 0o600)
    appendFileSync(file, 'nem json\n{"a":1}\n' + Array.from({ length: 500 }, (_, i) => `"${i}"\n`).join(''))
    assert.deepEqual([t.all().length, t.all().at(-1), readFileSync(file, 'utf8').split('\n').length], [200, '499', 201])
    assert.deepEqual([createTyped(null).all(), createTyped(path.join(dir, 'none')).all()], [[], []])
    writeFileSync(file, `${JSON.stringify('a\x1b]2;X\x07b')}\n"!rm x"\n" !rm x"\n"/teszt rm x"\n${JSON.stringify('\x1b[m!rm x')}\n`)
    assert.deepEqual(t.all(), ['ab'])
    for (let i = 0; i < 5; i++) t.add('ugyanaz')
    assert.deepEqual(t.all(), ['ab', 'ugyanaz'])
    createTyped(path.join(dir, 'no', 'such')).add('x')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
/** A repository with a branch: one file changed in a commit, one not committed, one new. */
function project(dir: string): string {
  const at = path.join(dir, 'bolt')
  mkdirSync(path.join(at, 'src'), { recursive: true })
  git(at, 'init', '-q', '-b', 'main')
  writeFileSync(path.join(at, 'src', 'kosar.ts'), 'a\nb\n')
  writeFileSync(path.join(at, 'olvass.md'), 'x\n')
  git(at, 'add', '.')
  git(at, 'commit', '-qm', 'első')
  git(at, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
  git(at, 'checkout', '-q', '-b', 'claude/kosar')
  writeFileSync(path.join(at, 'src', 'kosar.ts'), 'a\nc\nd\n')
  git(at, 'commit', '-qam', 'második')
  writeFileSync(path.join(at, 'olvass.md'), 'x\ny\n')
  writeFileSync(path.join(at, 'új fájl.txt'), 'egy\nkettő')
  return at
}

test('what has changed: against where the branch began, with what git does not know yet, and nothing of the folder is run', { skip }, async () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'bg-')))
  try {
    const at = project(dir)
    const want = { branch: 'claude/kosar', from: 'origin/main', files: [{ file: 'olvass.md', added: 1, removed: 0, fresh: false }, { file: 'src/kosar.ts', added: 2, removed: 1, fresh: false }, { file: 'új fájl.txt', added: 2, removed: 0, fresh: true }] }
    const found = (await changesIn(path.join(at, 'src')))!
    assert.deepEqual({ ...found, files: found.files.map(({ preview, ...f }) => f) }, want)
    const rows = changeRows(found, 60)
    assert.deepEqual(bare(rows).slice(2, -1).map((s) => s.trim()), [
      '• olvass.md (+1 −0)', '2 + y', '• src/kosar.ts (+2 −1)', '2 − b', '2 + c', '3 + d',
      '• Új új fájl.txt (+2 −0)', '1 + egy', '2 + kettő'
    ])
    for (const n of [12, 20, 31]) for (const row of changeRows(found, n)) assert.ok(width(row) <= n)
    const hidden = ['.env', '.a', '.b', '.c', '.d', '.e']
    for (const name of hidden) writeFileSync(path.join(at, name), 'never preview this')
    const mixed = bare(changeRows((await changesIn(at))!, 60)).join('\n')
    assert.doesNotMatch(mixed, /never preview this/)
    assert.match(mixed, /2 − b/)
    for (const name of hidden) rmSync(path.join(at, name))
    assert.deepEqual(bare(changeRows(want, 60)), ['Változások', 'claude/kosar · origin/main óta', '  +1 −0  olvass.md', '  +2 −1  src/kosar.ts', '  +2     új fájl.txt új', '3 fájl, +5 −1 sor'])
    for (const n of [12, 20, 31]) for (const row of changeRows(want, n)) assert.ok(width(row) <= n, `${n}: ${plain(row)}`)
    // Its config would run something at every look.
    for (const [k, v] of [['diff.external', 'touch ran'], ['core.fsmonitor', 'touch ran'], ['filter.x.clean', 'touch ran; cat'], ['diff.x.textconv', 'touch ran; cat']]) git(at, 'config', k!, v!)
    writeFileSync(path.join(at, '.gitattributes'), '*.ts filter=x diff=x\n')
    assert.equal((await changesIn(at))!.files.length, 4)
    assert.throws(() => statSync(path.join(at, 'ran')))
    assert.deepEqual(await filesIn(path.join(at, 'src')), ['kosar.ts'])
    // Outside git, and before the first commit.
    const plainFolder = path.join(dir, 'más')
    mkdirSync(path.join(plainFolder, 'node_modules'), { recursive: true })
    for (const f of ['b.txt', 'a.txt', 'node_modules/x.js']) writeFileSync(path.join(plainFolder, f), '')
    assert.deepEqual([await changesIn(plainFolder), await filesIn(plainFolder)], [null, ['a.txt', 'b.txt']])
    git(plainFolder, 'init', '-q', '-b', 'main')
    assert.deepEqual((await changesIn(plainFolder))!.files.map((f) => f.file), ['a.txt', 'b.txt', 'node_modules/x.js'])
    assert.deepEqual(bare(pullRows({ repo: 'a/b', number: 7, title: 'Kosár', state: 'draft', additions: 1, deletions: 0, files: 1 }, 60, '~/bolt')), ['~/bolt · pull request #7 (vázlat): Kosár', 'https://github.com/a/b/pull/7'])
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('a change inside a private key in a tracked file shows counts but neither body', { skip }, async () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'bg-key-')))
  try {
    const at = project(dir)
    const write = (value: string) => writeFileSync(path.join(at, 'example.ts'), `-----BEGIN PRIVATE KEY-----\n${value}\n-----END PRIVATE KEY-----\n`)
    write('old body')
    git(at, 'add', 'example.ts')
    git(at, 'commit', '-qm', 'fixture')
    git(at, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
    write('new body')
    const rows = bare(changeRows((await changesIn(at))!, 60)).join('\n')
    assert.match(rows, /\+1 −1  example\.ts/)
    assert.doesNotMatch(rows, /old body|new body/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('no row of the past or of a panel is wider than the window', () => {
  const past = [{ id: 'a', at: '2026-12-27T12:00:00.000Z', state: 'finished' as const, shop: null, first: 'Javítsd ki a kosarat, és nézd meg telefonon is', count: 3 }, { id: 'b', at: 'x', state: 'stopped' as const, shop: null, first: '', count: 0 }]
  const agent = { id: 'tmux:default:%4', name: 'Kosár 日本 '.repeat(6), project: null, state: 'working' as const }
  const live = followRows(agent, ['Edited foo.ts (+1 -1)', '  12 - before', '  12 + after'], 50, 5)
  const code = markdown('```diff\n-before\n+after\n```', 50)
  for (const [del, add] of [[live[2]!, live[3]!], [code[1]!, code[2]!]]) {
    if (COLOURS === 'none') assert.doesNotMatch(del + add, /\x1b\[48;/)
    else {
      assert.match(del, /\x1b\[48;(?:5;52|2;71;37;39)m/)
      assert.match(add, /\x1b\[48;(?:5;22|2;30;58;44)m/)
    }
  }
  for (const n of [20, 33, 60, 100]) for (const row of [...pastRows(past, n), ...followRows(agent, ['x'.repeat(200), ''], n, 9)]) assert.ok(width(row) <= n, `${n}: ${plain(row)}`)
  assert.match(bare(pastRows(past, 80))[2]!, /Üres beszélgetés/)
  assert.deepEqual([followRows(agent, ['a', 'b', 'c'], 60, 3).length, followRows(agent, ['a'], 60, 1)], [3, []])
  assert.deepEqual([placeOf('tmux:default:%4'), placeOf('tmux:a;b:%4'), placeOf('fcc:w-1'), placeOf(null)], [{ server: 'default', pane: '%4' }, null, null, null])
})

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
    status: () => ({ state: 'none', shop: null, summary: null, agents: [], lastToOwner: null }), phone: () => '', setPhone: async () => '', terminal: () => '', setTerminal: async () => '', auto: () => '', setAuto: async () => '', logins: () => '', login: async () => ''
  }, () => undefined)
  let seen = ''
  const start = (): ReturnType<typeof spawn> => { const p = spawn(process.execPath, [path.join(__dirname, 'main.js')], { cwd: at, env, cols: 80, rows: 30 }); p.onData((d) => { seen += d }); return p }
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
    git(at, 'remote', 'add', 'origin', at)
    git(at, 'update-ref', 'refs/remotes/origin/claude/kosar', 'HEAD')
    git(at, 'branch', '--set-upstream-to=origin/claude/kosar')
    writeFileSync(path.join(bin, 'fcc-worker'), '#!/bin/sh\necho "src/kosar.ts(3,5): error TS2345: private-test-output"\nexit 1\n', { mode: 0o700 })
    const count = asked.length
    type('/fix --auto check\r')
    await until(() => asked.join('|').includes('TS2345'), 'automatic repair')
    assert.doesNotMatch(asked.join('|'), /private-test-output/)
    type('/fix --auto check\rpiszkozat')
    await shows('Nem küldtem el.')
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
    noteProgram(box, { exec: process.execPath, script: path.join(__dirname, 'main.js'), launcher: null })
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
