import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Chat } from './chat'
import { createPhone, type PhoneState } from './phone'

const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b', C = '00000000-0000-4000-8000-00000000000c'
const DEVICE = '00000000-0000-4000-8000-0000000000dd'
const settle = async (): Promise<void> => { for (let i = 0; i < 30; i++) await new Promise((done) => setImmediate(done)) }
const chat = (text: string): Chat => ({ source: 'record', items: [{ id: 'x', kind: 'agent', text }] })
const panel = (id: string): NonNullable<PhoneState['panels']>[number] => ({ id, name: 'Ablak', state: 'working', kind: 'claude', takes: true, chat: true })
interface Sent { chat?: { device: string; agent: string; chat: Chat }; state?: PhoneState; key: string; signal: AbortSignal }

/** The link with a clock that moves only when told. */
function rig() {
  let now = 0
  let timers: { at: number; fn: () => void }[] = []
  const sent: Sent[] = [], read: string[] = []
  const t = {
    key: 'k1', chats: undefined as unknown, words: new Map<string, string>([[A, 'egy'], [B, 'kettő']]), panels: [panel(A), panel(B)] as NonNullable<PhoneState['panels']>, questions: [] as NonNullable<PhoneState['questions']>,
    reading: (async () => undefined) as (id: string) => Promise<unknown>, status: (async () => 204) as (s: Sent) => Promise<number>, sync: ((_s: PhoneState | undefined) => 200) as (s: PhoneState | undefined) => number,
    sent, read, ups: (): [string, string][] => sent.flatMap((s) => s.chat ? [[s.chat.agent, (s.chat.chat.items[0] as { text: string }).text] as [string, string]] : []), syncs: (): number => sent.filter((s) => !s.chat).length
  }
  const phone = createPhone({
    origin: 'https://haszno.test', name: 'gép', key: () => t.key, now: () => now,
    fetch: (async (url: string, init: RequestInit) => {
      // The held request is phone.test.ts's: here only the syncs and the chats count.
      if (url.endsWith('/api/blue/device/wait')) return new Response(null, { status: 404 })
      const body = init.body ? JSON.parse(init.body as string) as { state?: PhoneState } & NonNullable<Sent['chat']> : undefined
      const s: Sent = { key: (init.headers as Record<string, string>).authorization!.slice(7), signal: init.signal!, ...(url.endsWith('/api/blue/device/chat') ? { chat: body! } : { state: body?.state }) }
      sent.push(s)
      if (s.chat) return new Response(null, { status: await t.status(s) })
      return new Response(JSON.stringify({ commands: [], pollSeconds: 3, ...(t.chats === undefined ? {} : { chats: t.chats }) }), { status: t.sync(s.state) })
    }) as typeof fetch,
    later: (fn, ms) => { const timer = { at: now + ms, fn }; timers.push(timer); return () => { timers = timers.filter((x) => x !== timer) } },
    view: async () => ({ status: 'running', shop: null, goal: 'cél', summary: null, agents: [], messages: [], approvals: 0, asks: [], panels: t.panels, questions: t.questions }),
    picture: () => null, shops: async () => [], command: async () => undefined, explain: () => '',
    chat: async (_key, id) => { read.push(id); await t.reading(id); const text = t.words.get(id); return text === undefined ? null : chat(text) },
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
  return Object.assign(t, { phone, pass, /** The computer sleeps: no timer runs. */ sleep: (ms: number): void => { now += ms }, on: async (): Promise<void> => { await phone.set(true); await pass(0) } })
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

test('too many in a minute, a fault of the server or no network means the next sync, never sooner, and the link stays', async () => {
  for (const [status, perSync] of [[429, 1], [0, 1], [503, 2], [500, 2]] as const) {
    const t = rig()
    t.chats = [A, B]
    t.status = async () => { if (!status) throw new Error('nincs hálózat'); return status }
    await t.on()
    await t.pass(2900)
    assert.equal(t.ups().length, perSync, String(status))
    await t.pass(100 + 4 * 3000)
    assert.deepEqual([t.ups().length, t.syncs(), t.phone.status()], [6 * perSync, 6, { link: 'connected', note: null }], String(status))
    t.status = async () => 204
    await t.pass(3000)
    assert.deepEqual(t.ups().slice(-2), [[A, 'egy'], [B, 'kettő']])
    await t.pass(3000)
    assert.equal(t.ups().length, 6 * perSync + 2)
  }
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
    await t.pass(3000)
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

test('an even older server gets neither the chats nor what it does not know otherwise', async () => {
  const t = rig()
  t.questions = [{ id: B, agent: A, name: 'Ablak', kind: 'question', text: 'Kék?' }]
  t.sync = (s) => s && /"(?:chat|agent|takes|kind":"claude)"/.test(JSON.stringify([s.panels, s.questions])) ? 400 : 200
  await t.on()
  assert.deepEqual([t.syncs(), t.sent.at(-1)!.state!.panels, t.sent.at(-1)!.state!.questions], [4, [{ name: 'Ablak', state: 'working' }, { name: 'Ablak', state: 'working' }], [{ id: B, name: 'Ablak', kind: 'question', text: 'Kék?' }]])
})
