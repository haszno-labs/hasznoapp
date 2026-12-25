import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import { phoneDetails } from './phone'
import { rig, settle, skip, until } from './rig.test'
import type { Verdict } from './space-owner'
import { awaited, closeScript, createTidy, listScript, marksOf, NO_MS, pageOf, pagesOf, parseClosed, parseList, PHONE_MAX, REST_MS, type Closed, type PageLook, type Space, type Tidy } from './tidy'

const NOW = Date.parse('2026-12-25T12:00:00Z')
const clean: PageLook = { password: false, filled: false, signOut: false, traces: false, hidden: false }
const space = (id: number, more: Partial<Space> = {}): Space => ({ id, name: `munka ${id}`, createdAt: NOW - 5 * 3_600_000, touchedAt: NOW - 3 * 3_600_000, ownership: 'agent', paused: false, running: false,
  session: 's', pane: { id: `%${id}`, socket: '/tmp/x' }, reused: false, users: null, title: `Oldal ${id}`, urls: [`https://bolt${id}.hu/kosar?token=titkos`], looks: [clean], ...more })
const ORPHAN: Verdict = { state: 'orphan', why: 'Az ügynök panelje bezárult.' }

function setUp(t: TestContext) {
  const dir = mkdtempSync(path.join(tmpdir(), 'tidy-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const k = { now: NOW, on: true, spaces: [space(1), space(2)], verdicts: new Map<number, Verdict>(), ends: new Map<number, Closed>(), closed: [] as number[] }
  const make = (): Tidy => createTidy({ dir, now: () => k.now, on: () => k.on, spaces: async () => k.spaces, owners: async (list) => list.map((s) => k.verdicts.get(s.id) ?? ORPHAN),
    close: async (s) => { k.closed.push(s.id); return k.ends.get(s.id) ?? 'closed' }, changed: () => undefined, log: () => undefined })
  return { dir, k, make, tidy: make(), read: (name: string): string => { try { return readFileSync(path.join(dir, name), 'utf8') } catch { return '' } } }
}

test('only what is surely left behind is proposed; the rest is named or left alone', async (t) => {
  const { k, tidy } = setUp(t)
  k.spaces = [space(1), space(2), space(3), space(4, { touchedAt: NOW - REST_MS + 1000 }), space(5, { running: true }), space(6, { looks: [] })]
  k.verdicts.set(2, { state: 'alive', why: '' }).set(3, { state: 'unknown', why: 'Nem látszik.' })
  assert.deepEqual(await tidy.look(), { found: 1, unknown: 1 })
  const { items, unknown } = tidy.view()!
  assert.deepEqual(items.map(({ id: _id, ...x }) => x), [{ name: 'munka 1', page: 'bolt1.hu', title: 'Oldal 1', tabs: 1, since: new Date(NOW - 3 * 3_600_000).toISOString(), why: ORPHAN.why, marks: [] }])
  assert.deepEqual(unknown, [{ name: 'munka 3', page: 'bolt3.hu', why: 'Nem látszik.' }])
  assert.deepEqual(k.closed, [], 'a look closes nothing')
})

test('only the chosen ones close, and the log says what, when and by whose yes', async (t) => {
  const { k, tidy, read } = setUp(t)
  k.spaces = [space(1), space(2, { title: 'jelszó: alma123' })]
  await tidy.look()
  const [one, two] = tidy.view()!.items
  assert.deepEqual(await tidy.close([two!.id], 'computer'), { closed: ['munka 2'], kept: [] })
  assert.deepEqual(k.closed, [2])
  assert.deepEqual(tidy.view()!.items.map((x) => x.id), [one!.id])
  const at = new Date(NOW).toISOString(), line = { space: 2, name: 'munka 2', page: 'bolt2.hu', yes: { at, from: 'computer' } }
  assert.deepEqual(read('closed-spaces.jsonl').trim().split('\n').map((l) => JSON.parse(l) as unknown), [{ at, what: 'approved', ...line }, { at, what: 'closed', ...line }])
  assert.doesNotMatch(read('closed-spaces.jsonl') + JSON.stringify(tidy.view()), /titkos|token|alma123|kosar/)
})

test('taken into use since the proposal: it stays open, and the owner is told', async (t) => {
  const { k, tidy } = setUp(t)
  await tidy.look()
  const ids = tidy.view()!.items.map((x) => x.id)
  k.verdicts.set(1, { state: 'alive', why: 'A munkamenete még fut.' })
  k.ends.set(2, 'used')
  const { closed, kept } = await tidy.close(ids, 'computer')
  assert.deepEqual(closed, [])
  assert.deepEqual(kept.map((x) => x.name), ['munka 1', 'munka 2'])
  assert.match(kept[0]!.why, /már nem gazdátlan: A munkamenete még fut/)
  assert.match(kept[1]!.why, /használatba vette/)
  assert.deepEqual(k.closed, [2], 'the first one was not even tried')
  assert.deepEqual(tidy.view()!.result, { closed, kept })
  tidy.seen()
  assert.equal(tidy.view(), null)
})

test('a space that waits for the owner\'s sign-in is neither proposed nor closed', async (t) => {
  const { dir, k, tidy } = setUp(t)
  const put = (v: unknown): void => writeFileSync(path.join(dir, 'login-waits.json'), typeof v === 'string' ? v : JSON.stringify(v))
  const until = (ms: number): string => new Date(NOW + ms).toISOString()
  put({ version: 1, waits: [{ space: 1, name: 'munka 1', until: until(1000), more: true }, { space: 2, name: 'munka 2', until: until(-1000) }] })
  await tidy.look()
  assert.deepEqual(tidy.view()!.items.map((x) => x.name), ['munka 2'])
  const { id } = tidy.view()!.items[0]!
  put({ version: 1, waits: [{ space: 2, name: 'munka 2', until: until(1000) }] })
  assert.match((await tidy.close([id], 'computer')).kept[0]!.why, /belépésedre vár/)
  rmSync(path.join(dir, 'login-waits.json'))
  await tidy.look()
  const again = tidy.view()!.items.map((x) => x.id)
  for (const bad of ['{', '[]', { version: 2, waits: [] }, { version: 1, waits: [{ space: 1, until: 'holnap' }] }]) {
    put(bad)
    assert.throws(() => awaited(dir, NOW))
    await assert.rejects(tidy.look())
  }
  assert.equal((await tidy.close(again, 'computer')).closed.length, 0)
  assert.deepEqual(k.closed, [])
})

test('a yes to a card that has changed closes nothing', async (t) => {
  const { k, tidy } = setUp(t)
  k.spaces = [space(1)]
  await tidy.look()
  const old = tidy.view()!.items[0]!.id
  await tidy.look()
  assert.equal(tidy.view()!.items[0]!.id, old, 'the same facts are the same card')
  k.spaces = [space(1, { title: '(3) Oldal 1' })]
  await tidy.look()
  assert.deepEqual([tidy.view()!.items[0]!.id, tidy.view()!.items[0]!.title], [old, '(3) Oldal 1'], 'a title may count')
  k.spaces = [space(1, { urls: ['https://bolt1.hu/masik'] })]
  await tidy.look()
  assert.notEqual(tidy.view()!.items[0]!.id, old)
  assert.equal((await tidy.close([old], 'phone')).kept.length, 1)
  assert.deepEqual(k.closed, [])
})

test('a no holds for a day, after a restart too', async (t) => {
  const { k, tidy, make } = setUp(t)
  await tidy.look()
  tidy.dismiss([tidy.view()!.items[0]!.id])
  assert.deepEqual(tidy.view()!.items.map((x) => x.name), ['munka 2'])
  const later = make()
  k.now += NO_MS - 1000
  assert.equal((await later.look()).found, 1)
  k.now += 1000
  assert.equal((await later.look()).found, 2)
})

test('the switch is off: nothing is looked for, shown or closed', async (t) => {
  const { k, tidy } = setUp(t)
  await tidy.look()
  const { id } = tidy.view()!.items[0]!
  k.on = false
  assert.equal(tidy.view(), null)
  await tidy.close([id], 'computer')
  assert.deepEqual([await tidy.look(), k.closed], [{ found: 0, unknown: 0 }, []])
})

test('what the owner should look at twice is marked; what cannot be told says so', () => {
  const marks = (more: Partial<Space>): string[] => marksOf(space(1, more))
  assert.deepEqual(marks({}), [])
  assert.deepEqual(marks({ looks: [{ ...clean, password: true }] }), ['Belépésre vár'])
  assert.deepEqual(marks({ looks: [clean, { ...clean, signOut: true, filled: true, traces: true }] }), ['Be vagy lépve', 'Félig kitöltött űrlap'])
  assert.deepEqual(marks({ looks: [{ ...clean, traces: true }] }), ['Nem tudni, be vagy-e lépve'])
  assert.deepEqual(marks({ looks: [null] }), ['Nem tudni, be vagy-e lépve', 'Nem tudni, van-e rajta félkész űrlap'])
  assert.deepEqual(marks({ urls: ['a', 'b', 'c', 'd'].map((x) => `https://${x}.hu/`) }), ['Sok különböző oldal van nyitva benne'])
  assert.deepEqual(marks({ ownership: 'agentDelegatedToUser' }), ['Te vetted át, vagy neked maradt nyitva'])
  assert.deepEqual(marks({ ownership: 'agentDelegatedToUser', paused: true }), ['Meg van állítva'])
})

test('of an address only the domain is told', () => {
  assert.deepEqual(['https://a.hu:8443/x/y?code=1#z', 'https://nev:jelszo@a.hu/', 'about:blank', undefined, 'file:///home/x/titok.html', 'chrome://settings'].map(pageOf), ['a.hu:8443', 'a.hu', 'üres lap', 'üres lap', 'fájl a gépen', 'belső lap'])
})

test('every domain that would close is told', () => {
  assert.equal(pagesOf(['https://a.hu/1?x=1', 'https://a.hu/2', 'https://b.hu/']), 'a.hu, b.hu')
  assert.equal(pagesOf(['a', 'b', 'c', 'd', 'e'].map((x) => `https://${x}.hu/`)), 'a.hu, b.hu, c.hu és még 2')
  assert.equal(pagesOf([]), 'üres lap')
})

test('the phone gets whole cards, a few at a time, the plain ones first', async (t) => {
  const { k, tidy } = setUp(t)
  k.spaces = [space(1, { looks: [{ ...clean, password: true }] }), space(2), space(3), space(4)]
  await tidy.look()
  const cards = tidy.forPhone(5)
  assert.deepEqual(cards.map((c) => [c.title, c.risk]), [['Bezárjam? munka 2', 'normal'], ['Bezárjam? munka 3', 'normal'], ['Bezárjam? munka 4', 'normal']])
  assert.equal(cards.length, PHONE_MAX)
  assert.deepEqual(cards[0]!.details, [{ label: 'Oldal', value: 'bolt2.hu, Oldal 2' }, { label: 'Nem nyúltak hozzá', value: '3 órája' }])
  for (const c of cards) assert.ok(phoneDetails(c, true))
  assert.deepEqual([tidy.forPhone(1).length, tidy.forPhone(-1).length], [1, 0])
})

const AsyncFunction = (async () => undefined).constructor as new (...a: string[]) => (...a: unknown[]) => Promise<void>
/** Runs a script against a browser that is only an object. `during` runs while the page is looked into. */
async function runScript(script: string, spaces: Record<string, unknown>[], during?: () => void): Promise<{ out: string; closed: number[]; used: string[] }> {
  const closed: number[] = [], used: string[] = []
  let out = ''
  const ego = {
    listTaskSpaces: async () => ({ taskSpaces: structuredClone(spaces.filter((s) => !closed.includes(s.id as number))) }),
    closeTaskSpace: async (id: number) => { closed.push(id); return { done: true } }
  }
  const cdp = async (method: string): Promise<unknown> => {
    used.push(method)
    if (method === 'Target.getTargets') return { targetInfos: spaces.map((s) => ({ targetId: (s.targetIds as string[])[0], title: 'Oldal', url: s.url })) }
    if (method === 'Target.attachToTarget') return { sessionId: 'x' }
    if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'f' } } }
    if (method === 'Page.createIsolatedWorld') return { executionContextId: 1 }
    if (method === 'Runtime.evaluate') { during?.(); return { result: { value: { ...clean, traces: false } } } }
    return method === 'Network.getCookies' ? { cookies: [] } : {}
  }
  await new AsyncFunction('ego', 'cdp', 'console', script)(ego, cdp, { log: (l: string) => { out += `${l}\n` } })
  return { out, closed, used }
}
const raw = (id: number, more: Record<string, unknown> = {}): Record<string, unknown> => ({ id, name: `munka ${id}`, createdAt: 1000, touchedAt: 2000, ownership: 'agent', session: 's', pane: { id: '%1', socket: '/tmp/x' }, targetIds: [`t${id}`], activeTargetId: `t${id}`, runPids: [], url: 'https://a.hu/x?y=1', ...more })

