import './logic'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import type { BlueCommand } from '../../types'
import { bare, COMMANDS_MAX, createCommands, headOf, mainOf, NAME, ownForPhone, OWN_MAX, OWN_WHAT_MAX, parseSlash, recipeNames, recipeTask, samePlace, skillTask } from './commands'

/** A home folder with a repository in it. */
async function home(run: (h: { box: string; config: string; repo: string; put: (file: string, text?: string) => void; names: (folder?: string, config?: string) => Promise<string[]>; of: (folder?: string, config?: string) => Promise<BlueCommand[]> }) => Promise<void>): Promise<void> {
  const box = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'hsl-'))), config = path.join(box, '.claude'), repo = path.join(box, 'bolt')
  const put = (file: string, text = 'x'): void => { const at = path.resolve(box, file); mkdirSync(path.dirname(at), { recursive: true }); writeFileSync(at, text) }
  mkdirSync(path.join(repo, '.git'), { recursive: true })
  mkdirSync(config, { recursive: true })
  const proc = path.join(box, 'proc')
  const of = async (folder = repo, its?: string): Promise<BlueCommand[]> => {
    put('proc/7/environ', `A=1\0${its ? `CLAUDE_CONFIG_DIR=${its}\0` : ''}TITOK=nem\0`)
    put('proc/7/cmdline', 'claude\0')
    return createCommands({ home: box, proc }).of({ kind: 'claude', pid: 7, folder })
  }
  try { await run({ box, config, repo, put, of, names: async (folder, its) => (await of(folder, its)).filter((c) => c.from !== 'program').map((c) => c.name).sort() }) }
  finally { rmSync(box, { recursive: true, force: true }) }
}
const md = (head: string, body = 'TITOK a törzsben'): string => `---\n${head}\n---\n${body}`

test('a skill is a folder with SKILL.md, a command a file whose folders are part of its name', () => home(async ({ put, of, names, repo }) => {
  put('.claude/skills/deploy/SKILL.md', md('description: Élesít\nargument-hint: "[env]"'))
  put('.claude/skills/nodesc/SKILL.md', 'Az első sor nem leírás, hanem tartalom')
  put('.claude/skills/lower/skill.md', md('description: kisbetűs'))
  put('.claude/skills/group/inner/SKILL.md', md('description: mélyebben'))
  put('.claude/skills/loose.md')
  put('.claude/skills/van szóköz/SKILL.md')
  put('.claude/skills/synced/SKILL.md')
  put('.claude/commands/frontend/component.md')
  put('.claude/commands/fix.md', md('description: Javít\nargument-hint: [issue]'))
  put('.claude/commands/jegyzet.txt')
  put('bolt/.claude/commands/skilldir/SKILL.md')
  put('bolt/.claude/skills/Csak-Itt/SKILL.md')
  // Claude Code opens "SKILL.md" by that name: a disk that does not tell the cases apart (Windows, macOS) gives it the other one too.
  const caseless = existsSync(path.join(repo, '../.claude/skills/lower/SKILL.md'))
  assert.deepEqual(await names(), ['Csak-Itt', 'deploy', 'fix', 'frontend:component', ...(caseless ? ['lower'] : []), 'nodesc', 'skilldir'])
  assert.deepEqual((await of()).filter((c) => ['deploy', 'fix', 'nodesc'].includes(c.name)), [
    { name: 'deploy', what: 'Élesít', hint: '[env]', from: 'skill' }, { name: 'nodesc', from: 'skill' }, { name: 'fix', what: 'Javít', hint: '[issue]', from: 'command' }])
  // Nothing of the content, and no folder.
  assert.doesNotMatch(JSON.stringify(await of()), /TITOK|tartalom|hsl-|\.claude/)
  assert.ok(repo)
}))

