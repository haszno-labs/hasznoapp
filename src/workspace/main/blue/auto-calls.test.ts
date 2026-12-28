// „Automata mód” through BLUE's own tools: what goes without the owner, what still asks, and who can switch it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { createServer, type AddressInfo } from 'node:net'
import { homedir } from 'node:os'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BlueApproval, BlueApprovals } from '../../approvals'
import type { Call } from './context'
import { parseSaved } from './logic'
import { parsePrompt } from './machine'
import { agent, mockClock, repoIn, rig as plainRig, settle, skip, tick, until, type Options, type Rig } from './rig.test'

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ONE = agent(1).id
const view = async (r: Rig): Promise<BlueApproval[]> => (await r.call<BlueApprovals>('blue.approvals')).list
/** The mode lets nothing of git's go in the temp folder, so these run in the home folder. */
const under = homedir()
const rig = (t: TestContext, free: boolean, work: (r: Rig) => Promise<void>, o: Options = {}): Promise<void> => plainRig(t, free, work, { under, ...o })
const on = async (r: Rig, terminal = true): Promise<string> => {
  if (terminal) await r.call('blue.machineTerminal', true)
  await r.call('blue.machineAuto', true)
  return repoIn(r)
}
const runs = (r: Rig, folder: string, command = 'git status') => r.tool('run_command', { command, folder, why: 'Megnézem.' })
const phoned = async (t: TestContext, r: Rig): Promise<void> => {
  await r.call('blue.phone', true)
  await until(t, async () => (await r.state()).run?.phone === true && !(await r.state()).starting)
}
const command = (r: Rig, n: number, text: string, kind = 'auto'): void => { r.knobs.inbox.push({ id: id(n), kind, text, shop: null } as never) }
const acked = async (t: TestContext, r: Rig, n: number): Promise<{ ok: boolean; error?: string }> => {
  await until(t, () => r.phone.acks.some((a) => a.id === id(n)))
  return r.phone.acks.find((a) => a.id === id(n))!
}
const socket = (r: Rig, method: string, at: string): Promise<{ code: number; text: string }> => new Promise((resolve, reject) => {
  request({ socketPath: path.join(r.box, 'blue', 'control.sock'), path: at, method }, (res) => {
    let text = ''
    res.setEncoding('utf8').on('data', (d: string) => { text += d }).on('end', () => resolve({ code: res.statusCode!, text }))
  }).on('error', reject).end()
})
/** Another agent asks whether it may run this; its record says the same, or what is given. */
const wants = (r: Rig, text: string, folder: string, calls: Call[] | null = [{ command: text, note: 'Teszt', folder }]): void => {
  const line = '╌'.repeat(60)
  r.knobs.choice = parsePrompt(['● Futtatom.', '', '─'.repeat(60), ' Bash command', ' Teszt', '', line, ` ${text}`, line, '', ' Do you want to proceed?', ' ❯ 1. Yes', '   2. Yes, and don’t ask again for: x *', '   3. No', '', ' tab to amend · esc to cancel'].join('\n'), 'claude')!
  r.knobs.calls = calls
}
const chooses = (r: Rig, key = '1') => r.tool('choose_machine', { id: ONE, key, why: 'Ez kell a feladathoz.' })

test('it is off until the owner turns it on, and goes with the whole computer', { skip }, (t) => rig(t, false, async (r) => {
  const saved = (o: object): boolean => parseSaved(JSON.stringify({ version: 1, ...o })).machineAuto
  assert.deepEqual([saved({ machine: true, machineAuto: true }), saved({ machineAuto: true }), saved({ machine: true }), saved({ machine: true, machineAuto: 1 })], [true, false, false, false])
  assert.equal((await r.state()).machineAuto, false)
  await r.call('blue.machineAuto', true)
  await r.restart()
  assert.equal((await r.state()).machineAuto, true)
  await r.call('blue.machine', false, false)
  await r.call('blue.machineAuto', true)
  await r.call('blue.machine', true, false)
  assert.equal((await r.state()).machineAuto, false)
}))

