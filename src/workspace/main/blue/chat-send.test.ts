import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Chat } from './chat'
import { createPhone, type PhoneState } from './phone'

const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b', C = '00000000-0000-4000-8000-00000000000c'
const DEVICE = '00000000-0000-4000-8000-0000000000dd'
const settle = async (): Promise<void> => { for (let i = 0; i < 30; i++) await new Promise((done) => setImmediate(done)) }
const chat = (text: string): Chat => ({ source: 'record', items: [{ id: 'x', kind: 'agent', text }] })
const panel = (id: string): NonNullable<PhoneState['panels']>[number] => ({ id, name: 'Ablak', state: 'working', kind: 'claude', takes: true, chat: true })
interface Sent { chat?: { device: string; agent: string; before?: string; chat: Chat }; state?: PhoneState; key: string; signal: AbortSignal }

/** The link with a clock that moves only when told. */
function rig() {
  let now = 0
  let timers: { at: number; fn: () => void }[] = []
  const sent: Sent[] = [], read: string[] = []
  /** The waits the server holds: they carry nothing and are no sync. */
  const held: { at: number; end: (body: unknown) => void }[] = []
  const t = {
    key: 'k1', poll: 3, /** Of the server's answer. */ takes: {} as object, /** Beside the words. */ steps: [] as Chat['items'], pulls: undefined as PhoneState['pulls'], chats: undefined as unknown, older: undefined as unknown, /** What is said to be before a chat. */ mark: undefined as string | undefined, words: new Map<string, string>([[A, 'egy'], [B, 'kettő']]), panels: [panel(A), panel(B)] as NonNullable<PhoneState['panels']>, questions: [] as NonNullable<PhoneState['questions']>,
    reading: (async () => undefined) as (id: string) => Promise<unknown>, status: (async () => 204) as (s: Sent) => Promise<number>, sync: ((_s: PhoneState | undefined) => 200) as (s: PhoneState | undefined) => number,
    sent, read, held, now: () => now, /** The owner opens these on the phone: the server calls the computer. */ opens: async (...ids: string[]): Promise<void> => { t.chats = ids; held.at(-1)!.end({ now: true }); await pass(0) }, ups: (): [string, string][] => sent.flatMap((s) => s.chat ? [[s.chat.agent, (s.chat.chat.items[0] as { text: string }).text] as [string, string]] : []), syncs: (): number => sent.filter((s) => !s.chat).length
  }
  const phone = createPhone({
    origin: 'https://haszno.test', name: 'gép', key: () => t.key, now: () => now,
    fetch: (async (url: string, init: RequestInit) => {
      if (url.endsWith('/api/blue/device/wait')) return new Promise<Response>((done, fail) => {
        init.signal!.addEventListener('abort', () => fail(init.signal!.reason as Error))
        held.push({ at: now, end: (body) => done(Response.json(body)) })
      })
      const body = init.body ? JSON.parse(init.body as string) as { state?: PhoneState } & NonNullable<Sent['chat']> : undefined
      const s: Sent = { key: (init.headers as Record<string, string>).authorization!.slice(7), signal: init.signal!, ...(url.endsWith('/api/blue/device/chat') ? { chat: body! } : { state: body?.state }) }
      sent.push(s)
      if (s.chat) return new Response(null, { status: await t.status(s) })
      return new Response(JSON.stringify({ commands: [], pollSeconds: t.poll, ...t.takes, ...(t.chats === undefined ? {} : { chats: t.chats }), ...(t.older === undefined ? {} : { older: t.older }) }), { status: t.sync(s.state) })
    }) as typeof fetch,
    later: (fn, ms) => { const timer = { at: now + ms, fn }; timers.push(timer); return () => { timers = timers.filter((x) => x !== timer) } },
    view: async () => ({ status: 'running', shop: null, goal: 'cél', summary: null, agents: [], messages: [], approvals: 0, asks: [], panels: t.panels, questions: t.questions, ...(t.pulls ? { pulls: t.pulls } : {}) }),
    picture: () => null, shops: async () => [], command: async () => undefined, explain: () => '',
    chat: async (_key, id, before) => { read.push(before ? `${id} < ${before}` : id); await t.reading(id); const text = before ? `előtte: ${before}` : t.words.get(id); return text === undefined ? null : { ...chat(text), ...(t.steps.length ? { items: [...chat(text).items, ...t.steps] } : {}), ...(t.mark ? { more: true as const, before: t.mark } : {}) } },
    memory: { device: () => DEVICE, find: () => undefined, answered: () => [], remember: () => true }, changed: () => undefined, log: () => undefined
  })
  const pass = async (ms: number): Promise<void> => {
    const end = now + ms
    for (;;) {
      await settle()
      const next = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0]
      if (!next) break
      timers = timers.filter((x) => x !== next)
      now = Math.max(now, next.at)
      next.fn()
    }
    now = end
    await settle()
  }
  return Object.assign(t, { phone, pass, /** Until the clock says so. */ until: (at: number): Promise<void> => pass(at - now), /** The computer sleeps: no timer runs. */ sleep: (ms: number): void => { now += ms }, on: async (): Promise<void> => { await phone.set(true); await pass(0) } })
}

