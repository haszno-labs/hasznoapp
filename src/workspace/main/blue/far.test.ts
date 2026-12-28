import assert from 'node:assert/strict'
import { homedir } from 'node:os'
import { test } from 'node:test'
import type { BlueWaiting } from '../../types'
import { words } from './chat'
import { CHOICE_MAX, choiceId, createClock, createRest, createStanding, farOf, LOOKS_MS, projectOf, questionId, STANDS_MS, taskId, short, WATCHED_MS } from './far'
import { withoutPlaces } from './outward'
import type { MachineAgent } from './machine'

const agent = (n: number, more: Partial<MachineAgent> = {}): MachineAgent => ({ id: `tmux:default:%${n}`, kind: 'claude', title: `✳ Ablak ${n}`, where: `a:0.${n} titkos-mappa`, folder: '/home/x/titkos-mappa', state: 'idle', pid: n, ...more })
const asks = (n: number, more: Partial<BlueWaiting> = {}): BlueWaiting => ({ id: `tmux:default:%${n}`, title: `Ablak ${n}`, where: `a:0.${n} titkos-mappa`, kind: 'question', text: 'Kék legyen?', ...more })

test('a panel goes out as a name and a state; folder, place and panel id stay', () => {
  const agents = [agent(1, { state: 'working' }), agent(2), agent(3, { state: 'permission' }), agent(4, { kind: 'worker', state: 'running', title: 'fordítás' }), agent(5, { kind: 'worker', state: 'done' })]
  const far = farOf(agents, [asks(2)], [asks(2)], true)
  const claude = (n: number) => ({ id: taskId(agent(n)), kind: 'claude' })
  // Its conversation may be opened while it waits too; a worker has none.
  assert.deepEqual(far.panels, [{ name: 'Ablak 1', state: 'working', ...claude(1), stops: true, takes: true, chat: true }, { name: 'Ablak 2', state: 'waiting', ...claude(2), chat: true }, { name: 'Ablak 3', state: 'waiting', ...claude(3), chat: true }, { name: 'fordítás', state: 'working', id: taskId(agent(4, { kind: 'worker' })), kind: 'worker', stops: true }])
  assert.deepEqual(far.questions, [{ id: questionId(asks(2)), agent: far.panels[1]!.id, name: 'Ablak 2', kind: 'question', text: 'Kék legyen?' }])
  assert.doesNotMatch(JSON.stringify(far), /titkos|tmux|%\d/)
})

test('a question that counts down stays the same question', () => {
  const left = (s: string): string => `rm -rf build\nClaude Code will automatically block this request in ${s}, to avoid holding up an unattended session`
  const w = (s: string): BlueWaiting => asks(1, { kind: 'permission', text: left(s) })
  assert.equal(questionId(w('0:49')), questionId(w('0:09')))
  assert.equal(choiceId(agent(1), left('0:49')), choiceId(agent(1), left('0:09')))
  let now = 0
  const standing = createStanding(() => now)
  assert.equal(standing([w('1:30')]).length, 0)
  now = STANDS_MS
  assert.equal(standing([w('0:30')]).length, 1)
})

test('an open choice goes out whole with its options, or not as a choice at all', () => {
  const open = { text: 'Fusson?\n1. Igen\n2. Nem', options: [{ key: '1', label: 'Igen' }, { key: '2', label: 'Nem' }] }
  const asked = [asks(1, { kind: 'permission' })]
  const far = (text = open.text, words = true) => farOf([agent(1)], asked, asked, words, undefined, new Map([[asked[0]!.id, { ...open, text }]])).questions[0]!
  assert.deepEqual(far(), { id: choiceId(agent(1), open.text), agent: taskId(agent(1)), name: 'Ablak 1', kind: 'permission', text: open.text, options: open.options })
  assert.notEqual(far().id, far(`${open.text}!`).id)
  assert.notEqual(choiceId(agent(1), open.text), choiceId(agent(1, { pid: 7 }), open.text))
  for (const no of [far('x'.repeat(CHOICE_MAX + 1)), far('Fusson?\nrm -rf \u200dbuild'), far(open.text, false)]) assert.deepEqual([no.id, no.options], [questionId(asked[0]!), undefined])
})

test('without the second switch neither names nor words go out', () => {
  const far = farOf([agent(1, { state: 'working' })], [asks(1)], [asks(1)], false)
  assert.deepEqual([far.panels[0].name, far.questions[0].name, far.questions[0].text], ['Claude Code', 'Claude Code', null])
})