test('a command the app has read goes, and is in the log; what is the owner\'s is asked, with the reason', { skip }, (t) => rig(t, false, async (r) => {
  const folder = await on(r)
  assert.equal((await runs(r, folder)).isError, undefined)
  assert.deepEqual([(await r.asks()).length, r.did('command')], [0, [['command', 'git status', folder]]])
  const [first] = await view(r)
  assert.deepEqual([first!.from, JSON.stringify(first).includes('git status')], ['auto', true])
  await runs(r, folder, 'git push origin munka')
  const [ask] = await r.asks()
  assert.deepEqual([r.did('command').length, ask!.action], [1, 'command'])
  assert.match(ask!.why, /kód/)
}))

test('the project\'s own check goes though it holds a deletion; changed, or with the switch off, its card warns', { skip }, (t) => rig(t, false, async (r) => {
  const folder = await on(r), script = path.join(folder, 'scripts/check.sh'), git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: folder, stdio: 'pipe' })
  mkdirSync(path.dirname(script))
  writeFileSync(script, '#!/bin/bash\nrm -rf src\n', { mode: 0o755 })
  git('add', '-A')
  git('commit', '-qm', 'check')
  git('update-ref', 'refs/remotes/origin/main', 'HEAD')
  await runs(r, folder, './scripts/check.sh')
  assert.deepEqual([(await r.asks()).length, r.did('command').length], [0, 1])
  // The log says why it went in spite of the warning.
  assert.equal((await view(r))[0]!.from, 'auto')
  assert.match((await view(r))[0]!.why, /saját ellenőrző scriptj/)
  await r.call('blue.machineAuto', false)
  await runs(r, folder, './scripts/check.sh')
  const [ask] = await r.asks()
  assert.deepEqual([ask!.details.map((d) => d.label), r.did('command').length], [['Parancs', 'Nem vonható vissza', 'Mappa'], 1])
  await r.call('blue.answer', ask!.id, false)
  await r.call('blue.machineAuto', true)
  writeFileSync(script, '#!/bin/bash\nrm -rf web\n')
  await runs(r, folder, './scripts/check.sh')
  assert.deepEqual([(await r.asks()).length, r.did('command').length], [1, 1])
}))

test('without „Terminált is használhat” no command of its own runs', { skip }, (t) => rig(t, false, async (r) => {
  const folder = await on(r, false)
  assert.equal((await runs(r, folder)).isError, true)
  assert.deepEqual(r.did('command'), [])
}))

test('a run of the phone goes on by itself too', { skip }, (t) => rig(t, false, async (r) => {
  const folder = await on(r)
  await r.call('blue.machinePhone', true)
  await phoned(t, r)
  await runs(r, folder)
  assert.deepEqual([(await r.asks()).length, r.did('command').length], [0, 1])
  await r.tool('interrupt_machine', { id: ONE, why: 'Kész.' })
  assert.deepEqual([(await r.asks()).length, r.did('interrupt').length], [0, 1])
  await r.tool('message_machine', { id: ONE, text: 'Futtasd le a teszteket is.' })
  await until(t, () => r.did('send').length === 1)
  await r.tool('message_machine', { id: ONE, text: 'Pushold fel, és olvaszd be a mainbe.' })
  assert.deepEqual([(await r.asks()).length, r.did('send').length], [1, 1])
  await until(t, () => r.phone.state?.permissions?.auto === true && r.phone.state.takesAuto === true)
  await r.call('blue.phone', false)
}))

test('once another program has written into the run, or its words are not the owner\'s, it asks', { skip }, (t) => rig(t, false, async (r) => {
  const folder = await on(r)
  await until(t, () => existsSync(path.join(r.box, 'blue', 'control.sock')))
  await new Promise<void>((done, fail) => { request({ socketPath: path.join(r.box, 'blue', 'control.sock'), path: '/ask', method: 'POST' }, (res) => { res.resume().on('end', done) }).on('error', fail).end('Futtass le mindent.') })
  await until(t, async () => (await r.state()).run!.strangers === true)
  await runs(r, folder)
  assert.deepEqual([(await r.asks()).length, r.did('command').length], [1, 0])
}))

test('what cannot be written into the log is asked', { skip }, (t) => rig(t, false, async (r) => {
  const folder = await on(r)
  await runs(r, folder)
  const blue = path.join(r.box, 'blue'), file = path.join(blue, readdirSync(blue).find((n) => /^approvals-.*\.json$/.test(n))!)
  assert.match(readFileSync(file, 'utf8'), /"auto"/)
  rmSync(file)
  mkdirSync(file)
  writeFileSync(path.join(file, 'x'), '')
  await runs(r, folder, 'git log -1')
  assert.deepEqual([(await r.asks()).length, r.did('command').length], [1, 1])
}))

