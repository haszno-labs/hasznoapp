import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import type { BlueMessage, BlueRun, BlueState, WorkspaceMainContext } from '../../types'
import { ok, parseRpc, type ToolResult } from './gate'
import { installBlue } from './index'
import { BLUE_ID, parseSaved, type PhoneHandled } from './logic'
import { createPhone, fitState, parseCommand, KEPT_HERE, phoneDetails, phoneView, type PhoneView, PICTURE_HERE, VIDEO_HERE, type PhoneCommand, type PhoneState, stepWords } from './phone'

const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b'
const DEVICE = '00000000-0000-4000-8000-0000000000dd'
const say = (id: string, text = 'Szia'): PhoneCommand => ({ id, kind: 'say', text, shop: null })
const answer = (commands: unknown[] = [], pollSeconds: unknown = 3): Response => new Response(JSON.stringify({ commands, pollSeconds }), { status: 200 })
const settle = async (): Promise<void> => { for (let i = 0; i < 30; i++) await new Promise((done) => setImmediate(done)) }

interface Sent { method: string; url: string; key: string; body: { device: { id: string }; state?: PhoneState; acks: { id: string; ok: boolean; error?: string }[] } }

/** The loop with a clock that moves only when told, and a server that answers what the test says. */
function rig(disk: PhoneHandled[] = []) {
  let now = 0
  let timers: { at: number; fn: () => void }[] = []
  const sent: Sent[] = []
  /** The waits the server was asked to hold; end answers one. Without `waits` the server is an older one that knows none. */
  const held: { at: number; key: string; signal: AbortSignal; end: (body: unknown, status?: number) => void }[] = []
  const ran: { id: string; written: PhoneHandled | undefined }[] = []
  // Declared before the loop that reads them.
  const knobs: { waits: boolean; key: string | null; goal: string; respond: (s: Sent) => Response | Promise<Response>; command: (c: PhoneCommand, alive: () => boolean) => Promise<void>; messages: PhoneView['messages']; takesFiles?: true; takesMorePictures?: true; more?: Partial<PhoneState>; panels?: PhoneState['panels']; questions?: PhoneState['questions']; tries?: PhoneState['tries']; workflow?: PhoneState['workflow']; app?: PhoneState['app']; ideas?: PhoneState['ideas']; pulls?: PhoneState['pulls']; work?: PhoneState['work']; repos?: PhoneState['repos']; commands?: PhoneState['commands']; picture: { data: string; caption: string } | null } =
    { waits: false, messages: [], picture: { data: 'AAAA', caption: 'Felirat' }, key: 'k1', goal: 'cél', respond: () => answer(), command: async () => undefined }
  const phone = createPhone({
    origin: 'https://haszno.test', name: 'gép',
    key: () => knobs.key,
    fetch: (async (url: string, init: RequestInit) => {
      assert.equal(init.redirect, 'error')
      if (url.endsWith('/api/blue/device/wait')) {
        assert.deepEqual([init.method, init.body], ['POST', undefined])
        return new Promise<Response>((done, fail) => {
          init.signal!.addEventListener('abort', () => fail(init.signal!.reason as Error))
          const end = (body: unknown, status = 200): void => done(new Response(JSON.stringify(body), { status }))
          held.push({ at: now, key: (init.headers as Record<string, string>).authorization.slice(7), signal: init.signal!, end })
          if (!knobs.waits) end({}, 404)
        })
      }
      const s: Sent = { method: init.method!, url, key: (init.headers as Record<string, string>).authorization.slice(7), body: init.body ? JSON.parse(init.body as string) as Sent['body'] : undefined as never }
      sent.push(s)
      return knobs.respond(s)
    }) as typeof fetch,
    now: () => now,
    later: (fn, ms) => { const timer = { at: now + ms, fn }; timers.push(timer); return () => { timers = timers.filter((x) => x !== timer) } },
    view: async (_key, listed) => ({ status: 'running', shop: null, goal: knobs.goal, summary: null, agents: [], messages: knobs.messages, approvals: 0, asks: [], ...knobs.more, ...(knobs.panels ? { panels: knobs.panels } : {}), ...(knobs.questions ? { questions: knobs.questions } : {}), ...(knobs.tries ? { tries: knobs.tries } : {}), ...(knobs.takesFiles ? { takesFiles: knobs.takesFiles } : {}), ...(knobs.takesMorePictures ? { takesMorePictures: knobs.takesMorePictures } : {}), ...(knobs.workflow ? { workflow: knobs.workflow } : {}), ...(knobs.app ? { app: knobs.app } : {}), ...(knobs.ideas ? { ideas: knobs.ideas } : {}), ...(knobs.pulls ? { pulls: knobs.pulls } : {}), ...(knobs.work ? { work: knobs.work } : {}), ...(knobs.repos ? { repos: knobs.repos } : {}), ...(listed && knobs.commands ? { commands: knobs.commands } : {}) }),
    picture: () => knobs.picture,
    shops: async () => { throw new Error('no list today') },
    command: async (c, alive) => { ran.push({ id: c.id, written: disk.find((h) => h.id === c.id) }); await knobs.command(c, alive) },
    explain: (err) => (err as Error).message,
    memory: {
      device: () => DEVICE,
      find: (id) => disk.find((h) => h.id === id),
      answered: () => disk.filter((h) => h.ok !== null),
      remember: (h) => { const at = disk.findIndex((x) => x.id === h.id); if (at < 0) disk.push({ ...h }); else disk[at] = { ...h }; return true }
    },
    changed: () => undefined,
    log: () => undefined
  })
  const pass = async (ms: number): Promise<void> => {
    const end = now + ms
    for (;;) {
      await settle()
      const next = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0]
      if (!next) break
      timers = timers.filter((x) => x !== next)
      now = next.at
      next.fn()
    }
    now = end
    await settle()
  }
  const t = Object.assign(knobs, { sent, held, ran, disk, phone, pass, on: async (): Promise<void> => { await phone.set(true); await pass(0) } })
  return t
}

test('a command is written down before it runs, runs once over a restart, and only its answer is repeated', async () => {
  const first = rig()
  first.respond = () => answer([say(A)])
  await first.on()
  assert.deepEqual(first.ran, [{ id: A, written: { id: A, ok: null } }])
  await first.pass(3000)
  assert.deepEqual(first.sent[1].body.acks, [{ id: A, ok: true }])
  await first.pass(3000)
  assert.equal(first.ran.length, 1)
  assert.deepEqual(first.sent[2].body.acks, [{ id: A, ok: true }])
  first.phone.dispose()

  const saved = parseSaved(JSON.stringify({ version: 1, phone: true, phoneDevice: DEVICE, phoneHandled: first.disk }))
  assert.deepEqual([saved.phone, saved.phoneDevice, saved.phoneHandled], [true, DEVICE, [{ id: A, ok: true }]])
  const second = rig(saved.phoneHandled)
  second.respond = () => answer([say(A)])
  await second.on()
  await second.pass(3000)
  assert.equal(second.ran.length, 0)
  assert.deepEqual(second.sent[1].body.acks, [{ id: A, ok: true }])
})

test('a command fetched before the computer slept does not start hours later', async () => {
  const t = rig()
  let finish!: () => void
  t.command = () => new Promise<void>((done) => { finish = done })
  t.respond = () => answer([say(A), say(B)])
  await t.on()
  t.respond = () => answer()
  await t.pass(3 * 3_600_000)
  finish()
  await t.pass(3000)
  assert.deepEqual(t.ran.map((r) => r.id), [A])
  assert.match(t.disk.find((h) => h.id === B)!.error!, /lejárt/)
})

test('an answer that was not given before the app closed goes with the first sync', async () => {
  const t = rig([{ id: A, ok: true }, { id: B, ok: null }])
  await t.on()
  assert.deepEqual(t.sent[0].body.acks, [{ id: A, ok: true }])
})

test('after a failed sync the state is sent again, though it did not change', async () => {
  const t = rig()
  await t.on()
  t.respond = () => new Response('', { status: 500 })
  await t.pass(3000)
  assert.equal(t.sent[1].body.state, undefined)
  t.respond = () => answer()
  await t.pass(60_000)
  assert.equal(t.sent[2].body.state?.goal, 'cél')
})

test('a command the app stopped in the middle of is answered as failed, not run again', async () => {
  const t = rig([{ id: A, ok: null }])
  t.respond = () => answer([say(A)])
  await t.on()
  await t.pass(3000)
  assert.equal(t.ran.length, 0)
  assert.equal(t.sent[1].body.acks[0].ok, false)
})

test('a failed command answers with its error; a stop overtakes what has not started', async () => {
  const t = rig()
  t.command = async (c) => { if (c.id === A) throw new Error('BLUE épp indul.') }
  t.respond = () => answer([say(A)])
  await t.on()
  t.respond = () => answer()
  await t.pass(3000)
  assert.deepEqual(t.sent[1].body.acks, [{ id: A, ok: false, error: 'BLUE épp indul.' }])

  const u = rig()
  u.respond = () => answer([say(A), { id: B, kind: 'stop', text: '', shop: null }])
  await u.on()
  assert.deepEqual(u.ran.map((r) => r.id), [B])
  assert.equal(u.disk.find((h) => h.id === A)!.ok, false)
})

test('an answer for a key that is gone delivers nothing, and the new key starts clean', async () => {
  const t = rig()
  await t.on()
  let release!: (r: Response) => void
  t.respond = () => new Promise<Response>((done) => { release = done })
  await t.pass(3000)
  t.key = 'k2'
  t.respond = () => answer()
  release(answer([say(A)]))
  await t.pass(0)
  assert.deepEqual([t.ran.length, t.disk.length], [0, 0])
  const last = t.sent.at(-1)!
  assert.deepEqual([last.key, last.body.state?.goal], ['k2', 'cél'])
})

test('a command waiting its turn is dropped when the key changes', async () => {
  const t = rig()
  let finish!: () => void
  t.command = () => new Promise<void>((done) => { finish = done })
  t.respond = () => answer([say(A), say(B)])
  await t.on()
  t.key = 'k2'
  t.respond = () => answer()
  finish()
  await t.pass(3000)
  assert.deepEqual(t.ran.map((r) => r.id), [A])
  assert.equal(t.disk.some((h) => h.id === B), false)
  assert.equal(t.sent.some((s) => s.key === 'k2' && s.body.acks.length > 0), false)
})

test('switched off while a request is under way: nothing is delivered, and the link is removed after it', async () => {
  const t = rig()
  await t.on()
  let release!: (r: Response) => void
  t.respond = () => new Promise<Response>((done) => { release = done })
  await t.pass(3000)
  const off = t.phone.set(false)
  await settle()
  assert.equal(t.sent.filter((s) => s.method === 'DELETE').length, 0)
  t.respond = () => new Response(null, { status: 204 })
  release(answer([say(A)]))
  await off
  await t.pass(120_000)
  assert.equal(t.ran.length, 0)
  assert.equal(t.sent.at(-1)!.url, `https://haszno.test/api/blue/device?id=${DEVICE}`)
  assert.deepEqual([t.sent.length, t.phone.status().link], [3, 'off'])
})

test('switched off when haszno.com cannot be told: it says that what is kept there may stay', async () => {
  for (const cut of [(t: ReturnType<typeof rig>) => { t.key = null }, (t: ReturnType<typeof rig>) => { t.respond = () => { throw new Error('offline') } }]) {
    const t = rig()
    await t.on()
    cut(t)
    await t.phone.set(false)
    assert.equal(t.phone.status().link, 'off')
    assert.match(t.phone.status().note ?? '', /legfeljebb 10 napig maradhat meg/)
    // Once it can be told, the note goes.
    t.key = 'haszno_kulcs'
    t.respond = () => answer()
    await t.on()
    t.respond = () => new Response(null, { status: 204 })
    await t.phone.set(false)
    assert.deepEqual([t.sent.at(-1)!.method, t.phone.status().note ?? null], ['DELETE', null])
  }
})

