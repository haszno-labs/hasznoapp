import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, screen, shell, session, type Rectangle } from 'electron'
import * as fs from 'node:fs'
import { hostname } from 'node:os'
import * as path from 'node:path'
import type { createUpdater as CreateUpdater } from './updater'
import type { UpdateStatus } from './updater/types'
import { macDownloadUrl } from './updater/mac-download'
import { installAutoRestart, keepsOpen, takeHiddenRestart, takeWorkspaceRestart } from './features/auto-restart'
import { canRelease, installReleaseWindow } from './features/release-window'
import { livePictures, startBlueDesign } from './features/blue-design'
import type { createUpdateCard as CreateUpdateCard } from './update-card'
import { buildMenu } from './menu'
import { attachSplash } from './splash'
import { restorableBounds } from './window-bounds'
import { createFirstPage, createPageSignInGuard, createSignInCache, desktopUserAgent, firstPageUrl, readSignInResponse } from './auth-guard-logic'
import type { MenuItemConstructorOptions } from 'electron'
import type { AppContext } from './features/context'
import { createSettingsStore } from './features/settings'
import { hasTray, installTray, refreshTrayMenu, setBadgeCount } from './features/tray'
import { installAutostart, isLaunchedHidden } from './features/autostart'
import { installNotifications } from './features/notifications'
import { installLabelPrinting } from './features/printing'
import { captureEarlyOpenUrls, installDeepLinks, takeColdStartLink } from './features/deeplinks'
import { installQuickSearch } from './features/quick-search'
import { installMemorySaver } from './features/memory'
import { installCrashRecovery, startLocalCrashReporter } from './features/crash'
import { installCommandPalette, type PaletteAction } from './features/palette'
import { installSessionSync } from './features/session-sync'
import { installWhatsNew } from './features/whats-new'
import { installAccounts } from './features/accounts'
import { getLockedMarker, getSavedLoginStore, getSignedOutMarker, installSavedLogin, signInWithSaved, touchIdAvailable } from './features/saved-login'
import { confirmIsActive, shouldAutoLogin, upgradeTreatsAsSignedOut } from './features/saved-login-logic'
import { installAutoLock } from './features/auto-lock'
import { installDiagnostics, type DiagnosticsOptions } from './features/diagnostics'
import { isFreshInstall } from './features/intro-logic'
import type { SettingsStore } from './features/context'
import { openComputer } from './features/agent/computer'
import { detectAdapter, detectAds, findProgram } from './features/agent/detect'
import { installAdsWeekly } from './features/agent/ads-install'
import { createWeeklyStore } from './features/agent/ads-weekly-store'
import type { AdsInfo } from './features/agent/ads-logic'
import { installAgentPanel } from './features/agent/panel'
import { pairFromSession, parsePairLink } from './features/agent/pairing'
import { createAgentSession } from './features/agent/session'
import { createKeyWatch, type KeyWatch } from './features/agent/key-watch'
import { createTokenStore } from './features/agent/token-store'
import type { Machine } from './workspace/main/blue/machine'
import type { installWorkspace as InstallWorkspace } from './workspace/main/window'
import type { AdapterInfo, AgentScope, AgentSession, PairResult } from './features/agent/types'
import { installSessionKeep } from './features/session-keep'
import { attachMouseHistory, stepHistory } from './features/page-history'
import { attachTaskbarBadge, installJumpList, setAppIdentity } from './features/windows'
import { DEFAULT_APP_URL, isInternalUrl, isPermissionAllowed, isSafeExternalUrl } from './url-policy'

// HASZNO_TIMING=1 prints startup milestones (ms since process start) to stdout.
const TIMING = process.env.HASZNO_TIMING === '1'
const t0 = Date.now() - Math.round(process.uptime() * 1000)
const mark = (label: string): void => {
  if (TIMING) console.log(`[timing] ${String(Date.now() - t0).padStart(5)} ms  ${label}`)
}
mark('main.js evaluating')

const APP_URL = process.env.HASZNO_URL || DEFAULT_APP_URL
/** Launched at login with --hidden: stay in the tray until the user opens the window. */
const startHidden = isLaunchedHidden(process.argv) || openedAtLoginOnMac() || takeHiddenRestart(app.getPath('userData'))
function openedAtLoginOnMac(): boolean {
  // macOS ignores login-item args, so --hidden never arrives there.
  if (process.platform !== 'darwin') return false
  try {
    return app.getLoginItemSettings().wasOpenedAtLogin === true
  } catch {
    return false
  }
}
// Hungarian UI: haszno.com picks its language from navigator.language / Accept-Language. Without this the app
// inherits the OS locale and haszno.com offers „Looks like you speak English — switch to English?”.
app.commandLine.appendSwitch('lang', process.env.HASZNO_LANG || 'hu')
// Without it Chromium offers no voice on Linux, and BLUE's answers cannot be read aloud.
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-speech-dispatcher')
const ASSETS_DIR = path.join(app.getAppPath(), 'assets')

interface WindowState extends Rectangle {
  maximized?: boolean
}

let win: BrowserWindow | null = null
// The updater (electron-updater is heavy to load) and the update card are created only after the page is up.
let updater: ReturnType<typeof CreateUpdater> | null = null

const stateFile = () => path.join(app.getPath('userData'), 'window-state.json')

function loadState(): Partial<WindowState> {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8'))
    if ([s.x, s.y, s.width, s.height].every((n) => Number.isFinite(n)) && s.width >= 900 && s.height >= 600) {
      return s
    }
  } catch {
    /* first run or corrupt file */
  }
  return {}
}

/** Started in the tray and not shown yet: it is not maximized, but will be. */
let keepMaximized = false

function saveState(w: BrowserWindow): void {
  try {
    const state: WindowState = { ...w.getNormalBounds(), maximized: keepMaximized || w.isMaximized() }
    fs.writeFileSync(stateFile(), JSON.stringify(state))
  } catch {
    /* non-fatal */
  }
}

function openExternal(url: string): void {
  if (isSafeExternalUrl(url)) void shell.openExternal(url)
}

