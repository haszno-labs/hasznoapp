import { app, clipboard, ipcMain, WebContentsView } from 'electron'
import { hostname } from 'node:os'
import * as path from 'node:path'
import { readAccount } from '../accounts-logic'
import type { AppContext } from '../context'
import { redact } from '../diagnostics-logic'
import { parseFiles } from './attachments'
import { chatTitle, createChats, type Chat } from './chats'
import { livePictures } from '../blue-design'
import { AGENT_PANEL_HTML, type AgentPanelState } from './panel-html'
import { createPkce, exchangePairCode, isPairingPage, pairingPageUrl, parsePairLink } from './pairing'
import { createRepos } from './repos'
import type { KeyTrouble, KeyWatch } from './key-watch'
import type { createTokenStore } from './token-store'
import { adsActionPrompt, adsStatusView, EXECUTE_PROPOSALS_PROMPT, type AdsInfo } from './ads-logic'
import type { WeeklySummary } from './ads-weekly-store'
import type { AdapterInfo, AgentEvent, AgentFile, AgentScope, AgentSession, AgentState, PairResult } from './types'

interface AgentPanelDeps {
  getSession(): AgentSession | null
  ensureSession(): Promise<AgentSession | null>
  adapter(): Promise<AdapterInfo>
  tokens: Pick<ReturnType<typeof createTokenStore>, 'get'>
  key: Omit<KeyWatch, 'fetch'>
  pairUrl: string
  /** A key from the app's own signed-in session: write for the shop's owner, else read; null = the approval page is needed. */
  autoPair(scopes?: readonly AgentScope[], refused?: (text: string) => void): Promise<PairResult | null>
  /** Google Ads availability (local haszno CLI); `fresh` forces a re-detect. */
  adsInfo(fresh: boolean): Promise<AdsInfo>
  adsSummary(): WeeklySummary | null
  /** Drop the current session so the next one is another conversation (scope stays the paired token's). */
  startExecuteSession(): void
  /** Scope the next/current session uses: always the paired token's scope. */
  effectiveScope(): AgentScope | null
  /** True when the running session was started without the haszno-ads server although it is available now (or the reverse). */
  sessionStale(): boolean
}

const WIDTH = 420
const MIN_PAGE_WIDTH = 680
const WRITE_NOTICE = 'BLUE csatlakozott a fiókodhoz, és módosíthat is. Itt minden módosítás előtt megkérdez.'

const TROUBLE: Partial<Record<KeyTrouble, string>> = {
  revoked: 'A Haszno visszavonta ennek a gépnek a kulcsát: megváltozott a jelszavad, vagy leválasztottad a gépet. Az újbóli összekötéshez kattints a „Csatlakoztasd a Haszno-fiókod” gombra.',
  unreadable: 'A Haszno-kulcs nem olvasható a rendszer kulcstartójából. Oldd fel a kulcstartót, és nyisd meg újra ezt a panelt. Ha így sem megy, kattints a „Csatlakoztasd a Haszno-fiókod” gombra: a mostani kulcsfájlt az app félreteszi, ha a rendszer engedi.',
  again: 'A Haszno új összekötést kér ehhez a géphez. A mostani kulcs addig megmarad. Kattints az „Összekötés újra” gombra.',
  unsure: 'A Haszno elutasította a gép kulcsát, de nem mondta meg, miért. A kulcs megmarad, és az app újra megpróbálja. Ha nem jön helyre, kattints az „Összekötés újra” gombra.'
}
/** Before and after a new key takes the place of one whose owner the app never learnt. */
const NOT_KEPT = ' A korábbi kulcsról nem derült ki, kié volt, ezért BLUE korábbi jegyzetei, szabályai, időzített feladatai és futásai az új kulccsal nem jelennek meg. A fájljaik a gépen maradnak.'
/** Haszno is asked about the key at most this often because of failed work. */
const FAILED_CHECK_MS = 60_000