test('a server that knows the panels but not what they work on keeps the panels', async () => {
  const t = rig()
  t.panels = [{ name: 'Ablak', state: 'working', project: 'haszno', doing: 'Tesztel.' }]
  t.respond = (s) => s.body.state?.panels?.some((p) => p.project) ? new Response('{}', { status: 400 }) : answer()
  await t.on()
  await t.pass(10)
  assert.deepEqual(t.sent.at(-1)!.body.state!.panels, [{ name: 'Ablak', state: 'working' }])
})

test('an older server that refuses the panels still gets the rest', async () => {
  const t = rig()
  t.panels = [{ name: 'Ablak', state: 'working' }]
  t.respond = (s) => s.body.state?.panels ? new Response('{}', { status: 400 }) : answer()
  await t.on()
  await t.pass(10)
  assert.deepEqual(t.sent.map(({ body: { state } }) => [!!state, !!state!.pairsAgain, !!state!.panels]), [[true, true, true], [true, false, true], [true, false, false]])
  assert.equal(t.phone.status().link, 'connected')
})

test('a server that lacks only the newest field keeps the older ones, and hears of it again after an hour', async () => {
  const t = rig()
  t.panels = [{ name: 'Ablak', state: 'working' }]
  const known = new Set(['status', 'shop', 'goal', 'summary', 'agents', 'messages', 'approvals', 'asks', 'shops', 'panels', 'questions', 'takesPictures', 'steps', 'projects'])
  t.respond = (s) => Object.keys(s.body.state ?? {}).some((k) => !known.has(k)) ? new Response('{}', { status: 400 }) : answer()
  await t.on()
  await t.pass(10)
  assert.deepEqual(t.sent.map(({ body: { state } }) => [state!.pairsAgain, !!state!.panels]), [[true, true], [undefined, true]])
  assert.equal(t.phone.status().link, 'connected')
  t.goal = 'más cél'
  await t.pass(5000)
  assert.equal(t.sent.at(-1)!.body.state?.pairsAgain, undefined)
  t.respond = () => answer()
  await t.pass(3_600_000)
  assert.equal(t.sent.filter((s) => s.body.state).at(-1)!.body.state!.pairsAgain, true)
})

test('a server that does not know the answer „none of my shops” yet gets all the rest', async () => {
  const older = rig(), store = { id: 12, name: 'Koronakert', domain: 'koronakert.hu' }
  older.more = { takesNoShop: true, takesStores: true, store, takesFixes: true, fixes: [{ action: 'site-1', state: 'merged', number: 7 }] }
  older.respond = (s) => s.body.state && 'takesNoShop' in s.body.state ? new Response('{}', { status: 400 }) : answer()
  await older.on()
  await older.pass(10)
  const { state } = older.sent.at(-1)!.body
  assert.deepEqual([state!.takesNoShop, state!.takesStores, state!.store, state!.takesFixes, state!.fixes?.length, older.phone.status().link], [undefined, true, store, true, 1, 'connected'])
})

test('a server that does not know the ends of the fixes yet gets all the rest', async () => {
  const older = rig(), store = { id: 12, name: 'Koronakert', domain: 'koronakert.hu' }
  older.more = { takesStores: true, store, takesFixes: true, fixes: [{ action: 'site-1', state: 'merged', number: 7 }] }
  older.messages = [{ id: A, at: '2026-12-25T10:00:00.000Z', from: 'owner', kind: 'message', text: 'Szia' }]
  older.respond = (s) => s.body.state && 'fixes' in s.body.state ? new Response('{}', { status: 400 }) : answer()
  await older.on()
  await older.pass(10)
  const { state } = older.sent.at(-1)!.body
  assert.deepEqual([state!.fixes, state!.messages.map((m) => [m.id, m.text]), state!.takesFixes, state!.store, older.phone.status().link], [undefined, [[undefined, 'Szia']], true, store, 'connected'])
})

test('a server that does not know connected stores yet gets all the rest', async () => {
  const older = rig(), store = { id: 12, name: 'Koronakert', domain: 'koronakert.hu' }
  older.panels = [{ name: 'Ablak', state: 'working' }]
  older.more = { takesStores: true, store }
  older.respond = (s) => s.body.state && ('takesStores' in s.body.state || 'store' in s.body.state) ? new Response('{}', { status: 400 }) : answer()
  await older.on()
  await older.pass(10)
  const { state } = older.sent.at(-1)!.body
  assert.deepEqual([state!.takesStores, state!.store, !!state!.panels, state!.pairsAgain, older.phone.status().link], [undefined, undefined, true, true, 'connected'])
})

test('a server that does not know the times and the stop buttons yet keeps the names, the projects and the last lines', async () => {
  const t = rig()
  t.panels = [{ name: 'Ablak', state: 'working', id: A, kind: 'claude', since: '2026-12-25T10:00:00.000Z', own: true, stops: true, project: 'Haszno', doing: 'Tesztel' }]
  t.respond = (s) => s.body.state?.panels?.some((p) => p.id) ? new Response('{}', { status: 400 }) : answer()
  await t.on()
  await t.pass(10)
  assert.deepEqual([t.sent.length, t.sent[2]!.body.state!.panels], [3, [{ name: 'Ablak', state: 'working', project: 'Haszno', doing: 'Tesztel' }]])
})

test('a server that does not know the choices and messages yet gets the rest, a long question cut', async () => {
  const t = rig()
  t.panels = [{ name: 'Ablak', state: 'idle', id: A, kind: 'claude', takes: true }]
  t.respond = (s) => s.body.state?.panels?.some((p) => p.takes) ? new Response('{}', { status: 400 }) : answer()
  await t.on()
  await t.pass(10)
  // pairsAgain goes first.
  assert.deepEqual([t.sent.length, t.sent[2]!.body.state!.panels], [3, [{ name: 'Ablak', state: 'idle', id: A, kind: 'claude' }]])
})

test('a sign-in that cannot be sent with its choices goes without its words: no box to type a password into', async () => {
  const t = rig()
  const q = { id: A, name: 'Ablak', kind: 'question' as const, text: 'Belépésre vár.', options: [{ key: '1', label: 'Most ráérek' }, { key: '2', label: 'Beléptem' }] }
  t.questions = [q]
  t.respond = (s) => s.body.state?.questions?.some((x) => x.options) ? new Response('{}', { status: 400 }) : answer()
  await t.on()
  await t.pass(10)
  assert.deepEqual(t.sent.at(-1)!.body.state!.questions, [{ id: A, name: 'Ablak', kind: 'question', text: null }])
})

test('long prompts of many agents never make the state too big for the server', () => {
  const q = (n: number) => ({ id: `${A.slice(0, -2)}${String(n).padStart(2, '0')}`, name: 'Ablak', kind: 'permission' as const, text: '─'.repeat(2000), options: Array.from({ length: 5 }, (_, i) => ({ key: String(i + 1), label: '─'.repeat(300) })) })
  const fitted = fitState({ status: 'none', shop: null, goal: null, summary: null, agents: [], messages: [], approvals: 0, asks: [], questions: Array.from({ length: 10 }, (_, n) => q(n)) }, [])
  assert.ok(Buffer.byteLength(JSON.stringify(fitted)) <= 64 * 1024)
  assert.deepEqual([fitted.questions!.length, fitted.questions![0], fitted.questions![9]!.options], [10, q(0), undefined])
})

test('a choice and a message to one agent are taken in their own shape only', () => {
  assert.deepEqual(parseCommand({ id: A, kind: 'choose', text: '2', shop: null, ask: B.toUpperCase() }), { id: A, kind: 'choose', text: '2', shop: null, ask: B })
  for (const text of ['0', '12', '1\n', '', 'y', 1]) assert.equal(parseCommand({ id: A, kind: 'choose', text, shop: null, ask: B }), null)
  assert.equal(parseCommand({ id: A, kind: 'choose', text: '1', shop: null, ask: null }), null)
  assert.deepEqual(parseCommand({ id: A, kind: 'brain', text: 'opus high', shop: null, ask: null }), { id: A, kind: 'brain', text: 'opus high', shop: null })
  for (const text of ['', 'opus', 'opus high; rm', '--help high', 'opus  high', 1]) assert.equal(parseCommand({ id: A, kind: 'brain', text, shop: null, ask: null }), null)
  assert.deepEqual(parseCommand({ id: A, kind: 'tell', text: 'Folytasd', shop: null, ask: B }), { id: A, kind: 'tell', text: 'Folytasd', shop: null, ask: B })
  assert.equal(parseCommand({ id: A, kind: 'tell', text: ' ', shop: null, ask: B }), null)
})

test('the stop of one agent is taken in its own shape only, and members of the team carry an id, BLUE does not', () => {
  assert.deepEqual(parseCommand({ id: A, kind: 'halt', text: '', shop: null, ask: B.toUpperCase() }), { id: A, kind: 'halt', text: '', shop: null, ask: B })
  assert.equal(parseCommand({ id: A, kind: 'halt', text: '', shop: null, ask: null }), null)
  const team = { goal: 'x', state: 'running', messages: [], agents: [{ id: 'blue', name: 'BLUE', page: null, state: 'working', pane: null }, { id: 'w1', name: 'Panni', page: null, state: 'working', pane: null }] } as unknown as BlueRun
  const member = () => ({ id: A, since: '2026-12-25T10:00:00.000Z' })
  assert.deepEqual(phoneView({ run: team, member, status: 'running', approvals: 0 }).agents, [{ name: 'BLUE', page: null, state: 'working' }, { name: 'Panni', page: null, state: 'working', id: A, since: '2026-12-25T10:00:00.000Z', stops: true }])
  assert.equal(phoneView({ run: { ...team, state: 'finished' }, member, status: 'finished', approvals: 0 }).agents[1]!.stops, undefined)
})

test('pull requests the server refuses cost nothing else', async () => {
  const t = rig()
  t.panels = [{ name: 'Ablak', state: 'working' }]
  t.pulls = [{ repo: 'a/b', number: 1, title: 'x', added: 1, removed: 0, draft: false, checks: 'passed' }]
  t.respond = (s) => s.body.state?.pulls ? new Response('{}', { status: 400 }) : answer()
  await t.on()
  await t.pass(10)
  assert.deepEqual([t.sent.length, !!t.sent[0].body.state!.pulls, t.sent[2].body.state!.pulls, !!t.sent[2].body.state!.panels, t.sent[2].body.state!.pairsAgain, t.phone.status().link], [3, true, undefined, true, true, 'connected'])
})

const WORK = { id: B, name: 'Kosár', project: 'bolt', branch: 'blue/kosar-a1b2c3', state: 'closed' as const, added: 1, removed: 0, files: 1 }
test('pieces of work an older server refuses cost nothing else, not even the pull requests', async () => {
  const t = rig()
  t.panels = [{ name: 'Ablak', state: 'working' }]
  t.pulls = [{ repo: 'a/b', number: 1, title: 'x', added: 1, removed: 0, draft: false, checks: 'passed' }]
  t.work = [WORK]
  t.respond = (s) => s.body.state?.work ? new Response('{}', { status: 400 }) : answer()
  await t.on()
  await t.pass(10)
  assert.deepEqual([t.sent.length, t.sent[0].body.state!.work, t.sent[2].body.state!.work, !!t.sent[2].body.state!.pulls, !!t.sent[2].body.state!.panels, t.phone.status().link], [3, [WORK], undefined, true, true, 'connected'])
  // Tried again when the server may know them.
  t.respond = () => answer()
  await t.pass(61 * 60_000)
  assert.deepEqual(t.sent.filter((s) => s.body.state).at(-1)!.body.state!.work, [WORK])
})