function offlinePage(target: string): string {
  const html = `<!doctype html><html lang="hu"><head><meta charset="utf-8"><title>Haszno</title>
<style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f6f7f9;color:#1c1f26}
main{text-align:center;max-width:420px;padding:24px}button{margin-top:16px;padding:10px 22px;font-size:15px;border:0;border-radius:8px;background:#2563eb;color:#fff;cursor:pointer}</style></head>
<body><main><h1>Nincs kapcsolat</h1><p>A Haszno jelenleg nem érhető el. Ellenőrizd az internetkapcsolatot, majd próbáld újra.</p>
<button id="r">Újrapróbálás</button></main>
<script>document.getElementById('r').addEventListener('click',function(){location.href=${JSON.stringify(target).replace(/</g, '\\u003c')}})</script></body></html>`
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(html)
}

// ---- Sign-in guard (the desktop app has no public demo) ----
const APP_ORIGIN = new URL(APP_URL).origin
const { check: checkSignedIn, reset: resetSignIn } = createSignInCache(async () => {
  try {
    const res = await session.defaultSession.fetch(APP_ORIGIN + '/api/auth/me', {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(4000)
    })
    return await readSignInResponse(res)
  } catch {
    return null // offline / slow: don't bounce the user around on a network error
  }
})

/** The desktop settings file, read directly: startUrl runs before the features (and their store) exist. */
function startupSettings(): { autoLogin: boolean | undefined; confirmSavedLogin: boolean } {
  const s = (settingsStore ?? createSettingsStore(path.join(app.getPath('userData'), 'settings.json'))).get()
  return { autoLogin: s.autoLogin, confirmSavedLogin: s.confirmSavedLogin }
}

/** Auto sign-in from the saved pair (main process only), at most `ms` in total. True only for a plain 200 with a Me. */
async function autoSignIn(ms: number): Promise<boolean> {
  try {
    const store = getSavedLoginStore(app.getPath('userData'))
    const ses = session.defaultSession
    const r = await signInWithSaved(ses, APP_ORIGIN, ses.getUserAgent(), store, ms)
    if (r.outcome !== 'ok') return false
    resetSignIn()
    return true
  } catch {
    return false
  }
}

const autoLoginSeen = (): string => path.join(app.getPath('userData'), 'auto-login-v1')

/**
 * The page to open while the sign-in check is still on its way: the one a signed-in account gets. Null when nobody is
 * expected to be signed in (first start, signed out here, locked). A wrong guess stays behind the splash.
 */
function earlyUrl(deepLink: string | null): string | null {
  const userData = app.getPath('userData')
  if (!fs.existsSync(autoLoginSeen()) || getSignedOutMarker(userData).isSet() || getLockedMarker(userData).isSet()) return null
  return firstPageUrl(null, deepLink, APP_ORIGIN, APP_URL)
}

/**
 * First page: the app when signed in, otherwise the sign-in page (no demo flash behind the splash).
 * Null: the page opened early (`early`, null once it failed to load) is the right one.
 */
async function startUrl(deepLink: string | null, early: () => string | null): Promise<string | null> {
  // One budget for the whole choice: the first page is decided within 5 s, however slow the API is.
  const deadline = Date.now() + 5000
  const ok = await Promise.race([checkSignedIn(0), new Promise<null>((r) => setTimeout(() => r(null), 2500))])
  const seen = autoLoginSeen()
  if (ok === true) {
    // Signed in at the first start of this version: nobody signed out, so later expiries may sign in automatically.
    try { if (!fs.existsSync(seen)) fs.writeFileSync(seen, new Date().toISOString(), { mode: 0o600 }) } catch { /* best effort */ }
  }
  if (ok !== false) return early() ? null : firstPageUrl(ok, deepLink, APP_ORIGIN, APP_URL)
  let hasSaved = false
  let setting: boolean | undefined
  let signedOut = false
  let locked = false
  let confirm = false
  try {
    hasSaved = getSavedLoginStore(app.getPath('userData')).get() !== null
    const marker = getSignedOutMarker(app.getPath('userData'))
    const firstRun = !fs.existsSync(seen)
    if (firstRun) {
      if (upgradeTreatsAsSignedOut({ firstRun, hasSaved, signedIn: ok })) marker.set()
      // Here ok is false (true/null returned above): the decision is made, so this is no longer the first run.
      fs.writeFileSync(seen, new Date().toISOString(), { mode: 0o600 })
    }
    signedOut = marker.isSet()
    locked = getLockedMarker(app.getPath('userData')).isSet()
    const startup = startupSettings()
    setting = startup.autoLogin
    // With „Touch ID kérése” on, the prompt must not run inside the 5 s budget: the „Belépés mint” button asks instead.
    confirm = confirmIsActive(startup.confirmSavedLogin, touchIdAvailable())
  } catch {
    /* no store: plain sign-in page */
  }
  const left = deadline - Date.now()
  if (left > 500 && shouldAutoLogin({ signedIn: ok, setting, hasSaved, signedOut, locked, confirm })) {
    const signedIn = await Promise.race([autoSignIn(left), new Promise<boolean>((r) => setTimeout(() => r(false), left))])
    if (signedIn) return firstPageUrl(true, deepLink, APP_ORIGIN, APP_URL)
  }
  // Signed out: the sign-in page, returning to the deep link (or the app) afterwards.
  return firstPageUrl(false, deepLink, APP_ORIGIN, APP_URL)
}