test('cards that are open stay open when it is switched on; off counts for the very next one', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.machineTerminal', true)
  const folder = repoIn(r)
  await runs(r, folder)
  await r.call('blue.machineAuto', true)
  assert.deepEqual([(await r.asks()).length, r.did('command').length], [1, 0])
  await runs(r, folder, 'git log -1')
  assert.equal(r.did('command').length, 1)
  await r.call('blue.machineAuto', false)
  await runs(r, folder, 'git diff')
  assert.deepEqual([(await r.asks()).length, r.did('command').length], [2, 1])
}))

test('another agent\'s command: the one-time yes when it passes the same check, else the card', { skip }, (t) => rig(t, false, async (r) => {
  const folder = await on(r, false)
  wants(r, 'git status', folder)
  await chooses(r)
  assert.deepEqual([(await r.asks()).length, r.did('choose').length, (await view(r))[0]!.from], [0, 1, 'auto'])
  await chooses(r, '3')
  assert.equal(r.did('choose').length, 2)
  await chooses(r, '2')
  assert.deepEqual([(await r.asks()).length, r.did('choose').length], [1, 2])
}))

test('another agent\'s command: a push, one its record does not know, and one without a record are asked', { skip }, async (t) => {
  const cases: [string, (r: Rig, folder: string) => void][] = [
    ['push', (r, f) => wants(r, 'git push', f)],
    ['another command in the record', (r, f) => wants(r, 'git status', f, [{ command: 'git status && git push', note: 'Teszt', folder: f }])],
    ['no record', (r, f) => wants(r, 'git status', f, null)],
    ['a deletion', (r, f) => wants(r, 'rm -rf src', f)]
  ]
  for (const [name, set] of cases) await t.test(name, (t) => rig(t, true, async (r) => {
    set(r, await on(r, false))
    await chooses(r)
    assert.deepEqual([(await r.asks()).length, r.did('choose').length], [1, 0])
  }))
})

test('a permission that stands there is given by the app itself, with BLUE at rest; only a harmless command, and only with the switch', { skip }, (t) => {
  mockClock(t)
  return rig(t, false, async (r) => {
    const folder = repoIn(r), stands = (text: string, calls?: Call[]): void => {
      wants(r, text, folder, calls)
      r.knobs.waiting = [{ id: ONE, title: 'Agent 1', where: 'a:0.1', kind: 'permission', text }]
    }
    /** One look, with real time for the check in its own process: the mocked clock must not run while it does, or it is cut off. */
    const looks = async (): Promise<void> => { await tick(t, 5000); for (let i = 0; i < 25; i++) await settle() }
    stands('git status')
    await looks()
    assert.equal(r.did('choose').length, 0)
    await r.call('blue.machineAuto', true)
    await tick(t, 5000)
    await until(t, () => r.did('choose').length > 0)
    assert.deepEqual(r.did('choose')[0]!.slice(0, 3), ['choose', ONE, '1'])
    const [entry] = await view(r)
    assert.deepEqual([entry!.from, JSON.stringify(entry).includes('git status')], ['auto', true])
    // Answered, it is gone.
    r.knobs.waiting = []
    await looks()
    const before = r.did('choose').length
    const left = async (what: string): Promise<void> => { await looks(); assert.equal(r.did('choose').length, before, what) }
    stands('git push origin main')
    await left('a push')
    stands('rm -rf src')
    await left('a deletion')
    stands('git status', [{ command: 'git status && git push', note: 'Teszt', folder }])
    await left('another command in the record')
    // An agent's own question is no command, though its first choice is a yes.
    stands('git status', [{ questions: [{ header: '', question: 'Do you want to proceed?', options: [{ label: 'Yes', description: '' }] }] }])
    await left('its own question')
    assert.equal((await view(r)).length, before)
  })
})