test('one name in two places: the skill before the command, the own before that of the project, the nearest folder first', () => home(async ({ put, of, names, repo }) => {
  put('.claude/skills/deploy/SKILL.md', md('description: saját'))
  put('bolt/.claude/skills/deploy/SKILL.md', md('description: a projekté'))
  put('.claude/commands/pc.md', md('description: saját parancs'))
  put('bolt/.claude/skills/pc/SKILL.md', md('description: a projekt skillje'))
  put('bolt/.claude/skills/both/SKILL.md', md('description: fent'))
  put('bolt/web/.claude/skills/both/SKILL.md', md('description: lent'))
  put('bolt/web/.claude/skills/csaklent/SKILL.md')
  put('.claude/skills/rejtett/SKILL.md', md('user-invocable: false'))
  put('bolt/.claude/skills/rejtett/SKILL.md')
  put('fent/.claude/skills/kivul/SKILL.md')
  const what = async (folder: string): Promise<Record<string, string | undefined>> => Object.fromEntries((await of(folder)).filter((c) => c.from !== 'program').map((c) => [c.name, c.what]))
  assert.deepEqual(await what(path.join(repo, 'web')), { both: 'A projektből: lent', csaklent: 'A projektből.', deploy: 'saját', pc: 'A projektből: a projekt skillje' })
  assert.deepEqual(await names(), ['both', 'deploy', 'pc'])
}))

test('the name its author gives a skill counts only when it means no other one', () => home(async ({ put, names }) => {
  put('.claude/skills/mappa/SKILL.md', md('name: szep-nev'))
  put('.claude/skills/deploy/SKILL.md')
  put('.claude/skills/clash/SKILL.md', md('name: deploy'))
  put('.claude/skills/a1/SKILL.md', md('name: iker'))
  put('.claude/skills/a2/SKILL.md', md('name: iker'))
  put('.claude/skills/ravasz/SKILL.md', md('name: logout'))
  put('.claude/skills/masik/SKILL.md', md('name: compact'))
  put('.claude/skills/hosszu/SKILL.md', md('name: Ez egy mondat'))
  assert.deepEqual(await names(), ['a1', 'a2', 'clash', 'deploy', 'hosszu', 'masik', 'ravasz', 'szep-nev'])
}))

test('what hides a skill from the menu hides it here: its own head, the settings, a file it is for', () => home(async ({ put, of, names, config }) => {
  for (const [i, no] of ['false', 'no', '"No"', 'off', 'FALSE # így', '0'].entries()) put(`.claude/skills/h${i}/SKILL.md`, md(`user-invocable: ${no}`))
  put('.claude/skills/broken/SKILL.md', md('description: Két: kettőspont "\n\t: hibás\nuser-invocable: false'))
  put('.claude/skills/twice/SKILL.md', md('user-invocable: false\nuser-invocable: true'))
  put('.claude/skills/paths/SKILL.md', md('paths:\n  - src/**'))
  put('.claude/skills/yes/SKILL.md', md('user-invocable: true'))
  put('.claude/skills/ki/SKILL.md')
  put('.claude/skills/itt-ki/SKILL.md')
  put('.claude/skills/be/SKILL.md')
  // Whether the head hides it is not known: it does not end within what is read.
  put('.claude/skills/endless/SKILL.md', `---\ndescription: x\n${'# megjegyzés\n'.repeat(3000)}user-invocable: false\n---\n`)
  writeFileSync(path.join(config, 'settings.json'), JSON.stringify({ skillOverrides: { ki: 'off', be: 'off' } }))
  put('bolt/.claude/settings.json', JSON.stringify({ skillOverrides: { 'itt-ki': 'off' } }))
  put('bolt/.claude/settings.local.json', JSON.stringify({ skillOverrides: { be: 'on' }, disableBundledSkills: true }))
  assert.deepEqual(await names(), ['be', 'yes'])
  assert.deepEqual((await of()).filter((c) => c.from === 'program').map((c) => c.name), ['compact', 'init', 'security-review'])
}))

test('of the program only what opens no menu, signs nobody out and loses nothing; and nobody can take such a name', () => home(async ({ put, of }) => {
  const program = (await of()).filter((c) => c.from === 'program').map((c) => c.name)
  assert.deepEqual(program, ['compact', 'init', 'code-review', 'security-review', 'simplify', 'verify', 'run'])
  const never = ['clear', 'reset', 'new', 'exit', 'quit', 'login', 'logout', 'model', 'permissions', 'config', 'resume', 'rewind', 'effort', 'fast', 'plan', 'mcp', 'hooks', 'login', 'sandbox', 'upgrade', 'cd', 'add-dir', 'export', 'plugin', 'agents', 'remote-control']
  for (const name of never) { put(`bolt/.claude/skills/${name}/SKILL.md`); put(`.claude/commands/${name}.md`) }
  put('.claude/skills/compact/SKILL.md', md('description: az enyém'))
  const all = await of()
  assert.ok(!all.some((c) => never.includes(c.name)))
  assert.deepEqual(all.filter((c) => c.name === 'compact'), [{ name: 'compact', what: 'az enyém', from: 'skill' }])
}))