test('a chat goes up only while it is wanted, and only when it is different from the last time', async () => {
  const t = rig()
  await t.on()
  assert.deepEqual([t.read, t.ups()], [[], []])
  t.chats = [A]
  await t.pass(3000)
  assert.deepEqual(t.ups(), [[A, 'egy']])
  assert.deepEqual(t.sent.at(-1)!.chat, { device: DEVICE, agent: A, chat: chat('egy') })
  await t.pass(6000)
  assert.equal(t.ups().length, 1)
  t.words.set(A, 'egy és fél')
  await t.pass(3000)
  assert.deepEqual(t.ups(), [[A, 'egy'], [A, 'egy és fél']])
  // Opened again later: the server may not have it any more.
  t.chats = undefined
  await t.pass(3000)
  t.chats = [A, B]
  await t.pass(3000)
  assert.deepEqual(t.ups().slice(2), [[A, 'egy és fél'], [B, 'kettő']])
})

test('only ids of panels the phone was offered are read, at most three', async () => {
  const t = rig()
  t.panels = [panel(A), { ...panel(B), chat: undefined }]
  t.chats = ['x', 5, B, C, B, A]
  await t.on()
  assert.deepEqual(t.read, [])
  t.chats = [5, '../a', B, C, A]
  await t.pass(3000)
  assert.deepEqual(t.read, [A])
  t.chats = 'x'
  await t.pass(3000)
  assert.deepEqual(t.read, [A])
})

test('a chat opened on the phone goes up as soon as the server calls, also the fifth one after another', async () => {
  const t = rig()
  await t.on()
  await t.pass(10_000)
  for (const [i, id] of [A, B, A, B, A].entries()) {
    const at = t.now()
    await t.opens(id)
    assert.deepEqual([t.ups().length, t.ups().at(-1)![0], t.now()], [i + 1, id, at])
    // The next call is waited for from now on, with no pause.
    assert.equal(t.held.at(-1)!.at, at, String(i))
    await t.pass(2500)
  }
  // The pages the owner asks for one after another come the same way.
  for (const before of ['m1', 'm2', 'm3']) {
    const at = t.now()
    t.older = [{ agent: A, before }]
    await t.opens(A)
    assert.deepEqual([t.ups().at(-1)![1], t.now(), t.held.at(-1)!.at], [`előtte: ${before}`, at, at])
    t.older = []
    await t.pass(2500)
  }
  // Tabs that take each other's turn, as fast as the network: the pauses hold.
  const before = t.syncs(), since = t.now()
  for (let i = 0; i < 300; i++) {
    const last = t.held.length
    await t.opens(i % 2 ? A : B)
    if (t.held.length === last) await t.pass(200)
  }
  const [syncs, seconds] = [t.syncs() - before, (t.now() - since) / 1000]
  assert.ok(seconds > 30 && syncs < 1.5 * seconds, `${syncs} in ${seconds} s`)
})