export type GrantResult = 'granted' | 'panel' | 'approval' | { refused: string }

export function installAgentPanel(ctx: AppContext, deps: AgentPanelDeps): {
  open(prefill?: string): void
  showSummary(): void
  toggle(): void
  handlePairLink(url: string): Promise<void>
  handlePairNavigation(url: string): boolean
  /** A write key in one step, for BLUE's own window. 'panel': no key yet, the panel is open; 'approval': the approval page is open. */
  grantWrite(): Promise<GrantResult>
  /** Another account (or none) is signed in now. */
  accountChanged(): void
  /** The key is gone (withdrawn or over its time), or there is another trouble with it. */
  keyChanged(): void
  dispose(): void
} {
  const win = ctx.getWindow()
  if (!win) throw new Error('Az agent panelhez szükség van a főablakra.')
  const view = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'panel-preload.js')
    }
  })
  const wc = view.webContents
  const page = win.webContents
  const pageView = win.contentView.children.find((child) => child instanceof WebContentsView && child.webContents === page)
  const state: AgentPanelState = {
    status: { type: 'status', state: 'idle' }, scope: null, command: '', notice: null, reconnect: false, conversation: 0, open: false, dark: false,
    ads: null, summary: null, repos: null, chats: [], chat: null, person: 0
  }
  const chats = createChats(path.join(app.getPath('userData'), 'agent-chats.json'), ctx.log)
  const repos = createRepos(ctx.appOrigin, ((url: string, init: RequestInit) => page.session.fetch(url, init)) as typeof fetch, () => publish())
  const queued: AgentEvent[] = []
  const permissions = new Set<string>()
  let info: AdapterInfo | null = null
  let bound: AgentSession | null = null
  let unsubscribe: (() => void) | undefined
  let credential: string | null = null
  let refreshTask: Promise<void> | null = null
  let pairing = false
  let account = 0
  /** The signed-in account's id: its chats are listed. */
  let owner: number | null = null
  /** The conversation in the panel, from its first message on. */
  let chat: Chat | null = null
  /** The approval page was opened to replace a read-only key. */
  let upgrading = false
  /** A write key was already asked for this account since the start. */
  let askedWrite = false
  let prompting: AgentSession | null = null
  let dockedViewport = false
  let ready = false
  let disposed = false
  let checkedAt = -Infinity

  function layout(): void {
    if (!win || win.isDestroyed()) return
    const { width, height } = win.getContentBounds()
    const panelWidth = Math.min(WIDTH, width)
    const docked = state.open && width - panelWidth >= MIN_PAGE_WIDTH
    const pageWidth = docked ? width - panelWidth : width
    if (pageView) {
      pageView.setBounds({ x: 0, y: 0, width: pageWidth, height })
    } else if (docked && !page.isDestroyed() && page.getURL()) {
      // BrowserWindow keeps its primary view private. Reserve room in its viewport at native scale.
      page.enableDeviceEmulation({
        screenPosition: 'desktop', screenSize: { width: 0, height: 0 }, viewPosition: { x: 0, y: 0 },
        viewSize: { width: pageWidth, height }, deviceScaleFactor: 0, scale: 1
      })
      dockedViewport = true
    } else if (dockedViewport && !page.isDestroyed()) {
      page.disableDeviceEmulation()
      dockedViewport = false
    }
    view.setBounds({ x: width - panelWidth, y: 0, width: panelWidth, height })
  }

  function publish(): void {
    if (!ready || disposed || wc.isDestroyed()) return
    state.summary = deps.adsSummary()
    state.repos = repos.view()
    // Nothing of it while the app is locked or signed out.
    state.chats = owner !== null && deps.tokens.get() ? chats.list(owner).map(({ id, title, at }) => ({ id, title, at })) : []
    state.chat = chat?.id ?? null
    wc.send('agent-panel:state', state)
    delete state.prefill
    delete state.summaryOpen
  }

  function setStatus(phase: AgentState, message?: string): void {
    state.status = { type: 'status', state: phase, message }
    state.command = phase === 'missing-adapter' ? info?.installHint ?? '' :
      phase === 'needs-login' ? info?.loginHint ?? '' : ''
    if (phase !== 'busy' && phase !== 'starting') permissions.clear()
    publish()
  }

  function bind(session: AgentSession | null): void {
    if (bound === session) return
    unsubscribe?.()
    permissions.clear()
    bound = session
    unsubscribe = session?.onEvent((event) => {
      if (disposed || bound !== session) return
      // Haszno may have refused the key: the agent only says that something has failed.
      if ((event.type === 'status' && event.state === 'error') || (event.type === 'turn-end' && event.stopReason === 'error') || (event.type === 'tool' && event.status === 'failed')) afterFailure()
      if (event.type === 'status') {
        setStatus(event.state, event.message)
        return
      }
      if (event.type === 'permission') permissions.add(event.id)
      if (event.type === 'turn-end') permissions.clear()
      if (ready && !wc.isDestroyed()) wc.send('agent-panel:event', event)
      else if (!ready) queued.push(event)
    })
  }

  function afterFailure(): void {
    if (Date.now() - checkedAt < FAILED_CHECK_MS) return
    checkedAt = Date.now()
    void deps.key.check()
  }

  /** What is wrong with the key, also after a restart; it does not cover what was just said. */
  function tellTrouble(): void {
    const trouble = deps.key.trouble()
    state.reconnect = trouble === 'again' || trouble === 'unsure'
    const text = trouble && TROUBLE[trouble]
    if (Object.values(TROUBLE).some((t) => state.notice?.text.startsWith(t))) state.notice = null
    if (text) state.notice ??= { text: text + (deps.key.keeps() ? '' : NOT_KEPT), error: true }
  }

  function syncToken(): boolean {
    tellTrouble()
    const stored = deps.tokens.get()
    const next = stored?.token ?? null
    if (next !== credential) {
      if (credential !== null) {
        state.conversation++
        state.person++
      }
      queued.length = 0
      bind(null)
      credential = next
    }
    state.scope = stored ? deps.effectiveScope() ?? stored.scope : null
    return stored !== null
  }

  async function loadOwner(): Promise<void> {
    if (owner !== null) return
    const mine = account
    const me = await (async () => {
      const response = await page.session.fetch(`${ctx.appOrigin}/api/auth/me`, {
        headers: { Accept: 'application/json' }, credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(8000)
      })
      return readAccount(response.status, await response.json())
    })().catch(() => null)
    // Without it the chat works, only the earlier ones are not listed.
    if (me && mine === account) owner = me.id
  }

  async function loadAds(): Promise<void> {
    try {
      state.ads = adsStatusView(await deps.adsInfo(true))
    } catch {
      state.ads = null
    }
  }

  /** First opening in a signed-in app: connects by itself. The button with the approval page is the fallback. */
  async function connect(): Promise<boolean> {
    // No key for an agent that cannot run, and none while an approval is under way.
    if (pairing || activeChallenge()) return false
    setStatus('starting')
    const mine = account
    info = await deps.adapter().catch(() => null)
    if (!info?.found || disposed) return false
    // The owner may have unlinked this computer: only a click of the person here connects it again.
    if (!(await deps.key.mayPairAlone()) || disposed || mine !== account) return syncToken()
    askedWrite = true
    const result = await deps.autoPair()
    // Signed out or switched account meanwhile: this key is not the current account's.
    if (!result || disposed || mine !== account || deps.tokens.get()) {
      if (result) deps.key.discard(result.token)
      return syncToken()
    }
    let kept = true
    try {
      const saved = await deps.key.save(result, () => !disposed && mine === account && !deps.tokens.get())
      if (!saved) return syncToken()
      kept = saved.kept
    } catch (error) {
      state.notice = { text: error instanceof Error ? error.message : 'Nem sikerült menteni a Haszno-kulcsot.', error: true }
      return false
    }
    state.notice = {
      text: (result.scope === 'write' ? WRITE_NOTICE : 'BLUE csatlakozott a fiókodhoz, csak olvasási joggal. Módosítási jogot a bolt tulajdonosa adhat.') + (kept ? '' : NOT_KEPT),
      error: false
    }
    return syncToken()
  }

  /** A read-only key from before write keys were the default is swapped by itself; without an answer it stays as it is. */
  async function raiseKey(): Promise<void> {
    const old = deps.tokens.get()
    if (askedWrite || pairing || activeChallenge() || old?.scope !== 'read' || old.chosen) return
    askedWrite = true
    if (!bound) setStatus('starting')
    const mine = account
    // A key the owner has withdrawn must not be swapped for a working one by itself.
    if (await deps.key.check() !== 'valid' || disposed || mine !== account) return
    const result = await deps.autoPair(['write']).catch(() => null)
    if (!result || disposed || mine !== account || deps.tokens.get()?.token !== old.token) {
      if (result) deps.key.discard(result.token)
      return
    }
    try {
      const saved = await deps.key.save(result, () => !disposed && mine === account && deps.tokens.get()?.token === old.token)
      if (saved) state.notice = { text: WRITE_NOTICE + (saved.kept ? '' : NOT_KEPT), error: false }
    } catch { /* the old key still works */ }
  }

  /** „Módosítási jog megadása”: swaps a read-only key for a write one, with the approval page only as the fallback. */
  async function upgradeKey(): Promise<GrantResult> {
    const busy: GrantResult = { refused: 'A csatlakoztatás már folyamatban van. Várj pár másodpercet, és próbáld újra.' }
    if (pairing) return busy
    pairing = true
    state.notice = { text: deps.key.trouble() ? 'Összekötés folyamatban…' : 'Módosítási jog kérése…', error: false }
    publish()
    const mine = account
    let result: PairResult | null = null
    let why = null as string | null
    let saved: GrantResult = 'granted'
    try {
      result = await deps.autoPair(['write'], (text) => { why = text })
      await refreshTask
      if (result) {
        try {
          const done = await deps.key.save(result, () => !disposed && mine === account)
          if (done) state.notice = { text: WRITE_NOTICE + (done.kept ? '' : NOT_KEPT), error: false }
        } catch (error) {
          const text = error instanceof Error ? error.message : 'Nem sikerült menteni a Haszno-kulcsot.'
          state.notice = { text, error: true }
          saved = { refused: text }
        }
      }
    } catch {
      // Falls through to the approval page, as when the session gave no key.
      result = null
    } finally {
      pairing = false
    }
    if (disposed) return busy
    // The other account could not connect while this was under way.
    if (mine !== account) {
      state.notice = null
      if (state.open) await refresh()
      return busy
    }
    // The opening panel got a write key by itself meanwhile (raiseKey).
    if (!result && deps.tokens.get()?.scope === 'write' && !deps.key.trouble()) {
      state.notice = { text: WRITE_NOTICE, error: false }
      if (state.open) await refresh()
      else syncToken()
      return 'granted'
    }
    // Haszno said no: the approval page would say the same, so say it here.
    if (!result && why) {
      state.notice = { text: why, error: true }
      publish()
      return { refused: why }
    }
    if (!result) {
      state.notice = null
      startPairing(true)
      return 'approval'
    }
    if (state.open) await refresh()
    else syncToken()
    return saved
  }

  async function grantWrite(): Promise<GrantResult> {
    if (disposed) return { refused: 'A főablak be van zárva.' }
    syncToken()
    const scope = deps.tokens.get()?.scope
    let trouble = deps.key.trouble()
    if (trouble === 'unsure') {
      await deps.key.check()
      trouble = deps.key.trouble()
    }
    if (scope === 'write' && !trouble && deps.tokens.get()) return 'granted'
    if (scope || trouble) return upgradeKey()
    open()
    return 'panel'
  }

  async function loadAgent(): Promise<void> {
    const mine = account
    await Promise.all([loadAds(), loadOwner()])
    if (disposed) return
    await raiseKey()
    if (disposed) return
    if (!syncToken() && !(await connect())) return setStatus('not-paired')
    if (disposed) return
    if (bound && deps.getSession() === bound && ['ready', 'busy', 'starting'].includes(bound.state) &&
      !(bound.state === 'ready' && deps.sessionStale())) {
      return publish()
    }
    // A stopped or replaced agent goes on with the same conversation.
    const back = chat?.id
    bind(null)
    if (back) {
      state.conversation++
      queued.length = 0
      // Only a new session replays it.
      if (deps.getSession()?.state !== 'busy') deps.startExecuteSession()
    }
    setStatus('starting')
    try {
      info = await deps.adapter()
      // The conversation to go on with belongs to the account before: the next refresh starts afresh.
      if (disposed || mine !== account) return
      if (!info.found) return setStatus('missing-adapter')
      const session = await deps.ensureSession()
      if (disposed || mine !== account) return
      if (!session) return setStatus(syncToken() ? 'error' : 'not-paired')
      bind(session)
      if (session.state === 'idle') await session.start(back)
      if (back && !disposed && bound === session && chat?.id === back && session.state === 'ready' && session.id !== back) {
        chat = null
        state.conversation++
        state.notice = { text: 'Ezt a beszélgetést nem sikerült megnyitni, ezért újat kezdtem.', error: true }
        publish()
      }
      if (!disposed && state.status.state !== session.state) setStatus(session.state)
    } catch {
      if (!disposed && state.status.state === 'starting') setStatus('error')
    }
  }

  function refresh(): Promise<void> {
    const mine = account
    refreshTask ??= loadAgent().finally(() => {
      refreshTask = null
      // It stopped because the account was switched: the open panel still needs its agent.
      if (mine !== account && state.open && !disposed) void refresh()
    })
    return refreshTask
  }

  function reveal(prefill?: string): void {
    if (disposed || !win || win.isDestroyed()) return
    ctx.showWindow()
    state.open = true
    if (prefill !== undefined) state.prefill = prefill
    win.contentView.addChildView(view)
    view.setVisible(true)
    layout()
    wc.focus()
    publish()
  }

  function open(prefill?: string): void {
    if (disposed) return
    // The agent talks to Haszno by itself, so the app would not hear that its key was refused.
    void deps.key.check()
    void refresh()
    reveal(prefill)
  }

  function close(): void {
    if (!state.open) return
    state.open = false
    publish()
    view.setVisible(false)
    layout()
    if (win && !win.isDestroyed()) win.webContents.focus()
  }

  function showSummary(): void {
    state.summaryOpen = true
    open()
  }

  /** „Javaslatok végrehajtása”: a fresh interactive write-scope conversation; the agent still needs approval per execute=true. */
  async function executeProposals(): Promise<void> {
    const summary = deps.adsSummary()
    if (!summary || state.ads?.state !== 'ready' || state.status.state !== 'ready' || !syncToken()) return
    // Executing proposals needs a write pairing; a read-only pairing never gets write tools.
    if (deps.tokens.get()?.scope !== 'write') return
    if (!(await openChat(null)) || !bound || bound.state !== 'ready') return
    await prompt(EXECUTE_PROPOSALS_PROMPT(summary.text))
  }

  /** An earlier conversation, or a new one. */
  async function openChat(next: Chat | null): Promise<boolean> {
    const allowed = (): boolean => !disposed && state.status.state === 'ready' && !prompting && syncToken()
    const mine = account
    if (allowed()) await refreshTask
    if (!allowed() || mine !== account) {
      // Locked meanwhile, for one: nothing of the conversation stays on the screen.
      publish()
      return false
    }
    deps.startExecuteSession()
    chat = next
    state.notice = null
    state.conversation++
    queued.length = 0
    bind(null)
    setStatus('starting')
    void repos.restore(next?.repos ?? [])
    await refresh()
    return !disposed && mine === account
  }

  async function deleteChat(id: string): Promise<void> {
    if (owner === null || state.status.state !== 'ready' || !deps.tokens.get()) return
    const mine = owner
    // The open one is closed first.
    if (chat?.id === id && !(await openChat(null))) return
    chats.remove(mine, id)
    publish()
    await bound?.forget(id).catch((error: unknown) => ctx.log('A beszélgetést a Claude Code nem törölte.', error))
  }

  function toggle(): void {
    if (state.open) close()
    else open()
  }

  let pendingPkce: (ReturnType<typeof createPkce> & { at: number }) | null = null
  let loadingApproval = false
  let retriedApprovalRedirect = false
  const activeChallenge = () => pendingPkce && Date.now() - pendingPkce.at < 15 * 60_000 ? pendingPkce : null

  function startPairing(renew = false): void {
    const upgrade = (renew || (upgrading && activeChallenge() !== null)) && (deps.tokens.get()?.scope === 'read' || ['again', 'unsure'].includes(deps.key.trouble() ?? ''))
    if (disposed || pairing || (loadingApproval && !renew) || (deps.tokens.get() && !upgrade)) return
    const active = activeChallenge()
    // Keep duplicate load notifications idempotent, but give a reopened setup a full approval window.
    const pkce = !renew && active && Date.now() - active.at < 14 * 60_000
      ? active : { ...createPkce(), at: Date.now() }
    if (pkce !== pendingPkce) retriedApprovalRedirect = false
    pendingPkce = pkce
    upgrading = upgrade
    if (state.open) close()
    loadingApproval = true
    ctx.navigate(pairingPageUrl(deps.pairUrl, pkce.challenge))
  }

  function onMainLoadStopped(): void {
    if (!loadingApproval || page.isDestroyed() || page.isLoadingMainFrame()) return
    loadingApproval = false
    const url = page.getURL()
    if (!isPairingPage(url, deps.pairUrl)) return
    if (pendingPkce && isPairingPage(url, deps.pairUrl, pendingPkce.challenge)) {
      retriedApprovalRedirect = false
    } else if (!retriedApprovalRedirect) {
      retriedApprovalRedirect = true
      onPairPageLoaded()
    } else {
      state.notice = { text: 'Nem sikerült megnyitni a jóváhagyást. Indítsd újra a csatlakoztatást.', error: true }
      open()
    }
  }

  function onPairPageLoaded(): void {
    const url = page.getURL()
    const active = activeChallenge()
    if (isPairingPage(url, deps.pairUrl) && (!active || !isPairingPage(url, deps.pairUrl, active.challenge))) {
      startPairing()
    }
  }

  function onPairPageChanged(_event: unknown, _url: string, isMainFrame: boolean): void {
    if (isMainFrame) onPairPageLoaded()
  }

  function handlePairNavigation(url: string): boolean {
    if (!parsePairLink(url)) return false
    // Do not hand codes to the OS when this window can complete the exchange itself.
    const challenge = pendingPkce?.challenge
    const urlNow = page.getURL()
    if (!isPairingPage(urlNow, deps.pairUrl)) return false
    if (!challenge || !isPairingPage(urlNow, deps.pairUrl, challenge)) {
      state.notice = { text: 'Ez a jóváhagyás már nem érvényes. Indítsd újra a csatlakoztatást.', error: true }
      open()
      return false
    }
    void handlePairLink(url)
    return true
  }

  async function handlePairLink(url: string): Promise<void> {
    if (disposed || pairing) return
    const code = parsePairLink(url)
    if (!code) {
      state.notice = { text: 'A párosítási hivatkozás érvénytelen. Kérj új kódot a Haszno oldalán.', error: true }
      open()
      return
    }
    // Only a pairing this app started (within 15 minutes) can be finished: the verifier never left this process.
    const pending = activeChallenge()
    if (!pending) {
      state.notice = { text: 'Ezt a párosítást nem ebből az appból indították. Kattints itt a „Csatlakoztatás” gombra, és onnan párosíts.', error: true }
      open()
      return
    }
    pairing = true
    const mine = account
    try {
      const result = await exchangePairCode(ctx.appOrigin, code, pending.verifier, hostname())
      // Another account signed in meanwhile: this key is not theirs.
      if (mine !== account) return deps.key.discard(result.token)
      pendingPkce = null
      await refreshTask
      if (disposed || mine !== account) return deps.key.discard(result.token)
      const saved = await deps.key.save({ ...result, chosen: true }, () => !disposed && mine === account)
      if (!saved) return
      upgrading = false
      if (isPairingPage(page.getURL(), deps.pairUrl, pending.challenge)) ctx.navigate(deps.pairUrl)
      state.notice = { text: 'A Haszno-fiók párosítása sikerült.' + (saved.kept ? '' : NOT_KEPT), error: false }
      const updating = refresh()
      reveal()
      await updating
    } catch (error) {
      if (disposed) return
      state.notice = { text: error instanceof Error ? error.message : 'Nem sikerült párosítani a Haszno-fiókot.', error: true }
      open()
    } finally {
      pairing = false
    }
  }

  async function prompt(text: string, context = '', files: AgentFile[] = []): Promise<void> {
    if (!bound || prompting === bound || deps.getSession() !== bound || bound.state !== 'ready') return
    const session = bound
    if (!syncToken() || bound !== session) {
      void refresh()
      return
    }
    prompting = session
    if (owner !== null && session.id) {
      chat = { id: session.id, title: chat?.title ?? chatTitle(redact(credential ? text.replaceAll(credential, '') : text)), at: Date.now(), repos: repos.attached() }
      chats.put(owner, chat)
    }
    try {
      await session.prompt(text, context, files)
    } catch {
      afterFailure()
      if (disposed || bound !== session) return
      state.notice = { text: 'Nem sikerült elküldeni az üzenetet. Próbáld újra.', error: true }
      publish()
    } finally {
      if (prompting === session) prompting = null
    }
  }

  function action(event: Electron.IpcMainEvent, name: unknown, value: unknown, allow: unknown): void {
    if (disposed || !state.open || event.sender !== wc) return
    if (name === 'close') close()
    else if (name === 'open-pairing' && state.status.state === 'not-paired') startPairing(true)
    else if (name === 'open-pairing' && ((state.scope === 'read' && state.status.state === 'ready') || (state.reconnect && ['ready', 'error'].includes(state.status.state)))) void upgradeKey()
    else if (name === 'retry') void refresh()
    else if (name === 'copy' && typeof value === 'string' && value && (value === state.command || value === state.ads?.command)) clipboard.writeText(value)
    else if (name === 'ads' && state.ads?.state === 'ready' && state.status.state === 'ready') {
      const text = adsActionPrompt(value)
      if (text) void prompt(text)
    }
    else if (name === 'ads-execute') void executeProposals()
    else if (name === 'send' && typeof value === 'string' && value.trim()) {
      const files = parseFiles(allow)
      if (files) void prompt(value.trim(), repos.context(), files)
    }
    else if (name === 'chat-new') void openChat(null)
    else if (name === 'chat-open' && owner !== null) {
      const next = chats.list(owner).find(({ id }) => id === value)
      if (next && next.id !== chat?.id) void openChat(next)
    }
    else if (name === 'chat-delete' && typeof value === 'string') void deleteChat(value)
    else if (name === 'repo-page') {
      close()
      ctx.navigate(new URL('/app/kod-repok', ctx.appOrigin).href)
    }
    // Not while the app is locked or signed out.
    else if (typeof name === 'string' && name.startsWith('repo')) {
      if (!deps.tokens.get()) return
      if (name === 'repos') void repos.load()
      else if (name === 'repo-attach' && typeof value === 'number') repos.toggle(value)
      else if (name === 'repo-link' && typeof value === 'string') void repos.link(value, allow === true)
      else if (name === 'repo-risk-close') repos.dropRisk()
    }
    else if (bound && deps.getSession() === bound) {
      if (name === 'cancel' && bound.state === 'busy') bound.cancel()
      else if (name === 'permission' && typeof value === 'string' && typeof allow === 'boolean' && permissions.delete(value)) {
        // A card left open when the app was locked or signed out can only be refused.
        bound.respondPermission(value, allow && deps.tokens.get() !== null)
      }
    }
  }

  function appearance(event: Electron.IpcMainEvent, dark: unknown): void {
    if (disposed || event.sender !== page || state.dark === (dark === true)) return
    state.dark = dark === true
    publish()
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    bind(null)
    queued.length = 0
    ipcMain.removeListener('agent-panel:action', action)
    ipcMain.removeListener('haszno:appearance', appearance)
    if (!page.isDestroyed()) {
      page.removeListener('dom-ready', layout)
      page.removeListener('did-finish-load', onPairPageLoaded)
      page.removeListener('did-navigate-in-page', onPairPageChanged)
      page.removeListener('did-stop-loading', onMainLoadStopped)
    }
    win?.removeListener('resize', layout)
    win?.removeListener('closed', dispose)
    if (win && !win.isDestroyed()) {
      state.open = false
      layout()
      win.contentView.removeChildView(view)
    }
    if (!wc.isDestroyed()) wc.close()
  }

  view.setBackgroundColor('#00000000')
  view.setVisible(false)
  win.contentView.addChildView(view)
  page.on('dom-ready', layout)
  page.on('did-finish-load', onPairPageLoaded)
  page.on('did-navigate-in-page', onPairPageChanged)
  page.on('did-stop-loading', onMainLoadStopped)
  if (!page.isLoadingMainFrame()) onPairPageLoaded()
  win.on('resize', layout)
  win.once('closed', dispose)
  ipcMain.on('agent-panel:action', action)
  ipcMain.on('haszno:appearance', appearance)
  // A page loaded before this listener existed has already reported.
  page.send('haszno:ask-appearance')
  wc.on('will-navigate', (event) => event.preventDefault())
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('did-finish-load', () => {
    ready = true
    publish()
    for (const event of queued.splice(0)) wc.send('agent-panel:event', event)
    // The page has the bundled logo; the live one takes its place.
    void livePictures().then((live) => live['logo-128'] && !wc.isDestroyed()
      ? wc.executeJavaScript(`for (const img of document.querySelectorAll('img.mark')) img.src = ${JSON.stringify(live['logo-128'])}`) : undefined)
      .catch((err) => ctx.log('BLUE képe', err))
  })
  void wc.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(AGENT_PANEL_HTML)).catch(() => {
    if (!disposed) ctx.log('Az agent panel felülete nem töltődött be.')
  })

  /** Another account is signed in: its own key (or none) applies, and a pairing started before must not finish. */
  function accountChanged(): void {
    if (disposed) return
    account++
    pendingPkce = null
    upgrading = false
    askedWrite = false
    state.notice = null
    repos.reset()
    state.person++
    owner = null
    chat = null
    publish()
    if (state.open) void (refreshTask ?? Promise.resolve()).then(() => refresh())
    else syncToken()
  }

  function keyChanged(): void {
    if (disposed) return
    if (deps.tokens.get()) {
      tellTrouble()
      return publish()
    }
    // Its agent still holds the key.
    deps.startExecuteSession()
    state.notice = null
    if (state.open) void (refreshTask ?? Promise.resolve()).then(() => refresh())
    else syncToken()
  }

  return { open, accountChanged, keyChanged, showSummary, toggle, handlePairLink, handlePairNavigation, grantWrite, dispose }
}
