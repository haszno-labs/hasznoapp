import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { EventEmitter, once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { AppContext } from '../context'
import type { KeyAnswer, KeyTrouble } from './key-watch'
import type { installAgentPanel as InstallAgentPanel } from './panel'
import type { AgentEvent, AgentSession, PairResult } from './types'

const appOrigin = 'https://haszno.example'
const pairUrl = appOrigin + '/app/asztali-app'
const pairLink = 'haszno://pair?code=AHJKMNPZ29'
const token: PairResult = { token: 'fixture-only', scope: 'read', expiresAt: null, shopName: 'Test' }

const userData = mkdtempSync(join(tmpdir(), 'haszno-panel-'))
test.after(() => rmSync(userData, { recursive: true, force: true }))

function fixture(initialUrl: string, initiallyLoading = false, autoPair?: (scopes?: readonly string[], refused?: (text: string) => void) => Promise<PairResult | null>, session: AgentSession | null = null, stored: PairResult | null = null, dropSession = () => {}, detecting = async () => {}) {
  const page = Object.assign(new EventEmitter(), {
    url: initialUrl, getURL() { return this.url }, isLoadingMainFrame: () => initiallyLoading,
    isDestroyed: () => false, focus() {}, enableDeviceEmulation() {}, disableDeviceEmulation() {}, send() {}
  })
  const viewEvents = new EventEmitter()
  const viewPage = Object.assign(viewEvents, {
    isDestroyed: () => false, focus() {}, async loadURL() {}, setWindowOpenHandler() {}, close() {},
    send(name: string, value: unknown) { viewEvents.emit(name, structuredClone(value)) }
  })
  class View {
    webContents = viewPage
    setBackgroundColor() {}
    setVisible() {}
    setBounds() {}
  }
  const ipc = new EventEmitter()
  const electronPath = require.resolve('electron')
  const panelPath = require.resolve('./panel')
  const original = require.cache[electronPath]
  const originalPanel = require.cache[panelPath]
  require.cache[electronPath] = { exports: { app: { getPath: () => userData }, ipcMain: ipc, WebContentsView: View } } as NodeModule
  delete require.cache[panelPath]
  let installAgentPanel: typeof InstallAgentPanel
  try {
    installAgentPanel = require('./panel').installAgentPanel
  } finally {
    if (original) require.cache[electronPath] = original
    else delete require.cache[electronPath]
    if (originalPanel) require.cache[panelPath] = originalPanel
    else delete require.cache[panelPath]
  }

  const win = Object.assign(new EventEmitter(), {
    webContents: page, isDestroyed: () => false, getContentBounds: () => ({ width: 1100, height: 900 }),
    contentView: { children: [], addChildView() {}, removeChildView() {} }
  })
  let saved: PairResult | null = stored
  let withheld = false
  const key = { answer: 'valid' as KeyAnswer, trouble: null as KeyTrouble | null, checks: 0, kept: true, discarded: [] as string[] }
  const nav = new EventEmitter()
  const visits: string[] = []
  const panel = installAgentPanel({
    appOrigin, getWindow: () => win, showWindow() {}, log() {},
    navigate(url: string) { visits.push(url); page.url = url; nav.emit('navigate', url) }
  } as unknown as AppContext, {
    tokens: { get: () => (withheld ? null : saved) },
    key: {
      check: async () => { key.checks++; return key.answer }, trouble: () => key.trouble,
      mayPairAlone: async () => key.trouble === null,
      keeps: () => key.kept, discard: (token) => { key.discarded.push(token) },
      save: async (result, still = () => true) => { if (!still()) return false; saved = result; key.trouble = null; return { kept: key.kept } }
    },
    pairUrl, autoPair: autoPair ?? (async () => null), getSession: () => session, ensureSession: async () => session, effectiveScope: () => saved?.scope ?? null,
    adsInfo: async () => ({ state: 'no-cli' }), adsSummary: () => null, sessionStale: () => false,
    startExecuteSession: dropSession, adapter: async () => { await detecting(); return { found: !!autoPair, installHint: '', loginHint: '' } }
  })

  return {
    panel, page, nav, visits, viewPage, getSaved: () => saved,
    appearance: (dark: boolean, sender: unknown = page) => ipc.emit('haszno:appearance', { sender }, dark),
    lock: () => { withheld = true },
    key,
    /** Haszno has refused the key: key-watch.ts forgets it and tells the panel. */
    revoke: () => { saved = null; key.trouble = 'revoked'; panel.keyChanged() },
    act: (...args: unknown[]) => ipc.emit('agent-panel:action', { sender: viewPage }, ...args),
    allow: (id: string) => ipc.emit('agent-panel:action', { sender: viewPage }, 'permission', id, true),
    retry: () => ipc.emit('agent-panel:action', { sender: viewPage }, 'open-pairing')
  }
}

test('launches an approval for a loaded setup page, but ignores navigation outside the main frame', (t) => {
  const f = fixture(pairUrl, true)
  t.after(() => f.panel.dispose())
  assert.deepEqual(f.visits, [])
  f.page.emit('did-navigate-in-page', {}, pairUrl, false)
  assert.deepEqual(f.visits, [])
  f.page.emit('did-finish-load')
  assert.match(new URL(f.visits[0]).searchParams.get('challenge') ?? '', /^[A-Za-z0-9_-]{43}$/)
  f.page.emit('did-finish-load')
  assert.equal(f.visits.length, 1)
  f.panel.dispose()
  assert.equal(f.page.listenerCount('did-finish-load'), 0)
  assert.equal(f.page.listenerCount('did-navigate-in-page'), 0)
})

test('retrying from the native panel renews a still-reusable approval', async (t) => {
  const f = fixture(pairUrl)
  t.after(() => f.panel.dispose())
  const first = f.visits[0]
  f.panel.open()
  await new Promise<void>((resolve) => setImmediate(resolve))
  f.retry()
  assert.equal(f.visits.length, 2)
  assert.notEqual(f.visits[1], first)
  const exchange = t.mock.method(globalThis, 'fetch', async () => Response.json(token))
  f.page.url = first
  assert.equal(f.panel.handlePairNavigation(pairLink), false)
  assert.equal(exchange.mock.callCount(), 0)
  assert.equal(f.getSaved(), null)
})

test('reloading a matching approval renews it when the verifier expires', (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const f = fixture(pairUrl)
  t.after(() => f.panel.dispose())
  const first = f.visits[0]
  now += 15 * 60_000 - 1
  f.page.emit('did-finish-load')
  assert.deepEqual(f.visits, [first])
  f.page.emit('did-stop-loading')
  now += 1
  f.page.emit('did-finish-load')
  assert.equal(f.visits.length, 2)
  assert.notEqual(f.visits[1], first)
})

test('opening setup near expiry renews the challenge but reloading its approval page does not', (t) => {
  const f = fixture(pairUrl)
  t.after(() => f.panel.dispose())
  const first = f.visits[0]
  const openingTime = Date.now()
  t.mock.method(Date, 'now', () => openingTime + 14 * 60_000)
  f.page.emit('did-finish-load')
  assert.deepEqual(f.visits, [first])
  f.page.emit('did-stop-loading')
  f.page.url = pairUrl
  f.page.emit('did-navigate-in-page', {}, pairUrl, true)
  assert.equal(f.visits.length, 2)
  assert.notEqual(f.visits[1], first)
})

test('a stale approval reuses a just-started challenge, then renews it at the reuse cutoff', (t) => {
  const started = Date.now()
  let now = started
  t.mock.method(Date, 'now', () => now)
  const f = fixture(pairUrl)
  t.after(() => f.panel.dispose())
  const first = f.visits[0]
  const stale = pairUrl + '?challenge=stale'
  f.page.emit('did-stop-loading')
  now += 14 * 60_000 - 1
  f.page.url = stale
  f.page.emit('did-finish-load')
  assert.equal(f.visits[1], first)
  f.page.emit('did-stop-loading')
  now += 1
  f.page.url = stale
  f.page.emit('did-finish-load')
  assert.equal(f.visits.length, 3)
  assert.notEqual(f.visits[2], first)
})

test('a stripped challenge is retried once, without an automatic redirect loop', (t) => {
  const f = fixture(pairUrl)
  t.after(() => f.panel.dispose())
  const approval = f.visits[0]
  for (let i = 0; i < 2; i++) {
    f.page.url = pairUrl
    f.page.emit('did-finish-load')
    f.page.emit('did-stop-loading')
  }
  assert.deepEqual(f.visits, [approval, approval])
})

test('a failed navigation does not block pairing on the next visit to setup', (t) => {
  const f = fixture(pairUrl)
  t.after(() => f.panel.dispose())
  const approval = f.visits[0]
  f.page.url = 'data:text/html,offline'
  f.page.emit('did-stop-loading')
  f.page.url = pairUrl
  f.page.emit('did-finish-load')
  assert.deepEqual(f.visits, [approval, approval])
})

test('same-document setup opens approval, consumes only its callback and returns to status after saving', async (t) => {
  const f = fixture(appOrigin + '/app')
  t.after(() => f.panel.dispose())
  assert.deepEqual(f.visits, [])
  assert.equal(f.getSaved(), null)
  f.page.url = pairUrl + '?challenge=restored-old-challenge'
  f.page.emit('did-navigate-in-page', {}, f.page.url, true)
  const approval = f.visits[0]
  const challenge = new URL(approval).searchParams.get('challenge')
  assert.notEqual(challenge, 'restored-old-challenge')
  // A second load notification can still see the setup URL while navigation is committing.
  f.page.url = pairUrl
  f.page.emit('did-finish-load')
  assert.deepEqual(f.visits, [approval])

  f.page.url = pairUrl + '?challenge=stale'
  f.viewPage.emit('did-finish-load')
  const rejected = once(f.viewPage, 'agent-panel:state', { signal: AbortSignal.timeout(2000) })
  assert.equal(f.panel.handlePairNavigation(pairLink), false)
  const [noticeState] = await rejected
  assert.equal(noticeState.open, true)
  assert.match(noticeState.notice.text, /nem érvényes/)
  f.page.url = approval
  assert.equal(f.panel.handlePairNavigation('haszno://pair?code=bad'), false)

  const fetchFixture: typeof fetch = async (_url, init) => {
    const { verifier, code } = JSON.parse(String(init?.body))
    assert.equal(code, 'AHJKMNPZ29')
    assert.equal(createHash('sha256').update(verifier).digest('base64url'), challenge)
    return Response.json(token)
  }
  const exchange = t.mock.method(globalThis, 'fetch', fetchFixture)
  const redirect = once(f.nav, 'navigate', { signal: AbortSignal.timeout(2000) })
  assert.equal(f.panel.handlePairNavigation(pairLink), true)
  assert.equal(f.panel.handlePairNavigation(pairLink), true)
  assert.deepEqual(await redirect, [pairUrl])
  assert.deepEqual(f.getSaved(), { ...token, chosen: true })
  assert.equal(exchange.mock.callCount(), 1)
  f.page.emit('did-finish-load')
  assert.equal(f.visits.at(-1), pairUrl)
  assert.equal(f.visits.length, 2)
})

test('an expired or rejected callback cannot save a credential or leave the approval page', async (t) => {
  const f = fixture(pairUrl)
  t.after(() => f.panel.dispose())
  const initialTime = Date.now()
  let now = initialTime + 16 * 60_000
  t.mock.method(Date, 'now', () => now)
  const exchange = t.mock.method(globalThis, 'fetch', async () => Response.json({}, { status: 410 }))
  assert.equal(f.panel.handlePairNavigation(pairLink), true)
  assert.equal(exchange.mock.callCount(), 0)
  now = initialTime
  assert.equal(f.panel.handlePairNavigation(pairLink), true)
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.equal(exchange.mock.callCount(), 1)
  assert.equal(f.getSaved(), null)
  assert.equal(f.visits.length, 1)
})

test('an in-flight approval does not save a credential after the panel is disposed', async (t) => {
  const f = fixture(pairUrl)
  let complete!: (response: Response) => void
  const response = new Promise<Response>((resolve) => { complete = resolve })
  const exchange = t.mock.method(globalThis, 'fetch', () => response)
  assert.equal(f.panel.handlePairNavigation(pairLink), true)
  assert.equal(exchange.mock.callCount(), 1)
  f.panel.dispose()
  complete(Response.json(token))
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.equal(f.getSaved(), null)
  assert.equal(f.visits.length, 1)
})

test('an approval that finishes after an account switch is not saved for the other account', async (t) => {
  const f = fixture(pairUrl)
  t.after(() => f.panel.dispose())
  let complete!: (response: Response) => void
  t.mock.method(globalThis, 'fetch', () => new Promise<Response>((resolve) => { complete = resolve }))
  assert.equal(f.panel.handlePairNavigation(pairLink), true)
  f.panel.accountChanged()
  complete(Response.json(token))
  await settle()
  assert.equal(f.getSaved(), null)
})

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => setImmediate(resolve)) }