function createWindow(deepLink: string | null = null): void {
  const saved = loadState()
  const st: Partial<WindowState> = {
    ...restorableBounds(saved, screen.getAllDisplays().map((d) => d.workArea), { width: 900, height: 600 }),
    maximized: saved.maximized,
  }
  const w = new BrowserWindow({
    width: st.width ?? 1280,
    height: st.height ?? 820,
    x: st.x,
    y: st.y,
    minWidth: 900,
    minHeight: 600,
    title: 'Haszno',
    icon: path.join(ASSETS_DIR, 'icon.png'),
    backgroundColor: '#f7f9fa',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
      additionalArguments: [`--haszno-version=${app.getVersion()}`]
    }
  })
  win = w
  workspace?.watch(w)
  attachTaskbarBadge(w)
  attachMouseHistory(w, APP_URL)
  // maximize() also shows the window: one that starts in the tray gets it when it is opened.
  if (st.maximized) {
    if (startHidden) {
      keepMaximized = true
      w.once('show', () => {
        keepMaximized = false
        w.maximize()
      })
    } else w.maximize()
  }
  // App-like chrome: no permanent Fájl/Nézet/Súgó bar (Alt still reveals it, shortcuts keep working).
  w.setMenuBarVisibility(false)
  w.on('close', () => saveState(w))
  w.on('closed', () => {
    win = null
  })
  // Keep the "Haszno" title instead of the page's <title>.
  w.on('page-title-updated', (e) => e.preventDefault())

  const wc = w.webContents
  const authDestination = createPageSignInGuard(APP_ORIGIN, (fresh) => checkSignedIn(fresh ? 0 : 30_000), resetSignIn)
  const early = earlyUrl(deepLink)
  let earlyFailed = false
  const first = createFirstPage(early)
  const guardPage = async (url: string): Promise<void> => {
    // Until then the start itself decides, and may be signing in with the saved pair.
    if (!first.decided()) return
    const signIn = await authDestination(url, () => wc.isDestroyed() ? '' : wc.getURL())
    if (signIn && !wc.isDestroyed()) void wc.loadURL(signIn)
  }
  const routeExternalLink = (url: string): void => {
    if (parsePairLink(url)) {
      agentPanel?.handlePairNavigation(url)
      return
    }
    if (sessionSync?.intercept(url)) return
    openExternal(url)
  }
  wc.setWindowOpenHandler(({ url }) => {
    // No child windows: they would escape the navigation guards below. Internal links open in place.
    if (isInternalUrl(url, APP_URL)) void wc.loadURL(url)
    else routeExternalLink(url)
    return { action: 'deny' }
  })
  wc.on('will-navigate', (e, url) => {
    if (isInternalUrl(url, APP_URL)) return
    e.preventDefault()
    routeExternalLink(url)
  })
  let splash: ReturnType<typeof attachSplash> | null = null
  let revealed = false
  const reveal = (why: string): void => {
    if (revealed) return
    revealed = true
    mark(`splash.done() <- ${why}`)
    splash?.done()
    scheduleDeferred()
  }
  if (TIMING) {
    wc.on('did-start-loading', () => mark('did-start-loading'))
    wc.on('did-navigate', (_e, u) => mark('did-navigate ' + u))
    wc.on('dom-ready', () => mark('dom-ready'))
    wc.on('did-finish-load', () => mark('did-finish-load'))
  }
  // did-finish-load is the first real paint on haszno.com (measured: capturePage/FCP produce no frame before it),
  // so revealing earlier would only show the blank background.
  wc.on('did-finish-load', () => {
    first.finished()
    if (first.ready()) reveal('did-finish-load')
  })
  // The page keeps itself open: the app goes on running, and closing its window hides it to the tray again.
  wc.on('will-prevent-unload', () => {
    quitting = false
    relaunchAtQuit = false
  })
  // A page that never finishes loading must not keep the splash (or the updater) waiting forever.
  setTimeout(() => {
    if (revealed) return
    // From here on the guard watches what is shown.
    if (!first.decided()) {
      first.answer(null)
      // A page still on its way is looked at when it arrives.
      if (!wc.isDestroyed() && !wc.isLoadingMainFrame()) void guardPage(wc.getURL())
    }
    reveal('failsafe')
  }, 20_000).unref?.()
  wc.on('did-fail-load', (_e, code, _desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || code === -3 || validatedURL.startsWith('data:')) return
    if (!first.decided()) earlyFailed = true
    void wc.loadURL(offlinePage(APP_URL))
  })

  // Network starts first; splash view + show() are set up while the requests are already in flight.
  // Éles-only desktop app: signed out → straight to the sign-in page, never into the public demo.
  wc.on('did-start-navigation', (d) => {
    if (d.isMainFrame && !d.isSameDocument) first.started(d.url)
  })
  wc.on('did-navigate', (_e, u) => {
    first.navigated(u)
    void guardPage(u)
  })
  wc.on('did-navigate-in-page', (_e, u, isMainFrame) => {
    if (isMainFrame) void guardPage(u)
  })
  mark('loadURL start')
  if (early) void w.loadURL(early)
  // A command or a restart can already have opened BLUE during the sign-in check.
  let openedBlue = false
  const destination = (url: string): void => { openedBlue = url === APP_ORIGIN + '/app/blue' }
  navigateListeners.add(destination)
  void startUrl(deepLink, () => earlyFailed ? null : early).then((u) => {
    navigateListeners.delete(destination)
    if (openedBlue && u === APP_URL) u = null
    if (w.isDestroyed()) return
    first.answer(u)
    if (u) {
      void w.loadURL(u)
      return
    }
    void guardPage(wc.getURL())
    if (first.ready()) reveal('sign-in check')
  })
  splash = attachSplash(w, ASSETS_DIR)
  mark('splash attached')
  if (startHidden) mark('started hidden (tray)')
  else w.show()
  mark('window shown')
  // It went with the last other window.
  workspace?.reopenMini()
}

