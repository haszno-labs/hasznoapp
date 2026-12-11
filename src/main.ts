import { app, BrowserWindow, Menu, shell, session, type Rectangle } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { createUpdater } from './updater'
import type { UpdateStatus } from './updater/types'
import { buildMenu } from './menu'
import { createUpdateCard } from './update-card'
import { attachSplash } from './splash'
import { DEFAULT_APP_URL, isInternalUrl, isPermissionAllowed, isSafeExternalUrl } from './url-policy'

const APP_URL = process.env.HASZNO_URL || DEFAULT_APP_URL
const ASSETS_DIR = path.join(app.getAppPath(), 'assets')

interface WindowState extends Rectangle {
  maximized?: boolean
}

let win: BrowserWindow | null = null
const updater = createUpdater()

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
  const st = loadState()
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
  const splash = attachSplash(w, ASSETS_DIR)
  w.show()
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
  wc.on('did-finish-load', () => splash.done())
  wc.on('did-fail-load', (_e, code, _desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || code === -3 || validatedURL.startsWith('data:')) return
    void wc.loadURL(offlinePage(APP_URL))
  })

  void w.loadURL(APP_URL)
}

function focusWindow(): void {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

let updateCard: ReturnType<typeof createUpdateCard> | null = null

function handleUpdateStatus(status: UpdateStatus): void {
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

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', focusWindow)

  void app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(isPermissionAllowed(permission)))
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => isPermissionAllowed(permission))

    Menu.setApplicationMenu(buildMenu({
      checkForUpdates: () => {
        updateCard?.undismiss()
        void updater.checkNow()
      }
    }))
    createWindow()
    if (win) {
      updateCard = createUpdateCard(win, {
        install: () => updater.quitAndInstall(),
        check: () => void updater.checkNow(),
        download: () => updater.download(),
        openNotes: (version) =>
          openExternal(`https://github.com/haszno-labs/hasznoapp/releases/tag/v${encodeURIComponent(version)}`)
      })
    }

    updater.onStatus(handleUpdateStatus)
    const preview = previewStatus(process.env.HASZNO_UPDATE_PREVIEW)
    if (preview) setTimeout(() => handleUpdateStatus(preview), 1500)
    else updater.start()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    updater.stop()
    app.quit()
  })
}