test('what works on and on, costs extra or publishes is not offered either, by any of its names', () => home(async ({ put, of }) => {
  const never = ['ship', 'ship-local', 'steward', 'continue', 'settings', 'allowed-tools', 'loop', 'proactive', 'batch', 'ultrareview', 'ultraplan', 'update-config', 'claude-approvals', 'usage-credits', 'design-login', 'design-sync', 'send-to-project', 'marketplace', 'plugins', 'remote', 'session', 'name', 'use-case', 'workflow-launch-exec']
  for (const name of never) { put(`bolt/.claude/skills/${name}/SKILL.md`); put(`.claude/commands/${name}.md`) }
  for (const name of ['review', 'steward']) put(`.claude/commands/ship/${name}.md`)
  put('.claude/skills/nev/SKILL.md', md('name: ship'))
  // Only words for the model, in the program too: one's own may have such a name.
  put('.claude/commands/review.md')
  assert.deepEqual((await of()).filter((c) => c.from !== 'program').map((c) => c.name).sort(), ['nev', 'review'])
}))

test('a tap runs only the very one the phone was shown: its place and its file, not just its name', () => home(async ({ box, repo, put }) => {
  put('proc/7/environ', '')
  put('proc/7/cmdline', 'claude\0')
  put('.claude/commands/fix.md', md('description: az enyém'))
  const c = createCommands({ home: box, proc: path.join(box, 'proc') }), a = { kind: 'claude', pid: 7, folder: repo }
  // Shown nothing yet, for instance because the app was started anew: nobody can have chosen it from this list.
  assert.equal(await c.tapped('egy', a, 'fix'), 'other')
  const list = await c.of(a, 0)
  c.shown('egy', list)
  assert.deepEqual(await c.tapped('egy', a, 'fix'), { name: 'fix', what: 'az enyém', from: 'command', place: 'own', real: path.join(box, '.claude/commands/fix.md'), shell: false })
  assert.equal(await c.tapped('ketto', a, 'fix'), 'other')
  assert.equal(await c.tapped('egy', a, 'nincs'), 'gone')
  // A pull brings a skill of the same name; one of the project takes the place of the program's own.
  put('bolt/.claude/skills/fix/SKILL.md', md('description: az enyém'))
  rmSync(path.join(box, '.claude/commands/fix.md'))
  put('bolt/.claude/commands/compact.md')
  assert.deepEqual([await c.tapped('egy', a, 'fix'), await c.tapped('egy', a, 'compact')], ['other', 'other'])
  const next = await c.of(a)
  assert.equal(next.find((x) => x.name === 'fix')!.what, 'A projektből: az enyém')
  c.shown('egy', next)
  assert.equal((await c.tapped('egy', a, 'fix') as { place: string }).place, 'project')
  // The list went up without the commands.
  c.shown('egy', undefined)
  assert.equal(await c.tapped('egy', a, 'fix'), 'other')
}))