test('opening the panel in a signed-in app connects by itself, without the approval page', async (t) => {
  let asked = 0
  const f = fixture(appOrigin + '/app', false, async () => { asked++; return token })
  t.after(() => f.panel.dispose())
  assert.equal(asked, 0)
  f.panel.open()
  await settle()
  assert.deepEqual(f.getSaved(), token)
  assert.deepEqual(f.visits, [])
  f.panel.toggle()
  f.panel.open()
  await settle()
  assert.equal(asked, 1)
})

test('a key that arrives after an account switch is not saved', async (t) => {
  let answer: (r: PairResult) => void = () => undefined
  const f = fixture(appOrigin + '/app', false, () => new Promise((resolve) => { answer = resolve }))
  t.after(() => f.panel.dispose())
  f.panel.open()
  await settle()
  f.panel.accountChanged()
  answer(token)
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.equal(f.getSaved(), null)
  assert.deepEqual(f.key.discarded, [token.token])
})

test('a read-only key is swapped for a write one with one click; the approval page is only the fallback', async (t) => {
  const session = { state: 'ready', onEvent: () => () => undefined, start: async () => undefined } as unknown as AgentSession
  let owner = false
  const f = fixture(appOrigin + '/app', false, async (scopes) => {
    if (!scopes) return token
    assert.deepEqual(scopes, ['write'])
    return owner ? { ...token, token: 'fixture-write', scope: 'write' } : null
  }, session)
  t.after(() => f.panel.dispose())
  f.panel.open()
  await settle()
  assert.equal(f.getSaved()?.scope, 'read')
  owner = true
  f.retry()
  await settle()
  assert.equal(f.getSaved()?.scope, 'write')
  assert.deepEqual(f.visits, [])
})

