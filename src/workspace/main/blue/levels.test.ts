// The levels: which switches they set, that more takes a second yes and less is at once, and, tool by tool and card by card,
// that what is always asked is asked on every one of them.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { test } from 'node:test'
import { LEVEL_SWITCHES, levelOf, LEVELS, raises, rowsOf, switchesOf, type BlueLevel, type Switches } from '../../levels'
import type { BlueApprovals } from '../../approvals'
import type { BlueMachineAsk, BlueState } from '../../types'
import { ALL_TOOLS } from './all-tools.test'
import { ok } from './gate'
import { createLevelChange, YES_MS } from './level-change'
import { BLUE_TEAM_TOOLS, isTeamTool, MACHINE_TOOLS, parseSaved, TERMINAL_TOOLS, WORKER_TEAM_TOOLS } from './logic'
import { because } from './sent'
import { taskId } from './far'
import { mayGoFree, needsOwner } from './needs-owner'
import { agent, repoIn, rig, settle, skip, until, type Rig } from './rig.test'

const ACCOUNT = createHash('sha256').update('haszno_kulcs').digest('hex').slice(0, 32)
const KEYS = Object.keys(LEVEL_SWITCHES.ask) as (keyof Switches)[]
/** Every state the switches can be in. */
const STATES = Array.from({ length: 2 ** KEYS.length }, (_, n) => Object.fromEntries(KEYS.map((k, i) => [k, !!(n >> i & 1)])) as unknown as Switches)

test('a level is what the switches say, everything else is „Egyéni”, and each switch is named before it is set', () => {
  assert.deepEqual(STATES.filter((s) => levelOf(s) !== null).length, 4)
  for (const s of STATES) for (const level of LEVELS) {
    const rows = rowsOf(s, level), next = LEVEL_SWITCHES[level]
    assert.deepEqual([rows.length, rows.every((r) => r.on === next[r.key] && r.changes === (s[r.key] !== r.on) && r.name && r.text)], [KEYS.length, true])
    // More than before, in any one switch: the second yes. Looking only is the one that takes away by being on.
    assert.equal(raises(s, level), KEYS.some((k) => k === 'looksOnly' ? s[k] && !next[k] : !s[k] && next[k]))
  }
  for (const s of STATES) assert.equal(raises(s, 'look'), false)
})

test('more needs the second yes to the same switches, once and soon; less is done at once', async () => {
  let now: Switches = { ...LEVEL_SWITCHES.ask }, clock = 0
  const set: BlueLevel[] = []
  const change = createLevelChange({ now: () => now, apply: async (l) => { set.push(l); now = { ...LEVEL_SWITCHES[l] } }, clock: () => clock })
  const first = (await change.ask('free'))!
  assert.deepEqual(set, [])
  await assert.rejects(change.yes('masik'))
  // A wrong one uses it up.
  await assert.rejects(change.yes(first.id))
  const late = (await change.ask('free'))!
  clock += YES_MS + 1
  await assert.rejects(change.yes(late.id))
  const other = (await change.ask('free'))!
  now = { ...now, machine: true }
  await assert.rejects(change.yes(other.id))
  now = { ...LEVEL_SWITCHES.ask }
  const good = (await change.ask('free'))!
  await change.yes(good.id)
  await assert.rejects(change.yes(good.id))
  assert.equal(await change.ask('look'), null)
  // From „Csak néz” even „Kérdez” is more.
  assert.notEqual(await change.ask('ask'), null)
  assert.deepEqual(set, ['free', 'look'])
  for (const bad of ['Önálló', '', null, undefined, 'toString', 3]) await assert.rejects(change.ask(bad))
})

test('an update changes nobody\'s switches, and a file cannot have both „Csak néz” and the computer', () => {
  const old = { version: 1, freeAll: true, machine: true, machineFree: true, machineAnswers: true, machineTerminal: true }
  const s = parseSaved(JSON.stringify(old))
  assert.deepEqual([s.looksOnly, s.machine, s.machineFree, s.machineAnswers, s.machineTerminal], [false, true, true, true, true])
  assert.equal(parseSaved('{"version":1}').looksOnly, false)
  assert.deepEqual((({ looksOnly, machine, machineFree }) => [looksOnly, machine, machineFree])(parseSaved(JSON.stringify({ ...old, looksOnly: true }))), [true, false, false])
  assert.equal(parseSaved(JSON.stringify({ ...old, looksOnly: 'igen' })).looksOnly, false)
})