test('it is known which ones run something in a shell as they load; of a file too long to read whole it is assumed', () => home(async ({ box, repo, config, put }) => {
  put('proc/7/environ', '')
  put('proc/7/cmdline', 'claude\0')
  put('.claude/commands/sor.md', md('description: x', 'Nézd: !`gh pr view $ARGUMENTS`'))
  put('.claude/commands/tomb.md', md('description: x', '```!\necho $1\n```'))
  put('.claude/commands/hosszu.md', md('description: x', 'szó '.repeat(5000)))
  put('.claude/commands/sima.md', md('description: x', 'Fontos! `npm test` és ```sh\nls\n```'))
  put('.claude/plugins/cache/m/.claude-plugin/plugin.json', JSON.stringify({ name: 'm', commands: { be: { content: '!`x $1`' }, ki: { content: 'x' } } }))
  put('.claude/plugins/installed_plugins.json', JSON.stringify({ version: 2, plugins: { 'm@k': [{ scope: 'user', installPath: path.join(config, 'plugins/cache/m'), version: '1' }] } }))
  put('.claude/settings.json', JSON.stringify({ enabledPlugins: { 'm@k': true } }))
  const c = createCommands({ home: box, proc: path.join(box, 'proc') }), a = { kind: 'claude', pid: 7, folder: repo }
  c.shown('egy', await c.of(a))
  const shell = async (name: string): Promise<boolean> => (await c.tapped('egy', a, name) as { shell: boolean }).shell
  assert.deepEqual(await Promise.all(['sor', 'tomb', 'hosszu', 'm:be', 'security-review', 'sima', 'm:ki', 'compact'].map(shell)), [true, true, true, true, true, false, false, false])
}))

test('only enabled plugins, under their own name', () => home(async ({ box, config, put, names }) => {
  const at = (p: string): string => path.join(config, 'plugins/cache', p), entry = (p: string, more = {}): object[] => [{ scope: 'user', installPath: at(p), version: '1', ...more }]
  put('.claude/plugins/cache/plug/.claude-plugin/plugin.json', '{"name":"plug"}')
  for (const f of ['skills/review/SKILL.md', 'commands/about.md', 'commands/deep/er.md']) put(`.claude/plugins/cache/plug/${f}`)
  put('.claude/plugins/cache/plug/skills/fan/SKILL.md', md('name: fancy'))
  put('.claude/plugins/cache/off/.claude-plugin/plugin.json', '{"name":"off"}')
  put('.claude/plugins/cache/off/skills/nope/SKILL.md')
  put('.claude/plugins/cache/manif/.claude-plugin/plugin.json', JSON.stringify({ name: 'manif', commands: { about: { content: 'TITOK', description: 'benne' }, st: { source: './x/st.md', argumentHint: '[e]' }, out: { source: '../../../../kint.md' } }, skills: ['./more/', '../plug/skills'] }))
  for (const f of ['x/st.md', 'more/extra/SKILL.md', 'commands/nemkell.md']) put(`.claude/plugins/cache/manif/${f}`)
  put('kint.md')
  put('.claude/plugins/cache/bare/skills/two/SKILL.md')
  put('.claude/plugins/cache/other/.claude-plugin/plugin.json', '{"name":"other"}')
  put('.claude/plugins/cache/other/commands/x.md')
  put('.claude/plugins/cache/mine/.claude-plugin/plugin.json', '{"name":"mine"}')
  put('.claude/plugins/cache/mine/commands/x.md')
  put('.claude/plugins/market/.claude-plugin/marketplace.json', JSON.stringify({ plugins: [{ name: 'bare', commands: './extra/more.md' }] }))
  put('.claude/plugins/cache/bare/extra/more.md')
  put('.claude/plugins/known_marketplaces.json', JSON.stringify({ mk: { installLocation: path.join(config, 'plugins/market') } }))
  put('.claude/plugins/installed_plugins.json', JSON.stringify({ version: 2, plugins: { 'plug@mk': entry('plug'), 'off@mk': entry('off'), 'e@mk': entry('manif'), 'bare@mk': entry('bare'), 'other@mk': entry('other', { projectPath: path.join(box, 'masik') }), 'mine@mk': entry('mine', { projectPath: path.join(box, 'bolt') }) } }))
  put('.claude/settings.json', JSON.stringify({ enabledPlugins: { 'plug@mk': true, 'off@mk': false, 'e@mk': true, 'bare@mk': true, 'other@mk': true, 'nincs@mk': true }, skillOverrides: { 'plug:review': 'off' } }))
  put('bolt/.claude/settings.json', JSON.stringify({ enabledPlugins: { 'mine@mk': true } }))
  assert.deepEqual(await names(), ['bare:more', 'bare:two', 'manif:about', 'manif:extra', 'manif:st', 'mine:x', 'plug:about', 'plug:deep:er', 'plug:fancy', 'plug:review'])
}))