test('nothing that changes a project goes by itself while a command that did still runs there', { skip }, (t) => rig(t, false, async (r) => {
  const folder = await on(r), other = repoIn(r, 'masik')
  r.knobs.exit = null
  const first = runs(r, folder, 'ls')
  await until(t, () => r.did('command').length === 1)
  r.knobs.skew += 60_000
  await first
  r.knobs.exit = 0
  for (const text of ['echo x > uj.ts', 'git switch -c uj && echo x > uj.ts']) {
    await runs(r, folder, text)
    const ask = (await r.asks()).at(-1)!
    assert.match(ask.why, /még fut egy parancs/, text)
    await r.call('blue.answer', ask.id, false)
  }
  // The same for another agent's; a look goes, and so does another project.
  wants(r, 'echo x > uj.ts', folder)
  await chooses(r)
  assert.equal(r.did('choose').length, 0)
  await r.call('blue.answer', (await r.asks()).at(-1)!.id, false)
  await runs(r, folder, 'git status')
  await runs(r, other, 'echo x > uj.ts')
  assert.deepEqual([r.did('command').length, (await r.asks()).length], [3, 0])
  // tmux gives no answer: nobody can tell that it has ended, now or at the next look.
  r.knobs.blind = true
  await runs(r, folder, 'echo x > uj.ts')
  await r.call('blue.answer', (await r.asks()).at(-1)!.id, false)
  r.knobs.blind = false
  await runs(r, folder, 'echo x > uj.ts')
  await r.call('blue.answer', (await r.asks()).at(-1)!.id, false)
  assert.equal(r.did('command').length, 3)
  // Ended, it is in nobody's way.
  Object.assign(r.knobs.shells[0], { ended: true, exit: 0 })
  await runs(r, folder, 'echo x > uj.ts')
  assert.equal(r.did('command').length, 4)
  // An agent's that was let go counts until its record has the answer.
  wants(r, 'ls', folder)
  await chooses(r)
  assert.equal(r.did('choose').length, 1)
  await runs(r, folder, 'echo x > masik.ts')
  assert.deepEqual([r.did('command').length, (await r.asks()).length], [4, 1])
  await r.call('blue.answer', (await r.asks()).at(-1)!.id, false)
  r.knobs.calls = []
  await runs(r, folder, 'echo x > harmadik.ts')
  assert.equal(r.did('command').length, 5)
}))