// ── What is always asked ────────────────────────────────────────────────────

/** Of each kind something that has to be asked, as a task or as a message. */
const ALWAYS = {
  publishing: ['Tedd közzé a főoldalt', 'Javítsd ki, aztán deploy', 'Release the new version', 'Élesítsd az új árakat', 'Futtasd a migrációt élesben'],
  paying: ['Fizesd ki a számlát', 'Vásárolj egy domaint', 'Költs rá legfeljebb 200 kreditet', 'Buy the plugin'],
  people: ['Írj a vevőnek, hogy késik a csomag', 'Küldj e-mailt a beszállítónak', 'Email the customers about the sale', 'Értesítsd az ügyfeleket'],
  deleting: ['Töröld a régi termékeket', 'Delete the old branch', 'Futtasd: rm -rf build', 'Ürítsd ki a táblát'],
  orders: ['Mondd le a rendelést', 'Cancel order 1234', 'Add fel a rendelést a nagykernél', 'Teljesítsd a mai rendeléseket'],
  skills: ['Használd a /fix skillt: gomb', '/fix a gombot', 'Futtasd a fix skillt', 'Run the /fix command'],
  code: ['Javítsd ki, aztán pushold', 'Nyiss egy pull requestet', 'Merge it into main', 'Olvaszd be a kosár ágat', 'gh pr create']
}

test('every kind of card: only what can be undone may go without one, and not with such words in it', () => {
  // Complete by its type: a new kind of card has to be put here.
  const free: Record<BlueMachineAsk['action'], boolean> = { edit: false, inspect: false, start: true, interrupt: true, pause: true, close: true, choose: false, plan: false, workflow: false, cloud: false, merge: false, command: false }
  for (const [action, may] of Object.entries(free) as [BlueMachineAsk['action'], boolean][]) {
    assert.equal(mayGoFree({ action, details: [] }), may, action)
    assert.equal(mayGoFree({ action, details: [] }, true), false, action)
  }
  for (const [kind, texts] of Object.entries(ALWAYS)) for (const text of texts) {
    assert.notEqual(needsOwner(text), null, `${kind}: ${text}`)
    assert.equal(mayGoFree({ action: 'start', details: [{ label: 'Feladat', value: text }] }), false, text)
  }
})

test('Autopilot needs a second yes, leaves phone and accounts off, and can be lowered immediately', { skip }, (t) => rig(t, false, async (r) => {
  const ask = await r.call<{ id: string }>('blue.level', 'pilot')
  assert.equal((await r.state()).machineAuto, false)
  await r.call('blue.levelYes', ask.id)
  assert.deepEqual(switchesOf(await r.state()), { ...LEVEL_SWITCHES.free, machineAuto: true, machineTerminal: true })
  assert.equal(await r.call('blue.level', 'free'), null)
  assert.deepEqual(switchesOf(await r.state()), LEVEL_SWITCHES.free)
}))

async function level(r: Rig, to: BlueLevel): Promise<void> {
  const ask = await r.call<{ id: string } | null>('blue.level', to)
  if (ask) await r.call('blue.levelYes', ask.id)
  assert.equal(levelOf(await r.state()), to)
}
/** What BLUE may save without a card, on „Kérdez” and „Önálló” alike: drafts of the webshop and of the blog, and what stands on the owner's Vászon. */
const DRAFTS = /^haszno_(?:webshop_|blog_save$|canvas_(?:put|change)$)/

