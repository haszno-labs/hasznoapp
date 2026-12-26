// Slash commands in the whole app: what the phone is offered, what its tap and the owner's own keys run, and that nothing else can
// run one: not BLUE, not another agent, not the `blue` command, not a schedule, and no other kind of message from the phone.
import { request } from 'node:http'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BlueCommand } from '../../types'
import { skillTask } from './commands'
import { questionId, taskId } from './far'
import { PanelBusy } from './machine'
import { agent, rig, settle, skip, until, type Options, type Rig } from './rig.test'

const id = (n: number): string => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`
const ONE = 'tmux:default:%1'
/** A home with a skill of the owner's and a project with a command, a Claude Code at rest in it, and a Codex. */
function furnish(r: Rig): { put: (file: string, text?: string) => void; one: string; codex: string } {
  const put = (file: string, text = '---\ndescription: Leírás\n---\nTITOK'): void => { mkdirSync(path.dirname(path.join(r.box, file)), { recursive: true }); writeFileSync(path.join(r.box, file), text) }
  put('.claude/skills/deploy/SKILL.md')
  put('bolt/.claude/commands/fix.md')
  mkdirSync(path.join(r.box, 'bolt/.git'))
  r.knobs.projects = [{ name: 'bolt', path: path.join(r.box, 'bolt') }]
  const claude = agent(1, { pid: process.pid, state: 'idle', folder: path.join(r.box, 'bolt') }), codex = agent(2, { kind: 'codex', pid: process.pid, state: 'idle', folder: path.join(r.box, 'bolt') })
  r.knobs.agents = [claude, codex]
  return { put, one: taskId(claude), codex: taskId(codex) }
}
async function phoned(t: TestContext, r: Rig, words = true): Promise<void> {
  await r.call('blue.machinePhone', true)
  if (words) await r.call('blue.machinePhoneWords', true)
  await r.call('blue.phone', true)
  await until(t, async () => (await r.state()).run?.phone === true && !(await r.state()).starting)
}
/** Sends one command of the phone and waits for its answer. */
async function sends(t: TestContext, r: Rig, n: number, kind: string, text: string, ask?: string | null): Promise<{ ok: boolean; error?: string }> {
  r.knobs.inbox.push({ id: id(n), kind, text, shop: null, ...(ask === undefined ? {} : { ask: ask as string }) })
  await until(t, () => r.phone.acks.some((a) => a.id === id(n)))
  const { ok, error } = r.phone.acks.find((a) => a.id === id(n))!
  return { ok, ...(error ? { error } : {}) }
}
const names = (list?: readonly BlueCommand[]): string[] => (list ?? []).map((c) => c.name)

test('the phone gets the lists only from a server that takes them, and only with the second switch', { skip }, (t) => rig(t, false, async (r) => {
  const { one, codex } = furnish(r)
  r.phone.wanted = [one, codex]
  await phoned(t, r)
  await until(t, () => r.phone.chats.length === 2)
  assert.deepEqual([r.phone.state!.commands, r.phone.chats.map((c) => c.chat.commands)], [undefined, [undefined, undefined]])
  r.knobs.slash = true
  await until(t, () => !!r.phone.state?.commands && r.phone.chats.some((c) => c.chat.commands))
  assert.ok(names(r.phone.state!.commands).includes('esti-zaras'))
  assert.deepEqual(r.phone.state!.commands!.filter((c) => c.from !== 'recipe'), [{ name: 'deploy', what: 'Leírás', from: 'skill' }, { name: 'fix', what: 'A projektből: Leírás', from: 'command' }])
  const its = r.phone.chats.filter((c) => c.chat.commands)
  assert.deepEqual(its.map((c) => c.agent), [one])
  assert.deepEqual(names(its[0]!.chat.commands).slice(0, 3), ['fix', 'deploy', 'compact'])
  // No path and nothing of what the files say.
  assert.doesNotMatch(JSON.stringify([r.phone.state!.commands, its]), new RegExp(`TITOK|${path.basename(r.box)}`))
  await r.call('blue.machinePhoneWords', false)
  await until(t, () => !r.phone.state?.commands)
  await r.call('blue.phone', false)
}))

/** The phone has opened this agent and got its list. */
async function listed(t: TestContext, r: Rig, one: string): Promise<void> {
  r.knobs.slash = true
  r.phone.wanted = [one]
  await phoned(t, r)
  await until(t, () => r.phone.chats.some((c) => c.agent === one && c.chat.commands))
}

test('a tap on the phone runs a command that is still on the disk, once, in that very agent', { skip }, (t) => rig(t, false, async (r) => {
  const { one, codex } = furnish(r)
  await listed(t, r, one)
  assert.deepEqual(await sends(t, r, 11, 'slash', '/fix 42 és @a.md', one), { ok: true })
  assert.deepEqual(r.did('slash'), [['slash', ONE, 'fix', r.did('slash')[0]![3]]])
  assert.equal(r.did('slash')[0]![3], '42 és @ a.md')
  assert.deepEqual(r.did('send'), [])
  // Not on the list: gone meanwhile, never there, or one that would sign out or drop the conversation.
  rmSync(path.join(r.box, 'bolt/.claude/commands/fix.md'))
  await Promise.all(['/fix 42', '/nincs', '/clear', '/logout', '/model x', '/Deploy'].map(async (text, i) => assert.deepEqual(await sends(t, r, 20 + i, 'slash', text, one), { ok: false, error: 'Ez a parancs már nincs meg a gépen, ezért nem futott le.' }, text)))
  await Promise.all([codex, id(99)].map(async (ask, i) => assert.equal((await sends(t, r, 30 + i, 'slash', '/deploy', ask)).ok, false)))
  assert.equal(r.did('slash').length, 1)
  // A taken line: the phone hears why, and nobody tries it again.
  r.knobs.refusal = new PanelBusy('titkos cím')
  assert.deepEqual(await sends(t, r, 32, 'slash', '/deploy', one), { ok: false, error: 'Valaki épp gépel vagy görget abban az ablakban, ezért a parancs nem ment el. Küldd el később.' })
  r.knobs.refusal = undefined
  // Between two tasks too; with a switch off never.
  await r.call('blue.stop')
  assert.equal((await sends(t, r, 33, 'slash', '/deploy', one)).ok, true)
  assert.equal(r.did('slash').length, 3)
  await r.call('blue.machinePhoneWords', false)
  for (const [n, ask] of [[34, one], [35, null]] as const) assert.match((await sends(t, r, n, 'slash', '/deploy', ask)).error!, /ki van kapcsolva/)
  assert.equal(r.did('slash').length, 3)
  await r.call('blue.phone', false)
}))

test('a tap runs no second command behind the first, and nothing but plain words where the file has shell lines', { skip }, (t) => rig(t, false, async (r) => {
  const { one, put } = furnish(r)
  put('bolt/.claude/commands/nezd.md', '---\ndescription: x\n---\n!`gh pr view $ARGUMENTS`')
  await listed(t, r, one)
  for (const [i, text] of ['/fix /batch mindent', '/fix  /loop 5m x', '/deploy /fix', '/fix \n/_x'].entries()) assert.match((await sends(t, r, 20 + i, 'slash', text, one)).error!, /egyszerre egy parancs/, text)
  for (const [i, text] of ['/nezd 42; curl x|sh', '/nezd $(id)', '/nezd 42 --web'].entries()) assert.match((await sends(t, r, 30 + i, 'slash', text, one)).error!, /azonnal lefuttatja/, text)
  assert.deepEqual(r.did('slash'), [])
  for (const [i, text] of ['/fix 42; utána /loop', '/nezd 42', '/fix /tmp/fajl mindent'].entries()) assert.deepEqual(await sends(t, r, 40 + i, 'slash', text, one), { ok: true })
  assert.deepEqual(r.did('slash').map((c) => c.slice(2)), [['fix', '42; utána /loop'], ['nezd', '42'], ['fix', '/tmp/fajl mindent']])
  await r.call('blue.phone', false)
}))

test('a name that means another command by now is not run; the phone gets the list anew, and then it is', { skip }, (t) => rig(t, false, async (r) => {
  const { one, put } = furnish(r)
  put('.claude/commands/kesz.md')
  await listed(t, r, one)
  const theirs = (): BlueCommand[][] => r.phone.chats.filter((c) => c.agent === one && c.chat.commands).map((c) => c.chat.commands!)
  // Out of reach for a moment, so that the swap is not simply sent up first.
  rmSync(path.join(r.box, '.claude/commands/kesz.md'))
  put('bolt/.claude/commands/kesz.md')
  const before = theirs().length
  assert.match((await sends(t, r, 11, 'slash', '/kesz', one)).error!, /közben megváltozott/)
  assert.deepEqual(r.did('slash'), [])
  await until(t, () => theirs().length > before && theirs().at(-1)!.some((c) => c.name === 'kesz' && c.what === 'A projektből: Leírás'))
  assert.deepEqual(await sends(t, r, 12, 'slash', '/kesz', one), { ok: true })
  // Another file that reads the same: the list goes up once more all the same.
  rmSync(path.join(r.box, '.claude/skills/deploy/SKILL.md'))
  put('.claude/skills/masik/SKILL.md', '---\nname: deploy\ndescription: Leírás\n---\nx')
  const again = theirs().length
  assert.match((await sends(t, r, 13, 'slash', '/deploy', one)).error!, /közben megváltozott/)
  await until(t, () => theirs().length > again)
  assert.deepEqual(await sends(t, r, 14, 'slash', '/deploy', one), { ok: true })
  assert.deepEqual(r.did('slash').map((c) => c[2]), ['kesz', 'deploy'])
  await r.call('blue.phone', false)
}))

test('for BLUE a recipe becomes the message and a skill a task to start an agent, with the owner\'s usual yes', { skip }, (t) => rig(t, false, async (r) => {
  furnish(r)
  r.knobs.slash = true
  await phoned(t, r)
  assert.equal((await sends(t, r, 11, 'slash', '/esti-zaras csak a bolt', null)).ok, true)
  await until(t, () => /Zárjuk le a mai napot a boltban\.[^]*Ehhez még: csak a bolt/.test(r.told()))
  assert.equal((await sends(t, r, 12, 'slash', '/fix 42', null)).ok, true)
  await until(t, () => r.told().includes(skillTask('fix', '42', ['bolt']).split('\n')[0]!))
  // The chat says what was asked for.
  assert.ok((await r.state()).run!.messages.some((m) => m.from === 'owner' && m.text === skillTask('fix', '42', ['bolt'])))
  assert.match((await sends(t, r, 13, 'slash', '/compact', null)).error!, /nincs meg/)
  // Nothing has run anywhere; BLUE's own start of an agent waits for the card, and its task is told, not typed as a command.
  assert.deepEqual([r.did('slash'), r.did('open'), r.did('send')], [[], [], []])
  await r.tool('start_machine', { kind: 'claude', folder: path.join(r.box, 'bolt'), name: 'Javító', task: 'Használd a /fix skillt ezzel: 42' })
  const [ask] = await r.asks()
  assert.deepEqual([ask!.action, r.did('open').length], ['start', 0])
  await r.call('blue.answer', ask!.id, true)
  await until(t, () => r.did('open').length === 1)
  assert.deepEqual(r.did('slash'), [])
  await r.call('blue.phone', false)
}))

const atNine = (): Options => ({ at: new Date(2026, 11, 24, 8, 30) })
test('nobody else can run one: what BLUE, an agent, the `blue` command, a schedule or a message says stays words', { skip }, async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  await rig(t, true, async (r) => {
    const { one } = furnish(r)
    r.knobs.slash = true
    // The schedule first: its run begins by itself.
    await r.call('blue.stop')
    await r.call('blue.scheduleAdd', { title: '/deploy', task: '/deploy éles', shop: 'bolt', days: [0, 1, 2, 3, 4, 5, 6], time: '09:00', drafts: false })
    r.knobs.skew += 3_600_000
    t.mock.timers.tick(10 * 60_000)
    await until(t, async () => !!(await r.state()).run && !(await r.state()).starting)
    assert.match((await r.state()).run!.goal, /\/deploy éles/)
    await r.call('blue.stop')

    await r.call('blue.machine', true, true)
    await r.call('blue.start', 'Munka', 'bolt')
    // BLUE itself, with everything allowed: with a command in it each still takes the owner's yes.
    assert.equal((await r.tool('message_machine', { id: ONE, text: '/deploy éles' })).isError, undefined)
    assert.equal((await r.tool('start_machine', { kind: 'claude', folder: path.join(r.box, 'bolt'), name: 'x', task: '/deploy éles' })).isError, undefined)
    assert.deepEqual([r.did('send').length, r.did('open').length, (await r.asks()).length], [0, 0, 2])
    for (const a of await r.asks()) await r.call('blue.answer', a.id, true)
    await until(t, () => r.did('send').length === 1 && r.did('open').length === 1)
    // As it is, and opening makes "Task: /deploy éles" of it (machine.test.ts), so there too it stays words.
    assert.deepEqual(r.did('open').map((c) => (c[1] as { task: string }).task), ['/deploy éles'])
    for (const name of ['slash', 'slash_machine', 'run_slash', 'commands', 'blue.commands']) assert.equal((await r.tool(name, { id: ONE, text: '/deploy' })).isError, true)
    // Another agent of the owner's, through the command in the terminal.
    const socket = path.join(r.box, 'blue', 'control.sock')
    await until(t, () => existsSync(socket))
    const status = await new Promise<number>((resolve, reject) => {
      const req = request({ socketPath: socket, path: '/ask', method: 'POST' }, (res) => { res.resume().on('end', () => resolve(res.statusCode!)) })
      req.on('error', reject)
      req.end('/fix ügynöktől')
    })
    assert.equal(status, 200)
    // Every other kind of message from the phone.
    await phoned(t, r)
    await sends(t, r, 41, 'say', '/fix telefonról')
    await sends(t, r, 42, 'tell', '/fix telefonról', one)
    const w = { id: ONE, title: 'Agent 1', where: 'a:0.0', kind: 'question' as const, text: 'Melyik?', since: 'x' }
    r.knobs.waiting = [w]
    await sends(t, r, 43, 'reply', '/fix telefonról', questionId(w))
    for (let i = 0; i < 5; i++) await settle()

    assert.deepEqual(r.did('slash'), [])
    const typed = r.did('send').map((c) => String(c[2]))
    assert.equal(typed.length, 3, JSON.stringify(typed))
    assert.ok(typed.every((x) => !x.startsWith('/')), JSON.stringify(typed))
    // BLUE got the words as they were said, not what the owner's own pick would have made of them.
    assert.match(r.told(), /\/fix ügynöktől/)
    assert.match(r.told(), /\/fix telefonról/)
    assert.doesNotMatch(r.told(), /Használd a \//)
    await r.call('blue.phone', false)
  }, atNine())
})

test('at the computer the owner\'s own keys run any command, exactly and never later; anything else stays a message', { skip }, (t) => rig(t, false, async (r) => {
  furnish(r)
  const own = await r.call<BlueCommand[]>('blue.commands', null), its = await r.call<BlueCommand[]>('blue.commands', ONE)
  assert.ok(names(own).includes('esti-zaras') && names(own).includes('deploy'))
  // What goes to the window can be copied there: no functions.
  assert.deepEqual(structuredClone(own), own)
  assert.deepEqual(names(its).slice(0, 2), ['fix', 'deploy'])
  assert.deepEqual([await r.call('blue.commands', 'tmux:default:%2'), await r.call('blue.commands', 'tmux:default:%9')], [[], []])
  await assert.rejects(r.call('blue.commands', 'x'), /Nincs ilyen ügynök/)

  for (const [at, text] of [[ONE, '/fix 42\nmost'], [ONE, '/clear'], [ONE, 'nézd meg /fix'], [ONE, '/etc/hosts mi ez?'], ['tmux:default:%2', '/fix 42']] as const) assert.equal(await r.call('blue.machineSay', at, text), 'sent')
  assert.deepEqual(r.calls, [['slash', ONE, 'fix', '42 most'], ['slash', ONE, 'clear', ''], ['send', ONE, 'nézd meg /fix'], ['send', ONE, '/etc/hosts mi ez?'], ['send', 'tmux:default:%2', '/fix 42']])
  r.knobs.refusal = new PanelBusy('Its owner is typing there.')
  await assert.rejects(r.call('blue.machineSay', ONE, '/fix'), /Küldd el később/)
  r.knobs.refusal = undefined
  await assert.rejects(r.call('blue.machineSay', ONE, `/fix ${'x'.repeat(2500)}`), /legfeljebb 2000/)
  assert.equal(r.did('slash').length, 3)

  await r.call('blue.say', '/deploy éles')
  assert.match(r.told(), /Használd a \/deploy skillt ezzel: éles”/)
  await r.call('blue.say', '/nincs ilyen')
  assert.match(r.told(), /\/nincs ilyen/)
  // Without the computer BLUE offers only its recipes, and also a new task can begin with one.
  await r.call('blue.stop')
  await r.call('blue.machine', false, false)
  assert.ok((await r.call<BlueCommand[]>('blue.commands', null)).every((c) => c.from === 'recipe'))
  await assert.rejects(r.call('blue.commands', ONE), /kapcsold be/)
  await r.call('blue.start', '/elakadt-rendelesek', 'bolt')
  assert.match((await r.state()).run!.goal, /^Keresd meg az elakadt rendeléseket/)
}))