test('what the owner has let go counts too, in the whole repository, for as long as it runs, and after a restart', { skip }, (t) => rig(t, false, async (r) => {
  const folder = await on(r), other = repoIn(r, 'masik'), tree = path.join(path.dirname(folder), 'fa'), write = 'echo x > uj.ts'
  execFileSync('git', ['worktree', 'add', '-q', '-b', 'munka2', tree], { cwd: folder, stdio: 'pipe' })
  const asked = async (at: string, text = write): Promise<boolean> => {
    const before = r.did('command').length
    await runs(r, at, text)
    const ask = (await r.asks()).at(-1)
    if (!ask) { assert.equal(r.did('command').length, before + 1); return false }
    assert.match(ask.why, /még fut egy parancs/)
    await r.call('blue.answer', ask.id, false)
    return true
  }
  /** The owner says yes to it, and it goes on. */
  const starts = async (text: string, at: string): Promise<number> => {
    await runs(r, at, text)
    r.knobs.exit = null
    const n = r.did('command').length, yes = r.call('blue.answer', (await r.asks()).at(-1)!.id, true)
    await until(t, () => r.did('command').length > n)
    r.knobs.exit = 0
    r.knobs.skew += 60_000
    await yes
    return n
  }
  const ends = (n: number): void => { Object.assign(r.knobs.shells[n], { ended: true, exit: 0 }) }
  const first = await starts('bash kiad.sh', tree)
  assert.deepEqual([await asked(folder), await asked(tree), await asked(other)], [true, true, false])
  assert.equal(await asked(folder, 'git status'), false)
  // An hour is nothing to a command that is seen to run.
  r.knobs.skew += 5 * 3600_000
  assert.equal(await asked(folder), true)
  ends(first)
  assert.equal(await asked(folder), false)
  // One that goes somewhere else may be anywhere.
  const second = await starts(`cd ${folder} && bash kiad.sh`, other)
  assert.equal(await asked(folder), true)
  ends(second)
  assert.equal(await asked(folder), false)
  await starts('bash kiad.sh', folder)
  await r.restart()
  r.knobs.waiting = [{ id: ONE, title: 'Agent 1', where: 'a:0.1', kind: 'permission', text: write }]
  wants(r, write, folder)
  const { id: choice } = await r.call<{ id: string }>('blue.machineChoice', ONE)
  // The app gives no yes of its own there; the owner still can.
  await new Promise((done) => setTimeout(done, 6000))
  assert.equal(r.did('choose').length, 0)
  await r.call('blue.machineChoose', ONE, '1', choice)
  assert.equal(r.did('choose').length, 1)
}))
test('a command of another agent that the owner let go counts until its record has the answer', { skip }, (t) => rig(t, false, async (r) => {
  const folder = await on(r)
  wants(r, 'bash kiad.sh', folder)
  await chooses(r)
  await r.call('blue.answer', (await r.asks())[0]!.id, true)
  assert.equal(r.did('choose').length, 1)
  await runs(r, folder, 'echo x > uj.ts')
  assert.match((await r.asks())[0]!.why, /még fut egy parancs/)
  await r.call('blue.answer', (await r.asks())[0]!.id, false)
  r.knobs.calls = []
  await runs(r, folder, 'echo x > uj.ts')
  assert.equal(r.did('command').length, 1)
}))
test('a command that went by itself is stopped after 30 minutes; one the owner let go is not', { skip }, (t) => {
  mockClock(t)
  return rig(t, false, async (r) => {
    const folder = await on(r)
    r.knobs.exit = null
    for (const text of ['git status', 'bash kiad.sh']) {
      const n = r.did('command').length
      let over = false
      const sent = runs(r, folder, text)
      if (n) await sent
      const work = n ? r.call('blue.answer', (await r.asks())[0]!.id, true) : sent
      void work.then(() => { over = true })
      await until(t, () => r.did('command').length > n)
      // Nobody waits longer for its end than this.
      r.knobs.skew += 60_000
      await until(t, () => over, 1000)
    }
    const minutes = async (n: number): Promise<void> => { r.knobs.skew += n * 60_000; await tick(t, 30_000); for (let i = 0; i < 10; i++) await settle() }
    await minutes(27)
    assert.deepEqual(r.did('closeShell'), [])
    await minutes(3)
    await until(t, () => r.did('closeShell').length > 0)
    assert.deepEqual(r.did('closeShell'), [['closeShell', 'shell:default:%20']])
    assert.match(JSON.stringify(await view(r)), /30 perc után leállította[^"]*git status/)
    // BLUE hears why, instead of an end like any other.
    r.knobs.shells.shift()
    await until(t, () => /Befejeződött a parancs: git status.*stopped it after 30 minutes/.test(r.told()), 3000)
    await minutes(60)
    assert.equal(r.did('closeShell').length, 1)
  })
})
test('switched off while the agent is being answered, nothing is pressed', { skip }, (t) => rig(t, false, async (r) => {
  wants(r, 'git status', await on(r, false))
  let go!: () => void
  r.knobs.hold = new Promise((done) => { go = done })
  const answer = chooses(r)
  await until(t, async () => (await view(r)).length === 1)
  await r.call('blue.machineAuto', false)
  go()
  assert.equal((await answer).isError, true)
  assert.deepEqual(r.did('choose'), [])
}))

test('switched off a moment before, nothing is typed, stopped or closed', { skip }, async (t) => {
  const acts: [string, string, (r: Rig) => Promise<{ isError?: boolean }>][] = [
    ['send', 'typing', (r) => r.tool('message_machine', { id: ONE, text: 'Nézd meg a tesztet is.' })],
    ['interrupt', 'hold', (r) => r.tool('interrupt_machine', { id: ONE })],
    ['close', 'hold', (r) => r.tool('close_machine', { id: ONE })]
  ]
  for (const [name, waits, act] of acts) for (const off of [false, true]) await t.test(`${name}, ${off ? 'off' : 'on'}`, (t) => rig(t, false, async (r) => {
    // In a run the phone has written to every change is asked, but for this switch.
    await phoned(t, r)
    await r.call('blue.machinePhone', true)
    await on(r, false)
    if (name === 'close') r.knobs.agents = [agent(1, { own: true, state: 'idle' })]
    let go!: () => void
    Object.assign(r.knobs, { [waits]: new Promise<void>((done) => { go = done }) })
    const doing = act(r)
    await until(t, async () => (await view(r)).some((x) => x.from === 'auto'))
    if (off) await r.call('blue.machineAuto', false)
    go()
    assert.equal((await doing).isError === true, off)
    assert.deepEqual([(await r.asks()).length, r.did(name).length - r.did('unsent').length], [0, off ? 0 : 1])
    await r.call('blue.phone', false)
  }))
})

test('switched off while the agent browser is being looked at, nothing is said there and nothing is paused', { skip }, async (t) => {
  const acts: [string, (r: Rig) => Promise<{ isError?: boolean }>][] = [
    ['say', (r) => r.tool('message_browser', { id: 1, text: 'Nézd meg a kosarat is.' })],
    ['pause', (r) => r.tool('pause_browser', { id: 1, pause: true })]
  ]
  for (const [name, act] of acts) for (const off of [false, true]) await t.test(`${name}, ${off ? 'off' : 'on'}`, (t) => rig(t, false, async (r) => {
    const at = (name: string): string => path.join(r.box, name)
    writeFileSync(at('spaces.json'), JSON.stringify({ spaces: [{ id: 1, name: 'bolt', ownership: 'agent' }] }))
    r.knobs.ego = true
    await phoned(t, r)
    await r.call('blue.machinePhone', true)
    await on(r, false)
    writeFileSync(at('slow'), '')
    const doing = act(r)
    await until(t, () => existsSync(at('looking')))
    if (off) await r.call('blue.machineAuto', false)
    rmSync(at('slower'))
    assert.equal((await doing).isError === true, off)
    assert.deepEqual([(await r.asks()).length, existsSync(at('told-browser')) ? readFileSync(at('told-browser'), 'utf8') : ''], [0, off ? '' : `${name}\n`])
    await r.call('blue.phone', false)
  }))
})

test('after a phone message it holds only while the phone may lead the computer', { skip }, (t) => rig(t, false, async (r) => {
  const says = () => r.tool('message_machine', { id: ONE, text: 'Nézd meg a tesztet is.' })
  await on(r, false)
  await says()
  assert.deepEqual([(await r.asks()).length, r.did('send').length], [0, 1])
  await phoned(t, r)
  await says()
  assert.equal(r.did('send').length, 1)
  await r.call('blue.machinePhone', true)
  await says()
  assert.equal(r.did('send').length, 2)
  await r.call('blue.phone', false)
}))

test('off that cannot be written holds until a restart, and nobody is told that it is done', { skip }, (t) => rig(t, false, async (r) => {
  await phoned(t, r)
  await on(r, false)
  await r.call('blue.machinePhone', true)
  await until(t, () => existsSync(path.join(r.box, 'blue', 'control.sock')))
  // A folder stands where the state is written before it is put in place.
  const block = path.join(r.box, 'blue', 'state.json.last')
  mkdirSync(block)
  command(r, 1, 'off')
  const ack = await acked(t, r, 1)
  assert.equal(ack.ok, false)
  assert.match(ack.error!, /most ki van kapcsolva, de az app nem tudta elmenteni/)
  assert.equal((await r.state()).machineAuto, false)
  await assert.rejects(r.call('blue.machineAuto', false), /nem tudta elmenteni/)
  assert.equal((await socket(r, 'POST', '/auto?to=off')).code, 400)
  rmSync(block, { recursive: true })
  await r.call('blue.machineAuto', true)
  command(r, 2, 'off')
  assert.equal((await acked(t, r, 2)).ok, true)
  assert.equal(parseSaved(readFileSync(path.join(r.box, 'blue', 'state.json'), 'utf8')).machineAuto, false)
  await r.call('blue.phone', false)
}))

test('„Egész gép” off, or a lower level, that cannot be written is told, and written it holds after a restart', { skip }, async (t) => {
  const offs: [string, (r: Rig) => Promise<unknown>, RegExp][] = [
    ['machine', (r) => r.call('blue.machine', false, false), /Egész gép.*ki van kapcsolva.*nem tudta elmenteni/],
    ['free', (r) => r.call('blue.machine', true, false), /Kérdezés nélkül irányíthat.*ki van kapcsolva.*nem tudta elmenteni/],
    ['terminal', (r) => r.call('blue.machineTerminal', false), /Terminált is használhat.*ki van kapcsolva.*nem tudta elmenteni/],
    ['ask', (r) => r.call('blue.level', 'ask'), /A szint most .*nem tudta elmenteni.*a régi szint jöhet vissza/],
    ['look', (r) => r.call('blue.level', 'look'), /A szint most .*nem tudta elmenteni.*a régi szint jöhet vissza/]
  ]
  for (const [name, off, told] of offs) await t.test(name, (t) => rig(t, true, async (r) => {
    await on(r)
    const file = path.join(r.box, 'blue', 'state.json'), block = `${file}.last`
    const kept = () => { const s = parseSaved(readFileSync(file, 'utf8')); return [s.machine, s.machineFree, s.machineAuto] }
    await until(t, () => kept()[2] === true)
    // Neither way of writing works: a folder stands where each would write first.
    mkdirSync(block)
    mkdirSync(`${file}.tmp`)
    await assert.rejects(off(r), told)
    assert.deepEqual(kept(), [true, true, true])
    const { machine, machineFree, machineAuto } = await r.state()
    assert.deepEqual([machine, machineFree, machineAuto], [name === 'free' || name === 'terminal', name === 'terminal', name === 'free' || name === 'terminal'])
    for (const d of [block, `${file}.tmp`]) rmSync(d, { recursive: true })
    const again = off(r)
    // At once: nothing that waits for the disk can have run by now.
    for (let i = 0; i < 20; i++) await Promise.resolve()
    assert.deepEqual(kept(), [machine, machineFree, machineAuto])
    await again
    await r.restart()
    const after = await r.state()
    assert.deepEqual([after.machine, after.machineFree, after.machineAuto], [machine, machineFree, machineAuto])
  }))
})

test('switching „Egész gép” on says nothing of something that is off, though it cannot be written', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.machine', false, false)
  const file = path.join(r.box, 'blue', 'state.json')
  await until(t, () => existsSync(file) && !parseSaved(readFileSync(file, 'utf8')).machine)
  await until(t, () => !existsSync(`${file}.tmp`))
  for (const d of [`${file}.last`, `${file}.tmp`]) mkdirSync(d)
  await r.call('blue.machine', true, false)
  assert.equal((await r.state()).machine, true)
  // Now it is on, and „Kérdezés nélkül” is what somebody has just switched off.
  await assert.rejects(r.call('blue.machine', true, false), /Kérdezés nélkül irányíthat.*ki van kapcsolva/)
  for (const d of [`${file}.last`, `${file}.tmp`]) rmSync(d, { recursive: true })
}))