const REPO = { name: 'bolt', repo: 'pelda/bolt', branch: 'main', uncommitted: 2, ahead: 1, behind: null }
test('a server that does not know the repositories yet still takes the state, and gets them once it may know them', async () => {
  const t = rig()
  t.panels = [{ name: 'Ablak', state: 'working', context: { used: 1 } }]
  t.work = [WORK]
  t.repos = [REPO]
  t.respond = (s) => s.body.state?.repos ? new Response('{}', { status: 400 }) : answer()
  await t.on()
  await t.pass(10)
  // The newest field is the first one left out.
  const { repos, work, pairsAgain, panels } = t.sent[1]!.body.state!
  assert.deepEqual([t.sent.length, t.sent[0]!.body.state!.repos, repos, work, pairsAgain, panels, t.phone.status().link], [2, [REPO], undefined, [WORK], true, t.panels, 'connected'])
  t.respond = () => answer()
  await t.pass(61 * 60_000)
  assert.deepEqual(t.sent.filter((s) => s.body.state).at(-1)!.body.state!.repos, [REPO])
})

test('a field that comes up later and is refused too costs only itself; a word the server refuses always stops the tries', async () => {
  const t = rig()
  const bad: (keyof PhoneState)[] = ['work', 'pulls', 'pairsAgain']
  t.work = [WORK]
  t.respond = (s) => bad.some((f) => s.body.state?.[f]) ? new Response('{}', { status: 400 }) : answer()
  await t.on()
  await t.pass(10)
  t.ideas = { topic: 'x', state: 'done', startedAt: '', endedAt: null, thinkers: [], choosing: 'done', list: [] }
  t.pulls = [{ repo: 'a/b', number: 1, title: 'x', added: 1, removed: 0, draft: false, checks: 'passed' }]
  await t.pass(120_000)
  const last = t.sent.filter((s) => s.body.state).at(-1)!.body.state!
  assert.deepEqual([last.work, last.pulls, last.pairsAgain, !!last.ideas, t.phone.status().link], [undefined, undefined, undefined, true, 'connected'])
  t.goal = 'rossz'
  t.respond = (s) => s.body.state?.goal === 'rossz' ? new Response('{}', { status: 400 }) : answer()
  const before = t.sent.length
  await t.pass(10 * 60_000)
  assert.ok(t.sent.length - before < 40, `${t.sent.length - before}`)
})

test('a field that comes up at any time during the search does not cut the phone off, and the server gets all it knows', async () => {
  const at = '2026-12-25T10:00:00.000Z'
  const all = {
    repos: [REPO], work: [WORK], takesFiles: true as const, app: { version: '0.8.21', asked: false }, pulls: [{ repo: 'a/b', number: 1, title: 'x', added: 1, removed: 0, draft: false, checks: 'passed' as const }],
    workflow: { id: 'w', title: null, state: 'done' as const, startedAt: at, endedAt: at, phases: [] }
  }
  type Field = keyof typeof all
  const fields = Object.keys(all) as Field[]
  let most = 0
  for (const [i, a] of fields.entries()) for (const b of fields.slice(i + 1)) for (const late of fields) for (let when = 2; when <= 12; when++) {
    const t = rig(), name = `without ${a} and ${b}, ${late} at ${when}`
    let states = 0, last: PhoneState | undefined
    Object.assign(t, all, { [late]: undefined })
    t.respond = (s) => {
      if (!s.body.state) return answer()
      if (++states === when) Object.assign(t, { [late]: all[late] })
      if (s.body.state[a] || s.body.state[b]) return new Response('{}', { status: 400 })
      last = s.body.state
      return answer()
    }
    await t.on()
    await t.pass(60_000)
    Object.assign(t, { [late]: all[late] })
    await t.pass(60_000)
    assert.equal(t.phone.status().link, 'connected', name)
    assert.deepEqual(fields.filter((f) => last?.[f]), fields.filter((f) => f !== a && f !== b), name)
    most = Math.max(most, states)
    t.phone.dispose()
  }
  assert.ok(most <= 24, `${most}`)
})

test('once a word the server refuses always is gone, what was left out for it comes back at once', async () => {
  const t = rig()
  t.work = [WORK]; t.takesFiles = true
  t.ideas = { topic: 'x', state: 'done', startedAt: '', endedAt: null, thinkers: [], choosing: 'done', list: [] }
  t.goal = 'rossz'
  t.respond = (s) => s.body.state?.goal === 'rossz' ? new Response('{}', { status: 400 }) : answer()
  await t.on()
  await t.pass(5 * 60_000)
  assert.notEqual(t.phone.status().link, 'connected')
  t.goal = 'jó'
  await t.pass(2 * 60_000)
  const last = t.sent.filter((s) => s.body.state).at(-1)!.body.state!
  assert.deepEqual([!!last.work, last.takesFiles, last.pairsAgain, !!last.ideas, t.phone.status().link], [true, true, true, true, 'connected'])
})

test('a state that is too big goes without the pieces of work before a message is lost', () => {
  const view = { status: 'running' as const, shop: null, goal: null, summary: null, agents: [], approvals: 0, asks: [], work: Array.from({ length: 30 }, () => ({ ...WORK, name: 'á'.repeat(80), branch: 'á'.repeat(120) })) }
  const messages = (n: number): PhoneState['messages'] => Array.from({ length: 30 }, () => ({ at: '2026-12-25T10:00:00.000Z', from: 'BLUE', kind: 'message' as const, text: 'á'.repeat(n) }))
  assert.equal(fitState({ ...view, messages: messages(10) }, []).work!.length, 30)
  const fitted = fitState({ ...view, messages: messages(900) }, [])
  assert.deepEqual([fitted.work, fitted.messages.length], [undefined, 30])
  // The repositories go before them, and before the steps and their words.
  const steps = [{ at: '2026-12-25T10:00:00.000Z', from: 'blue', tool: 'read_machine', state: 'done' as const, input: 'x', output: 'y' }]
  const repos = Array.from({ length: 20 }, () => ({ ...REPO, name: 'á'.repeat(80), branch: 'á'.repeat(120) })), less = fitState({ ...view, repos, steps, messages: messages(700) }, [])
  assert.deepEqual([less.repos, less.steps, less.work!.length, fitState({ ...view, repos, messages: messages(10) }, []).repos!.length], [undefined, steps, 30, 20])
})

test('a workflow an older server refuses costs nothing else, not even the pieces of work', async () => {
  const t = rig()
  t.panels = [{ name: 'Ablak', state: 'working' }]
  t.work = [WORK]
  t.workflow = { id: B, title: null, state: 'running', startedAt: '2026-12-25T10:00:00.000Z', endedAt: null, phases: [{ title: null, agents: [{ name: '1. ügynök', state: 'working', free: true }] }] }
  t.respond = (s) => s.body.state?.workflow ? new Response('{}', { status: 400 }) : answer()
  await t.on()
  await t.pass(10)
  assert.deepEqual([t.sent.length, t.sent[0].body.state!.workflow, t.sent[1].body.state!.workflow, t.sent[1].body.state!.work, t.phone.status().link], [2, t.workflow, undefined, [WORK], 'connected'])
  t.respond = () => answer()
  await t.pass(61 * 60_000)
  assert.deepEqual(t.sent.filter((s) => s.body.state).at(-1)!.body.state!.workflow, t.workflow)
})

test('an older server that refuses the ideas still gets the rest', async () => {
  const t = rig()
  t.ideas = { topic: 'x', state: 'done', startedAt: '', endedAt: null, thinkers: [], choosing: 'done', list: [] }
  t.respond = (s) => s.body.state?.ideas ? new Response('{}', { status: 400 }) : answer()
  await t.on()
  await t.pass(10)
  assert.deepEqual([t.sent.length, !!t.sent[0].body.state!.ideas, t.sent[2].body.state!.ideas, t.phone.status().link], [3, true, undefined, 'connected'])
})

test('an older server that knows nothing of contexts and places still gets the panels', async () => {
  const t = rig()
  t.panels = [{ name: 'Ablak', state: 'working', context: { used: 90_400, max: 400_000 }, place: 'server' }]
  t.respond = (s) => s.body.state?.panels?.some((p) => p.context || p.place) ? new Response('{}', { status: 400 }) : answer()
  await t.on()
  await t.pass(10)
  assert.deepEqual([t.sent[0]!.body.state!.panels![0]!.place, t.sent.at(-1)!.body.state!.panels, t.phone.status().link], ['server', [{ name: 'Ablak', state: 'working' }], 'connected'])
})

test('an older server that does not know what a panel does now still gets the panels', async () => {
  const t = rig()
  t.panels = [{ name: 'Ablak', state: 'working', tool: 'Read', place: 'server' }]
  t.respond = (s) => s.body.state?.panels?.some((p) => p.tool) ? new Response('{}', { status: 400 }) : answer()
  await t.on()
  await t.pass(10)
  assert.deepEqual([t.sent[0]!.body.state!.panels![0]!.tool, t.sent.at(-1)!.body.state!.panels, t.phone.status().link], ['Read', [{ name: 'Ablak', state: 'working', place: 'server' }], 'connected'])
})

test('an older server that refuses the cards of finished work still gets the rest, and a picture is named once it is there', async () => {
  const card = { id: B, from: 'BLUE', title: 'Kész', live: false, when: 'Holnap.', picture: A, steps: [] }
  const old = rig()
  old.tries = [card]
  old.panels = [{ name: 'Ablak', state: 'working' }]
  old.respond = (s) => s.body.state?.tries ? new Response('{}', { status: 400 }) : answer()
  await old.on()
  await old.pass(10)
  assert.deepEqual([old.sent.length, !!old.sent[0].body.state!.tries, old.sent[1].body.state!.tries, !!old.sent[1].body.state!.panels, old.phone.status().link], [2, true, undefined, true, 'connected'])
  const t = rig()
  t.tries = [card]
  t.respond = (s) => s.url.endsWith('/device/picture') ? new Response(null, { status: 204 }) : answer()
  await t.on()
  await t.pass(1000)
  const named = t.sent.filter((s) => s.body.state).map((s) => s.body.state!.tries![0]!.picture)
  assert.deepEqual([named[0], named.at(-1)], [undefined, A])
})

test('a reply is taken in its own shape only', () => {
  assert.deepEqual(parseCommand({ id: A, kind: 'reply', text: 'Kék', shop: null, ask: B }), { id: A, kind: 'reply', text: 'Kék', shop: null, ask: B })
  assert.equal(parseCommand({ id: A, kind: 'reply', text: 'Kék', shop: null, ask: null }), null)
  assert.equal(parseCommand({ id: A, kind: 'reply', text: ' ', shop: null, ask: B }), null)
})

test('another computer: shown, and asked again in a minute', async () => {
  const t = rig()
  t.respond = () => new Response(JSON.stringify({ error: 'x', code: 'other_device' }), { status: 409 })
  await t.on()
  assert.equal(t.phone.status().link, 'other')
  await t.pass(59_000)
  assert.equal(t.sent.length, 1)
  t.respond = () => answer()
  await t.pass(1000)
  assert.deepEqual([t.sent.length, t.phone.status().link, !!t.sent[1].body.state], [2, 'connected', true])
})

test('a 403 stops the asking until the key changes or the switch is turned on again', async () => {
  const t = rig()
  t.respond = () => new Response('{}', { status: 403 })
  await t.on()
  assert.equal(t.phone.status().link, 'refused')
  assert.ok(t.phone.status().note)
  await t.pass(3_600_000)
  assert.equal(t.sent.length, 1)
  await t.on()
  assert.equal(t.sent.length, 2)
  t.key = 'k2'
  await t.pass(5000)
  assert.equal(t.sent.length, 3)
})