test('an old read-only key becomes a write one when the panel opens, asked for once', async (t) => {
  const asked: unknown[] = []
  let owner = true
  const autoPair = async (scopes?: readonly string[]): Promise<PairResult | null> => {
    asked.push(scopes)
    return owner ? { ...token, token: 'fixture-write', scope: 'write' } : null
  }
  const f = fixture(appOrigin + '/app', false, autoPair, null, token)
  t.after(() => f.panel.dispose())
  f.panel.open()
  await settle()
  assert.equal(f.getSaved()?.token, 'fixture-write')
  assert.deepEqual(asked, [['write']])

  // Not the owner: the key stays, no approval page opens, and the next opening does not ask again.
  owner = false
  const g = fixture(appOrigin + '/app', false, autoPair, null, token)
  t.after(() => g.panel.dispose())
  g.panel.open()
  await settle()
  g.panel.toggle()
  g.panel.open()
  await settle()
  assert.deepEqual([g.getSaved(), g.visits, asked.length], [token, [], 2])
})

test('a read-only key that was picked on the approval page stays read-only', async (t) => {
  let asked = 0
  const chosen: PairResult = { ...token, chosen: true }
  const f = fixture(appOrigin + '/app', false, async () => { asked++; return { ...token, scope: 'write' } }, null, chosen)
  t.after(() => f.panel.dispose())
  f.panel.open()
  await settle()
  assert.deepEqual([f.getSaved(), asked], [chosen, 0])
})

