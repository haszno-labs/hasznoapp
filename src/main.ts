import { app, BrowserWindow, Menu, screen, shell, session, type Rectangle } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { createUpdater as CreateUpdater } from './updater'
import type { UpdateStatus } from './updater/types'
import type { createUpdateCard as CreateUpdateCard } from './update-card'
import { buildMenu } from './menu'
import { attachSplash } from './splash'
import { restorableBounds } from './window-bounds'
import type { MenuItemConstructorOptions } from 'electron'
import type { AppContext } from './features/context'
import { createSettingsStore } from './features/settings'
import { hasTray, installTray, refreshTrayMenu, setBadgeCount } from './features/tray'
import { installAutostart, isLaunchedHidden } from './features/autostart'
import { installNotifications } from './features/notifications'
import { installLabelPrinting } from './features/printing'
import { captureEarlyOpenUrls, installDeepLinks } from './features/deeplinks'
import { installQuickSearch } from './features/quick-search'
import { installMemorySaver } from './features/memory'
import { installCrashRecovery, startLocalCrashReporter } from './features/crash'
import { installCommandPalette, type PaletteAction } from './features/palette'
import { installWhatsNew } from './features/whats-new'
import { installDiagnostics } from './features/diagnostics'
import type { SettingsStore } from './features/context'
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
const startHidden = isLaunchedHidden(process.argv) || openedAtLoginOnMac()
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

function saveState(w: BrowserWindow): void {
  try {
    const state: WindowState = { ...w.getNormalBounds(), maximized: w.isMaximized() }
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

function createWindow(): void {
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
  if (st.maximized) w.maximize()
  // App-like chrome: no permanent Fájl/Nézet/Súgó bar (Alt still reveals it, shortcuts keep working).
  w.setMenuBarVisibility(false)
  w.on('close', () => saveState(w))
  w.on('closed', () => {
    win = null
  })
  // Keep the "Haszno" title instead of the page's <title>.
  w.on('page-title-updated', (e) => e.preventDefault())

  const wc = w.webContents
  wc.setWindowOpenHandler(({ url }) => {
    // No child windows: they would escape the navigation guards below. Internal links open in place.
    if (isInternalUrl(url, APP_URL)) void wc.loadURL(url)
    else openExternal(url)
    return { action: 'deny' }
  })
  wc.on('will-navigate', (e, url) => {
    if (isInternalUrl(url, APP_URL)) return
    e.preventDefault()
    openExternal(url)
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
  wc.on('did-finish-load', () => reveal('did-finish-load'))
  // A page that never finishes loading must not keep the splash (or the updater) waiting forever.
  setTimeout(() => reveal('failsafe'), 20_000).unref?.()
  wc.on('did-fail-load', (_e, code, _desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || code === -3 || validatedURL.startsWith('data:')) return
    void wc.loadURL(offlinePage(APP_URL))
  })

  // Network starts first; splash view + show() are set up while the request is already in flight.
  mark('loadURL start')
  void w.loadURL(APP_URL)
  splash = attachSplash(w, ASSETS_DIR)
  mark('splash attached')
  if (startHidden) mark('started hidden (tray)')
  else w.show()
  mark('window shown')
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
  if (status.state === 'downloading') {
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
  const u = createUpdater({ channel: settingsStore?.get().updateChannel ?? 'stable' })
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
let settingsStore: SettingsStore | null = null
let lastUpdateStatus: UpdateStatus | null = null
let whatsNew: { open(): void } | null = null
let diagnostics: { open(): void } | null = null
const navigateListeners = new Set<(url: string) => void>()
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
      openDiagnostics: () => diagnostics?.open()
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
    { id: 'diagnostics', title: 'Diagnosztika', keywords: ['hiba', 'napló', 'support', 'diagnosztika'], run: () => diagnostics?.open() }
  ]
}

function makeContext(owner: string, base: Omit<AppContext, 'registerSettingsItems'>): AppContext {
  return { ...base, registerSettingsItems: (build) => void settingsBuilders.push({ owner, build }) }
}

function installFeatures(): void {
  const settings = createSettingsStore(path.join(app.getPath('userData'), 'settings.json'))
  settingsStore = settings
  const base: Omit<AppContext, 'registerSettingsItems'> = {
    appUrl: APP_URL,
    appOrigin: new URL(APP_URL).origin,
    assetsDir: ASSETS_DIR,
    getWindow: () => (win && !win.isDestroyed() ? win : null),
    showWindow: focusWindow,
    navigate: (url) => {
      if (!win || win.isDestroyed() || !isInternalUrl(url, APP_URL)) return
      for (const l of [...navigateListeners]) l(url)
      focusWindow()
      void win.loadURL(url)
    },
    onNavigate: (listener) => {
      navigateListeners.add(listener)
      return () => void navigateListeners.delete(listener)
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
  const steps: [string, () => unknown][] = [
    ['tray', () => installTray(makeContext('tray', base))],
    ['autostart', () => installAutostart(makeContext('tray', base))],
    ['notifications', () => installNotifications(makeContext('notifications', base), { setBadgeCount })],
    ['printing', () => installLabelPrinting(makeContext('printing', base))],
    ['deeplinks', () => installDeepLinks(makeContext('deeplinks', base))],
    ['quick-search', () => installQuickSearch(makeContext('quick-search', base))],
    ['memory', () => installMemorySaver(makeContext('memory', base))],
    ['crash', () => installCrashRecovery(makeContext('crash', base))],
    ['whats-new', () => (whatsNew = installWhatsNew(makeContext('whats-new', base)))],
    ['diagnostics', () => (diagnostics = installDiagnostics(makeContext('diagnostics', base), { getUpdateStatus: updateStatusText }))],
    ['update-channel', () => makeContext('update-channel', base).registerSettingsItems(() => channelItems(settings))],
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

// Local-only minidumps (no upload) so Diagnosztika can export startup crashes too.
startLocalCrashReporter()

// macOS delivers a cold-start haszno:// link via 'open-url' before 'ready': queue it now.
captureEarlyOpenUrls()

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', focusWindow)

  void app.whenReady().then(() => {
    mark('app ready')
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(isPermissionAllowed(permission)))
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => isPermissionAllowed(permission))

    createWindow()
    // The menu only matters once the user can interact; building it after loadURL keeps it off the critical path.
    installFeatures()
    mark('menu + features set')

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('before-quit', () => {
    quitting = true
  })

  app.on('window-all-closed', () => {
    updater?.stop()
    app.quit()
  })
}