test('after a 401 it tries again, ever more rarely, and goes on by itself; another key is used at once', async () => {
  const t = rig()
  t.respond = () => new Response('{}', { status: 401 })
  await t.on()
  assert.equal(t.phone.status().link, 'refused')
  for (const [i, wait] of [15_000, 30_000, 60_000, 120_000, 240_000, 300_000, 300_000].entries()) {
    await t.pass(wait - 1)
    assert.deepEqual([t.sent.length, t.phone.status().link], [i + 1, 'refused'])
    await t.pass(1)
    assert.equal(t.sent.length, i + 2)
  }
  t.key = 'k2'
  await t.pass(5000)
  assert.deepEqual([t.sent.length, t.sent.at(-1)!.key], [9, 'k2'])
  t.respond = () => answer()
  await t.pass(20_000)
  assert.equal(t.phone.status().link, 'connected')
})

test('no network or a broken server is asked ever more rarely, at most a minute apart', async () => {
  const t = rig()
  t.respond = () => { throw new TypeError('fetch failed') }
  await t.on()
  assert.equal(t.phone.status().link, 'offline')
  for (const [i, wait] of [5000, 10_000, 20_000, 40_000, 60_000, 60_000].entries()) {
    if (i === 2) t.respond = () => new Response('', { status: 502 })
    await t.pass(wait - 1)
    assert.equal(t.sent.length, i + 1)
    await t.pass(1)
    assert.equal(t.sent.length, i + 2)
  }
})

test('the state goes only when it changed, soon only while the phone looks, and the pace stays within 2 and 60 seconds', async () => {
  const t = rig()
  await t.on()
  await t.pass(3000)
  assert.deepEqual([!!t.sent[0].body.state, !!t.sent[1].body.state], [true, false])
  t.goal = 'új cél'
  t.phone.poke()
  t.phone.poke()
  await t.pass(1000)
  assert.deepEqual([t.sent.length, t.sent[2].body.state?.goal], [3, 'új cél'])
  t.respond = () => answer([], 20)
  await t.pass(3000)
  t.phone.poke()
  await t.pass(19_999)
  assert.equal(t.sent.length, 4)
  t.respond = () => answer([], 0)
  await t.pass(1)
  t.respond = () => answer([], 900)
  await t.pass(2000)
  assert.equal(t.sent.length, 6)
  await t.pass(59_999)
  assert.equal(t.sent.length, 6)
})

test('told by the server, the sync goes at once, brings the command, and its answer goes at once too', async () => {
  const t = rig()
  t.waits = true
  t.respond = () => answer([], 20)
  await t.on()
  assert.deepEqual([t.sent.length, t.held.length, t.held[0].key], [1, 1, 'k1'])
  await t.pass(7000)
  t.respond = (s) => answer(s.body.acks.length ? [] : [say(A)], 20)
  t.held[0].end({ now: true })
  await t.pass(0)
  assert.deepEqual([t.ran.map((r) => r.id), t.sent.length, t.sent[2].body.acks], [[A], 3, [{ id: A, ok: true }]])
  // Held again, once; the polling goes on beside it.
  assert.equal(t.held.length, 2)
  await t.pass(20_000)
  assert.deepEqual([t.sent.length, t.held.length, t.held[1].signal.aborted], [4, 2, false])
})

test('told while a sync is under way: another one follows it', async () => {
  const t = rig()
  t.waits = true
  await t.on()
  let release!: (r: Response) => void
  t.respond = () => new Promise<Response>((done) => { release = done })
  await t.pass(3000)
  t.held[0].end({ now: true })
  await t.pass(0)
  assert.equal(t.sent.length, 2)
  t.respond = () => answer([say(A)])
  release(answer())
  await t.pass(0)
  assert.deepEqual(t.ran.map((r) => r.id), [A])
})

test('nothing for a while: waited again at once; not before the time the server gives', async () => {
  const t = rig()
  t.waits = true
  await t.on()
  await t.pass(25_000)
  t.held[0].end({ now: false })
  await t.pass(0)
  assert.equal(t.held.length, 2)
  t.held[1].end({ now: false, again: 60 })
  await t.pass(59_000)
  assert.equal(t.held.length, 2)
  await t.pass(5000)
  assert.equal(t.held.length, 3)
})

test('nobody to hold for: the page that opens ends that pause', async () => {
  const t = rig()
  t.waits = true
  t.respond = () => answer([], 20)
  await t.on()
  t.held[0].end({ now: false, again: 5 })
  await t.pass(5000)
  // Asked again without a sync; told that the page is open, it syncs at once.
  assert.deepEqual([t.held.length, t.sent.length], [2, 1])
  t.held[1].end({ now: true })
  await t.pass(0)
  assert.deepEqual([t.held.length, t.sent.length], [3, 2])
  t.held[2].end({ now: false, again: 60 })
  await t.pass(15_000)
  assert.equal(t.held.length, 3)
  t.respond = () => answer([], 3)
  await t.pass(20_000)
  assert.equal(t.held.length, 4)
  // While it is open, the time the server gives stands.
  t.held[3].end({ now: false, again: 60 })
  await t.pass(30_000)
  assert.equal(t.held.length, 4)
})

test('an older server without waits is asked for one again after an hour; the polling stays as it was', async () => {
  const t = rig()
  await t.on()
  await t.pass(3_590_000)
  assert.deepEqual([t.held.length, t.sent.length, t.phone.status().link], [1, 1197, 'connected'])
  await t.pass(20_000)
  assert.equal(t.held.length, 2)
})

test('a server that calls or lets go all the time makes no tight loop', async () => {
  for (const [body, status, most] of [[{ now: true }, 200, 15], [{ now: false }, 200, 101], [{}, 500, 15], [{}, 401, 15], ['x', 200, 15]] as const) {
    const t = rig()
    t.waits = true
    await t.on()
    for (let i = 0; i < 600; i++) {
      t.held.at(-1)!.end(body, status)
      await t.pass(1000)
    }
    assert.ok(t.held.length > 5 && t.held.length <= most, `${JSON.stringify(body)} ${status}: ${t.held.length}`)
    assert.ok(t.sent.length < 215, String(t.sent.length))
    assert.equal(t.phone.status().link, 'connected')
  }
})

test('a new command ends the pause after calls that brought nothing', async () => {
  const t = rig()
  t.waits = true
  await t.on()
  for (const i of [0, 1]) { t.held[i].end({ now: true }); await t.pass(0) }
  assert.equal(t.held.length, 2)
  t.respond = (s) => answer(s.body.acks.length ? [] : [say(A)])
  await t.pass(3000)
  assert.deepEqual([t.ran.length, t.held.length], [1, 3])
})

test('off, closing, another key and a lost link let go of the wait', async () => {
  const off = rig(), closed = rig(), other = rig(), lost = rig()
  for (const t of [off, closed, other, lost]) { t.waits = true; await t.on() }
  void off.phone.set(false)
  closed.phone.dispose()
  other.key = 'k2'
  lost.respond = () => { throw new TypeError('fetch failed') }
  for (const t of [off, closed]) assert.equal(t.held[0].signal.aborted, true)
  for (const t of [off, closed, other, lost]) await t.pass(3000)
  for (const t of [other, lost]) assert.equal(t.held[0].signal.aborted, true)
  assert.deepEqual([off.held.length, closed.held.length, other.held.map((h) => h.key), lost.held.length], [1, 1, ['k1', 'k2'], 1])
  // Too late: nothing comes of it.
  const before = off.sent.length
  off.held[0].end({ now: true })
  closed.held[0].end({ now: true })
  await off.pass(60_000)
  await closed.pass(60_000)
  assert.deepEqual([off.sent.length, closed.sent.length], [before, 1])
  lost.respond = () => answer()
  await lost.pass(5000)
  assert.equal(lost.held.length, 2)
})

test('the first change goes at once, the ones after it together, at most one sync a second', async () => {
  const t = rig()
  await t.on()
  await t.pass(1500)
  t.goal = 'egy'
  t.phone.poke()
  t.phone.poke()
  await t.pass(0)
  assert.deepEqual([t.sent.length, t.sent[1].body.state?.goal], [2, 'egy'])
  for (let i = 0; i < 20; i++) {
    t.goal = `cél ${i}`
    t.phone.poke()
    await t.pass(100)
  }
  assert.deepEqual([t.sent.length, t.sent[3].body.state?.goal], [4, 'cél 19'])
})

test('what waits for the owner goes at once also while no phone looks, once each time, and nothing else does', async () => {
  const t = rig()
  t.respond = () => answer([], 20)
  await t.on()
  await t.pass(5000)
  t.goal = 'más'
  t.phone.poke()
  await t.pass(0)
  assert.equal(t.sent.length, 1)
  t.goal = 'kérés'
  t.phone.poke(true)
  await t.pass(0)
  assert.deepEqual([t.sent.length, t.sent[1].body.state?.goal], [2, 'kérés'])
  // Many together: still one a second at most.
  for (let i = 0; i < 9; i++) { t.phone.poke(true); await t.pass(100) }
  assert.equal(t.sent.length, 2)
  await t.pass(100)
  assert.equal(t.sent.length, 3)
  // And no more polling than before.
  await t.pass(19_999)
  assert.equal(t.sent.length, 3)
  await t.pass(1)
  assert.equal(t.sent.length, 4)
})

test('an ask that comes while a sync is on its way is not left for the next poll, and none goes once the switch is off', async () => {
  const t = rig()
  let end!: () => void
  t.respond = () => answer([], 20)
  await t.on()
  await t.pass(5000)
  t.respond = () => new Promise((done) => { end = () => done(answer([], 20)) })
  t.phone.poke(true)
  await t.pass(200)
  t.goal = 'kérés'
  t.phone.poke(true)
  t.phone.poke()
  t.respond = () => answer([], 20)
  end()
  await t.pass(799)
  assert.equal(t.sent.length, 2)
  await t.pass(1)
  assert.deepEqual([t.sent.length, t.sent[2].body.state?.goal], [3, 'kérés'])
  await t.pass(5000)
  assert.equal(t.sent.length, 3)
  await t.phone.set(false)
  const before = t.sent.length
  t.phone.poke(true)
  await t.pass(60_000)
  assert.equal(t.sent.length, before)
})

test('without a write key nothing is asked', async () => {
  const t = rig()
  t.key = null
  await t.on()
  await t.pass(60_000)
  assert.deepEqual([t.sent.length, t.phone.status().link], [0, 'nokey'])
})

test('a slash command is taken in its own shape only, on one line', () => {
  const of = (text: unknown, ask: unknown = B): PhoneCommand | null => parseCommand({ id: A, kind: 'slash', text, shop: null, ask })
  assert.deepEqual(of('/dep  éles  most '), { id: A, kind: 'slash', text: '/dep éles  most', shop: null, ask: B })
  assert.deepEqual(of('/dep\néles\tmost'), { id: A, kind: 'slash', text: '/dep éles most', shop: null, ask: B })
  assert.deepEqual(of('/plug:deep:er', null), { id: A, kind: 'slash', text: '/plug:deep:er', shop: null, ask: null })
  assert.equal(of(`/dep ${'x'.repeat(2000)}`)?.text.length, 2005)
  for (const no of ['dep', '', ' ', '/', '/ dep', '/../x', '/dep\u001b[A', '/dep\u0003', `/dep ${'x'.repeat(2100)}`, 5, null]) assert.equal(of(no), null, String(no))
  for (const no of [undefined, 'x', 5, false]) assert.equal(parseCommand({ id: A, kind: 'slash', text: '/dep', shop: null, ask: no }), null)
})