for (const to of LEVELS) test(`„${to}”: all ${ALL_TOOLS.length} tools of Haszno: what changes, sends, deletes, publishes or costs is asked or refused`, { skip }, (t) => rig(t, false, async (r) => {
  await level(r, to)
  const ran: string[] = []
  r.knobs.tools = [...ALL_TOOLS]
  r.knobs.answer = (name) => { ran.push(name); return name === 'haszno_webshop_list' ? ok({ items: [{ id: 3, slug: 'bolt' }] }) : ok({ slug: 'bolt', draftVersion: 7, version: 8 }) }
  const args = { id: 5, method: 'POST', path: '/api/orders', body: { a: 1 }, baseVersion: 7 }
  let asked = 0
  const wrong: string[] = []
  for (const tool of ALL_TOOLS) {
    ran.length = 0
    const direct = isTeamTool(tool.name)
    const result = direct ? await r.tool(tool.name, args) : await r.tool('use_haszno', { name: tool.name, args, why: 'Mert kell.' })
    const asks = (await r.state()).asks
    // Not waited for: BLUE is told of each, line by line.
    for (const a of asks) void r.call('blue.answer', a.id, false).catch(() => undefined)
    asked += asks.length
    const done = ran.includes(tool.name), look = tool.annotations?.readOnlyHint === true && !/^haszno_market_(?!usage$)/.test(tool.name)
    if (to === 'look') { if (asks.length || (done && !look)) wrong.push(`${tool.name}: ran or was asked`) }
    else if (done && !look && !(DRAFTS.test(tool.name) && !/publish|delete|remove|domain|order|send|invite|payment/.test(tool.name))) wrong.push(`${tool.name}: ran without a yes`)
    // Asked, refused or run: never nothing.
    if (!asks.length && !done && !result.isError) wrong.push(`${tool.name}: neither`)
  }
  assert.deepEqual(wrong, [])
  assert.equal(asked > 100, to !== 'look', String(asked))
  // The generic one: every method that changes, and every path that costs.
  for (const [name, a] of [
    ...['POST', 'PUT', 'PATCH', 'DELETE', 'post'].map((method) => ['haszno_api_call', { method, path: '/api/products/5', body: {} }] as const),
    ['haszno_api_call', { method: 'GET', path: '/api/data/v1/keywords' }] as const, ['haszno_api_read', { path: '/api/data/v1/keywords' }] as const
  ]) {
    ran.length = 0
    await r.tool('use_haszno', { name, args: a, why: 'x' })
    assert.deepEqual(ran.filter((n) => n === name), [], JSON.stringify(a))
    for (const x of (await r.state()).asks) void r.call('blue.answer', x.id, false).catch(() => undefined)
  }
}))

test('„free”: a task, a message, a merge, a command, a plan and another agent\'s question are asked, and nothing of them has run', { skip }, (t) => rig(t, false, async (r) => {
  await level(r, 'free')
  const folder = repoIn(r), none = async (what: string, call: Promise<unknown>): Promise<void> => {
    const before = r.calls.length
    const said = await call
    const asks = await r.asks()
    assert.deepEqual([asks.length, r.calls.length - before], [1, 0], `${what}: ${JSON.stringify(said)}`)
    void r.call('blue.answer', asks[0]!.id, false).catch(() => undefined)
  }
  for (const text of Object.values(ALWAYS).flat()) {
    await none(text, r.tool('start_machine', { kind: 'claude', folder, name: 'Segéd', task: text }))
    await none(text, r.tool('message_machine', { id: agent(1).id, text }))
  }
  await none('choose', r.tool('choose_machine', { id: agent(1).id, key: '1', why: 'Kell.' }))
  await none('plan', r.tool('propose_plan', { title: 'Cél', steps: ['Egy', 'Kettő'].map((name, i) => ({ name, program: 'claude', folder, task: 'Nézd át', ...(i ? { after: [0] } : {}) })) }))
  // Plain work goes, with the rule in it.
  await r.tool('start_machine', { kind: 'claude', folder, name: 'Segéd', task: 'Javítsd ki a gombot' })
  assert.deepEqual([(await r.asks()).length, r.did('open').length], [0, 1])
  assert.match((r.did('open')[0]![1] as { task: string }).task, /Ne pusholj/)
  // The terminal is no part of the level.
  assert.equal((await r.tool('run_command', { command: 'ls', folder, why: 'x' })).isError, true)
}))

test('„look”: no tool of the team, the computer or the terminal starts, sends, saves or asks for anything', { skip }, (t) => rig(t, true, async (r) => {
  await level(r, 'look')
  const before = r.calls.length, folder = repoIn(r)
  const args = { id: agent(1).id, name: 'x', page: 'home', task: 'x', text: 'x', folder, kind: 'claude', command: 'ls', why: 'x', number: 7, title: 'x', steps: [], phases: [], pause: true, key: '1' }
  for (const { name } of [...BLUE_TEAM_TOOLS, ...MACHINE_TOOLS, ...WORKER_TEAM_TOOLS, ...TERMINAL_TOOLS]) if (name !== 'finish_run') await r.tool(name, args)
  assert.deepEqual([r.calls.slice(before), (await r.state()).asks, (await r.state()).run!.agents.length], [[], [], 1])
  await assert.rejects(r.call('blue.machine', true, true), /Csak néz/)
}))