function focusWindow(): void {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

let updateCard: ReturnType<typeof CreateUpdateCard> | null = null

function handleUpdateStatus(status: UpdateStatus): void {
  lastUpdateStatus = status
  if (status.state === 'not-available' || status.state === 'error') autoRestart?.forget()
  if (status.state === 'downloading' && !status.quiet) {
    win?.setProgressBar(Math.max(0, Math.min(1, status.percent / 100)))
  } else {
    win?.setProgressBar(-1)
  }
  updateCard?.show(status)
}

/** Dev-only: HASZNO_UPDATE_PREVIEW=available|downloading|downloaded|deb|uptodate|error shows the card. */
function previewStatus(kind: string | undefined): UpdateStatus | null {
  if (app.isPackaged || !kind) return null
  const version = '0.2.0'
  switch (kind) {
    case 'available': return { state: 'available', version }
    case 'installing': return { state: 'downloaded', version, packageType: 'AppImage', installing: true }
    case 'downloading': return { state: 'downloading', version, percent: 62 }
    case 'downloaded': return { state: 'downloaded', version, packageType: 'AppImage' }
    case 'deb': return { state: 'downloaded', version, packageType: 'deb', installCommand: "/usr/bin/sudo /usr/bin/apt install -- '/home/user/.cache/hasznoapp-updater/pending/Haszno-0.2.0-amd64.deb'" }
    case 'uptodate': return { state: 'not-available', userInitiated: true }
    case 'error': return { state: 'error', message: 'net::ERR_INTERNET_DISCONNECTED', userInitiated: true }
    default: return null
  }
}

/** Updater + update card: not needed to show the page, so they are set up once the page is visible. */
let deferredScheduled = false
function scheduleDeferred(): void {
  if (deferredScheduled) return
  deferredScheduled = true
  setTimeout(initUpdates, 0)
}

function initUpdates(): void {
  if (updater || !win || win.isDestroyed()) return
  mark('initUpdates start')
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createUpdater } = require('./updater') as { createUpdater: typeof CreateUpdater }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createUpdateCard } = require('./update-card') as { createUpdateCard: typeof CreateUpdateCard }
  const u = createUpdater({
    channel: settingsStore?.get().updateChannel ?? 'stable',
    autoDownload: () => (settingsStore?.get().autoUpdate ?? false) || (autoRestart?.asked() ?? false),
    restart: () => {
      // Windows: the installer that is already running starts the app.
      // At the very end: a page may still keep the app open.
      relaunchAtQuit = true
      app.quit()
    },
    moved: () => { autostart?.refresh(); workspace?.moved() },
    mayQuit: async () => {
      // A page that does not answer has nothing to save, and must not stop a click on „Újraindítás”.
      if (!win || win.isDestroyed() || !await keepsOpen(win.webContents, false)) return true
      focusWindow()
      void dialog.showMessageBox(win, {
        type: 'info', message: 'Nem mentett módosítás van a megnyitott oldalon.',
        detail: 'Mentsd el, utána indítsd újra a Hasznót az új verzióval.', buttons: ['Rendben']
      })
      return false
    },
    // No Developer ID, so Squirrel.Mac cannot install: the card downloads the .dmg in the browser.
    manualDownload: process.platform === 'darwin'
      ? (version) => openExternal(macDownloadUrl(process.arch, app.runningUnderARM64Translation, version))
      : undefined
  })
  updater = u
  updateCard = createUpdateCard(win, {
    install: () => u.quitAndInstall(),
    check: () => void u.checkNow(),
    download: () => u.download(),
    openNotes: (version) =>
      openExternal(`https://github.com/haszno-labs/hasznoapp/releases/tag/v${encodeURIComponent(version)}`)
  })
  u.onStatus(handleUpdateStatus)
  const preview = previewStatus(process.env.HASZNO_UPDATE_PREVIEW)
  if (preview) setTimeout(() => handleUpdateStatus(preview), 1500)
  else u.start()
  mark('initUpdates done')
}

// ---- Desktop features (tray, notifications, label printing, deep links, quick search, memory saver) ----
let quitting = false
let relaunchAtQuit = false
let autostart: ReturnType<typeof installAutostart> | null = null
let settingsStore: SettingsStore | null = null
let lastUpdateStatus: UpdateStatus | null = null
let autoRestart: ReturnType<typeof installAutoRestart> | null = null
let labelPrinting: ReturnType<typeof installLabelPrinting> | null = null
let whatsNew: { open(): void } | null = null
let diagnostics: { open(): void } | null = null
let intro: { open(): void } | null = null
/** „Mi hiányzik?”; over: the window it was opened from. */
let needs: { open(over?: BrowserWindow | null): void } | null = null
let problemReport: { open(): void } | null = null
let transfer: { save(): void; load(): void } | null = null
/** Only on the machine that releases Haszno. */
let releaseWindow: { open(): void } | null = null
let workspace: ReturnType<typeof InstallWorkspace> | null = null
let agentPanel: ReturnType<typeof installAgentPanel> | null = null
let agentKey: (() => PairResult | null) | null = null
let keyWatch: KeyWatch | null = null
let agentNames: ReturnType<typeof createTokenStore>['names'] | null = null
const keyListeners = new Set<() => void>()
/** BLUE's side panel or the weekly review is working. */
let agentBusy: () => boolean = () => false
let sessionSync: ReturnType<typeof installSessionSync> | null = null
let adsWeeklyRows: (() => import('./features/diagnostics-logic').DiagRow[]) | null = null