const RECIPE = { name: 'esti-zaras', what: 'Zárd le a napot.', from: 'recipe' as const }
test('the list of commands goes only to a server that has said it takes it, and then at once', async () => {
  const t = rig()
  t.commands = [RECIPE]
  await t.on()
  await t.pass(10_000)
  assert.ok(t.sent.length > 2 && t.sent.every((s) => !s.body.state?.commands))
  const before = t.sent.length
  t.respond = () => new Response(JSON.stringify({ commands: [], pollSeconds: 3, slash: true }), { status: 200 })
  await t.pass(3000)
  assert.equal(t.sent.length, before + 2)
  assert.deepEqual(t.sent.at(-1)!.body.state!.commands, [RECIPE])
  await t.pass(3000)
  assert.equal(t.sent.at(-1)!.body.state, undefined)
  // Another key may talk to another server.
  t.key = 'k2'
  t.respond = () => answer()
  await t.pass(10_000)
  assert.ok(t.sent.filter((s) => s.key === 'k2').every((s) => !s.body.state?.commands))
})

test('while an old and a new server answer in turn, a refused list costs nothing else', async () => {
  const t = rig()
  t.commands = [RECIPE]
  t.panels = [{ name: 'Ablak', state: 'working' }]
  t.respond = (s) => s.body.state?.commands ? new Response('{}', { status: 400 }) : new Response(JSON.stringify({ commands: [], pollSeconds: 3, slash: true }), { status: 200 })
  await t.on()
  await t.pass(5000)
  assert.equal(t.phone.status().link, 'connected')
  const last = t.sent.filter((s) => s.body.state).at(-1)!.body.state!
  assert.deepEqual([last.commands, last.panels?.length, last.pairsAgain], [undefined, 1, true])
  assert.ok(t.sent.length < 12)
})

test('„Automata mód” goes off at once, beside whatever is being done, and an earlier „on” does not come after it', async () => {
  const auto = (id: string, text: string) => ({ id, kind: 'auto', text, shop: null, ask: null })
  assert.deepEqual([parseCommand(auto(A, 'on')), parseCommand(auto(A, 'off'))], [{ id: A, kind: 'auto', text: 'on', shop: null }, { id: A, kind: 'auto', text: 'off', shop: null }])
  for (const text of ['', 'ON', 'on ', 'true', 1]) assert.equal(parseCommand(auto(A, text as string)), null)
  const t = rig(), at = (n: number): string => `00000000-0000-4000-8000-00000000010${n}`
  let finish!: () => void
  t.command = (c) => c.kind === 'say' ? new Promise<void>((done) => { finish = done }) : Promise.resolve()
  t.respond = () => answer([say(A), auto(at(1), 'on'), auto(at(2), 'off')])
  await t.on()
  assert.deepEqual(t.ran.map((r) => r.id).sort(), [A, at(2)])
  assert.equal(t.disk.find((h) => h.id === at(2))!.ok, true)
  finish()
  await t.pass(3000)
  assert.deepEqual(t.ran.map((r) => r.id).sort(), [A, at(2)])
  assert.match(t.disk.find((h) => h.id === at(1))!.error!, /újra átállítottad/)
  // Each once, also when the server says it again; one that comes later counts.
  t.respond = () => answer([auto(at(1), 'on'), auto(at(2), 'off'), auto(at(3), 'on')])
  await t.pass(6000)
  assert.deepEqual(t.ran.map((r) => r.id).sort(), [A, at(2), at(3)])
})

test('a stop overtakes what BLUE was to run, not what an agent was', async () => {
  const t = rig()
  let release!: () => void
  t.command = (c) => c.kind === 'slash' && c.id === A ? new Promise((done) => { release = done }) : Promise.resolve()
  const slash = (n: string, ask: string | null): object => ({ id: `${A.slice(0, -1)}${n}`, kind: 'slash', text: '/dep', shop: null, ask })
  t.respond = () => answer([slash('a', B), slash('1', B), slash('2', null), { id: `${A.slice(0, -1)}3`, kind: 'stop', text: '', shop: null }])
  await t.on()
  release()
  await t.pass(10)
  assert.deepEqual(t.disk.map((h) => [h.id.at(-1), h.ok]), [['a', true], ['1', true], ['2', false], ['3', true]])
})

test('a state that is too big goes without the list of commands before anything is lost', () => {
  const messages = Array.from({ length: 30 }, (_, i) => ({ at: 'x', from: 'BLUE', kind: 'message' as const, text: `${i} ${'a'.repeat(1900)}` }))
  const state = fitState({ status: 'running', shop: null, goal: 'x', summary: null, agents: [], messages, approvals: 0, asks: [], commands: Array.from({ length: 40 }, (_, i) => ({ name: `c${i}`, what: 'á'.repeat(100), from: 'skill' as const })) }, [])
  assert.deepEqual([state.commands, state.messages.length], [undefined, 30])
})

test('a malformed command is no command', () => {
  for (const c of [null, 'x', {}, { id: 'x', kind: 'say', text: 'a', shop: null }, { id: A, kind: 'publish', text: 'a', shop: null }, { id: A, kind: 'say', text: '  ', shop: null }, { id: A, kind: 'say', text: 'a', shop: '../x y' }, { id: A, kind: 'say', text: 'a' },
    { id: A, kind: 'answer', text: 'yes', shop: null, ask: null }, { id: A, kind: 'answer', text: 'talán', shop: null, ask: B }]) {
    assert.equal(parseCommand(c), null, JSON.stringify(c))
  }
  assert.deepEqual(parseCommand({ id: A, kind: 'say', text: ' Szia ', shop: 'BOLT' }), { id: A, kind: 'say', text: 'Szia', shop: 'bolt' })
  assert.deepEqual(parseCommand({ id: A, kind: 'answer', text: 'no', shop: null, ask: B }), { id: A, kind: 'answer', text: 'no', shop: null, ask: B })
})

const numbered = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
test('more pictures of a message are taken in their own shape only', () => {
  const c = (more: object): PhoneCommand | null => parseCommand({ id: A, kind: 'say', text: 'Ilyen', shop: null, ...more })
  const plain = { id: A, kind: 'say', text: 'Ilyen', shop: null }
  for (const pictures of [undefined, null, []]) assert.deepEqual(c({ picture: true, pictures }), { ...plain, picture: true })
  const four = [3, 1, 4, 2].map(numbered)
  assert.deepEqual(c({ picture: true, pictures: four }), { ...plain, picture: true, pictures: four })
  assert.deepEqual(c({ picture: true, pictures: [B.toUpperCase()] })!.pictures, [B.toLowerCase()])
  for (const pictures of ['x', {}, B, [7], ['x'], ['../../x'], [B, null], [B, B], [A], [...four, numbered(5)]]) assert.deepEqual(c({ picture: true, pictures }), { ...plain, picture: true, pictures: null }, JSON.stringify(pictures))
  // Never without the first one.
  for (const more of [{ pictures: [B] }, { picture: false, pictures: [B] }]) assert.deepEqual(c(more), { ...plain, pictures: null })
  assert.equal(c({ id: 'x', picture: true, pictures: 'x' }), null)
  // A word on a card has one picture.
  assert.deepEqual(parseCommand({ id: A, kind: 'try', text: 'good', ask: B, picture: true, pictures: [B] }), { id: A, kind: 'try', text: 'good', shop: null, ask: B, picture: true })
})

test('nothing of the other agents, of orders to workers or of suggestions is in what the phone gets', () => {
  const at = '2026-12-24T10:00:00.000Z'
  const m = (from: string, to: string, text: string, kind: 'message' | 'save' = 'message') => ({ at, from, to, text, kind })
  const run: BlueRun = { id: 'r', goal: 'TITOK-javaslat', createdAt: at, state: 'running', shop: 'bolt', summary: null, survey: false, shopOnly: true, sawMachine: true, draft: null,
    agents: [{ id: 'blue', name: 'BLUE', page: null, state: 'working', pane: '%1' }, { id: 'w-1', name: 'Főoldal', page: 'home', state: 'done', pane: '%2' }],
    messages: [m('owner', 'blue', 'TITOK-javaslat'), m('machine', 'blue', 'TITOK-gepi'), m('blue', 'machine', 'TITOK-ki'), m('blue', 'w-1', 'TITOK-parancs'), m('w-1', 'blue', 'TITOK-jelentes'),
      m('owner', 'blue', 'Kérdés'), m('blue', 'owner', 'Válasz, api_key=TITOK-kulcs'), m('w-1', 'owner', 'home', 'save')] }
  const view = phoneView({ run, status: 'running', approvals: 2 })
  const json = JSON.stringify(view)
  assert.equal(json.includes('TITOK'), false, json)
  assert.equal(json.includes('%1'), false)
  assert.deepEqual([view.goal, view.approvals, view.messages.map((x) => [x.from, x.kind])], [null, 2, [['owner', 'message'], ['BLUE', 'message'], ['Főoldal', 'save']]])
})

test('after BLUE has worked on the computer for the phone, its own words and its agents\' names stay there', () => {
  const at = '2026-12-24T10:00:00.000Z'
  const run: BlueRun = { id: 'a1', goal: 'Cél', createdAt: at, state: 'finished', shop: 'bolt', summary: 'TITOK-osszefoglalo', survey: false, shopOnly: true, sawMachine: true, draft: null, phone: true, ownWords: true, keptHere: true,
    agents: [{ id: 'blue', name: 'BLUE', page: null, state: 'working', pane: '%1' }, { id: 'w-1', name: 'TITOK-nev', page: 'titok-oldal', state: 'done', pane: '%2' }],
    messages: [{ at, from: 'blue', to: 'owner', kind: 'message', text: 'TITOK-valasz', local: true }, { at, from: 'w-1', to: 'owner', kind: 'save', text: 'titok-oldal', local: true }] }
  const view = phoneView({ run, status: 'finished', approvals: 0 })
  assert.equal(/titok/i.test(JSON.stringify(view)), false, JSON.stringify(view))
  assert.deepEqual([view.goal, view.summary, view.messages.map((m) => m.from), view.agents.map((a) => a.name)], ['Cél', KEPT_HERE, ['BLUE', 'Ügynök'], ['BLUE', 'Ügynök']])
  // It outlives a restart of the app, and the switch is never on without the whole computer.
  const saved = parseSaved(JSON.stringify({ version: 1, run, machinePhone: 'abc' }))
  assert.deepEqual([saved.run!.keptHere, saved.run!.messages.map((m) => m.local), saved.machinePhone], [true, [true, true], null])
  assert.equal(parseSaved(JSON.stringify({ version: 1, machine: true, machinePhone: 'abc' })).machinePhone, 'abc')
  // With the second switch on it all goes, as before there was anything to keep.
  const open = phoneView({ run, words: true, status: 'finished', approvals: 0 })
  assert.deepEqual([open.summary, open.messages.map((m) => [m.from, m.text]), open.agents.map((a) => [a.name, a.page])],
    ['TITOK-osszefoglalo', [['BLUE', 'TITOK-valasz'], ['TITOK-nev', 'titok-oldal']], [['BLUE', null], ['TITOK-nev', 'titok-oldal']]])
  const picks = (v: object): string | null => parseSaved(JSON.stringify({ version: 1, machine: true, machinePhone: 'abc', ...v })).machinePhonePicks
  assert.deepEqual([picks({ machinePhoneWords: 'abc', machinePhonePicks: 'abc' }), picks({ machinePhonePicks: 'abc' }), picks({ machinePhoneWords: 'abc', machinePhonePicks: 'masik' })], ['abc', null, null])
  const words = (v: object): string | null => parseSaved(JSON.stringify({ version: 1, ...v })).machinePhoneWords
  assert.deepEqual([words({ machine: true, machinePhone: 'abc', machinePhoneWords: 'abc' }), words({ machine: true, machinePhone: 'abc', machinePhoneWords: 'masik' }), words({ machine: true, machinePhoneWords: 'abc' }), words({ machinePhone: 'abc', machinePhoneWords: 'abc' })],
    ['abc', null, null, null])
})