test('one opened while another is on its way follows it at once', async () => {
  const t = rig()
  let finish!: (status: number) => void
  t.status = () => new Promise((done) => { finish = done })
  await t.on()
  await t.opens(A)
  await t.opens(B, A)
  assert.deepEqual(t.ups().map(([id]) => id), [A])
  t.status = async () => 204
  finish(503)
  await t.pass(0)
  assert.deepEqual(t.ups().map(([id]) => id), [A, B, A])
  t.older = []
  t.status = () => new Promise((done) => { finish = done })
  t.words.set(B, 'új')
  await t.pass(3000)
  t.older = [{ agent: A, before: 'm1' }]
  await t.opens(B, A)
  t.status = async () => 204
  finish(204)
  await t.pass(0)
  assert.deepEqual(t.ups().slice(3), [[B, 'új'], [A, 'előtte: m1']])
  // Not when the owner has taken the words back meanwhile.
  const u = rig()
  u.status = (s) => new Promise((_done, fail) => { s.signal.addEventListener('abort', () => fail(new Error('aborted'))) })
  await u.on()
  await u.opens(A)
  await u.opens(B, A)
  u.panels = u.panels.map((p) => ({ ...p, chat: undefined }))
  u.phone.withdraw()
  await u.pass(0)
  assert.deepEqual([u.ups().length, u.read], [1, [A]])
})

test('a slow chat holds up no sync, and there is one at a time', async () => {
  const t = rig()
  let finish!: (status: number) => void
  t.status = () => new Promise((done) => { finish = done })
  t.chats = [A, B]
  await t.on()
  await t.pass(12_000)
  assert.deepEqual([t.ups().length, t.syncs()], [1, 5])
  t.status = async () => 204
  finish(204)
  await t.pass(0)
  assert.deepEqual(t.ups().map(([id]) => id), [A, B])
})

test('an older server is not asked again for an hour; one nobody looks at any more is forgotten', async () => {
  const t = rig()
  t.chats = [A]
  t.status = async () => 404
  await t.on()
  await t.pass(30 * 60_000)
  assert.equal(t.ups().length, 1)
  t.status = async () => 409
  await t.pass(31 * 60_000)
  const before = t.ups().length
  assert.ok(before > 1)
  t.status = async () => 204
  await t.pass(3000)
  assert.equal(t.ups().length, before + 1)
  await t.pass(3000)
  assert.equal(t.ups().length, before + 1)
})

test('after too many in a minute, a fault of the server or no network the next one waits, longer each time, and the link stays', async () => {
  for (const [status, perRound] of [[429, 1], [0, 1], [503, 2], [500, 2]] as const) {
    const t = rig()
    t.chats = [A, B]
    t.status = async () => { if (!status) throw new Error('nincs hálózat'); return status }
    await t.on()
    // It waits 5, 10, 20 and from then on 30 seconds, and goes with the sync after that.
    for (const [at, rounds] of [[3000, 1], [6000, 2], [15_000, 2], [18_000, 3], [36_000, 3], [39_000, 4], [66_000, 4], [69_000, 5], [99_000, 6]] as const) {
      await t.until(at)
      assert.equal(t.ups().length, rounds * perRound, `${status} ${at}`)
    }
    assert.deepEqual([t.syncs(), t.phone.status()], [34, { link: 'connected', note: null }])
    t.status = async () => 204
    await t.until(129_000)
    assert.deepEqual(t.ups().slice(6 * perRound), [[A, 'egy'], [B, 'kettő']])
    // It went well: the next fault waits only a little again.
    t.status = async () => 503
    t.words.set(A, 'más')
    await t.until(132_000)
    await t.until(138_000)
    assert.equal(t.ups().length, 6 * perRound + 4)
  }
  // One the owner has just opened does not wait for that.
  const t = rig()
  t.chats = [A]
  t.status = async () => 503
  await t.on()
  await t.until(20_000)
  const before = t.ups().length
  t.status = async () => 204
  t.chats = [B]
  await t.until(21_000)
  assert.deepEqual(t.ups().slice(before), [[B, 'kettő']])
})