test('the browser script lists without using a space, and does not look into one that is in use', async () => {
  const { out, used } = await runScript(listScript(3000), [raw(1), raw(2, { touchedAt: 9000 })])
  const [one, two] = parseList(out)
  assert.deepEqual([one!.looks, one!.urls, two!.looks], [[clean], ['https://a.hu/x?y=1'], []])
  assert.equal(used.filter((m) => m === 'Target.attachToTarget').length, 1)
  assert.doesNotMatch(listScript(3000) + closeScript(one!), /useTaskSpace|claimTaskSpace|takeOver|createTaskSpace|Input\./)
})

test('the users of a space are read, or nobody is named', async () => {
  const users = [{ session: 's', pane: { id: '%1', socket: '/tmp/x' }, at: 1000 }, { session: null, pane: null, at: 2000 }]
  const list = async (v: unknown): Promise<unknown> => parseList((await runScript(listScript(3000), [raw(1, { users: v })])).out)[0]!.users
  assert.deepEqual(await list(users), users)
  assert.deepEqual([await list(undefined), await list([]), await list([...users, 'x']), await list([{ session: 's' }])], [null, null, null, null])
})

test('the closing script closes exactly the unchanged space', async () => {
  const [want] = parseList((await runScript(listScript(3000), [raw(1)])).out)
  const end = async (spaces: Record<string, unknown>[], during?: () => void): Promise<[Closed, number[]]> => { const r = await runScript(closeScript(want!), spaces, during); return [parseClosed(r.out), r.closed] }
  assert.deepEqual(await end([raw(1), raw(2)]), ['closed', [1]])
  assert.deepEqual(await end([raw(2)]), ['gone', []])
  for (const more of [{ touchedAt: 2001 }, { createdAt: 1001 }, { ownership: 'user' }, { session: 'z' }, { reusedByAnotherInvocation: true }, { users: [{ session: 'z', pane: null, at: 1500 }] }, { pane: { id: '%2', socket: '/tmp/x' } }, { url: 'https://a.hu/masik' }, { runPids: [process.pid] }]) assert.deepEqual(await end([raw(1, more)]), ['used', []], JSON.stringify(more))
  // Its agent comes back while the page is looked into.
  const mine = raw(1)
  assert.deepEqual(await end([mine], () => { mine.touchedAt = 5000 }), ['used', []])
})