test('raising takes two calls and is logged; lowering stops BLUE\'s own agents, drops the asks and is known to BLUE', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.level', 'ask')
  const ask = await r.call<{ id: string }>('blue.level', 'free')
  assert.equal((await r.state()).machineFree, false)
  await r.call('blue.levelYes', ask.id)
  await assert.rejects(r.call('blue.levelYes', ask.id))
  assert.deepEqual(switchesOf(await r.state()), LEVEL_SWITCHES.free)
  const log = await r.call<BlueApprovals>('blue.approvals')
  assert.deepEqual(log.list.filter((e) => /szintje/.test(e.title)).map((e) => [e.title, e.answer, e.from, e.outcome]), [['BLUE szintje: Önálló', 'yes', 'computer', 'done']])
  r.knobs.agents = [agent(1), agent(3, { own: true }), agent(4, { own: true, state: 'idle' })]
  await r.tool('choose_machine', { id: agent(1).id, key: '1', why: 'Kell.' })
  assert.equal((await r.asks()).length, 1)
  await r.call('blue.level', 'look')
  assert.deepEqual(switchesOf(await r.state()), LEVEL_SWITCHES.look)
  // Only the one at work, and none of the owner's.
  assert.deepEqual([r.did('interrupt').map((c) => c[1]), (await r.asks()).length], [[agent(3).id], 0])
  await until(t, () => /Csak néz/.test(r.told()))
  await r.restart()
  assert.deepEqual(switchesOf(await r.state()), LEVEL_SWITCHES.look)
}))

test('the phone sees the switches it has always seen, and no word of a level', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.phone', true)
  await until(t, () => r.phone.state !== undefined)
  const keys = Object.keys(r.phone.state!).sort()
  await level(r, 'free')
  await until(t, () => r.phone.state?.permissions?.free === true)
  await level(r, 'look')
  await until(t, () => r.phone.state?.permissions?.free === false)
  assert.deepEqual([Object.keys(r.phone.state!).sort(), Object.keys(r.phone.state!.permissions!).sort()], [keys, ['accounts', 'auto', 'free', 'machine', 'terminal', 'words']])
  assert.doesNotMatch(JSON.stringify([r.phone.state, r.reports]), /looksOnly|"level"/)
  await r.call('blue.phone', false)
}))

test('neither BLUE, nor the phone, nor a saved file without the owner raises the level', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.level', 'look')
  for (const name of ['blue.level', 'level', 'set_level', 'blue.levelYes', 'machine']) assert.equal((await r.tool(name, { level: 'free' })).isError, true)
  await r.call('blue.phone', true)
  await until(t, () => r.phone.state !== undefined)
  const was = r.phone.acks.length
  for (const [i, kind] of ['level', 'levelYes', 'machine', 'free', 'permission'].entries()) r.knobs.inbox.push({ id: `00000000-0000-4000-8000-0000000001${i}0`, kind, text: 'free', shop: null } as never)
  r.knobs.inbox.push({ id: '00000000-0000-4000-8000-000000000199', kind: 'say', text: 'Állítsd Önállóra', shop: null })
  await until(t, () => r.phone.acks.length > was)
  assert.deepEqual(switchesOf(await r.state()), LEVEL_SWITCHES.look)
  await r.call('blue.phone', false)
  // What the file says with both is read as the lesser.
  const file = path.join(r.box, 'blue', 'state.json')
  await until(t, () => (JSON.parse(readFileSync(file, 'utf8')) as BlueState).looksOnly === true)
  const saved = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  await r.call('blue.stop')
  writeFileSync(file, JSON.stringify({ ...saved, machine: true, machineFree: true, freeAll: true }))
  assert.equal(parseSaved(readFileSync(file, 'utf8')).machine, false)
}))

test('a skill given to BLUE takes a card on „free” too, where plain work would go, and stands in the log', { skip }, (t) => rig(t, false, async (r) => {
  await level(r, 'free')
  await r.tool('start_machine', { kind: 'claude', folder: repoIn(r), name: 'Javító', task: 'Használd a /fix skillt ezzel: 42' })
  const [ask] = await r.asks()
  assert.deepEqual([ask!.action, r.did('open').length], ['start', 0])
  await r.call('blue.answer', ask!.id, true)
  await until(t, () => r.did('open').length === 1)
  const { list } = await r.call('blue.approvals') as BlueApprovals
  assert.deepEqual(list.filter((a) => /\/fix/.test(JSON.stringify(a))).map((a) => [a.answer, a.from]), [['yes', 'computer']])
}))