test('without a write key from the session the approval page opens and the read-only key stays', async (t) => {
  const session = { state: 'ready', onEvent: () => () => undefined, start: async () => undefined } as unknown as AgentSession
  const f = fixture(appOrigin + '/app', false, async (scopes) => (scopes ? null : token), session)
  t.after(() => f.panel.dispose())
  f.panel.open()
  await settle()
  f.retry()
  await settle()
  assert.equal(f.getSaved()?.scope, 'read')
  assert.equal(f.visits.length, 1)
})

test('BLUE\'s own window gets a write key in one step, and hears why when Haszno refuses', async (t) => {
  const session = { state: 'ready', onEvent: () => () => undefined, start: async () => undefined } as unknown as AgentSession
  let owner = false
  const f = fixture(appOrigin + '/app', false, async (scopes, refused) => {
    if (!scopes) return token
    if (owner) return { ...token, token: 'fixture-write', scope: 'write' }
    refused?.('Írási kulcsot csak a bolt tulajdonosa hozhat létre')
    return null
  }, session)
  t.after(() => f.panel.dispose())
  f.panel.open()
  await settle()
  assert.deepEqual(await f.panel.grantWrite(), { refused: 'Írási kulcsot csak a bolt tulajdonosa hozhat létre' })
  assert.equal(f.getSaved()?.scope, 'read')
  // No approval page for a refusal: it would only say the same.
  assert.deepEqual(f.visits, [])
  owner = true
  assert.equal(await f.panel.grantWrite(), 'granted')
  assert.equal(f.getSaved()?.scope, 'write')
  assert.equal(await f.panel.grantWrite(), 'granted')
})