test('what a panel works on goes out only with the second switch: the project by its name, the last line without keys', () => {
  const about = () => ({ project: 'Haszno', doing: 'Futtatom:\nTOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789' })
  const [panel] = farOf([agent(1, { state: 'working' })], [], [], true, about).panels
  assert.equal(panel!.project, 'Haszno')
  assert.match(panel!.doing!, /^Futtatom/)
  assert.doesNotMatch(panel!.doing!, /ghp_|\n/)
  assert.deepEqual(farOf([agent(1, { state: 'working' })], [], [], false, about).panels, [{ name: 'Claude Code', state: 'working', id: taskId(agent(1)), kind: 'claude', stops: true }])
})

test('no path goes out in the last line of a panel', () => {
  const line = (doing: string) => farOf([agent(1)], [], [], true, () => ({ doing })).panels[0]!.doing
  assert.equal(line('Read(/home/x/ugyfelek/lista.csv) és ~/p/b.ts'), 'Read(…/lista.csv) és …/b.ts')
  assert.equal(line('https://haszno.com/app/blue 3/4 kész'), 'https://haszno.com/app/blue 3/4 kész')
})

test('the project of a folder is the nearest known one, else the name of the folder; never the home folder', () => {
  const known = [{ name: 'Minden', path: '/home/x/p' }, { name: 'Haszno', path: '/home/x/p/haszno' }]
  assert.deepEqual(['/home/x/p/haszno/.worktrees/a', '/home/x/p/hasznoapp', '/home/x/egyeb', '/home/x', '/home/x/', '/', undefined].map((f) => projectOf(f, known, '/home/x')), ['Haszno', 'Minden', 'egyeb', undefined, undefined, undefined, undefined])
})

test('with too many panels those at rest give way', () => {
  const far = farOf([...Array.from({ length: 40 }, (_, i) => agent(i)), agent(99, { state: 'working' })], [], [], true)
  assert.equal(far.panels.length, 38)
  assert.equal(far.panels[0].name, 'Ablak 99')
})