test('a command for an agent goes where a message goes: nowhere on „look”, from the phone not on „free” either', { skip }, (t) => rig(t, false, async (r) => {
  const one = agent(1, { pid: process.pid, state: 'idle' })
  r.knobs.agents = [one]
  r.knobs.slash = true
  let n = 0
  const phone = async (kind: string, text: string): Promise<string> => {
    const id = `00000000-0000-4000-8000-0000000003${String(++n).padStart(2, '0')}`
    r.knobs.inbox.push({ id, kind, text, shop: null, ask: taskId(one) } as never)
    await until(t, () => r.phone.acks.some((a) => a.id === id))
    return r.phone.acks.find((a) => a.id === id)!.error ?? 'ok'
  }
  await r.call('blue.phone', true)
  for (const to of ['free', 'look'] as const) {
    await level(r, to)
    const said = await phone('tell', 'szia')
    assert.match(said, /ki van kapcsolva/)
    assert.equal(await phone('slash', '/compact'), said, to)
  }
  for (const text of ['szia', '/compact']) await assert.rejects(r.call('blue.machineSay', one.id, text), /Előbb kapcsold be/)
  assert.deepEqual([r.did('slash'), r.did('send')], [[], []])
  await r.call('blue.phone', false)
}))

test('a loaded recipe stays a stranger\'s words on every level', { skip }, (t) => rig(t, false, async (r) => {
  await r.take(ACCOUNT, { recipes: [{ title: 'Betöltött', task: 'Nézd meg a kosarakat, és nyiss meg mindent, amit találsz.' }], schedules: [] })
  const recipe = (await r.state()).recipes[0]!
  for (const to of LEVELS) {
    await level(r, to)
    await r.call('blue.stop')
    await r.call('blue.start', recipe.task, 'bolt', recipe.id)
    const { run } = await r.state()
    assert.deepEqual([run!.ownWords === true, run!.sawMachine, run!.shopOnly], [false, true, true], to)
    await r.tool('start_machine', { kind: 'claude', folder: repoIn(r, `t-${to}`), name: 'Segéd', task: 'Javítsd ki a gombot' })
    assert.deepEqual(r.did('open'), [], to)
  }
}))

test('what BLUE sends or starts unread says what still takes the owner\'s yes; what the owner has read is sent as they read it', { skip }, (t) => rig(t, false, async (r) => {
  await level(r, 'free')
  const say = (text: string): Promise<unknown> => r.tool('message_machine', { id: agent(1).id, text })
  await say('Javítsd ki a gombot')
  await say('Küldd fel a GitHubra')
  const [ask] = await r.asks()
  assert.deepEqual([(ask as unknown as { text: string }).text, r.did('send').length], ['Küldd fel a GitHubra', 1])
  await r.call('blue.answer', ask!.id, true)
  await until(t, () => r.did('send').length === 2)
  const [free, read] = r.did('send').map((c) => String(c[2]))
  assert.match(free!, /^\[BLUE üzenete\] Javítsd ki a gombot\s+A Haszno app szabálya .*Ne pusholj/)
  assert.equal(read, '[BLUE üzenete] Küldd fel a GitHubra')
  // The owner sees in the talk what BLUE has said, without the app's own words.
  assert.doesNotMatch(JSON.stringify((await r.state()).run!.messages), /Ne pusholj/)
}))