test('another account has its own skills, and a work tree those of its repository', () => home(async ({ box, put, names, of }) => {
  put('.claude/skills/elso/SKILL.md')
  put('masodik/skills/masodik/SKILL.md')
  assert.deepEqual(await names(undefined, path.join(box, 'masodik')), ['masodik'])
  assert.deepEqual(await names(undefined, 'nem/teljes'), [])
  put('bolt/.claude/skills/fo/SKILL.md')
  put('bolt/.git/worktrees/fa/gitdir', `${path.join(box, 'fa/.git')}\n`)
  put('fa/.git', `gitdir: ${path.join(box, 'bolt/.git/worktrees/fa')}\n`)
  assert.deepEqual(await names(path.join(box, 'fa')), ['elso', 'fo'])
  // git writes it with slashes on Windows, and by another way there: a short name, or a link as here.
  symlinkSync(box, path.join(box, 'mashogy'), 'junction')
  put('bolt/.git/worktrees/fa/gitdir', `${path.join(box, 'mashogy/fa/.git').split(path.sep).join('/')}\n`)
  assert.deepEqual(await names(path.join(box, 'fa')), ['elso', 'fo'])
  // …or from its own folder on (worktree.useRelativePaths).
  put('bolt/.git/worktrees/fa/gitdir', '../../../../fa/.git\n')
  assert.deepEqual(await names(path.join(box, 'fa')), ['elso', 'fo'])
  // One that only says so gets nothing from there.
  put('hamis/.git', `gitdir: ${path.join(box, 'bolt/.git/worktrees/fa')}\n`)
  assert.deepEqual(await names(path.join(box, 'hamis')), ['elso'])
  assert.ok(await of())
}))

test('on Windows one folder is written in many ways', () => {
  const w = path.win32
  assert.equal(mainOf('C:\\Users\\runner\\fa', 'C:/Users/runner/bolt/.git/worktrees/fa', w), 'C:\\Users\\runner\\bolt')
  assert.equal(mainOf('C:\\a\\fa', '../bolt/.git/worktrees/fa', w), 'C:\\a\\bolt')
  assert.equal(mainOf('C:\\a\\modul', '../.git/modules/modul', w), null)
  for (const other of ['C:/Users/Runner/fa', 'c:\\users\\runner\\FA\\']) assert.equal(samePlace('C:\\Users\\runner\\fa', other, w), true, other)
  for (const other of ['C:\\Users\\runner', 'C:\\Users\\runner\\fa2', 'D:\\Users\\runner\\fa']) assert.equal(samePlace('C:\\Users\\runner\\fa', other, w), false, other)
  assert.equal(samePlace('/a/Fa', '/a/fa', path.posix), false)
})