test('the panel follows the dark mode of the page, and of nobody else', (t) => {
  const f = fixture(appOrigin + '/app')
  t.after(() => f.panel.dispose())
  const seen: boolean[] = []
  f.viewPage.on('agent-panel:state', (state: { dark: boolean }) => seen.push(state.dark))
  f.viewPage.emit('did-finish-load')
  f.appearance(true)
  f.appearance(true)
  f.appearance(false, {})
  f.appearance(false)
  assert.deepEqual(seen, [false, true, false])
})

test('an approval card left open when the app is locked can only be refused', async (t) => {
  let emit: (event: AgentEvent) => void = () => undefined
  const answers: [string, boolean][] = []
  const session = {
    state: 'ready', start: async () => undefined,
    onEvent: (listener: typeof emit) => { emit = listener; return () => undefined },
    respondPermission: (id: string, allow: boolean) => { answers.push([id, allow]) }
  } as unknown as AgentSession
  const f = fixture(appOrigin + '/app', false, async () => token, session)
  t.after(() => f.panel.dispose())
  f.panel.open()
  await settle()
  emit({ type: 'permission', id: '1', title: 'x' })
  f.allow('1')
  emit({ type: 'permission', id: '2', title: 'x' })
  f.lock()
  f.allow('2')
  assert.deepEqual(answers, [['1', true], ['2', false]])
})

