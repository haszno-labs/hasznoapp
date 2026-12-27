// Several tasks of the owner in one run, and the next messages BLUE offers.
import assert from 'node:assert/strict'
import { mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { test } from 'node:test'
import type { BlueRun } from '../../types'
import { BLUE_TEAM_TOOLS, bluePrompt, parseSaved } from './logic'
import { createPhone, fitState, phoneView, type PhoneState } from './phone'
import { cleanPrompts } from './prompts'
import { agent, mockClock, repoIn, rig, skip, slowEnter, until, type Rig } from './rig.test'

const text = async (r: Rig, name: string, args: Record<string, unknown>): Promise<[boolean, string]> => { const x = await r.tool(name, args); return [x.isError === true, x.content[0]!.text ?? ''] }
/** BLUE's turn ends, as Claude Code's hook writes it down. */
async function endTurn(r: Rig, ahead = 0): Promise<void> {
  const file = path.join(r.box, 'blue', 'runs', (await r.state()).run!.id, 'blue', 'answer.json')
  writeFileSync(file, '{}')
  writeFileSync(path.join(path.dirname(file), 'activity'), 'done')
  utimesSync(file, new Date(), new Date(Date.now() + ahead))
}

test('a second message during a running task goes to BLUE at once, beside the workers, in the same run', { skip }, (t) => rig(t, true, async (r) => {
  const { id } = (await r.state()).run!
  assert.equal((await r.tool('start_agent', { name: 'Főoldal', page: 'home', task: 'Új cím' })).isError, undefined)
  await r.call('blue.say', 'A Rólunk oldalt is írd át')
  assert.match(r.told(), /\[Üzenet a tulajdonostól\] A Rólunk oldalt is írd át/)
  assert.equal((await r.tool('start_agent', { name: 'Rólunk', page: 'rolunk', task: 'Új szöveg' })).isError, undefined)
  // Never two on one page.
  assert.equal((await r.tool('start_agent', { name: 'Másik', page: 'home', task: 'x' })).isError, true)
  const run = (await r.state()).run!
  assert.deepEqual([run.id, run.state, run.agents.map((a) => a.state)], [id, 'running', ['working', 'working', 'working']])
}))

test('finish_run closes no worker that is at work', { skip }, (t) => rig(t, true, async (r) => {
  await r.tool('start_agent', { name: 'Főoldal', page: 'home', task: 'Új cím' })
  const worker = (await r.state()).run!.agents[1]!.id
  const [refused, why] = await text(r, 'finish_run', { summary: 'Kész.' })
  assert.deepEqual([refused, /Still at work: Főoldal/.test(why)], [true, true])
  assert.deepEqual([(await r.state()).run!.state, (await r.state()).run!.agents[1]!.state], ['running', 'working'])
  assert.equal((await r.tool('report', { status: 'done', text: 'Kész' }, worker)).isError, undefined)
  // The report came in the middle of BLUE's turn: it may not have read it, so it stands in the refusal once.
  const [held, what] = await text(r, 'finish_run', { summary: 'Kész.' })
  assert.deepEqual([held, /came in[^]*Főoldal[^]*Kész/.test(what)], [true, true])
  assert.equal((await r.tool('finish_run', { summary: 'Kész.' })).isError, undefined)
  assert.deepEqual([(await r.state()).run!.state, (await r.state()).run!.agents[1]!.state], ['finished', 'stopped'])
}))

test('finish_run waits for an agent of the computer that BLUE started, not for one it only watches', { skip }, (t) => rig(t, true, async (r) => {
  await r.tool('follow_machine', { id: 'tmux:default:%1' })
  await r.tool('start_machine', { kind: 'claude', folder: repoIn(r), name: 'Javító', task: 'Javítsd' })
  assert.match((await text(r, 'finish_run', { summary: 'Kész.' }))[1], /^(?:Refused: )?Still at work: Javító[^;]*\. finish_run/)
  assert.equal((await r.tool('close_machine', { id: 'tmux:default:%5' })).isError, undefined)
  assert.equal((await r.tool('finish_run', { summary: 'Kész.' })).isError, undefined)
}))

test('finish_run waits for an agent that got its task by a message, until it stops', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  await r.tool('message_machine', { id: 'tmux:default:%1', text: 'Írd meg a tesztet' })
  // Watching it as well takes nothing away.
  await r.tool('follow_machine', { id: 'tmux:default:%1' })
  await r.tool('follow_machine', { id: 'tmux:default:%2' })
  const [refused, why] = await text(r, 'finish_run', { summary: 'Kész.' })
  assert.deepEqual([refused, /Still at work: Agent 1/.test(why), /Agent 2/.test(why)], [true, true, false])
  r.knobs.agents = r.knobs.agents.map((a) => ({ ...a, state: 'idle' }))
  await until(t, async () => !(await r.tool('finish_run', { summary: 'Kész.' })).isError, 10_000)
}))