test('a question calls the owner after it has stood a minute; other words are another question', () => {
  let now = 0
  const standing = createStanding(() => now)
  assert.deepEqual(standing([asks(1)]), [])
  now = STANDS_MS
  assert.deepEqual(standing([asks(1), asks(2)]), [asks(1)])
  now += 1
  assert.deepEqual(standing([asks(1, { text: 'Zöld legyen?' })]), [])
  assert.match(questionId(asks(1)), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.notEqual(questionId(asks(1)), questionId(asks(2)))
})

test('while the owner has the phone page open a question goes out after two looks, and is not news again when they close it', () => {
  let now = 0, watched = true
  const standing = createStanding(() => now, () => watched)
  assert.deepEqual(standing([asks(1)]), [])
  now = WATCHED_MS
  assert.deepEqual(standing([asks(1), asks(2)]), [asks(1)])
  watched = false
  now += WATCHED_MS
  assert.deepEqual(standing([asks(1), asks(2)]), [asks(1)])
})

test('the time runs from when an agent was seen to begin; what ran before the first look, or while nobody looked, has none', () => {
  let now = Date.parse('2026-12-25T10:00:00.000Z')
  const clock = createClock(() => now)
  const look = (...busy: string[]) => { const since = clock(['a', 'b'].map((id) => ({ id, busy: busy.includes(id) }))); return [since('a'), since('b')] }
  assert.deepEqual(look('a'), [undefined, undefined])
  now += 20_000
  assert.deepEqual(look('a', 'b'), [undefined, '2026-12-25T10:00:20.000Z'])
  now += 20_000
  assert.deepEqual(look('b'), [undefined, '2026-12-25T10:00:20.000Z'])
  now += 20_000
  assert.deepEqual(look('a'), ['2026-12-25T10:01:00.000Z', undefined])
  now += LOOKS_MS + 1
  assert.deepEqual(look('a', 'b'), [undefined, undefined])
})

test('the time of a rest runs from the end of the work; one that has not worked yet, or rested at the first look, has none', () => {
  let now = Date.parse('2026-12-25T10:00:00.000Z')
  const clock = createRest(() => now)
  const look = (a: boolean, b?: boolean) => { const since = clock([{ id: 'a', busy: a }, ...(b === undefined ? [] : [{ id: 'b', busy: b }])]); return [since('a'), since('b')] }
  assert.deepEqual(look(false), [undefined, undefined])
  now += 20_000
  assert.deepEqual(look(true, false), [undefined, undefined])
  now += 20_000
  assert.deepEqual(look(false, true), ['2026-12-25T10:00:40.000Z', undefined])
  now += 20_000
  assert.deepEqual(look(false, false), ['2026-12-25T10:00:40.000Z', '2026-12-25T10:01:00.000Z'])
  // Nobody looked for hours: when the one at work ended is not known. The time that was known stays, and the next rest has one again.
  now += 20_000
  assert.deepEqual(look(false, true), ['2026-12-25T10:00:40.000Z', undefined])
  now += 5 * 3_600_000
  assert.deepEqual(look(false, false), ['2026-12-25T10:00:40.000Z', undefined])
  now += 20_000
  assert.deepEqual(look(false, false), ['2026-12-25T10:00:40.000Z', undefined])
  now += 20_000
  assert.deepEqual(look(false, true), ['2026-12-25T10:00:40.000Z', undefined])
  now += LOOKS_MS
  assert.deepEqual(look(false, false), ['2026-12-25T10:00:40.000Z', new Date(now).toISOString()])
})

test('another agent in the same panel has another id, so an old stop button does not reach it', () => {
  assert.notEqual(taskId(agent(1, { pid: 10 })), taskId(agent(1, { pid: 11 })))
})

test('a path with a random folder in it, which looks like a key, is hidden to its end: of macOS, Linux and Windows', () => {
  const random = 'x7k2m9q4r8t1v5w3z6b0n2c4d8f1g5h7', mixed = 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5bC7d'
  const paths = [
    // The temporary folder of a Mac, as it is and behind its link.
    `/var/folders/df/${random}/T/hsl-tTik1k/bolt/titkos/terv.txt`, '/private/var/folders/3M/b5f8aBcD0c97cz9g1r0kdQhm0000gn/T/hsl-tTik1k/bolt/titkos/terv.txt',
    `/home/kovacs/ugyfel-kft/${mixed}/bolt/titkos/terv.txt`, `/home/kovacs/ugyfel-kft/${random}/titkos/terv.txt`, `~/ugyfel-kft/${mixed}/titkos/terv.txt`,
    // The long piece begins or ends inside a folder's name.
    `/srv/ugyfel-Kft/aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5/titkos/terv.txt`, `/srv/ugyfel.Kft/${mixed}-titkos/terv.txt`, `/srv/${random}/${mixed}/titkos/terv.txt`,
    `C:\\Users\\kovacs\\ugyfel-kft\\${random}\\titkos\\terv.txt`, `C:\\\\Users\\\\kovacs\\\\ugyfel-kft\\\\${random}\\\\titkos\\\\terv.txt`, `C:/Users/kovacs/ugyfel-kft/${mixed}/titkos/terv.txt`,
    // Without such a folder.
    'C:\\Users\\kovacs\\AppData\\Local\\Temp\\hsl-tTik1k\\titkos\\terv.txt', 'C:\\Users\\k\\titkos\\terv.txt', '/var/folders/df/T/hsl-tTik1k/titkos/terv.txt'
  ]
  const names = /kovacs|ugyfel|titkos|hsl-|tTik1k|folders|AppData|bolt/i
  for (const p of paths) for (const line of [p, `Nézd: ${p} és utána`, `cwd:${p}:12`, `Read(${p})`, `["${p}"]`, `sor\n${p}\nsor`, `\`${p}\``]) {
    assert.doesNotMatch(words(line, 4000), names, line)
    if (line.includes('utána')) assert.match(words(line, 4000), /^Nézd: .* és utána$/, line)
  }
  // In quotes the name of a folder may have spaces.
  for (const p of [`/Volumes/Ugyfel Kft/${mixed}/titkos ugy/terv.txt`, `/${mixed} Kft/titkos ugy/terv.txt`, 'C:\\Users\\Kovacs Anna\\titkos ugy\\terv.txt']) assert.doesNotMatch(words(`cat "${p}" x`, 4000), /ugyfel|titkos|kovacs|Kft/i, p)
  // What stands around a key stays: an address, a value, a command that goes on.
  for (const [line, told] of [
    [`postgres://bolt:${mixed}@db.pelda.hu/adat/x`, /@db\.pelda\.hu\/adat\/x$/], [`a TOKEN=${mixed}, src/a/b.ts`, /src\/a\/b\.ts$/], [`curl -H "x: ${mixed}" \\\n  https://pelda.hu/a/b`, /" \\\n {2}https:\/\/pelda\.hu\/a\/b$/]
  ] as const) assert.match(words(line, 4000), told)
  const began = performance.now()
  for (const x of ['"[elrejtve]', '[elrejtve]/', 'C:\\ab\\', "'[elrejtve]/a", '/a[elrejtve]']) words(x.repeat(3000), 40_000)
  assert.ok(performance.now() - began < 3000, `${performance.now() - began} ms`)
})

test('a path of Windows without quotes hides its folders too: with spaces in a name, and on another computer', () => {
  for (const p of ['C:\\Users\\Kovacs Anna\\Ugyfel Kft\\terv.txt', 'C:\\\\Users\\\\Kovacs Anna\\\\Ugyfel Kft\\\\terv.txt', '\\\\szerver\\ugyfel\\Kovacs Anna\\terv.txt', '\\\\\\\\szerver\\\\ugyfel\\\\terv.txt'])
    assert.equal(words(`type ${p} x`, 4000), 'type …/terv.txt x', p)
  assert.equal(words('dir \\\\szerver\\ugyfel', 4000), 'dir …/ugyfel')
  for (const [line, told] of [['C:\\Users\\Kiss Anna', '~'], ['C:\\Users\\Kiss Anna Mária: nincs meg', '~: nincs meg'], ['C:\\Users\\kiss is not there', '~ is not there']] as const) assert.equal(words(line, 4000), told)
  for (const plain of ['a\\nb and c', 'C: is full', 'see 12:30 and a / b', 'D:\\ and more']) assert.equal(words(plain, 4000), plain)
  const from = Date.now()
  for (const x of ['C:\\a b ', '\\\\ab\\', 'C:\\a a a a a a a ', '\\\\']) words(x.repeat(4000), 80_000)
  assert.ok(Date.now() - from < 3000)
})

test('no folder of the computer goes out in a last line, and a web address stays whole', () => {
  for (const [line, told] of [
    ['cwd:/home/x/ugyfelek/titkos-kft', '…/titkos-kft'], ['at file:///home/x/ugyfelek/a.js:3', 'at …/a.js:3'], ['Read(~/munka/titok/b.ts)', 'Read(…/b.ts)'],
    ['error in /home/x/a.ts:1:2', 'error in …/a.ts:1:2'], ['nézd: https://haszno.com/app/blue és api/src/blue', 'nézd: https://haszno.com/app/blue és …/blue'], ['http://localhost:5173/a/b', 'http://localhost:5173/a/b'],
  ] as const) assert.equal(withoutPlaces(line), told)
  // Text of a conversation or a step (chat.ts) keeps the words around a path.
  for (const [line, told] of [
    ['cwd:/home/x/ugyfelek/titkos-kft', 'cwd:…/titkos-kft'], ['at file:///home/x/ugyfelek/a.js:3', 'at …/a.js:3'], ['Read(~/munka/titok/b.ts)', 'Read(…/b.ts)'],
    ['error in /home/x/a.ts:1:2', 'error in …/a.ts:1:2'], ['nézd: https://haszno.com/app/blue és api/src/blue', 'nézd: https://haszno.com/app/blue és api/src/blue'], ['http://localhost:5173/a/b', 'http://localhost:5173/a/b'],
    // After a line break inside JSON or an option, with two strokes, in another program's address, and in quotes with spaces.
    ['{"file":"a\\n/home/x/ugyfel-kft/b.pdf"}', '{"file":"a\\n…/b.pdf"}'], ['gcc -I/home/x/ugyfel-kft/inc -L~/ugyfel-kft/lib', 'gcc -I…/inc -L…/lib'], ['//home/x/ugyfel-kft/a', '…/a'], ['vscode://file/home/x/ugyfel-kft/a.ts:3', '…/a.ts:3'],
    ['ls "/home/x/Ügyfelek Kft/2026 számla/a.pdf" b', 'ls "…/a.pdf" b'], ['ls /home/x/Ügyfelek\\ Kft/a.pdf', 'ls …/a.pdf'], ['cat $HOME/ugyfel-kft/a', 'cat …/a'],
    // The home folder's name is somebody's name.
    ['cd /home/x && ls /Users/x/', 'cd ~ && ls ~/'], ['A /home/x. Kész', 'A ~. Kész'],
    ['postgres://[elrejtve]@db/x/y wss://a.hu/b/c //cdn.a.hu/b/c.js // src/a/b', 'postgres://[elrejtve]@db/x/y wss://a.hu/b/c //cdn.a.hu/b/c.js // src/a/b'], ['--- a/src/x.ts </div></section>', '--- a/src/x.ts </div></section>']
  ] as const) assert.equal(short(line), told)
  // …and this computer's own goes out nowhere, unless it says nothing (/root).
  const home = homedir()
  if (/^\/[^/]+\/./.test(home)) assert.equal(short(`${home} http://localhost${home}/a ${home.replace(/[^A-Za-z0-9]/g, '-')}-bolt ${home}bolt/a`), '~ http://localhost~/a ~-bolt …/a')
})