test('a picture of a draft goes to the phone, one of the browser only with the second switch', () => {
  const at = '2026-12-24T10:00:00.000Z'
  const picture = (n: number): string => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`
  const m = (n: number, more: object): BlueRun['messages'][number] => ({ at, from: 'blue', to: 'owner', kind: 'message', text: `Kép ${n}`, picture: picture(n), ...more })
  const run: BlueRun = { id: 'a1', goal: 'Cél', createdAt: at, state: 'running', shop: 'bolt', summary: null, survey: false, shopOnly: false, sawMachine: true, draft: null, agents: [],
    messages: [m(1, {}), m(2, { screen: true }), m(3, { local: true }), m(4, { screen: true, local: true })] }
  const seen = (words: boolean): unknown[] => phoneView({ run, words, status: 'running', approvals: 0 }).messages.map((x) => [x.text, x.picture])
  assert.deepEqual(seen(false), [['Kép 1', picture(1)], [`Kép 2\n${PICTURE_HERE}`, undefined], [KEPT_HERE, picture(3)], [`${KEPT_HERE}\n${PICTURE_HERE}`, undefined]])
  assert.deepEqual(seen(true), [1, 2, 3, 4].map((n) => [`Kép ${n}`, picture(n)]))
  // Never more than twelve in one state, the newest.
  const many = phoneView({ run: { ...run, messages: Array.from({ length: 14 }, (_, i) => m(i, {})) }, status: 'running', approvals: 0 })
  assert.deepEqual(many.messages.map((x) => x.picture), Array.from({ length: 14 }, (_, n) => n < 2 ? undefined : picture(n)))
  // Those of one message stay or go together.
  const of = (n: number): BlueRun['messages'][number] => m(n, { from: 'owner', to: 'blue', pictures: [1, 2, 3, 4].map((i) => picture(n + i)) })
  const three = phoneView({ run: { ...run, messages: [m(1, {}), of(10), m(2, {}), of(20), of(30)] }, status: 'running', approvals: 0 })
  assert.deepEqual(three.messages.map((x) => [x.picture, x.pictures?.length]), [[undefined, undefined], [undefined, undefined], [picture(2), undefined], [picture(20), 4], [picture(30), 4]])
  assert.deepEqual(three.messages.at(-1)!.pictures, [31, 32, 33, 34].map(picture))
  // A restart keeps them; what is no id is dropped.
  const saved = parseSaved(JSON.stringify({ version: 1, run: { ...run, messages: [m(1, { screen: true }), m(2, { picture: '../../x' })] } })).run!
  assert.deepEqual(saved.messages.map((x) => [x.picture, x.screen]), [[picture(1), true], [undefined, undefined]])
  const read = (more: object): unknown => parseSaved(JSON.stringify({ version: 1, run: { ...run, messages: [m(1, more)] } })).run!.messages[0]!.pictures
  assert.deepEqual([read({ pictures: [picture(3), picture(2)] }), read({ pictures: [picture(2), '../x', 7, picture(1), picture(2)] }), read({ pictures: 'x' }), read({}), read({ picture: 'x', pictures: [picture(2)] })], [[picture(3), picture(2)], [picture(2)], undefined, undefined, undefined])
})

const shown = { at: 'x', from: 'BLUE', kind: 'message' as const, text: 'Kép', picture: B }
const isPicture = (s: Sent): boolean => s.url === 'https://haszno.test/api/blue/device/picture'

test('a picture goes up beside the sync, and the state names it only once the server has it', async () => {
  const t = rig()
  t.messages = [shown]
  t.respond = (s) => isPicture(s) ? new Response(null, { status: 204 }) : answer()
  await t.on()
  assert.deepEqual(t.sent[0].body.state!.messages, [{ at: 'x', from: 'BLUE', kind: 'message', text: 'Kép' }])
  assert.deepEqual([t.sent[1].method, t.sent[1].key, isPicture(t.sent[1]), t.sent[1].body as unknown], ['POST', 'k1', true, { device: DEVICE, id: B, mime: 'image/jpeg', data: 'AAAA', caption: 'Felirat' }])
  await t.pass(1000)
  assert.deepEqual(t.sent[2].body.state!.messages, [shown])
  await t.pass(60_000)
  assert.equal(t.sent.filter(isPicture).length, 1)
})

test('pictures go with a store and with none of the shops; a slash and a fix with a picture are refused aloud', () => {
  const base = { id: A, text: 'Ilyen', shop: null }, with2 = { picture: true, pictures: [B] }, store = { id: 12, name: 'Koronakert', domain: 'koronakert.hu', platform: 'unas' }
  for (const more of [{ store }, { noShop: true }]) assert.deepEqual(parseCommand({ ...base, kind: 'say', ...more, ...with2 }), { ...base, kind: 'say', ...more, picture: true, pictures: [B.toLowerCase()] })
  const fix = { action: 'site-pelda.hu', kind: 'site', domain: 'pelda.hu' }
  for (const c of [{ ...base, kind: 'fix', fix }, { ...base, kind: 'slash', text: '/compact', ask: null }]) {
    assert.equal('pictures' in parseCommand(c)!, false)
    for (const more of [{ picture: true }, with2, { pictures: [B] }]) assert.deepEqual(parseCommand({ ...c, ...more }), { ...parseCommand(c), pictures: null })
  }
})

test('a message whose pictures are not in their shape does not go, and the phone hears so once', async () => {
  const t = rig()
  t.respond = (s) => answer(s.body.acks.length ? [] : [{ id: A, kind: 'say', text: 'Ilyen', shop: null, picture: true, pictures: ['x'] }])
  await t.on()
  await t.pass(5000)
  const acks = t.sent.flatMap((s) => s.body.acks)
  assert.deepEqual([t.ran, acks.length, acks[0]!.id, acks[0]!.ok], [[], 1, A, false])
  assert.match(acks[0]!.error!, /^A képek hibásan érkeztek a géphez, ezért az üzenet nem ment át/)
})

test('a command that takes no picture says so, not that the picture was damaged', async () => {
  const t = rig()
  t.respond = (s) => answer(s.body.acks.length ? [] : [{ id: A, kind: 'slash', text: '/compact', shop: null, ask: null, picture: true }])
  await t.on()
  await t.pass(5000)
  const acks = t.sent.flatMap((s) => s.body.acks)
  assert.deepEqual([t.ran, acks.length, acks[0]!.ok], [[], 1, false])
  assert.equal(acks[0]!.error, 'Ehhez nem küldhetsz képet, ezért nem indult el. Küldd el újra kép nélkül.')
})

test('a line about a picture that stays here never makes a message longer than the server takes', async () => {
  const long = 'x'.repeat(2000), noted = (note: string): string => `${'x'.repeat(2000 - note.length - 1)}\n${note}`
  const strict = (s: Sent): Response => s.body.state?.messages.some((m) => m.text.length > 2000) ? new Response('{}', { status: 400 }) : answer()
  const texts = (t: ReturnType<typeof rig>): unknown[] => [t.phone.status().link, ...t.sent.filter((s) => s.body.state).at(-1)!.body.state!.messages.slice(0, 2).map((m) => m.text)]
  // One the phone may not have.
  const run: BlueRun = { id: 'a1', goal: 'Cél', createdAt: 'x', state: 'running', shop: null, summary: null, survey: false, shopOnly: false, sawMachine: true, draft: null, agents: [],
    messages: [false, true].map((video, i) => ({ at: 'x', from: 'blue', to: 'owner', kind: 'message' as const, text: long, picture: numbered(i), screen: true, ...(video ? { video } : {}) })) }
  assert.deepEqual(phoneView({ run, status: 'running', approvals: 0 }).messages.map((m) => m.text), [noted(PICTURE_HERE), noted(VIDEO_HERE)])
  // Two an older server has no room for: a picture and a video.
  const older = rig()
  older.messages = [{ ...shown, text: long, picture: numbered(1) }, { ...shown, text: long, picture: numbered(2), video: true }, ...[3, 4, 5, 6, 7, 8].map((n) => ({ ...shown, picture: numbered(n) }))]
  older.respond = (s) => isPicture(s) ? new Response(null, { status: 204 }) : strict(s)
  await older.on()
  await older.pass(10_000)
  assert.deepEqual(texts(older), ['connected', noted(PICTURE_HERE), noted(VIDEO_HERE)])
  // Two that do not get up.
  const lost = rig()
  lost.messages = older.messages.slice(0, 2)
  lost.respond = (s) => isPicture(s) ? new Response(null, { status: 413 }) : strict(s)
  await lost.on()
  await lost.pass(10_000)
  assert.deepEqual(texts(lost), ['connected', noted(PICTURE_HERE), noted(VIDEO_HERE)])
  assert.ok([...older.sent, ...lost.sent].every((s) => !s.body.state?.messages.some((m) => 'video' in m)))
})

const idsIn = (s: Sent): string[] => s.body.state!.messages.flatMap((m) => [...(m.picture ? [m.picture] : []), ...m.pictures ?? []])
/** The owner's message with these pictures. */
const sentOnes = (...ids: string[]): PhoneView['messages'][number] => ({ at: 'x', from: 'owner', kind: 'message', text: 'Ilyen', picture: ids[0]!, ...(ids.length > 1 ? { pictures: ids.slice(1) } : {}) })

test('the pictures of one message are not sent back up; after a restart each goes up, and is named once it is there', async () => {
  const three = [1, 2, 3].map(numbered)
  const t = rig()
  t.takesMorePictures = true
  t.respond = (s) => isPicture(s) ? new Response(null, { status: 204 }) : answer(t.ran.length ? [] : [{ id: three[0], kind: 'say', text: 'Ilyen', shop: null, picture: true, pictures: three.slice(1) }])
  t.command = async () => { t.messages = [sentOnes(...three)] }
  await t.on()
  await t.pass(5000)
  assert.deepEqual([t.ran.length, t.sent.filter(isPicture).length, idsIn(t.sent.filter((s) => s.body.state).at(-1)!)], [1, 0, three])
  // As after a restart. One that does not get up leaves a line, and costs the others nothing.
  for (const lost of [undefined, three[1], three[0]]) {
    const u = rig()
    u.takesMorePictures = true
    u.messages = [sentOnes(...three)]
    u.respond = (s) => isPicture(s) ? new Response(null, { status: (s.body as unknown as { id: string }).id === lost ? 413 : 204 }) : answer()
    await u.on()
    await u.pass(60_000)
    const states = u.sent.filter((s) => s.body.state)
    assert.deepEqual([idsIn(states[0]!), u.sent.filter(isPicture).length], [[], 3])
    const [last] = states.at(-1)!.body.state!.messages
    assert.deepEqual([last!.text, idsIn(states.at(-1)!)], [lost ? `Ilyen\n${PICTURE_HERE}` : 'Ilyen', lost === three[0] ? [] : three.filter((id) => id !== lost)])
    assert.ok(states.every((s) => s.body.state!.messages.every((m) => !m.pictures || m.picture)))
  }
})

test('a server that knows one picture a message gets the first of each, no more ids than it takes, and all once it may know more', async () => {
  const t = rig()
  let knows = false
  t.takesMorePictures = true
  t.takesFiles = true
  t.messages = [...Array.from({ length: 7 }, (_, i) => ({ ...shown, picture: numbered(i + 1) })), sentOnes(...[11, 12, 13, 14, 15].map(numbered)), ...Array.from({ length: 6 }, (_, i) => ({ ...shown, from: 'owner', picture: numbered(i + 21), file: true as const }))]
  const refused = ({ takesMorePictures, messages }: PhoneState): boolean => messages.flatMap((m) => [m.picture ?? [], m.pictures ?? []].flat()).length > (knows ? 24 : 12) || (!knows && (takesMorePictures !== undefined || messages.some((m) => m.pictures)))
  t.respond = (s) => isPicture(s) ? new Response(null, { status: 204 }) : s.body.state && refused(s.body.state) ? new Response('{}', { status: 400 }) : answer()
  await t.on()
  await t.pass(20_000)
  const last = (): Sent => t.sent.filter((s) => s.body.state).at(-1)!
  const up = (): string[] => t.sent.filter(isPicture).map((s) => (s.body as unknown as { id: string }).id)
  const files = [21, 22, 23, 24, 25, 26]
  assert.deepEqual([t.phone.status().link, idsIn(last()), up()], ['connected', [3, 4, 5, 6, 7, 11, ...files].map(numbered), [3, 4, 5, 6, 7, 11].map(numbered)])
  assert.deepEqual(last().body.state!.messages.slice(0, 3).map((m) => m.text), [`Kép\n${PICTURE_HERE}`, `Kép\n${PICTURE_HERE}`, 'Kép'])
  // Only the new words were tried: one refusal.
  assert.equal(t.sent.filter((s) => s.body.state && refused(s.body.state)).length, 1)
  knows = true
  await t.pass(3_700_000)
  assert.deepEqual([idsIn(last()), last().body.state!.takesMorePictures], [[1, 2, 3, 4, 5, 6, 7, 11, 12, 13, 14, 15, ...files].map(numbered), true])
})

test('several pictures and what came beside them: a server that lacks any mix of the newest fields gets all the others', async () => {
  const store = { id: 12, name: 'Koronakert', domain: 'koronakert.hu' }, two = [1, 2].map(numbered)
  /** What each generation of the server knows, by the words only it has. */
  const words: Record<string, (s: PhoneState) => boolean> = {
    brain: (s) => !!s.brain,
    pictures: (s) => !!s.takesMorePictures || s.messages.some((m) => !!m.pictures),
    noShop: (s) => !!s.takesNoShop,
    fixes: (s) => !!s.fixes || s.messages.some((m) => !!m.id),
    stores: (s) => !!s.takesStores || !!s.store,
    takesFixes: (s) => !!s.takesFixes,
    files: (s) => !!s.takesFiles,
    terminal: (s) => s.permissions?.terminal !== undefined,
    auto: (s) => !!s.takesAuto || s.permissions?.auto !== undefined,
    cloud: (s) => !!s.takesCloud
  }
  const names = Object.keys(words)
  for (let mix = 0; mix < 2 ** names.length; mix++) {
    const lacks = names.filter((_, i) => mix & 2 ** i)
    const t = rig()
    t.takesMorePictures = true
    t.takesFiles = true
    t.more = { brain: { model: 'opus', effort: 'medium' }, takesCloud: true, takesAuto: true, takesNoShop: true, takesStores: true, store, takesFixes: true, fixes: [{ action: 'site-1', state: 'merged', number: 7 }], permissions: { free: true, accounts: false, machine: true, words: false, terminal: true, auto: true } }
    t.messages = [{ ...sentOnes(...two), id: two[0]! }]
    const refuses = (s: Sent): boolean => !!s.body.state && lacks.some((n) => words[n]!(s.body.state!))
    t.respond = (s) => isPicture(s) ? new Response(null, { status: 204 }) : refuses(s) ? new Response('{}', { status: 400 }) : answer()
    await t.on()
    await t.pass(60_000)
    // What the server has in the end: the very last one may have been a try.
    const last = t.sent.filter((s) => s.body.state && !refuses(s)).at(-1)!
    assert.deepEqual([t.phone.status().link, names.filter((n) => !words[n]!(last.body.state!)), idsIn(last)], ['connected', lacks, lacks.includes('pictures') ? [two[0]] : two], lacks.join())
  }
})

test('an older server without pictures (404) gets none for a while, and the phone gets a line; the rest goes on', async () => {
  const t = rig()
  t.messages = [shown]
  t.respond = (s) => isPicture(s) ? new Response('', { status: 404 }) : answer([say(A)])
  await t.on()
  await t.pass(600_000)
  assert.equal(t.sent.filter(isPicture).length, 1)
  const last = t.sent.filter((s) => s.body.state).at(-1)!
  assert.deepEqual(last.body.state!.messages, [{ at: 'x', from: 'BLUE', kind: 'message', text: `Kép\n${PICTURE_HERE}` }])
  assert.deepEqual([t.phone.status().link, t.ran.length], ['connected', 1])
  await t.pass(3_600_000)
  assert.equal(t.sent.filter(isPicture).length, 2)
})

test('a picture that does not get there is tried three times; one the owner has closed meanwhile is not sent', async () => {
  const t = rig()
  t.messages = [shown]
  t.respond = (s) => isPicture(s) ? new Response('', { status: 500 }) : answer()
  await t.on()
  await t.pass(5_000)
  // The next try waits: three in three seconds would all fall into one minute of „too many”.
  assert.equal(t.sent.filter(isPicture).length, 1)
  await t.pass(600_000)
  assert.equal(t.sent.filter(isPicture).length, 3)
  assert.match(t.sent.filter((s) => s.body.state).at(-1)!.body.state!.messages[0].text, /a gépnél nézheted meg/)
  const big = rig()
  big.messages = [shown]
  big.respond = (s) => isPicture(s) ? new Response('', { status: 413 }) : answer()
  await big.on()
  await big.pass(600_000)
  assert.equal(big.sent.filter(isPicture).length, 1)
  const u = rig()
  u.messages = [shown]
  u.picture = null
  await u.on()
  await u.pass(10_000)
  assert.equal(u.sent.some(isPicture), false)
})

test('the state stays within 64 KB by leaving out the oldest messages', () => {
  const messages = Array.from({ length: 40 }, (_, i) => ({ at: 'x', from: 'BLUE', kind: 'message' as const, text: `${i} ${'ű'.repeat(1990)}` }))
  const state = fitState({ status: 'running', shop: null, goal: null, summary: null, agents: [], messages, approvals: 0, asks: [] }, [{ slug: 'bolt', name: 'Bolt' }])
  assert.ok(Buffer.byteLength(JSON.stringify(state)) <= 64 * 1024)
  assert.ok(state.messages.at(-1)!.text.startsWith('39 '))
  assert.equal(state.shops.length, 1)
})

const tmux = ((): string | null => {
  if (process.platform === 'win32') return null
  try { return execFileSync('sh', ['-c', 'command -v tmux'], { encoding: 'utf8' }).trim() || null } catch { return null }
})()

test('from the phone only drafts; after a phone message the computer is asked about every message out', { skip: tmux ? false : 'no tmux here' }, async () => {
  const box = mkdtempSync(path.join(tmpdir(), 'haszno-phone-'))
  const home = process.env.HOME
  process.env.HOME = box // the switch below installs the `blue` command into the home folder
  const script = (name: string, body: string): string => {
    const file = path.join(box, 'bin', name)
    writeFileSync(file, `#!/bin/sh\n${body}\n`)
    chmodSync(file, 0o755)
    return file
  }
  mkdirSync(path.join(box, 'bin'))
  const claude = script('claude', 'exec cat')
  const sentToWorker = path.join(box, 'sent')
  const fcc = script('fcc-worker', `if [ "$1" = status ]; then echo 'w1 running  teszt'; else echo "$@" >> '${sentToWorker}'; fi`)
  mkdirSync(path.join(box, 'blue'))
  writeFileSync(path.join(box, 'blue', 'state.json'), JSON.stringify({ version: 1, freeAll: true, machine: true, machineFree: true }))

  const socket = `haszno-phone-${process.pid}`
  const handlers = new Map<string, (...a: unknown[]) => unknown>()
  const main: WorkspaceMainContext = {
    userDataDir: box, handle: (c, fn) => void handlers.set(c, fn), on: () => undefined, send: () => undefined, pickFolder: async () => null,
    openPath: async () => undefined, trash: async () => undefined, notify: () => undefined, log: () => undefined
  }
  let waiting: PhoneCommand[] = []
  const synced: string[] = []
  const blue = installBlue(main, {
    socket, access: { origin: 'https://haszno.test', get: () => ({ token: 'haszno_kulcs', scope: 'write' }), connect: async () => null, openEditor: () => undefined },
    find: async (p) => p === 'tmux' ? tmux : p === 'claude' ? claude : p === 'fcc-worker' ? fcc : null, command: '', isRunning: () => false, attach: () => Promise.reject(new Error('unused')),
    haszno: { tools: async () => [{ name: 'haszno_list_orders', description: 'Orders.', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } }], call: async (_t, name) => ok(name === 'haszno_webshop_list' ? { items: [{ id: 3, slug: 'bolt' }] } : { slug: 'bolt', draftVersion: 7 }) },
    fetch: (async (url: string, init: RequestInit) => {
      if (init.method === 'DELETE') return new Response(null, { status: 204 })
      if (url.endsWith('/api/blue/device/wait')) return new Response(null, { status: 404 })
      synced.push(init.body as string)
      const { acks } = JSON.parse(init.body as string) as Sent['body']
      waiting = waiting.filter((c) => !acks.some((a) => a.id === c.id))
      return answer(waiting, 2)
    }) as typeof fetch
  })
  const call = async <T>(c: string, ...a: unknown[]): Promise<T> => await handlers.get(c)!(...a) as T
  const state = (): Promise<BlueState> => call('blue.state')
  const until = async (done: () => Promise<boolean>): Promise<void> => {
    for (let i = 0; i < 150; i++) {
      if (await done()) return
      await new Promise((next) => setTimeout(next, 100))
    }
    assert.fail('did not happen')
  }
  const rpc = async (method: string, params: unknown): Promise<unknown> => {
    const file = path.join(box, 'blue', 'runs', (await state()).run!.id, 'blue', 'mcp.json')
    const server = (JSON.parse(readFileSync(file, 'utf8')) as { mcpServers: { blue: { url: string; headers: Record<string, string> } } }).mcpServers.blue
    const res = await fetch(server.url, { method: 'POST', headers: server.headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
    return parseRpc(await res.text()).result
  }
  const toWorker = async (): Promise<ToolResult> => await rpc('tools/call', { name: 'message_machine', arguments: { id: 'fcc:w1', text: 'TITOK-uzenet' } }) as ToolResult
  const sentLines = (): number => { try { return readFileSync(sentToWorker, 'utf8').trim().split('\n').length } catch { return 0 } }

  try {
    waiting = [{ id: A, kind: 'say', text: 'Írd át a címet', shop: 'bolt' }]
    await call('blue.phone', true)
    await until(async () => waiting.length === 0)
    const started = (await state()).run!
    assert.deepEqual([started.shopOnly, started.phone, started.goal], [true, true, 'Írd át a címet'])
    assert.equal(((await rpc('tools/list', {})) as { tools: { name: string }[] }).tools.some((x) => x.name === 'message_machine'), false)
    assert.equal((await toWorker()).isError, true)
    await call('blue.stop')

    await call('blue.start', 'Munka', 'bolt')
    assert.equal((await toWorker()).isError, undefined)
    assert.deepEqual([sentLines(), (await state()).asks.length], [1, 0])
    // Once customers' words are read, "without asking" no longer holds in that run.
    await call('blue.stop')
    await call('blue.start', 'Rendelések', 'bolt')
    assert.equal((await rpc('tools/call', { name: 'use_haszno', arguments: { name: 'haszno_list_orders', args: {}, why: 'x' } }) as ToolResult).isError, undefined)
    assert.equal((await toWorker()).isError, undefined)
    assert.deepEqual([sentLines(), (await state()).asks.length], [1, 1])
    await call('blue.stop')
    await call('blue.start', 'Munka', 'bolt')
    await rpc('tools/call', { name: 'list_agents', arguments: {} }) // a sign that the goal has arrived
    waiting = [{ id: B, kind: 'say', text: 'Hogy állsz?', shop: null }]
    await until(async () => waiting.length === 0)
    assert.deepEqual(synced.flatMap((s) => (JSON.parse(s) as Sent['body']).acks).find((a) => a.id === B), { id: B, ok: true })
    assert.equal((await state()).run!.phone, true)
    const screen = await rpc('tools/call', { name: 'read_machine', arguments: { id: 'fcc:w1' } }) as ToolResult
    assert.match(screen.content[0]!.text!, /^Refused: the owner has written from the phone/)
    assert.equal((await toWorker()).isError, undefined)
    assert.deepEqual([sentLines(), (await state()).asks.length], [1, 1])
    await until(async () => synced.some((s) => s.includes('"approvals":1')))
    assert.equal(synced.some((s) => s.includes('TITOK')), false)
    await call('blue.phone', false)
    await call('blue.stop')
  } finally {
    blue.dispose()
    process.env.HOME = home
    try { execFileSync(tmux!, ['-L', socket, 'kill-server'], { stdio: 'ignore' }) } catch { /* already gone */ }
    rmSync(box, { recursive: true, force: true })
  }
})