test('what the server may have deleted goes up again, though it did not change', async () => {
  // Any answer but "stored" after one that was stored.
  for (const status of [409, 503, 429]) {
    const t = rig()
    t.chats = [A]
    await t.on()
    t.status = async () => status
    t.words.set(A, 'más')
    await t.pass(3000)
    t.status = async () => 204
    t.words.set(A, 'egy')
    await t.pass(6000)
    assert.deepEqual(t.ups().map(([, text]) => text), ['egy', 'más', 'egy'], String(status))
  }
  // Missing from one answer of the sync.
  const t = rig()
  t.chats = [A, B]
  await t.on()
  t.chats = [B]
  await t.pass(3000)
  t.chats = [A, B]
  await t.pass(3000)
  assert.deepEqual(t.ups().map(([id]) => id), [A, B, A])
  // The computer slept for longer than a minute; a shorter pause changes nothing.
  t.sleep(50_000)
  await t.pass(0)
  assert.equal(t.ups().length, 3)
  t.sleep(3 * 3_600_000)
  await t.pass(0)
  assert.deepEqual(t.ups().slice(3).map(([id]) => id), [A, B])
})

test('what is refused for what it is waits until it has changed, or a minute, and holds up no other', async () => {
  const other = rig()
  other.chats = [A, B]
  other.status = async (s) => s.chat!.agent === A ? 413 : 204
  await other.on()
  await other.pass(57_000)
  assert.deepEqual(other.ups(), [[A, 'egy'], [B, 'kettő']])
  other.words.set(A, 'rövid')
  await other.pass(3000)
  assert.equal(other.ups().length, 3)
  await other.pass(60_000)
  assert.deepEqual(other.ups().slice(3), [[A, 'rövid']])
  // No chat at the moment, or a reading that fails: nothing goes, and the next one has its turn.
  const none = rig()
  none.chats = [A, B]
  none.reading = async (id) => { if (id === A) throw new Error('nincs') }
  await none.on()
  assert.deepEqual(none.ups(), [[B, 'kettő']])
})

test('switched off, closed, or with another key while a chat is read or on its way: nothing more goes up', async () => {
  for (const what of ['off', 'key', 'closed'] as const) {
    const t = rig()
    const stop = async (): Promise<void> => { if (what === 'off') void t.phone.set(false); else if (what === 'key') t.key = 'k2'; else t.phone.dispose(); await settle() }
    let go!: () => void
    t.reading = () => new Promise<void>((done) => { go = done })
    t.chats = [A]
    await t.on()
    assert.deepEqual(t.read, [A])
    await stop()
    go()
    await t.pass(0)
    assert.deepEqual(t.ups(), [], what)

    const u = rig()
    u.status = (s) => new Promise((_done, fail) => { s.signal.addEventListener('abort', () => fail(new Error('aborted'))) })
    u.chats = [A, B]
    await u.on()
    const up = u.sent.find((s) => s.chat)!
    if (what === 'off') await u.phone.set(false)
    else if (what === 'key') { u.key = 'k2'; u.chats = undefined; await u.pass(3000) } else u.phone.dispose()
    await settle()
    assert.deepEqual([up.signal.aborted, u.ups().length], [true, 1], what)
  }
})

test('when the owner takes the words back, a chat on its way stops and the server hears of it at once, also when it is rarely asked', async () => {
  const t = rig()
  t.status = (s) => new Promise((_done, fail) => { s.signal.addEventListener('abort', () => fail(new Error('aborted'))) })
  t.chats = [A]
  t.poll = 60
  await t.on()
  const up = t.sent.find((s) => s.chat)!
  assert.equal(up.signal.aborted, false)
  t.panels = [{ ...panel(A), chat: undefined }]
  t.phone.withdraw()
  await t.pass(0)
  assert.deepEqual([up.signal.aborted, t.syncs(), t.sent.at(-1)!.state!.panels![0]!.chat], [true, 2, undefined])
  // One the server does not want any more, or the last state did not offer, stops with that sync too.
  t.panels = [panel(A), panel(B)]
  t.poll = 3
  await t.pass(60_000)
  const next = t.sent.filter((s) => s.chat).at(-1)!
  assert.deepEqual([next === up, next.signal.aborted], [false, false])
  t.chats = [B]
  t.status = async () => 204
  await t.pass(6000)
  assert.deepEqual([next.signal.aborted, t.ups().at(-1)], [true, [B, 'kettő']])
  // While a sync is under way that still says the old thing: another follows it at once.
  const u = rig()
  u.poll = 60
  await u.on()
  u.sync = () => { u.sync = () => 200; u.panels = [{ ...panel(A), chat: undefined }]; u.phone.withdraw(); return 200 }
  await u.pass(60_000)
  assert.deepEqual([u.syncs(), u.sent.at(-1)!.state!.panels!.map((p) => p.chat)], [3, [undefined]])
  // Switched off altogether nothing starts because of it.
  await u.phone.set(false)
  const before = u.sent.length
  u.phone.withdraw()
  await u.pass(120_000)
  assert.equal(u.sent.length, before)
})