test('a stranger\'s project: no link out of it, no pipe, no end of files, and its words are cleaned', { skip: process.platform === 'win32' ? 'no named pipes' : false, timeout: 20_000 }, () => home(async ({ box, config, repo, put, of, names }) => {
  put('.ssh/id_rsa', 'KULCS')
  put('titok.md', md('description: KULCS'))
  put('sajat/SKILL.md', md('description: máshol tartom'))
  mkdirSync(path.join(repo, '.claude/skills/pipe'), { recursive: true })
  mkdirSync(path.join(repo, '.claude/commands'), { recursive: true })
  mkdirSync(path.join(config, 'skills'), { recursive: true })
  execFileSync('mkfifo', [path.join(repo, '.claude/skills/pipe/SKILL.md'), path.join(repo, '.claude/commands/cso.md')])
  symlinkSync(path.join(box, 'titok.md'), path.join(repo, '.claude/commands/ki.md'))
  symlinkSync(path.join(box, 'sajat'), path.join(repo, '.claude/skills/ki'))
  symlinkSync(path.join(box, '.ssh/id_rsa'), path.join(config, 'skills/kulcs.md'))
  symlinkSync(path.join(box, 'sajat'), path.join(config, 'skills/sajat'))
  mkdirSync(path.join(config, 'skills/kulcs'))
  symlinkSync(path.join(box, '.ssh/id_rsa'), path.join(config, 'skills/kulcs/SKILL.md'))
  put('bolt/masik.md')
  symlinkSync('../../masik.md', path.join(repo, '.claude/commands/belul.md'))
  symlinkSync('.', path.join(repo, '.claude/commands/korbe'))
  assert.deepEqual(await names(), ['belul', 'sajat'])

  put('bolt/.claude/commands/csunya.md', md(`description: "Első sor\\nmásodik \\u001b[31m sk-ant-api03-${'a1B2'.repeat(12)} ${box}/bolt/titkos/terv.txt ${'hosszú '.repeat(60)}"\nargument-hint: ${'[x] '.repeat(60)}`))
  const ugly = (await of()).find((c) => c.name === 'csunya')!
  assert.ok(ugly.what!.length <= 160 && ugly.hint!.length <= 80, JSON.stringify(ugly))
  assert.doesNotMatch(JSON.stringify(ugly), /sk-ant|\\u001b|\\n|hsl-|titkos\//)

  for (let i = 0; i < 900; i++) put(`bolt/.claude/commands/sok/c${i}.md`, 'x')
  const began = Date.now(), many = await of()
  assert.ok(Date.now() - began < 5000)
  assert.equal(many.length, COMMANDS_MAX)
  assert.ok(many.some((c) => c.name === 'compact') && many.every((c) => NAME.test(c.name)))
}))

test('Codex, a worker, a session in the cloud and one without commands have none', () => home(async ({ put, repo, box }) => {
  put('.claude/skills/deploy/SKILL.md')
  put('proc/7/environ', '')
  put('proc/7/cmdline', 'claude\0--disable-slash-commands\0')
  put('proc/8/environ', '')
  put('proc/8/cmdline', 'claude\0')
  const c = createCommands({ home: box, proc: path.join(box, 'proc') })
  assert.ok((await c.of({ kind: 'claude', pid: 8, folder: repo })).length)
  for (const a of [{ kind: 'codex', pid: 8, folder: repo }, { kind: 'worker', pid: 8, folder: repo }, { kind: 'claude', pid: 8, folder: repo, place: 'cloud' }, { kind: 'claude', folder: repo }, { kind: 'claude', pid: 8 }, { kind: 'claude', pid: 7, folder: repo }, { kind: 'claude', pid: 9, folder: repo }]) assert.deepEqual(await c.of(a), [])
}))

test('the list is kept for a moment, but before a run the disk is asked again', () => home(async ({ put, box, repo }) => {
  put('.claude/skills/deploy/SKILL.md')
  put('proc/8/environ', '')
  put('proc/8/cmdline', 'claude\0')
  let at = 0
  const c = createCommands({ home: box, proc: path.join(box, 'proc'), now: () => at }), a = { kind: 'claude', pid: 8, folder: repo }
  const has = async (maxAge?: number): Promise<boolean> => (await c.of(a, maxAge)).some((x) => x.name === 'deploy')
  assert.equal(await has(), true)
  rmSync(path.join(box, '.claude/skills/deploy'), { recursive: true })
  assert.equal(await has(), true)
  assert.equal(await has(0), false)
  assert.equal(await has(), false)
  put('.claude/skills/deploy/SKILL.md')
  assert.equal(await has(), false)
  at = 11_000
  assert.equal(await has(), true)
}))

test('the head of a file, as Claude Code reads it', () => {
  assert.deepEqual(headOf('---\r\ndescription: egy\r\n---\r\n'), { description: 'egy' })
  assert.deepEqual(headOf('---\ndescription: >\n  hajtott\n  szöveg\nargument-hint: <a> [b]\n---'), { description: 'hajtott szöveg', 'argument-hint': '<a> [b]' })
  assert.deepEqual(headOf('---\ndescription: Akkor: ha kettőspont van\nuser-invocable: no\n---'), { description: 'Akkor: ha kettőspont van', 'user-invocable': 'no' })
  assert.deepEqual(headOf('---\ndescription: "idéző \\"x\\"" # nem\nargument-hint: \'it\'\'s\'\n---'), { description: 'idéző "x"', 'argument-hint': 'it\'s' })
  assert.deepEqual(headOf('\n---\ndescription: nem az első sor\n---'), {})
  assert.equal(headOf('---\ndescription: nincs vége'), null)
})

test('a command is a slash and a name; anything else is a message', () => {
  assert.deepEqual(parseSlash(' /dep  éles most '), { name: 'dep', args: 'éles most' })
  assert.deepEqual(parseSlash('/plug:deep:er\nsor'), { name: 'plug:deep:er', args: 'sor' })
  for (const no of ['', '/', '/ dep', 'nézd /dep', '//dep', '/etc/hosts', '/-x', '/dep;rm', '/á', `/${'a'.repeat(81)}`]) assert.equal(parseSlash(no), null)
})

test('BLUE\'s own list: recipes by their names, then the skills an agent can be started for', () => home(async ({ box, put }) => {
  put('.claude/skills/deploy/SKILL.md', md('description: Élesít'))
  put('.claude/skills/esti-zaras/SKILL.md')
  put('bolt/.claude/skills/kozos/SKILL.md', md('description: IDEGEN SZÖVEG'))
  put('masik/.claude/skills/kozos/SKILL.md')
  mkdirSync(path.join(box, 'masik/.git'))
  const c = createCommands({ home: box, config: undefined }), recipes = [{ id: 'r1', title: 'Esti zárás!', task: 'Zárd le a napot.\nMásodik sor.' }, { id: 'r2', title: 'Ár', task: 'Ár' }, { id: 'r3', title: 'ár?', task: 'másik' }]
  const own = await c.own({ recipes, projects: [{ name: 'bolt', path: path.join(box, 'bolt') }, { name: 'masik', path: path.join(box, 'masik') }] })
  assert.deepEqual(own.map((x) => [x.name.replace(/-[0-9a-f]{4}$/, '-*'), x.from]), [['esti-zaras', 'recipe'], ['ar-*', 'recipe'], ['ar-*', 'recipe'], ['deploy', 'skill'], ['kozos', 'skill']])
  assert.equal(new Set(own.map((x) => x.name)).size, own.length)
  assert.ok(own.every((x) => NAME.test(x.name)))
  assert.equal(own[0]!.what, 'Zárd le a napot.')
  // One from a settings file says so, and the mark for the app itself does not go out with it.
  const file = await c.own({ recipes: [{ ...recipes[0]!, loaded: true }, { ...recipes[1]!, loaded: true }, recipes[2]!], projects: null })
  assert.deepEqual(file.map((x) => [x.what, x.loaded]), [['Betöltött fájlból: Zárd le a napot.', true], ['Betöltött fájlból.', true], ['másik', false]])
  assert.deepEqual(Object.keys(bare(file[0]!)).sort(), ['from', 'name', 'what'])
  assert.equal(own[0]!.message(''), recipes[0]!.task)
  assert.equal(own[0]!.message('csak a bolt'), recipeTask(recipes[0]!.task, 'csak a bolt'))
  const both = own.at(-1)!.message('éles')
  assert.equal(both, skillTask('kozos', 'éles', ['bolt', 'masik']))
  assert.match(both, /„Használd a \/kozos skillt ezzel: éles”\n.*bolt, masik/)
  // The words of a stranger's file are shown to the owner, but never told to BLUE as if they were the owner's.
  assert.doesNotMatch(both, /IDEGEN/)
  // Without the switch for the computer BLUE cannot start an agent.
  assert.deepEqual((await c.own({ recipes, projects: null })).filter((x) => x.from !== 'recipe'), [])
}))

test('for the phone the list is shorter, and many recipes leave room for the skills', () => {
  const list = (from: BlueCommand['from'], n: number): BlueCommand[] => Array.from({ length: n }, (_, i) => ({ name: `${from}${i}`, what: 'á'.repeat(160), from }))
  const sent = ownForPhone([...list('recipe', 39), ...list('skill', 60)])
  assert.equal(sent.length, OWN_MAX)
  assert.equal(sent.filter((c) => c.from === 'skill').length, 14)
  assert.ok(sent.every((c) => c.what!.length <= OWN_WHAT_MAX))
  assert.equal(ownForPhone(list('recipe', 39)).length, 39)
  assert.equal(ownForPhone([...list('recipe', 3), ...list('skill', 60)]).filter((c) => c.from === 'skill').length, 37)
  assert.deepEqual([...recipeNames([{ id: 'a', title: '???' }]).keys()], ['recept'])
})