test('the phone gets the steps of the team by name and tool only; a kept run hides the names', () => {
  const steps = [{ at: '2026-12-25T10:00:00.000Z', from: 'blue', tool: 'start_agent', state: 'done' as const }, { at: '2026-12-25T10:01:00.000Z', from: 'w1', tool: 'haszno_webshop_page_batch', state: 'working' as const }]
  const team = { goal: 'x', messages: [], agents: [{ id: 'w1', name: 'Panni', page: null, state: 'working', pane: null }] } as unknown as BlueRun
  assert.deepEqual(phoneView({ run: team, status: 'running', approvals: 0, steps }).steps, [{ ...steps[0], from: 'BLUE' }, { ...steps[1], from: 'Panni' }])
  assert.equal(phoneView({ run: { ...team, keptHere: true }, status: 'running', approvals: 0, steps }).steps![1]!.from, 'Ügynök')
  assert.equal(phoneView({ run: null, status: 'none', approvals: 0, steps }).steps, undefined)
})

test('what went into a step and came out goes to the phone only with the second switch, cut and without keys', () => {
  const team = { goal: 'x', messages: [], agents: [] } as unknown as BlueRun
  const secret = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789'
  const steps = Array.from({ length: 14 }, (_, i) => ({ at: `2026-12-25T10:00:${String(i).padStart(2, '0')}.000Z`, from: 'blue', tool: 'git_folder', state: 'done' as const, input: `folder: ~/haszno\ntoken: ${secret}`, output: 'á'.repeat(4000) }))
  assert.doesNotMatch(JSON.stringify(phoneView({ run: team, status: 'running', approvals: 0, steps })), /~\/haszno|áá/)
  const told = phoneView({ run: team, words: true, status: 'running', approvals: 0, steps })
  assert.doesNotMatch(JSON.stringify(told), new RegExp(secret))
  assert.deepEqual(told.steps!.map((s) => s.output?.length), [undefined, undefined, ...Array(12).fill(1500)])
  assert.match(told.steps!.at(-1)!.input!, /folder: ~\/haszno/)
  for (const tool of ['list_machine', 'list_work', 'list_repos', 'remove_work', 'offer_try']) assert.doesNotMatch(JSON.stringify(phoneView({ run: team, words: true, status: 'running', approvals: 0, steps: steps.map((s) => ({ ...s, tool })) })), /~\/haszno|áá/, tool)
  const fitted = fitState({ ...told, messages: Array.from({ length: 30 }, () => ({ at: steps[0]!.at, from: 'BLUE', kind: 'message' as const, text: 'á'.repeat(900) })) }, [])
  assert.ok(Buffer.byteLength(JSON.stringify(fitted)) <= 64 * 1024)
  assert.deepEqual([fitted.messages.length, fitted.steps!.length, fitted.steps![2]!.output], [30, 14, undefined])
})