test('the marks go only to a server that knows them, and a page that is asked for goes before the chats', async () => {
  const t = rig()
  t.chats = [A]
  t.mark = 'm-9'
  await t.on()
  // An older server would refuse the whole chat.
  assert.deepEqual(t.sent.at(-1)!.chat!.chat, { ...chat('egy'), more: true })
  t.older = []
  await t.pass(3000)
  assert.deepEqual(t.sent.at(-1)!.chat, { device: DEVICE, agent: A, chat: { ...chat('egy'), more: true, before: 'm-9' } })
  t.older = [{ agent: A, before: 'm-9' }]
  t.words.set(A, 'egy és fél')
  await t.pass(3000)
  assert.deepEqual(t.sent.filter((s) => s.chat).slice(-2).map((s) => [s.chat!.before, (s.chat!.chat.items[0] as { text: string }).text]), [['m-9', 'előtte: m-9'], [undefined, 'egy és fél']])
  // Asked for once more, it goes once more.
  await t.pass(3000)
  assert.equal(t.ups().at(-1)![1], 'előtte: m-9')
  // The server was put back to an older one: the chat goes again as that takes it.
  t.older = undefined
  await t.pass(3000)
  assert.deepEqual(t.sent.filter((s) => s.chat).at(-1)!.chat, { device: DEVICE, agent: A, chat: { ...chat('egy és fél'), more: true } })
})

test('only a page of a chat that is wanted now is read, for a mark of the agreed shape; a refused one waits a minute', async () => {
  const t = rig()
  const pages = (): string[] => t.read.filter((id) => id.includes('<'))
  t.chats = [A]
  t.panels = [panel(A), { ...panel(B), chat: undefined }]
  t.older = [null, 5, { agent: 'x', before: 'm' }, { agent: A }, { agent: A, before: '../a' }, { agent: A, before: 'x'.repeat(65) }]
  await t.on()
  t.older = [{ agent: B, before: 'm' }, { agent: C, before: 'm' }]
  await t.pass(3000)
  t.older = 'm'
  await t.pass(3000)
  assert.deepEqual([pages(), t.ups()], [[], [[A, 'egy']]])
  t.older = [{ agent: A, before: 'm1' }]
  t.status = async (s) => s.chat!.before ? 413 : 204
  await t.pass(51_000)
  assert.deepEqual(pages(), [`${A} < m1`])
  // Another one has its turn, and the first again after its minute.
  t.older = [{ agent: A, before: 'm2' }]
  await t.pass(3000)
  t.older = [{ agent: A, before: 'm1' }]
  await t.pass(12_000)
  assert.deepEqual(pages(), [`${A} < m1`, `${A} < m2`, `${A} < m1`])
})

test('with a new key the same chat goes up again, under that key', async () => {
  const t = rig()
  t.chats = [A]
  await t.on()
  t.key = 'k2'
  await t.pass(6000)
  assert.deepEqual(t.sent.filter((s) => s.chat).map((s) => s.key), ['k1', 'k2'])
})