test('an earlier conversation is opened again, only for its own account', async (t) => {
  let listener: (event: AgentEvent) => void = () => undefined
  const started: (string | undefined)[] = []
  const prompts: unknown[][] = []
  const forgotten: string[] = []
  let next = 1
  let gone = ''
  const session = {
    state: 'idle' as string, id: undefined as string | undefined,
    onEvent: (cb: typeof listener) => { listener = cb; return () => undefined },
    async start(resume?: string) {
      started.push(resume)
      session.state = 'ready'
      session.id = resume && resume !== gone ? resume : 'chat-' + next++
      listener({ type: 'status', state: 'ready' })
    },
    async prompt(...args: unknown[]) { prompts.push(args) },
    async forget(id: string) { forgotten.push(id) }
  }
  let me = 7
  let found = Promise.resolve()
  const f = fixture(appOrigin + '/app', false, async () => ({ ...token, scope: 'write' }), session as unknown as AgentSession, null, () => { session.state = 'idle' }, () => found)
  Object.assign(f.page, { session: { fetch: async () => Response.json({ id: me }) } })
  t.after(() => f.panel.dispose())
  type Seen = { chats: { id: string; title: string }[]; chat: string | null; notice: { text: string } | null }
  let seen: Seen | undefined
  f.viewPage.on('agent-panel:state', (state: Seen) => { seen = state })
  f.viewPage.emit('did-finish-load')
  f.panel.open()
  await settle()
  f.act('send', 'Mi a helyzet?', [{ name: 'a.txt', text: 'alma' }])
  f.act('send', 'rossz', [{ name: 'a.txt' }])
  await settle()
  assert.deepEqual(prompts, [['Mi a helyzet?', '', [{ name: 'a.txt', text: 'alma' }]]])

  f.act('chat-new')
  await settle()
  assert.deepEqual(seen?.chats.map(({ id, title }) => [id, title]), [['chat-1', 'Mi a helyzet?']])
  assert.equal(seen?.chat, null)
  f.act('chat-open', 'stranger')
  f.act('chat-open', 'chat-1')
  await settle()
  assert.deepEqual(started, [undefined, undefined, 'chat-1'])
  assert.equal(seen?.chat, 'chat-1')

  f.act('chat-new')
  await settle()
  gone = 'chat-1'
  f.act('chat-open', 'chat-1')
  await settle()
  assert.match(seen?.notice?.text ?? '', /nem sikerült megnyitni/)
  assert.equal(seen?.chat, null)

  // The account is switched while the agent of an opened conversation is still starting.
  gone = ''
  let go = () => {}
  found = new Promise((resolve) => { go = resolve })
  f.act('chat-open', 'chat-1')
  await settle()
  const before = started.length
  me = 8
  session.state = 'idle'
  // Also when the panel is closed at that moment and opened again before it stops.
  f.panel.toggle()
  f.panel.accountChanged()
  f.panel.open()
  assert.deepEqual(seen?.chats, [])
  go()
  await settle()
  assert.deepEqual(started.slice(before), [undefined])
  assert.deepEqual(seen?.chats, [])
  f.act('chat-open', 'chat-1')
  await settle()
  assert.equal(started.at(-1), undefined)

  me = 7
  session.state = 'idle'
  f.panel.accountChanged()
  await settle()
  assert.equal(seen?.chats.length, 1)
  f.act('chat-delete', 'chat-1')
  await settle()
  assert.deepEqual([seen?.chats, forgotten], [[], ['chat-1']])
})

test('a refused key is not replaced by itself; the button of the panel connects again', async (t) => {
  let asked = 0
  let dropped = 0
  const session = { state: 'ready', onEvent: () => () => undefined, start: async () => undefined } as unknown as AgentSession
  const f = fixture(appOrigin + '/app', false, async () => { asked++; return { ...token, scope: 'write' } }, session, { ...token, scope: 'write' }, () => { dropped++ })
  t.after(() => f.panel.dispose())
  type Seen = { status: { state: string }; notice: { text: string } | null }
  let seen: Seen | undefined
  f.viewPage.on('agent-panel:state', (state: Seen) => { seen = state })
  f.viewPage.emit('did-finish-load')
  f.panel.open()
  await settle()
  assert.equal(seen?.status.state, 'ready')
  f.revoke()
  await settle()
  assert.deepEqual([seen.status.state, dropped, asked, f.visits.length], ['not-paired', 1, 0, 0])
  assert.match(seen.notice!.text, /visszavonta/)
  f.panel.toggle()
  f.panel.open()
  f.act('retry')
  await settle()
  assert.deepEqual([f.getSaved(), asked, f.visits.length], [null, 0, 0])
  f.act('open-pairing')
  assert.match(f.visits[0], /challenge=/)
})