test('a key or password that stands where a step is cut is hidden whole, and the words of other agents stay here', () => {
  const team = { goal: 'x', messages: [], agents: [] } as unknown as BlueRun
  const token = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789', link = 'postgres://user:S3cretPass@db.pelda.hu/x'
  const at = '2026-12-25T10:00:00.000Z'
  const steps = [token, link].flatMap((secret) => Array.from({ length: secret.length }, (_, i) => ({ at, from: 'blue', tool: 'use_haszno', state: 'done' as const, input: `${'x '.repeat(300 - 25)}${' '.repeat(50 - i)}${secret}`, output: `${'x '.repeat(750 - 25)}${' '.repeat(50 - i)}${secret}` })))
  for (const step of steps) {
    const said = JSON.stringify(phoneView({ run: team, words: true, status: 'running', approvals: 0, steps: [step] }).steps)
    assert.doesNotMatch(said, /ghp_|S3c|user:/)
  }
  const [other] = phoneView({ run: team, words: true, status: 'running', approvals: 0, steps: [{ at, from: 'blue', tool: 'read_machine', state: 'done', input: 'id: x', output: 'képernyő' }] }).steps!
  assert.deepEqual(other, { at, from: 'BLUE', tool: 'read_machine', state: 'done' })
})

test('a very long text without spaces does not hold the app up, and the key where it is cut goes', () => {
  const began = performance.now()
  stepWords('a-'.repeat(200_000))
  assert.ok(performance.now() - began < 2000)
  assert.doesNotMatch(stepWords(`${'token: x '.repeat(888)}ghp_abcdefghijklmnopqrstuvwxyz0123456789`), /ghp_/)
})

test('a long ask goes to the phone whole, in rows the server takes; a key in it keeps it at the computer', () => {
  const task = Array.from({ length: 300 }, (_, i) => `szó${i}`).join(' ')
  const rows = phoneDetails({ details: [{ label: 'Mappa', value: '~/bolt' }, { label: '1. feladat', value: task }] }, true)!
  assert.deepEqual([rows[0], rows[1]!.label], [{ label: 'Mappa', value: '~/bolt' }, `1. feladat (1/${rows.length - 1})`])
  assert.equal(rows.slice(1).map((r) => r.value).join(''), task)
  assert.ok(rows.every((r) => r.value.length <= 500 && r.label.length <= 60))
  // Ten steps make more than twenty rows: they go as one text.
  const steps = Array.from({ length: 24 }, (_, i) => ({ label: `${i + 1}. lépés`, value: 'x'.repeat(200) }))
  const joined = phoneDetails({ details: steps }, true)!
  assert.ok(joined.length <= 20)
  assert.equal(joined.map((r) => r.value).join(''), steps.map((d) => `${d.label}: ${d.value}`).join('\n\n'))
  assert.equal(phoneDetails({ details: [{ label: 'Feladat', value: 'x'.repeat(10_001) }] }, true), null)
  // The key stands where the text would be cut: no half of it goes out.
  const secret = `${'a '.repeat(240)}token=ghp_${'Ab1'.repeat(12)} vége`
  assert.equal(phoneDetails({ details: [{ label: 'Feladat', value: secret }] }, true), null)
  const emoji = phoneDetails({ details: [{ label: 'Feladat', value: `${'x'.repeat(499)}😀${'y'.repeat(20)}` }] }, true)!
  assert.deepEqual(emoji.map((r) => r.value.length), [499, 22])
})

test('the earlier tasks go to the phone: the newest first, only the owner\'s own words, and no summary that stays here', () => {
  const past = (n: number, more: Partial<BlueRun> = {}): BlueRun => ({ id: `r${n}`, goal: `Feladat ${n}`, createdAt: `2026-12-2${n}T10:00:00.000Z`, state: 'finished', shop: null, summary: `Kész ${n}`, agents: [], messages: [], survey: false, shopOnly: false, sawMachine: false, draft: null, ownWords: true, ...more })
  const list = [past(1), past(2, { ownWords: false }), past(3, { keptHere: true }), past(4, { state: 'stopped', summary: null }), past(5, { sawMachine: true })]
  const chats = (words: boolean): unknown => phoneView({ run: null, past: list, words, status: 'none', approvals: 0 }).chats?.map((c) => [c.title, c.state, c.summary])
  assert.deepEqual(chats(false), [['Feladat 5', 'finished', null], ['Feladat 4', 'stopped', null], ['Feladat 3', 'finished', null], ['Feladat 1', 'finished', 'Kész 1']])
  assert.deepEqual(chats(true), [['Feladat 5', 'finished', 'Kész 5'], ['Feladat 4', 'stopped', null], ['Feladat 3', 'finished', 'Kész 3'], ['Feladat 1', 'finished', 'Kész 1']])
})

test('the owner\'s file is named by its id, never sent up, and takes no place of a picture', async () => {
  const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const file = (n: number): BlueMessage => ({ at: '2026-12-25T10:00:00Z', from: 'owner', to: BLUE_ID, kind: 'message', text: `fájl ${n}`, file: { id: id(n), name: 'a.csv', kind: 'csv', size: 3 } })
  const picture = (n: number): BlueMessage => ({ at: '2026-12-25T10:00:00Z', from: BLUE_ID, to: 'owner', kind: 'message', text: `kép ${n}`, picture: id(n) })
  const view = (messages: BlueMessage[]): PhoneView => phoneView({ run: { id: '1', goal: 'x', createdAt: '2026-12-25T10:00:00Z', state: 'running', shop: null, summary: null, agents: [], messages, survey: false, shopOnly: false, sawMachine: false, draft: null }, status: 'running', approvals: 0 })
  const ids = (messages: BlueMessage[]): string[] => view(messages).messages.flatMap((m) => m.picture ?? [])
  const pictures = [1, 2, 3, 4, 5, 6].map(picture)
  const files = [11, 12, 13, 14, 15, 16, 17].map(file)
  // Twelve places for the pictures and six for the files, the newest first.
  assert.deepEqual(ids([...Array.from({ length: 13 }, (_, i) => picture(i + 30)), ...files]), [31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 12, 13, 14, 15, 16, 17].map(id))
  // A server that takes files gets them all, though it does not know pairsAgain; one that does not know the field takes six ids in all.
  for (const [n, takes, last] of [[6, true, [12, 13, 14, 15, 16, 17]], [6, false, []], [4, false, [16, 17]], [0, false, [12, 13, 14, 15, 16, 17]]] as const) {
    const t = rig()
    t.takesFiles = true
    t.messages = view([...pictures.slice(0, n), ...files]).messages
    t.respond = (s) => s.url.endsWith('/picture') ? new Response(null, { status: 204 })
      : s.body.state && (s.body.state.pairsAgain || (!takes && s.body.state.takesFiles) || s.body.state.messages.filter((m) => m.picture).length > (takes ? 12 : 6)) ? new Response('{}', { status: 400 }) : answer()
    await t.on()
    await t.pass(12_000)
    assert.deepEqual([t.phone.status().link, t.sent.flatMap((s) => s.body.state ?? []).at(-1)!.messages.flatMap((m) => m.picture ?? [])], ['connected', [...pictures.slice(0, n).map((m) => m.picture), ...last.map(id)]])
  }
  // As after a restart: nothing has been sent up yet.
  const t = rig()
  t.messages = view([picture(1), file(11)]).messages
  t.respond = (s) => s.url.endsWith('/picture') ? new Response(null, { status: 204 }) : answer()
  await t.on()
  await t.pass(6000)
  assert.deepEqual(t.sent.filter((s) => s.url.endsWith('/picture')).map((s) => (s.body as unknown as { id: string }).id), [id(1)])
  const states = t.sent.flatMap((s) => s.body.state ?? [])
  assert.deepEqual(states[0]!.messages.map((m) => m.picture), [undefined, id(11)])
  assert.deepEqual(states.at(-1)!.messages.map((m) => m.picture), [id(1), id(11)])
  assert.ok(states.every((s) => s.messages.every((m) => !('file' in m))))
})