/** BLUE, the local Haszno agent: the user's own Claude Code via ACP, with Haszno as its only MCP server. */
function installAgent(agentCtx: AppContext): (url: string) => boolean {
  const userData = app.getPath('userData')
  const signedOut = getSignedOutMarker(userData)
  const locked = getLockedMarker(userData)
  // The key may change the shop: nobody gets to use it while the app is locked or signed out.
  const withheld = () => signedOut.isSet() || locked.isSet()
  const tokens = createTokenStore(path.join(userData, 'agent-token.enc'), safeStorage, withheld)
  agentKey = tokens.get
  agentNames = tokens.names
  const watch = keyWatch = createKeyWatch({
    origin: agentCtx.appOrigin, tokens,
    changed: () => {
      panel.keyChanged()
      for (const l of [...keyListeners]) l()
    }
  })
  const cwd = path.join(userData, 'agent-workdir')
  let current: AgentSession | null = null
  let active: PairResult | null = null
  let detected: AdapterInfo | undefined
  const weeklyStore = createWeeklyStore(path.join(userData, 'ads-weekly.json'))
  // Google Ads (local haszno CLI) detection, cached for a minute so reopening the panel does not respawn the CLI.
  let adsCache: { info: AdsInfo; at: number } | null = null
  const adsInfo = async (fresh: boolean): Promise<AdsInfo> => {
    if (!adsCache || fresh && Date.now() - adsCache.at > 60_000 || Date.now() - adsCache.at > 10 * 60_000) {
      adsCache = { info: await detectAds(), at: Date.now() }
    }
    return adsCache.info
  }
  const adsCommandOf = (info: AdsInfo | undefined): string | undefined => (info?.state === 'ready' ? info.path : undefined)
  // The session scope is always the paired token's scope: a read-only pairing never gets write tools, and
  // „Javaslatok végrehajtása” only starts a fresh conversation (execute=true still asks every time).
  // The computer's tmux agents for the side chat. The same one while the programs are: it writes into panels one after another.
  let machine: { programs: string; made: Machine } | null = null
  const computerAgents = async (): Promise<Machine> => {
    const [tmux, fcc, cue] = await Promise.all([findProgram('tmux'), findProgram('fcc-worker'), findProgram('cue')])
    const programs = `${tmux}\n${fcc}\n${cue}`
    const { teamEnv } = await import('./workspace/main/blue')
    const { TMUX_SOCKET } = await import('./workspace/main/blue/logic')
    const { createMachine } = await import('./workspace/main/blue/machine')
    if (machine?.programs !== programs) machine = { programs, made: createMachine({ tmux, fcc, cue, env: teamEnv(process.env), ownSocket: TMUX_SOCKET }) }
    return machine.made
  }
  let currentAds: string | undefined
  let currentScope: AgentScope | undefined
  const panel = installAgentPanel(agentCtx, {
    tokens,
    key: watch,
    adsInfo,
    adsSummary: () => weeklyStore.get().summary,
    startExecuteSession: () => {
      current?.dispose()
      current = null
    },
    effectiveScope: () => tokens.get()?.scope ?? null,
    sessionStale: () => !!current && currentAds !== adsCommandOf(adsCache?.info),
    pairUrl: new URL('/app/asztali-app', agentCtx.appOrigin).href,
    async autoPair(scopes, refused) {
      // No new key that could not be used either.
      if (withheld()) return null
      // Asked before and after: a key made while the account was changing must not be filed under the wrong one.
      const before = await accounts?.current()
      if (!before) return null
      const result = await pairFromSession(agentCtx.appOrigin, hostname(), ((url: string, init: RequestInit) => session.defaultSession.fetch(url, init)) as typeof fetch, scopes, undefined, refused)
      if ((await accounts?.current())?.id === before.id) return result
      if (result) watch.discard(result.token)
      return null
    },
    getSession: () => current,
    adapter: async () => (detected = await detectAdapter()),
    async ensureSession() {
      const saved = tokens.get()
      const command = detected?.path
      if (!saved || !command) return null
      const scope = saved.scope
      const adsCommand = adsCommandOf(adsCache?.info)
      if (current && active?.token === saved.token && currentScope === scope && currentAds === adsCommand &&
        ['idle', 'starting', 'ready', 'busy'].includes(current.state)) return current
      current?.dispose()
      current = null
      fs.mkdirSync(cwd, { recursive: true, mode: 0o700 })
      current = createAgentSession({
        command, claude: detected?.claude, cwd, mcpUrl: new URL('/api/mcp', agentCtx.appOrigin).href,
        token: saved.token, scope, adsCommand, log: agentCtx.log,
        ...(process.platform !== 'win32' && { computer: () => openComputer({ machine: computerAgents, log: agentCtx.log }) })
      })
      active = saved
      currentScope = scope
      currentAds = adsCommand
      return current
    }
  })
  agentPanel = panel
  // The key and the conversation belong to the account that was signed in.
  agentCtx.onAccountChange(() => {
    current?.dispose()
    current = null
    panel.accountChanged()
  })
  let review: AgentSession | null = null
  agentBusy = () => [current, review].some((s) => s?.state === 'busy' || s?.state === 'starting')
  const weekly = installAdsWeekly(agentCtx, {
    store: weeklyStore,
    isSignedIn: () => checkSignedIn(5 * 60_000),
    isPaired: () => tokens.get() !== null,
    adsInfo,
    showSummary: () => panel.showSummary(),
    async createReadSession(adsCommand) {
      const saved = tokens.get()
      const adapter = await detectAdapter()
      if (!saved || !adapter.path) return null
      fs.mkdirSync(cwd, { recursive: true, mode: 0o700 })
      // Always READ scope and ads-only: every execute=true is auto-denied, whatever the stored token allows.
      return review = createAgentSession({
        command: adapter.path, claude: adapter.claude, cwd, mcpUrl: new URL('/api/mcp', agentCtx.appOrigin).href,
        token: saved.token, scope: 'read', adsCommand, adsOnly: true, log: agentCtx.log
      })
    }
  })
  adsWeeklyRows = weekly.rows
  const disposeAgent = (): void => {
    weekly.dispose()
    panel.dispose()
    current?.dispose()
    current = null
  }
  // Not before-quit: a page with unsaved changes can still stop that.
  app.once('will-quit', disposeAgent)
  agentCtx.getWindow()?.once('closed', disposeAgent)
  return (url) => {
    if (!/^haszno:\/\/pair(?:[/?#:]|$)/i.test(url)) return false
    void panel.handlePairLink(url)
    return true
  }
}
const navigateListeners = new Set<(url: string) => void>()
const accountListeners = new Set<(accountId: number | null) => void>()
let accounts: ReturnType<typeof installAccounts> | null = null
type SettingsBuilder = { owner: string; build: () => MenuItemConstructorOptions[] }
const settingsBuilders: SettingsBuilder[] = []
const settingsItems = (exceptOwner?: string): MenuItemConstructorOptions[] =>
  settingsBuilders.filter((b) => b.owner !== exceptOwner).flatMap((b) => {
    try {
      return b.build()
    } catch (err) {
      console.warn('[settings menu]', err)
      return []
    }
  })

function refreshMenus(): void {
  Menu.setApplicationMenu(
    buildMenu({
      checkForUpdates: () => {
        if (!updater) initUpdates()
        updateCard?.undismiss()
        void updater?.checkNow()
      },
      settingsItems: () => settingsItems(),
      openWhatsNew: () => whatsNew?.open(),
      openDiagnostics: () => diagnostics?.open(),
      openIntro: () => intro?.open(),
      openNeeds: () => needs?.open(),
      reportProblem: () => problemReport?.open(),
      openRelease: releaseWindow ? () => releaseWindow?.open() : undefined,
      toggleAgent: () => agentPanel?.toggle(),
      openInBrowser: () => void sessionSync?.openInBrowser(),
      openWorkspace: () => workspace?.open(),
      openBlueTeam: () => workspace?.open('blue'),
      stepHistory: (step, from) => { if (from === win) stepHistory(win, step, APP_URL) }
    })
  )
  // The tray adds its own two items itself; give it everyone else's.
  refreshTrayMenu(settingsItems('tray'))
}

function updateStatusText(): string {
  const s = lastUpdateStatus
  if (!s) return updater ? 'még nem ellenőrizte' : 'nem indult el'
  switch (s.state) {
    case 'idle': return 'várakozik'
    case 'checking': return 'ellenőrzés…'
    case 'not-available': return 'naprakész'
    case 'available': return `új verzió érhető el: ${s.version}`
    case 'downloading': return `letöltés: ${Math.round(s.percent)}%`
    case 'downloaded': return `letöltve: ${s.version}`
    case 'error': return `hiba: ${s.message}`
  }
}

function channelItems(settings: SettingsStore): MenuItemConstructorOptions[] {
  const set = (ch: 'stable' | 'beta'): void => {
    settings.set({ updateChannel: ch })
    updater?.setChannel(ch)
  }
  const cur = settings.get().updateChannel
  return [
    {
      label: 'Frissítési csatorna',
      submenu: [
        { label: 'Stabil', type: 'radio', checked: cur === 'stable', click: () => set('stable') },
        { label: 'Béta (előzetes verziók)', type: 'radio', checked: cur === 'beta', click: () => set('beta') }
      ]
    }
  ]
}

function autoLoginItems(settings: SettingsStore): MenuItemConstructorOptions[] {
  return [
    {
      label: 'Automatikus belépés indításkor',
      type: 'checkbox',
      checked: settings.get().autoLogin,
      click: (item) => void settings.set({ autoLogin: item.checked })
    }
  ]
}

function confirmSavedLoginItems(settings: SettingsStore): MenuItemConstructorOptions[] {
  // Only where the OS can prompt for Touch ID (macOS). Windows Hello is not available in Electron: no item there.
  if (!touchIdAvailable()) return []
  return [
    {
      label: 'Touch ID kérése a mentett belépéshez',
      type: 'checkbox',
      checked: settings.get().confirmSavedLogin,
      click: (item) => void settings.set({ confirmSavedLogin: item.checked })
    }
  ]
}

function paletteActions(): PaletteAction[] {
  return [
    {
      id: 'updates', title: 'Frissítések keresése', keywords: ['frissítés', 'update', 'verzió'],
      run: () => {
        if (!updater) initUpdates()
        updateCard?.undismiss()
        void updater?.checkNow()
      }
    },
    { id: 'whats-new', title: 'Újdonságok', keywords: ['újdonság', 'changelog', 'verzió'], run: () => whatsNew?.open() },
    ...(releaseWindow ? [{ id: 'release', title: 'Kiadás', subtitle: 'Mi van élesben a haszno.com-on, és mi vár kiadásra', keywords: ['kiadás', 'release', 'deploy', 'élesítés'], run: () => releaseWindow?.open() }] : []),
    { id: 'diagnostics', title: 'Diagnosztika', keywords: ['hiba', 'napló', 'support', 'diagnosztika'], run: () => diagnostics?.open() },
    { id: 'problem', title: 'Hiba jelentése', subtitle: 'A Haszno csapatának, az app adataival', keywords: ['hiba', 'bejelentés', 'support', 'segítség', 'ügyfélszolgálat'], run: () => problemReport?.open() },
    { id: 'intro', title: 'Bemutató', subtitle: 'Értesítések, címkenyomtató és BLUE, három lépésben', keywords: ['bemutató', 'első', 'beállítás', 'segítség'], run: () => intro?.open() },
    { id: 'needs', title: 'Mi hiányzik BLUE-hoz?', subtitle: 'Ami a gépedre kell, és hogyan pótold', keywords: ['blue', 'tmux', 'claude', 'telepítés', 'hiányzik', 'gh'], run: () => needs?.open() },
    { id: 'settings-save', title: 'Beállítások mentése fájlba', keywords: ['beállítás', 'mentés', 'export', 'másik gép'], run: () => transfer?.save() },
    { id: 'settings-load', title: 'Beállítások betöltése', keywords: ['beállítás', 'betöltés', 'import', 'másik gép'], run: () => transfer?.load() },
    { id: 'browser', title: 'Megnyitás a böngészőben', subtitle: 'Ez az oldal a böngésződben, ugyanazzal a fiókkal', keywords: ['böngésző', 'browser', 'chrome', 'firefox', 'megnyitás'], run: () => void sessionSync?.openInBrowser() },
    { id: 'blue-team', title: 'BLUE csapata', subtitle: 'Több ügynök szerkeszti a weboldalad, külön panelekben', keywords: ['blue', 'swarm', 'csapat', 'tmux', 'weboldal', 'szerkesztő', 'ügynök'], run: () => workspace?.open('blue') },
    { id: 'agent', title: 'BLUE', subtitle: 'A Haszno ügynöke: a saját Claude-oddal dolgozik a boltodon', keywords: ['blue', 'agent', 'ügynök', 'ai', 'claude', 'chat'], run: () => agentPanel?.open() },
    { id: 'workspace', title: 'Munkaterület', subtitle: 'Projektek, worktree-k, terminálok, artifactok', keywords: ['worktree', 'terminál', 'terminal', 'artifact', 'projekt', 'orca'], run: () => workspace?.open() },
    ...(accounts?.paletteActions() ?? [])
  ]
}

/** A sign-in that did not go through the sign-in page's own request (browser handoff): same effects. */
/** haszno://blue, from the BLUE page of haszno.com in a browser. It only shows the page; it starts nothing. */
function openBlueLink(url: string): boolean {
  if (!/^haszno:\/\/blue\/?$/i.test(url)) return false
  // A link the app was started with comes before the workspace is ready.
  setImmediate(() => workspace?.open('blue'))
  return true
}

function sessionOpened(): void {
  getSignedOutMarker(app.getPath('userData')).clear()
  getLockedMarker(app.getPath('userData')).clear()
  accounts?.signedIn()
}

function makeContext(owner: string, base: Omit<AppContext, 'registerSettingsItems'>): AppContext {
  return { ...base, registerSettingsItems: (build) => void settingsBuilders.push({ owner, build }) }
}

function installFeatures(): void {
  // Looked at before anything writes there.
  const fresh = isFreshInstall((file) => fs.existsSync(path.join(app.getPath('userData'), file)))
  const settings = createSettingsStore(path.join(app.getPath('userData'), 'settings.json'))
  settingsStore = settings
  if (fresh) settings.set({ introDue: true })
  const base: Omit<AppContext, 'registerSettingsItems'> = {
    appUrl: APP_URL,
    appOrigin: new URL(APP_URL).origin,
    assetsDir: ASSETS_DIR,
    getWindow: () => (win && !win.isDestroyed() ? win : null),
    showWindow: focusWindow,
    navigate: (url) => {
      if (!isInternalUrl(url, APP_URL)) return
      if (!win || win.isDestroyed()) {
        if (url === APP_ORIGIN + '/app/blue' && !quitting) {
          createWindow(url)
          focusWindow()
        }
        return
      }
      for (const l of [...navigateListeners]) l(url)
      focusWindow()
      void win.loadURL(url)
    },
    onNavigate: (listener) => {
      navigateListeners.add(listener)
      return () => void navigateListeners.delete(listener)
    },
    onAccountChange: (listener) => {
      accountListeners.add(listener)
      return () => void accountListeners.delete(listener)
    },
    openExternal,
    isQuitting: () => quitting,
    quit: () => {
      quitting = true
      app.quit()
    },
    settings,
    refreshMenus,
    log: (m, err) => console.warn(`[haszno] ${m}`, err ?? '')
  }
  const diagnosticsOptions: DiagnosticsOptions = { getUpdateStatus: updateStatusText, getAdsRows: () => adsWeeklyRows?.() ?? [{ label: 'Heti áttekintés', value: 'nem indult el' }] }
  /** A key with write access for BLUE; the answer is why haszno.com refused it, if it did. */
  const connect = async (): Promise<string | null> => {
    const result = await agentPanel?.grantWrite()
    // The rest happens in the main window: the panel, or the approval page.
    if (!result || result === 'panel' || result === 'approval') focusWindow()
    if (!result) agentPanel?.open()
    return typeof result === 'object' ? result.refused : null
  }
  const blueState = async () => workspace?.blue.state() ?? null
  const steps: [string, () => unknown][] = [
    ['tray', () => installTray(makeContext('tray', base))],
    ['autostart', () => autostart = installAutostart(makeContext('tray', base))],
    ['notifications', () => installNotifications(makeContext('notifications', base), { setBadgeCount })],
    ['printing', () => { labelPrinting = installLabelPrinting(makeContext('printing', base)) }],
    ['deeplinks', () => {
      // The agent must exist first: haszno://pair links go to its panel, not to the page.
      let intercept: ((url: string) => boolean) | undefined
      try {
        intercept = installAgent(makeContext('agent', base))
      } catch (err) {
        console.warn('[haszno] feature agent failed to start', err)
      }
      // haszno://login (browser sign-in handoff) is handled before the agent's haszno://pair.
      try {
        sessionSync = installSessionSync(makeContext('session-sync', base), { resetSignIn, checkSignedIn, signedIn: sessionOpened })
        app.once('will-quit', () => sessionSync?.dispose())
      } catch (err) {
        console.warn('[haszno] feature session-sync failed to start', err)
      }
      const agentIntercept = intercept
      return installDeepLinks(makeContext('deeplinks', base), (url) => openBlueLink(url) || (sessionSync?.intercept(url) ?? false) || (agentIntercept?.(url) ?? false))
    }],
    ['quick-search', () => installQuickSearch(makeContext('quick-search', base))],
    ['saved-login', () => installSavedLogin(makeContext('saved-login', base), app.getPath('userData'), { isSignedIn: () => checkSignedIn(0), resetSignIn, signedIn: () => accounts?.signedIn(), signedOut: () => accounts?.signedOut() })],
    ['accounts', () => {
      accounts = installAccounts(makeContext('accounts', base), app.getPath('userData'), { resetSignIn, accountChanged: (id) => { for (const l of [...accountListeners]) l(id) } })
    }],
    ['auto-lock', () => {
      const lock = installAutoLock(makeContext('auto-lock', base), app.getPath('userData'), { isSignedIn: () => checkSignedIn(0), resetSignIn })
      app.once('will-quit', lock.dispose)
    }],
    ['memory', () => installMemorySaver(makeContext('memory', base))],
    ['crash', () => installCrashRecovery(makeContext('crash', base))],
    ['whats-new', () => (whatsNew = installWhatsNew(makeContext('whats-new', base)))],
    ['diagnostics', () => (diagnostics = installDiagnostics(makeContext('diagnostics', base), diagnosticsOptions))],
    ['update-channel', () => makeContext('update-channel', base).registerSettingsItems(() => channelItems(settings))],
    ['auto-login', () => makeContext('auto-login', base).registerSettingsItems(() => [...autoLoginItems(settings), ...confirmSavedLoginItems(settings)])],
    ['workspace', () => {
      // More than half of the app's own code: read here, when the page is already being fetched.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { installWorkspace } = require('./workspace/main/window') as { installWorkspace: typeof InstallWorkspace }
      const workspaceCtx = makeContext('workspace', base)
      workspace = installWorkspace(workspaceCtx, app.getPath('userData'), {
        origin: workspaceCtx.appOrigin,
        get: () => agentKey?.() ?? null,
        fetch: (input, init) => (keyWatch?.fetch ?? fetch)(input, init),
        trouble: () => keyWatch?.trouble() ?? null,
        keeps: () => keyWatch?.keeps() ?? true,
        names: (token) => agentNames?.(token) ?? null,
        onTrouble: (listener) => { keyListeners.add(listener) },
        connect,
        openEditor: () => workspaceCtx.navigate(new URL('/app/webshop/editor', workspaceCtx.appOrigin).href)
      }, {
        home: app.getPath('home'),
        get: (path) => session.defaultSession.fetch(workspaceCtx.appOrigin + path, { headers: { accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(20_000) }),
        post: (path) => session.defaultSession.fetch(workspaceCtx.appOrigin + path, {
          method: 'POST', credentials: 'include', redirect: 'error', body: '{}', signal: AbortSignal.timeout(20_000),
          // Same-origin marker for haszno.com's CSRF check on cookie-authenticated writes.
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', Origin: workspaceCtx.appOrigin }
        }),
        openLinking: () => workspaceCtx.navigate(new URL('/app/kod-repok', workspaceCtx.appOrigin).href)
      }, {
        info: () => {
          const s = lastUpdateStatus
          const next = s && (s.state === 'available' || s.state === 'downloading' || s.state === 'downloaded') ? s : null
          // A .deb asks for the computer's password, and macOS opens the installer in the browser.
          const here = next !== null && next !== undefined && process.platform !== 'win32' && !(process.platform === 'linux' && process.env.APPIMAGE)
          return { version: app.getVersion(), asked: autoRestart?.asked() ?? false, ...(next?.version ? { next: next.version } : {}), ...(here ? { here: true as const } : {}) }
        },
        update: async () => {
          autoRestart?.ask()
          await updater?.checkQuietly()
        }
      }, { needs: () => needs?.open(workspace?.window()) })
      if (takeWorkspaceRestart(app.getPath('userData'))) workspace.open()
      app.once('will-quit', () => workspace?.dispose())
    }],
    // Read here for the same reason as the workspace, whose code they share.
    ['needs', () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { installNeeds } = require('./features/needs') as typeof import('./features/needs')
      needs = installNeeds(makeContext('needs', base), { blue: blueState, signin: () => workspace?.blue.signin, connect, isSignedIn: () => checkSignedIn(0) })
    }],
    ['intro', () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { installIntro } = require('./features/intro') as typeof import('./features/intro')
      intro = installIntro(makeContext('intro', base), { blue: blueState, isSignedIn: () => checkSignedIn(5000), openNeeds: () => needs?.open(), openBlue: () => workspace?.open('blue') })
    }],
    ['problem', () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { installProblemReport } = require('./features/problem') as typeof import('./features/problem')
      problemReport = installProblemReport(makeContext('problem', base), diagnosticsOptions)
    }],
    ['transfer', () => {
      const w = workspace
      if (!w) return
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { installTransfer } = require('./features/transfer') as typeof import('./features/transfer')
      const transferCtx = makeContext('transfer', base)
      const t = transfer = installTransfer(transferCtx, { look: w.look, setLook: w.setLook, blue: w.blue, applied: () => updater?.setChannel(settings.get().updateChannel) })
      transferCtx.registerSettingsItems(() => [
        { type: 'separator' },
        { label: 'Beállítások mentése fájlba…', click: () => t.save() },
        { label: 'Beállítások betöltése…', click: () => t.load() }
      ])
    }],
    ['release', () => { if (canRelease()) releaseWindow = installReleaseWindow(makeContext('release', base)) }],
    ['auto-restart', () => {
      const auto = autoRestart = installAutoRestart(makeContext('auto-restart', base), app.getPath('userData'), {
        ready: () => lastUpdateStatus?.state === 'downloaded' && ['AppImage', 'nsis'].includes(lastUpdateStatus.packageType) && !lastUpdateStatus.installing
          ? lastUpdateStatus.version : null,
        busy: (asked) => agentBusy() || (workspace?.busy(asked) ?? false) || (labelPrinting?.busy() ?? false),
        ignoreWindow: () => workspace?.mini() ?? null,
        workspace: () => workspace?.window() ?? null,
        restart: () => updater?.quitAndInstall()
      })
      app.once('will-quit', auto.dispose)
    }],
    ['palette', () => installCommandPalette(makeContext('palette', base), paletteActions)]
  ]
  // One broken feature must never take the app down.
  for (const [name, install] of steps) {
    try {
      install()
    } catch (err) {
      console.warn(`[haszno] feature ${name} failed to start`, err)
    }
  }
  settings.onChange(() => refreshMenus())
  refreshMenus()
  // Started hidden at login but there is no tray icon to open it from: show the window instead.
  if (startHidden && !hasTray()) win?.show()
}

/** Started by an update: the old version may still be closing. Waits for it, or no Haszno would be left running. */
function lockInstance(): boolean {
  const updated = process.env.APPIMAGE_SILENT_INSTALL === 'true' && process.env.APPIMAGE_EXIT_AFTER_INSTALL !== 'true'
  delete process.env.APPIMAGE_SILENT_INSTALL
  for (let tries = updated ? 120 : 0; ; tries--) {
    if (app.requestSingleInstanceLock(updated ? { waiting: true } : undefined)) return true
    if (tries <= 0) return false
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250)
  }
}