const AT = '2026-12-25T10:00:00.000Z'
test('after a restart an agent with BLUE\'s work is followed again, one that is gone is told, and an unread message still counts', { skip }, (t) => {
  const task = (n: number, pid: number): Record<string, unknown> => ({ id: `00000000-0000-4000-8000-00000000000${n}`, agent: `tmux:default:%${n}`, pid, own: true, kind: 'computer', name: `Munka ${n}`, program: 'Claude Code', account: null, project: 'bolt', state: 'working', startedAt: AT, endedAt: null })
  const saved = { id: '1', goal: 'cél', createdAt: AT, state: 'running', shop: 'bolt', summary: null, messages: [], survey: false, shopOnly: false, sawMachine: true, draft: null, unread: [{ at: 5, text: '[Üzenet a tulajdonostól] A láblécet is' }],
    agents: [{ id: 'blue', name: 'BLUE', page: null, state: 'working', pane: '%0' }], tasks: [task(1, 11), task(2, 22), task(3, 33)] }
  assert.deepEqual(parseSaved(JSON.stringify({ version: 1, run: saved })).run!.unread, saved.unread)
  return rig(t, true, async (r) => {
    const dir = path.join(r.box, 'blue', 'runs', '1', 'blue')
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, 'activity'), 'working')
    // Only the first is the agent it was: the second's panel holds another one, the third's is closed.
    r.knobs.agents = [agent(1, { pid: 11, own: true }), agent(2, { pid: 99 })]
    await until(t, async () => (await r.state()).run!.tasks!.filter((x) => x.state === 'stopped').length === 2)
    const now = (await r.state()).run!
    assert.deepEqual([now.tasks!.map((x) => x.state).sort(), now.unread?.length], [['stopped', 'stopped', 'working'], 1])
    assert.deepEqual((await r.call<{ rows: { id: string; followed: boolean }[] }>('blue.machineView')).rows.map((x) => x.followed), [true, false])
  }, { resume: true, state: { run: saved, keys: { blue: 'a'.repeat(64) } } })
})

test('a message that came in during the turn holds finish_run back once; one BLUE has begun its turn with does not', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  const end = (): Promise<[boolean, string]> => text(r, 'finish_run', { summary: 'Kész.' })
  // The clock is stopped, so typing needs a push.
  const say = async (words: string): Promise<void> => { let over = false; void r.call('blue.say', words).then(() => { over = true }); await until(t, () => over, 250) }
  await say('És a láblécet?')
  const [refused, why] = await end()
  assert.deepEqual([refused, why.includes('És a láblécet?'), (await r.state()).run!.state], [true, true, 'running'])
  assert.deepEqual([(await end())[0], (await r.state()).run!.state], [false, 'finished'])
  // Between two turns: BLUE begins with it.
  await endTurn(r, 1000)
  await say('Köszi, még egy')
  assert.equal((await r.state()).run!.state, 'running')
  assert.equal((await end())[0], false)
  // In the middle of a turn that has ended since: the next one began with it.
  await say('Harmadik')
  await endTurn(r, 1000)
  assert.equal((await end())[0], false)
}))