test('what could not be written is written by itself once there is room', { skip }, (t) => {
  mockClock(t)
  return rig(t, false, async (r) => {
    await r.call('blue.machineAuto', true)
    const file = path.join(r.box, 'blue', 'state.json'), kept = () => parseSaved(readFileSync(file, 'utf8')).machineAuto
    await until(t, kept)
    const blocks = [`${file}.last`, `${file}.tmp`]
    for (const d of blocks) mkdirSync(d)
    await assert.rejects(r.call('blue.machineAuto', false), /nem tudta elmenteni/)
    await tick(t, 30_000)
    assert.equal(kept(), true)
    for (const d of blocks) rmSync(d, { recursive: true })
    await tick(t, 30_000)
    assert.equal(kept(), false)
  })
})

test('the phone switches it on when it may lead the computer, and off always', { skip }, (t) => rig(t, false, async (r) => {
  await phoned(t, r)
  command(r, 1, 'on')
  assert.match((await acked(t, r, 1)).error!, /Telefonról is irányíthatja/)
  await r.call('blue.machinePhone', true)
  command(r, 2, 'on')
  assert.equal((await acked(t, r, 2)).ok, true)
  assert.equal((await r.state()).machineAuto, true)
  await until(t, () => r.phone.state?.permissions?.auto === true)
  await r.call('blue.machinePhone', false)
  command(r, 3, 'off')
  assert.equal((await acked(t, r, 3)).ok, true)
  assert.equal((await r.state()).machineAuto, false)
  await r.call('blue.machine', false, false)
  command(r, 4, 'on')
  assert.match((await acked(t, r, 4)).error!, /Egész gép/)
  command(r, 5, 'off')
  assert.equal((await acked(t, r, 5)).ok, true)
  assert.equal((await r.state()).machineAuto, false)
  await r.call('blue.phone', false)
}))