// Windows: notifications and the taskbar need the installer's app id.
setAppIdentity()

// Local-only minidumps (no upload) so Diagnosztika can export startup crashes too.
startLocalCrashReporter()

// macOS delivers a cold-start haszno:// link via 'open-url' before 'ready', and a second start may bring one while this one is starting: queue them now.
captureEarlyOpenUrls()

if (!lockInstance()) {
  app.quit()
} else {
  app.on('second-instance', (_e, argv, _cwd, data) => {
    // Not a user's click: the new version waiting for this one to close.
    if (!(data as { waiting?: boolean } | null)?.waiting && !isLaunchedHidden(argv)) focusWindow()
  })

  void app.whenReady().then(async () => {
    mark('app ready')
    // Marks the desktop app for haszno.com (web/src/lib/desktop-app.ts): no demo, no Demó ↔ Éles switch.
    session.defaultSession.setUserAgent(desktopUserAgent(session.defaultSession.getUserAgent(), app.getVersion()))
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(isPermissionAllowed(permission)))
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => isPermissionAllowed(permission))

    // BLUE's live logo and figure, for every window that draws them.
    startBlueDesign(app.getPath('userData'))
    ipcMain.handle('blue-art', () => livePictures())

    // Before the first sign-in check, so no change of the session cookie is missed.
    installSessionKeep({
      cookies: session.defaultSession.cookies,
      host: new URL(APP_ORIGIN).hostname,
      userData: app.getPath('userData'),
      currentPath: () => URL.parse(win && !win.isDestroyed() ? win.webContents.getURL() : '')?.pathname ?? '-'
    })

    // The haszno:// link the app was started with: the first page opens it (or keeps it as the sign-in's next=).
    const initialDeepLink = takeColdStartLink(APP_ORIGIN)

    // BLUE's small window alone must not keep the app running: it goes with the last other window.
    app.on('browser-window-created', (_e, created) => created.once('closed', () => {
      const mini = workspace?.mini()
      if (mini && BrowserWindow.getAllWindows().every((w) => w === mini || w.isDestroyed())) workspace?.closeMini()
    }))

    createWindow(initialDeepLink)
    installJumpList()
    // The menu only matters once the user can interact. Installing blocks this process, and the page's request leaves
    // only when it has a few free turns: a moment later keeps both the request and the splash off that wait.
    await new Promise((r) => setTimeout(r, 50))
    installFeatures()
    mark('menu + features set')

    app.on('activate', (_e, hasVisibleWindows) => {
      // BLUE's small window does not count: it is no window to come back to.
      const mini = workspace?.mini() ?? null
      const others = BrowserWindow.getAllWindows().filter((w) => w !== mini)
      if (others.length === 0) createWindow()
      // macOS Dock click: bring back the window that closing only hid.
      else if (!hasVisibleWindows || mini && !others.some((w) => w.isVisible())) focusWindow()
    })
  })

  app.on('before-quit', () => {
    quitting = true
  })

  app.on('will-quit', () => {
    // Without the arguments of this start (--hidden, an old haszno:// link).
    if (relaunchAtQuit && process.env.APPIMAGE) app.relaunch({ execPath: process.env.APPIMAGE, args: [] })
  })

  app.on('window-all-closed', () => {
    updater?.stop()
    app.quit()
  })
}
