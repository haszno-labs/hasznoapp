import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import type { CodeScreen } from './shared/protocol'
import { git, project } from './project-fixture'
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