test('a server that does not know the chats yet loses only these two fields, for an hour', async () => {
  const t = rig()
  t.questions = [{ id: B, agent: A, name: 'Ablak', kind: 'permission', text: 'Fusson?', options: [{ key: '1', label: 'Igen' }] }]
  t.sync = (s) => s && /"(?:chat|agent)":/.test(JSON.stringify([s.panels, s.questions])) ? 400 : 200
  t.chats = [A]
  await t.on()
  const { panels, questions } = t.sent.at(-1)!.state!
  assert.deepEqual([t.syncs(), panels![0], questions![0]], [2, { id: A, name: 'Ablak', state: 'working', kind: 'claude', takes: true }, { id: B, name: 'Ablak', kind: 'permission', text: 'Fusson?', options: [{ key: '1', label: 'Igen' }] }])
  assert.deepEqual(t.ups(), [])
  t.sync = () => 200
  await t.pass(30 * 60_000)
  assert.deepEqual(t.ups(), [])
  await t.pass(31 * 60_000)
  assert.deepEqual(t.ups(), [[A, 'egy']])
  assert.equal(t.sent.filter((s) => s.state).at(-1)!.state!.questions![0]!.agent, A)
})

test('the chats are not blamed for another field the server refuses, only when they are refused themselves too', async () => {
  const t = rig()
  t.pulls = [{ title: 'rossz' }] as unknown as PhoneState['pulls']
  t.chats = [A]
  t.sync = (s) => s?.pulls ? 400 : 200
  await t.on()
  // The app leaves out the chats alone, then each of the other new fields (OLDER in phone.ts).
  assert.deepEqual([t.syncs(), t.sent.filter((s) => s.state).at(-1)!.state!.panels![0]!.chat, t.ups()], [5, true, [[A, 'egy']]])
  t.words.set(A, 'más')
  await t.pass(30 * 60_000)
  assert.equal(t.ups().length, 2)
  // A server that knows neither.
  const old = rig()
  old.pulls = t.pulls
  old.chats = [A]
  old.sync = (s) => s?.pulls || s?.panels?.some((p) => p.chat) ? 400 : 200
  await old.on()
  assert.deepEqual([old.syncs(), old.sent.at(-1)!.state!.panels![0]!.chat], [10, undefined])
  await old.pass(30 * 60_000)
  assert.equal(old.sent.filter((s) => s.state).length, 10)
  assert.deepEqual(old.ups(), [])
})

test('an even older server gets neither the chats nor what it does not know otherwise', async () => {
  const t = rig()
  t.questions = [{ id: B, agent: A, name: 'Ablak', kind: 'question', text: 'Kék?' }]
  t.sync = (s) => s && /"(?:chat|agent|takes|kind":"claude)"/.test(JSON.stringify([s.panels, s.questions])) ? 400 : 200
  await t.on()
  assert.deepEqual([t.syncs(), t.sent.at(-1)!.state!.panels, t.sent.at(-1)!.state!.questions], [6, [{ name: 'Ablak', state: 'working' }, { name: 'Ablak', state: 'working' }], [{ id: B, name: 'Ablak', kind: 'question', text: 'Kék?' }]])
})

test('the file of an edit goes only to a server that has said it takes it, and to no other key\'s', async () => {
  const t = rig(), bare = { id: 'e', kind: 'tool' as const, tool: 'Edit', title: 'Turn.json', state: 'done' as const, added: 1 }
  t.steps = [{ ...bare, file: 'abcdefabcdef', folder: 'web' }, { ...bare, id: 'h', helpers: true }]
  t.chats = [A]
  await t.on()
  await t.pass(3000)
  assert.deepEqual(t.sent.filter((s) => s.chat).at(-1)!.chat!.chat.items.slice(1), [bare, { ...bare, id: 'h' }])
  t.takes = { files: true }
  await t.pass(6000)
  assert.deepEqual(t.sent.filter((s) => s.chat).at(-1)!.chat!.chat.items.slice(1), t.steps)
  t.takes = {}
  t.key = 'k2'
  await t.pass(10_000)
  assert.equal(t.sent.filter((s) => s.chat).at(-1)!.key, 'k2')
  assert.deepEqual(t.sent.filter((s) => s.chat).at(-1)!.chat!.chat.items.slice(1), [bare, { ...bare, id: 'h' }])
})