test('in the app: the proposal, the owner\'s yes and the phone', { skip }, (t) => rig(t, false, async (r) => {
  const ID = 41, list = [space(ID)].map((s) => ({ ...s, createdAt: 1000, touchedAt: 2000 }))
  const ego = path.join(r.box, 'ego')
  writeFileSync(path.join(r.box, 'shot'), `HASZNO_SPACES ${JSON.stringify(list)}\n`)
  writeFileSync(ego, `#!/bin/sh
case "$*" in
  'team list') echo '{"spaces":[{"id":${ID},"name":"munka"}]}' ;;
  nodejs) if grep -q 'closeTaskSpace(want'; then echo closing >> '${r.box}/closing'; echo 'HASZNO_SPACES "closed"'; else cat '${r.box}/shot'; fi ;;
  *) echo '{}' ;;
esac
`)
  chmodSync(ego, 0o755)
  r.knobs.ego = true
  const said = await r.tool('tidy_browser')
  assert.match(JSON.stringify(said), /leftBehind\D+1/)
  assert.doesNotMatch(JSON.stringify(said), /munka|bolt41/, 'BLUE hears only the numbers')
  const { items } = (await r.state()).tidy!
  assert.equal(items.length, 1)
  assert.throws(() => readFileSync(path.join(r.box, 'closing')))
  await r.call('blue.tidyClose', [items[0]!.id])
  assert.equal(readFileSync(path.join(r.box, 'closing'), 'utf8'), 'closing\n')
  assert.deepEqual((await r.state()).tidy, { items: [], unknown: [], result: { closed: [`munka ${ID}`], kept: [] } })
}, {}))