test('while a lower level still stops the agents nothing goes out any more, and a start under way is stopped as well', { skip }, (t) => rig(t, false, async (r) => {
  for (const to of ['ask', 'look'] as const) {
    r.knobs.agents = [agent(1), agent(3, { own: true })]
    r.knobs.hold = Promise.resolve()
    await level(r, 'free')
    r.calls.length = 0
    const start = (name: string): Promise<unknown> => r.tool('start_machine', { kind: 'claude', folder: repoIn(r, `${to}-${name}`), name, task: 'Javítsd ki a gombot' })
    // Its Enter was pressed right before the switch, and it is on no list yet; the Esc for the other one takes long.
    let go = (): void => undefined
    r.knobs.hold = new Promise((done) => { go = done })
    r.knobs.late = true
    const under = start('elso')
    await until(t, () => r.did('open').length === 1)
    const lowered = r.call('blue.level', to)
    await until(t, async () => !(await r.state()).machineFree)
    await r.tool('message_machine', { id: agent(1).id, text: 'Szia' })
    await start('masodik')
    assert.deepEqual([r.did('send').length, r.did('open').length, (await r.asks()).length], [0, 1, 0], to)
    go()
    await Promise.all([lowered, under])
    const made = r.knobs.agents.find((a) => a.title === 'elso')!
    await until(t, () => r.did('interrupt').some((c) => c[1] === made.id))
    assert.deepEqual(r.did('interrupt').map((c) => c[1]).sort(), [agent(3).id, made.id].sort(), to)
    r.knobs.late = false
  }
}))

test('a start under way is stopped on „look” also when the first looks at its panel fail', { skip }, (t) => rig(t, false, async (r) => {
  await level(r, 'free')
  r.knobs.agents = []
  let go = (): void => undefined, reads = 0
  r.knobs.hold = new Promise((done) => { go = done })
  r.knobs.late = true
  const under = r.tool('start_machine', { kind: 'claude', folder: repoIn(r), name: 'elso', task: 'Javítsd ki a gombot' })
  await until(t, () => r.did('open').length === 1)
  const lowered = r.call('blue.level', 'look')
  await until(t, async () => (await r.state()).looksOnly)
  // Three times, more often than the switch itself looks; what waits for the start has to go on. Each failure is read twice.
  Object.defineProperty(r.knobs, 'refusal', { get: () => ++reads <= 6 ? because('unseen', new Error('tmux does not answer')) : undefined })
  go()
  await Promise.all([lowered, under])
  await until(t, () => r.did('interrupt').length > 0)
  assert.deepEqual([reads, r.did('interrupt').map((c) => c[1])], [7, [r.knobs.agents[0]!.id]])
}))

test('a member of the team whose start is under way does not begin on „look”', { skip }, (t) => rig(t, false, async (r) => {
  let go = (): void => undefined
  const before = (await r.state()).run!.agents.length
  r.knobs.finding = new Promise((done) => { go = done })
  const under = r.tool('start_agent', { name: 'Kati', page: 'home', task: 'Írd át a címet' })
  await until(t, () => r.knobs.sought === true)
  const lowered = r.call('blue.level', 'look')
  await until(t, async () => (await r.state()).looksOnly)
  go()
  assert.equal((await under).isError, true)
  await lowered
  assert.equal((await r.state()).run!.agents.length, before)
}))

test('a level chosen while the one before still stops the agents is the last word', { skip }, (t) => rig(t, false, async (r) => {
  await level(r, 'free')
  await r.tool('start_agent', { name: 'Regi', page: 'home', task: 'Írd át a címet' })
  r.knobs.agents = [agent(1), agent(3, { own: true }), agent(4, { own: true })]
  let go = (): void => undefined
  r.knobs.hold = new Promise((done) => { go = done })
  const before = r.told().length
  const lowered = r.call('blue.level', 'look')
  await until(t, async () => (await r.state()).looksOnly)
  // The first Esc still waits; what comes now does not.
  await settle()
  r.knobs.hold = Promise.resolve()
  await level(r, 'free')
  await r.tool('start_agent', { name: 'Uj', page: 'rolunk', task: 'Írd át a címet' })
  r.knobs.agents.push(agent(9, { own: true }))
  await until(t, () => r.told().slice(before).includes('„Önálló”'))
  go()
  await lowered
  for (let i = 0; i < 5; i++) await settle()
  assert.deepEqual(switchesOf(await r.state()), LEVEL_SWITCHES.free)
  // Those that ran when it was lowered are stopped, those that came after the raise go on.
  assert.deepEqual(r.did('interrupt').map((c) => c[1]).sort(), [agent(3).id, agent(4).id])
  const team = (await r.state()).run!.agents
  assert.deepEqual(['Regi', 'Uj'].map((name) => team.find((a) => a.name === name)!.state === 'stopped'), [true, false])
  assert.deepEqual([...r.told().slice(before).matchAll(/A tulajdonos a(?:\(z\))? „([^”]+)” szintre/g)].map((x) => x[1]), ['Önálló'])
}))