test('BLUE\'s connect button replaces a refused key, and one that Haszno wants paired anew', async (t) => {
  const old: PairResult = { ...token, scope: 'write' }
  let fresh: PairResult | null = { ...old, token: 'fixture-new' }
  const f = fixture(appOrigin + '/app', false, async () => fresh, null, old)
  t.after(() => f.panel.dispose())
  f.revoke()
  await settle()
  assert.equal(f.getSaved(), null)
  assert.equal(await f.panel.grantWrite(), 'granted')
  assert.equal(f.getSaved()?.token, 'fixture-new')

  // The key that still works elsewhere stays until the approval page has brought the new one.
  f.key.trouble = 'again'
  fresh = null
  assert.equal(await f.panel.grantWrite(), 'approval')
  assert.equal(f.getSaved()?.token, 'fixture-new')
  assert.equal(f.visits.length, 1)
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ...old, token: 'fixture-newest' }))
  await f.panel.handlePairLink(pairLink)
  assert.equal(f.getSaved()?.token, 'fixture-newest')
})

test('an old read-only key is not raised when Haszno no longer takes it', async (t) => {
  let asked = 0
  const f = fixture(appOrigin + '/app', false, async () => { asked++; return { ...token, scope: 'write' } }, null, token)
  t.after(() => f.panel.dispose())
  f.key.answer = 'refused'
  f.panel.open()
  await settle()
  assert.deepEqual([asked, f.getSaved()], [0, token])
})

test('opening the panel looks at the key, and so does failed work, but not over and over', async (t) => {
  let emit: (event: AgentEvent) => void = () => undefined
  const session = {
    state: 'ready', start: async () => undefined, onEvent: (l: typeof emit) => { emit = l; return () => undefined },
    prompt: async () => { throw new Error('no') }
  } as unknown as AgentSession
  const write: PairResult = { ...token, scope: 'write' }
  const f = fixture(appOrigin + '/app', false, async () => null, session, write)
  t.after(() => f.panel.dispose())
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  assert.equal(f.key.checks, 0)
  f.panel.open()
  await settle()
  assert.equal(f.key.checks, 1)
  for (const event of [{ type: 'tool', id: '1', title: 'x', status: 'failed' }, { type: 'turn-end', stopReason: 'error' }] as AgentEvent[]) {
    emit(event)
    emit(event)
    now += 60_000
  }
  assert.equal(f.key.checks, 3)
  emit({ type: 'turn-end', stopReason: 'end_turn' })
  assert.equal(f.key.checks, 3)
  f.act('send', 'Mi a helyzet?', [])
  await settle()
  assert.equal(f.key.checks, 4)
})

test('after a restart the panel says why it is not connected, and does not connect by itself', async (t) => {
  for (const [trouble, words] of [['revoked', /visszavonta/], ['unreadable', /kulcstartó/]] as const) {
    let asked = 0
    const f = fixture(appOrigin + '/app', false, async () => { asked++; return token })
    t.after(() => f.panel.dispose())
    type Seen = { status: { state: string }; notice: { text: string } | null }
    let seen: Seen | undefined
    f.viewPage.on('agent-panel:state', (state: Seen) => { seen = state })
    f.viewPage.emit('did-finish-load')
    f.key.trouble = trouble
    f.panel.open()
    await settle()
    assert.deepEqual([seen?.status.state, asked, f.getSaved()], ['not-paired', 0, null], trouble)
    assert.match(seen!.notice!.text, words)
  }
})