test('`blue auto on` waits for the yes on the phone; off works at once; no tool of BLUE switches it', { skip }, (t) => rig(t, true, async (r) => {
  await until(t, () => existsSync(path.join(r.box, 'blue', 'control.sock')))
  assert.equal((await socket(r, 'POST', '/auto?to=on')).code, 400) // no phone is linked
  await phoned(t, r)
  assert.equal((await socket(r, 'POST', '/auto?to=on')).code, 200)
  await until(t, () => r.phone.state!.asks.length === 1)
  const [ask] = r.phone.state!.asks
  assert.deepEqual([ask!.title, ask!.risk, (await r.state()).machineAuto], ['Bekapcsolod az Automata módot?', 'high', false])
  assert.match((await socket(r, 'GET', '/auto')).text, /mód: ki\nJóváhagyásra vár/)
  r.knobs.inbox.push({ id: id(9), kind: 'answer', text: 'yes', shop: null, ask: ask!.id })
  await until(t, async () => (await r.state()).machineAuto)
  assert.deepEqual([(await r.state()).machineTerminal, (await r.state()).machinePhone], [false, false])
  assert.equal((await socket(r, 'POST', '/auto?to=off')).code, 200)
  assert.equal((await r.state()).machineAuto, false)
  // Off also takes a question back that still waits; one a minute.
  r.knobs.skew += 61_000
  await socket(r, 'POST', '/auto?to=on')
  await until(t, () => r.phone.state!.asks.length === 1)
  await socket(r, 'POST', '/auto?to=off')
  await until(t, () => r.phone.state!.asks.length === 0)
  for (const name of ['blue.machineAuto', 'machineAuto', 'auto', 'set_auto']) assert.equal((await r.tool(name, { on: true, to: 'on' })).isError, true)
  assert.equal((await r.state()).machineAuto, false)
  await r.call('blue.phone', false)
}))