test('the phone closes with its yes, only with both switches on', { skip }, (t) => rig(t, false, async (r) => {
  const ego = path.join(r.box, 'ego')
  writeFileSync(ego, `#!/bin/sh
case "$*" in
  'team list') echo '{"spaces":[{"id":41,"name":"munka"}]}' ;;
  nodejs) if grep -q 'closeTaskSpace(want'; then echo 'HASZNO_SPACES "used"'; else echo 'HASZNO_SPACES ${JSON.stringify([space(41, { createdAt: 1000, touchedAt: 2000 })])}'; fi ;;
  *) echo '{}' ;;
esac
`)
  r.knobs.ego = true
  await r.tool('tidy_browser')
  await r.call('blue.phone', true)
  await until(t, () => !!r.phone.state)
  await settle()
  assert.ok(!r.phone.state!.asks.some((a) => a.title.startsWith('Bezárjam?')))
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhoneWords', true)
  const card = () => r.phone.state!.asks.find((a) => a.title === 'Bezárjam? munka 41')
  await until(t, () => !!card())
  const id = '00000000-0000-4000-8000-0000000000b1'
  r.knobs.inbox.push({ id, kind: 'answer', text: 'yes', shop: null, ask: card()!.id })
  await until(t, () => r.phone.acks.some((a) => a.id === id))
  assert.match(r.phone.acks.find((a) => a.id === id)!.error!, /Nyitva maradt: közben valaki használatba vette/)
}, {}))