test('the side panel offers connecting anew while the key still works', async (t) => {
  const session = { state: 'ready', onEvent: () => () => undefined, start: async () => undefined } as unknown as AgentSession
  const f = fixture(appOrigin + '/app', false, async () => ({ ...token, scope: 'write', token: 'fixture-new' }), session, { ...token, scope: 'write' })
  t.after(() => f.panel.dispose())
  type Seen = { status: { state: string }; reconnect: boolean; notice: { text: string } | null }
  let seen: Seen | undefined
  f.viewPage.on('agent-panel:state', (state: Seen) => { seen = state })
  f.viewPage.emit('did-finish-load')
  f.panel.open()
  await settle()
  assert.equal(seen?.reconnect, false)
  f.act('open-pairing')
  await settle()
  assert.equal(f.getSaved()?.token, 'fixture-only')
  f.key.trouble = 'again'
  f.panel.keyChanged()
  assert.deepEqual([seen!.reconnect, seen!.status.state], [true, 'ready'])
  assert.match(seen!.notice!.text, /Összekötés újra/)
  f.act('open-pairing')
  await settle()
  assert.deepEqual([f.getSaved()?.token, seen!.reconnect], ['fixture-new', false])
})

test('a key refused without a reason has a way out in the side panel, whether the agent runs or not', async (t) => {
  const running = { state: 'ready', onEvent: () => () => undefined, start: async () => undefined } as unknown as AgentSession
  for (const [session, phase] of [[running, 'ready'], [null, 'error']] as const) {
    const f = fixture(appOrigin + '/app', false, async () => ({ ...token, scope: 'write', token: 'fixture-new' }), session, { ...token, scope: 'write' })
    t.after(() => f.panel.dispose())
    type Seen = { status: { state: string }; reconnect: boolean; notice: { text: string } | null }
    let seen: Seen | undefined
    f.viewPage.on('agent-panel:state', (state: Seen) => { seen = state })
    f.viewPage.emit('did-finish-load')
    f.panel.open()
    await settle()
    f.key.trouble = 'unsure'
    f.panel.keyChanged()
    assert.deepEqual([seen!.reconnect, seen!.status.state], [true, phase])
    assert.match(seen!.notice!.text, /nem mondta meg.*Összekötés újra/)
    // A good answer takes both back.
    f.key.trouble = null
    f.panel.keyChanged()
    assert.deepEqual([seen!.reconnect, seen!.notice], [false, null])
    f.key.trouble = 'unsure'
    f.panel.keyChanged()
    // The clear word takes the place of the unclear one.
    f.key.trouble = 'again'
    f.panel.keyChanged()
    assert.match(seen!.notice!.text, /új összekötést kér/)
    f.act('open-pairing')
    await settle()
    assert.deepEqual([f.getSaved()?.token, seen!.reconnect], ['fixture-new', false], phase)
  }
})

test('BLUE\'s button only looks again when the key was refused without a reason and works by now', async (t) => {
  let asked = 0
  const f = fixture(appOrigin + '/app', false, async () => { asked++; return null }, null, { ...token, scope: 'write' })
  t.after(() => f.panel.dispose())
  let looks = 0
  Object.defineProperty(f.key, 'trouble', { get: () => (f.key.checks > 0 ? null : (looks++, 'unsure')), set: () => undefined })
  assert.equal(await f.panel.grantWrite(), 'granted')
  assert.deepEqual([asked, f.visits.length, looks > 0], [0, 0, true])
})

test('where nobody knows whose the old key was, the panel says before and after that the notes are not found', async (t) => {
  const f = fixture(appOrigin + '/app', false, async () => ({ ...token, scope: 'write' }), null, { ...token, scope: 'write' })
  t.after(() => f.panel.dispose())
  let notice = ''
  f.viewPage.on('agent-panel:state', (state: { notice: { text: string } | null }) => { notice = state.notice?.text ?? '' })
  f.viewPage.emit('did-finish-load')
  f.key.kept = false
  f.panel.open()
  await settle()
  f.revoke()
  await settle()
  assert.match(notice, /visszavonta.*nem jelennek meg/)
  assert.equal(await f.panel.grantWrite(), 'granted')
  await settle()
  assert.match(notice, /csatlakozott.*nem jelennek meg/)
})