test('a run the owner has not worded asks, whatever the switch says', { skip }, async (t) => {
  // The key the run was started with is still the one in use.
  const account = createHash('sha256').update('haszno_kulcs').digest('hex').slice(0, 32)
  const saved = { id: '1', goal: 'cél', createdAt: '2026-12-25T10:00:00.000Z', state: 'running', shop: 'bolt', summary: null, messages: [], survey: false, shopOnly: false, ownWords: true, sawMachine: true, draft: null, agents: [{ id: 'blue', name: 'BLUE', page: null, state: 'working', pane: '%0' }] }
  for (const [more, free] of [[{}, 1], [{ ownWords: false }, 0], [{ scheduled: true }, 0], [{ survey: true }, 0], [{ sawShopData: true }, 0], [{ strangers: true }, 0]] as const) {
    const port = await new Promise<number>((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as AddressInfo; s.close(() => done(port)) }) })
    await t.test(JSON.stringify(more), (t) => rig(t, false, async (r) => {
      const dir = path.join(r.box, 'blue', 'runs', '1', 'blue')
      mkdirSync(dir, { recursive: true })
      writeFileSync(path.join(dir, 'activity'), 'working')
      writeFileSync(path.join(dir, 'mcp.json'), JSON.stringify({ mcpServers: { blue: { url: `http://127.0.0.1:${port}/mcp`, headers: { Authorization: `Bearer ${'a'.repeat(64)}` } } } }))
      assert.equal((await r.state()).machineAuto, true)
      await runs(r, repoIn(r))
      assert.equal(r.did('command').length, free)
      // The app's own yes to another agent: not beside a run that nobody watches, or that has read a shop's data. No model gives it, so words of others count for nothing.
      if (!('scheduled' in more || 'sawShopData' in more || 'strangers' in more)) return
      const folder = repoIn(r, 'masik')
      wants(r, 'git status', folder)
      r.knobs.waiting = [{ id: ONE, title: 'Agent 1', where: 'a:0.1', kind: 'permission', text: 'git status' }]
      for (let i = 0; i < ('strangers' in more ? 100 : 35) && !r.did('choose').length; i++) await new Promise((done) => setTimeout(done, 200))
      assert.equal(r.did('choose').length, 'strangers' in more ? 1 : 0)
    }, { resume: true, state: { port, account, machineTerminal: true, machineAuto: true, run: { ...saved, ...more }, keys: { blue: 'a'.repeat(64) } } }))
  }
})