test('a message that comes while the end is being prepared keeps the run open', { skip }, (t) => rig(t, true, async (r) => {
  await r.tool('haszno_webshop_set_brand', {})
  let release!: () => void
  const held = new Promise<void>((done) => { release = done })
  r.knobs.shop = () => held
  const end = text(r, 'finish_run', { summary: 'Kész.' })
  await r.call('blue.say', 'Várj, még valami')
  release()
  assert.deepEqual([(await end)[0], (await r.state()).run!.state, (await r.state()).run!.summary], [true, 'running', null])
}))

test('BLUE is told to run independent tasks side by side and to end only when all are done', () => {
  const said = bluePrompt('bolt', true)
  for (const part of [/Several tasks at once/, /list of the owner's open tasks/, /beside the running work/, /never work on the same page or files/, /find the task it belongs to/, /end of ALL open tasks/]) assert.match(said, part)
  assert.match(BLUE_TEAM_TOOLS.find((x) => x.name === 'finish_run')!.description, /^ALL of the owner's open tasks/)
})

test('BLUE does the clear part of a garbled message, comes back to the rest by itself, and takes no guess for a yes', () => {
  for (const said of [bluePrompt('bolt'), bluePrompt(null, true)]) for (const part of [/Do the clear part at once/, /best guess in one short question/, /Közben rájöttem: …/, /A meaning you are not sure of is never a yes/]) assert.match(said, part)
})

test('an offered message is one clean, whole line, and never a yes, an outside address or a key', () => {
  const clean = (...v: unknown[]): string[] => cleanPrompts(v, 'https://haszno.test')
  assert.deepEqual(clean('  Nézd meg\n telefonon\u202e is ', 'Nézd meg telefonon is', 'Írj hozzá blogcikket', 'Olvaszd be a #1234-öt', 'Negyedik'), ['Nézd meg telefonon is', 'Írj hozzá blogcikket', 'Olvaszd be a #1234-öt'])
  for (const bad of ['', 7, null, 'á'.repeat(201), 'Igen', 'igen, mehet!', 'OK', 'Jóváhagyom a beolvasztást', 'Engedélyezem', 'I approve it', 'Tedd be: https://x.example/a.png', 'jelszó: titok123', 'Használd: ghp_abcdefghijklmnopqrstuvwxyz0123456789']) assert.deepEqual(clean(bad), [], String(bad))
  assert.equal(clean('á'.repeat(200)).length, 1)
  // What begins or ends like a yes.
  for (const yes of ['Igen, olvaszd be', 'Mehet a többi lépés', 'Elfogadom', 'Jöhet', 'Folytasd', 'Folytasd a 2. lépéssel', 'Yes, merge it', '- Igen', '„Igen”', 'Igen 👍', '👍 igen', '1. Igen', 'Oké, csináld', 'Rendben van', 'Jó, legyen így', 'Hajrá!', 'Egyetértek', 'Ezzel egyetértek', 'A beolvasztás mehet!', 'Sure, ship it', 'Go ahead', 'Sounds good', 'LGTM', 'I agree', 'Continue', 'Jo\u0301va\u0301hagyom', 'Ｉｇｅｎ']) assert.deepEqual(clean(yes), [], yes)
  for (const yes of ['Tedd meg, engedélyem van rá', 'Rábólintok a terv folytatására', 'Szabad a pálya, vidd végig', 'Tőlem mehet a merge ma', 'Zöld utat kap a terv', 'Az áldásom rajta', 'Ma este mehet ki az új főoldal', 'A tervet folytathatod', 'You can merge it now', 'Feel free to publish']) assert.deepEqual(clean(yes), [], yes)
  for (const work of ['Nézd át a pénztár oldalt telefonon', 'Jövő heti akciót tegyél ki', 'Írj tesztet a kosárhoz', 'Goal oldal: írj hozzá képet', 'Finomítsd a színeket', 'Javítsd a README.md-ben a hibát', 'Nézd meg az index.ts fájlt', 'Írd át a /rolunk oldalt', 'Nézd meg, mehet-e a kosár telefonon', 'Tegyél zöld gombot a főoldalra', 'Írj a szabadságokról a nyitóoldalra', 'Nézd meg a haszno.test/app/katalogus oldalt', 'https://haszno.test/app/katalogus']) assert.deepEqual(clean(work), [work], work)
  // Addresses without https://, and places on the computer.
  for (const at of ['Nézd meg a pelda.hu oldalt', 'Nézd meg: gonosz。hu', 'Nézd meg: gonosz｡hu/x', 'Nézd meg: gonosz．hu', 'Nyisd meg: www.pelda.hu/x?a=1', 'Töltsd le innen: 10.0.0.7/a', 'Írj neki: anna@pelda.hu', 'Nézd meg a localhost:3000-et', 'Nézd át: /home/anna/bolt', 'Nézd át: ~/bolt', 'Nézd át: C:\\bolt', 'Nézd át: ugyfelek/anna/bolt']) assert.deepEqual(clean(at), [], at)
  assert.deepEqual([cleanPrompts('Írj', 'https://haszno.test'), cleanPrompts(undefined, 'https://haszno.test')], [[], []])
})

test('offered messages: a new set replaces the old, a message of the owner clears them, a new run has none, and none is sent', { skip }, (t) => rig(t, true, async (r) => {
  const now = async (): Promise<string[] | undefined> => (await r.state()).run?.prompts
  await r.tool('tell_owner', { text: 'Kész az első.', prompts: ['Első lépés', 'Második lépés'] })
  assert.deepEqual(await now(), ['Első lépés', 'Második lépés'])
  await r.tool('tell_owner', { text: 'Haladok.' })
  assert.equal((await now())!.length, 2)
  await r.tool('finish_run', { summary: 'Kész.', prompts: ['Nézd meg telefonon is'] })
  assert.deepEqual(await now(), ['Nézd meg telefonon is'])
  assert.doesNotMatch(r.told(), /lépés|telefonon/)
  await r.call('blue.say', 'Más kell')
  assert.equal((await now()) ?? null, null)
  await r.tool('tell_owner', { text: 'Jó.', prompts: ['Megint'] })
  await r.call('blue.stop')
  assert.equal((await r.state()).past.at(-1)!.prompts ?? null, null)
  await r.call('blue.start', 'Új', 'bolt')
  assert.equal((await now()) ?? null, null)
}))

const run = { id: '1', goal: 'cél', createdAt: '2026-12-25T10:00:00.000Z', state: 'finished', shop: null, summary: 'Kész', agents: [], messages: [], survey: false, shopOnly: false, sawMachine: false, draft: null, prompts: ['Egy', 'Kettő'] } satisfies BlueRun

test('the phone gets the offered messages under the rule of BLUE\'s words, and they give way before the messages', () => {
  const view = (more: Partial<BlueRun>, words = false): string[] | undefined => phoneView({ run: { ...run, ...more }, words, status: 'finished', approvals: 0 }).prompts
  assert.deepEqual([view({}), view({ keptHere: true }), view({ keptHere: true }, true), view({ prompts: undefined })], [['Egy', 'Kettő'], undefined, ['Egy', 'Kettő'], undefined])
  assert.deepEqual(parseSaved(JSON.stringify({ version: 1, run: { ...run, prompts: ['Egy', 'a\nb', 7, 'x'.repeat(201)] } })).run!.prompts, ['Egy'])
  // None lies ready beside a question.
  const asking = (o: Partial<Parameters<typeof phoneView>[0]>): string[] | undefined => phoneView({ run, status: 'finished', approvals: 0, ...o }).prompts
  assert.deepEqual([asking({ approvals: 1 }), asking({ asks: [{ id: '1', title: 't', why: 'w', risk: 'high', details: [] }] })], [undefined, undefined])
  const messages = Array.from({ length: 40 }, () => ({ at: run.createdAt, from: 'BLUE', kind: 'message' as const, text: 'á'.repeat(900) }))
  const fitted = fitState({ ...phoneView({ run, status: 'finished', approvals: 0 }), messages }, [])
  assert.deepEqual([fitted.prompts, fitted.messages.length > 0], [undefined, true])
})

test('an older server that refuses the offered messages still gets the rest', async () => {
  const states: PhoneState[] = [], waits: (() => void)[] = []
  const phone = createPhone({
    origin: 'https://haszno.test', name: 'gép', key: () => 'k', now: () => 0, later: (fn) => { waits.push(fn); return () => { waits.splice(waits.indexOf(fn), 1) } },
    fetch: (async (_url: string, init: RequestInit) => {
      const { state } = JSON.parse(init.body as string) as { state: PhoneState }
      states.push(state)
      return state.prompts ? new Response('{}', { status: 400 }) : new Response(JSON.stringify({ commands: [], pollSeconds: 3 }))
    }) as typeof fetch,
    view: async () => phoneView({ run, status: 'finished', approvals: 0 }),
    shops: async () => [], picture: () => null, command: async () => undefined, explain: String,
    memory: { device: () => 'd', find: () => undefined, answered: () => [], remember: () => true }, changed: () => undefined, log: () => undefined
  })
  await phone.set(true)
  for (let i = 0; i < 3; i++) { waits.shift()?.(); for (let n = 0; n < 30; n++) await new Promise((done) => setImmediate(done)) }
  assert.deepEqual([states.length, states[0]!.prompts?.length, states[2]!.prompts, states[2]!.summary, phone.status().link], [3, 2, undefined, 'Kész', 'connected'])
  phone.dispose()
})

const PROMPTS = ['Nézd meg a címlapot', 'Írj egy új cikket']

test('what BLUE has done before tmux says that the message is sent stays: its answer, its offers and the end of the run', { skip }, (t) => rig(t, true, async (r) => {
  await endTurn(r)
  await slowEnter(t, r, () => r.call('blue.say', 'Mit nézzek?'), async () => {
    // The owner's words stand before the answer to them.
    assert.deepEqual((await r.state()).run!.messages.at(-1)!.text, 'Mit nézzek?')
    assert.equal((await r.tool('tell_owner', { text: 'Ezeket.', prompts: PROMPTS })).isError, undefined)
  })
  let run = (await r.state()).run!
  assert.deepEqual([run.messages.slice(-2).map((m) => m.text), run.prompts], [['Mit nézzek?', 'Ezeket.'], PROMPTS])
  await endTurn(r)
  await slowEnter(t, r, () => r.call('blue.say', 'Fejezd be'), async () => {
    assert.equal((await r.state()).run!.prompts, undefined)
    assert.equal((await r.tool('finish_run', { summary: 'Kész.' })).isError, undefined)
    await endTurn(r)
  })
  run = (await r.state()).run!
  assert.deepEqual([run.state, run.summary, run.messages.slice(-2).map((m) => m.text)], ['finished', 'Kész.', ['Fejezd be', 'Kész.']])
  // It has answered already: the app does not wait for more.
  await until(t, async () => (await r.state()).run!.agents[0]!.state === 'idle')
  await r.call('blue.say', 'Még valami')
  run = (await r.state()).run!
  assert.deepEqual([run.state, run.summary, run.agents[0]!.state], ['running', null, 'working'])
}))

test('a message BLUE is at work beside counts as unread from the moment it can read it', { skip }, (t) => rig(t, true, async (r) => {
  await slowEnter(t, r, () => r.call('blue.say', 'A láblécet is'), async () => {
    const [refused, why] = await text(r, 'finish_run', { summary: 'Kész.' })
    assert.deepEqual([refused, /came in[^]*A láblécet is/.test(why)], [true, true])
  })
}))

test('a message that surely did not go leaves the run as it was; one that may have gone stays in the chat', { skip }, (t) => rig(t, true, async (r) => {
  await r.tool('finish_run', { summary: 'Kész.', prompts: PROMPTS })
  await endTurn(r)
  await until(t, async () => (await r.state()).run!.agents[0]!.state === 'idle')
  const { messages, prompts, summary, state, agents, unread } = (await r.state()).run!
  assert.deepEqual(prompts, PROMPTS)
  await assert.rejects(slowEnter(t, r, () => r.call('blue.say', 'Még ezt'), async () => undefined, 'exit 1'))
  const now = (await r.state()).run!
  assert.deepEqual([now.messages, now.prompts, now.summary, now.state, now.agents, now.unread], [messages, prompts, summary, state, agents, unread])
  await assert.rejects(slowEnter(t, r, () => r.call('blue.say', 'Még ezt'), async () => undefined, 'kill -9 $$'))
  const then = (await r.state()).run!
  assert.deepEqual([then.messages.at(-1)!.text, then.state, then.prompts], ['Még ezt', 'running', undefined])
}))

test('a turn that ends while a message fails stays ended', { skip }, (t) => rig(t, true, async (r) => {
  const state = async (): Promise<string> => (await r.state()).run!.agents[0]!.state
  assert.equal(await state(), 'working')
  await assert.rejects(slowEnter(t, r, () => r.call('blue.say', 'Még ezt'), async () => {
    await endTurn(r)
    await until(t, async () => await state() === 'idle')
  }, 'exit 1'))
  assert.equal(await state(), 'idle')
}))

test('the phone hears when it is not certain that BLUE got a message; what failed before the Enter surely did not go', { skip }, (t) => rig(t, true, async (r) => {
  const words = async (): Promise<string[]> => (await r.state()).run!.messages.map((m) => m.text)
  // The rig's own message of the phone.
  await slowEnter(t, r, () => r.call('blue.phone', true), async () => undefined, 'kill -9 $$')
  await until(t, () => r.phone.acks.length === 1)
  assert.deepEqual([r.phone.acks[0]!.ok, r.phone.acks[0]!.error], [false, 'Nem biztos, hogy BLUE megkapta. Nézd meg a gépnél, mielőtt újra elküldöd.'])
  assert.ok((await words()).includes('Hogy állsz?'))
  writeFileSync(path.join(r.box, 'stuck'), '')
  const id = '00000000-0000-4000-8000-000000000077'
  r.knobs.inbox.push({ id, kind: 'say', text: 'Ez elakad', shop: null })
  await until(t, () => r.phone.acks.some((a) => a.id === id))
  assert.deepEqual([r.phone.acks.at(-1)!.error, (await words()).includes('Ez elakad')], ['Nem sikerült átadni BLUE-nak. Nézd meg a gépnél.', false])
  rmSync(path.join(r.box, 'stuck'))
  await r.call('blue.phone', false)
}))

test('BLUE may finish the run as soon as it can read the last report, and a worker with a new task is at work', { skip }, (t) => rig(t, true, async (r) => {
  await r.tool('start_agent', { name: 'Főoldal', page: 'home', task: 'Új cím' })
  const worker = (await r.state()).run!.agents[1]!.id
  const state = async (): Promise<string> => (await r.state()).run!.agents[1]!.state
  const report = async (): Promise<void> => { const x = await r.tool('report', { status: 'done', text: 'Kész a cím' }, worker); if (x.isError) throw new Error(x.content[0]!.text) }
  await endTurn(r)
  // A new task given while tmux has not told of the report's Enter yet: it stays at work, and is not closed.
  let next: Promise<unknown> = Promise.resolve()
  await slowEnter(t, r, report, async () => { next = r.tool('message_agent', { name: 'Főoldal', text: 'A képet is' }) })
  await next
  await endTurn(r)
  assert.deepEqual([await state(), /Still at work: Főoldal/.test((await text(r, 'finish_run', { summary: 'Kész.' }))[1])], ['working', true])
  // A report that surely did not get there leaves it at work.
  await assert.rejects(slowEnter(t, r, report, async () => undefined, 'exit 1'))
  assert.equal(await state(), 'working')
  await slowEnter(t, r, report, async () => assert.deepEqual(await text(r, 'finish_run', { summary: 'Kész.' }), [false, 'The owner sees the summary. End your turn.']))
  const run = (await r.state()).run!
  assert.deepEqual([run.state, run.agents[1]!.state], ['finished', 'stopped'])
}))
