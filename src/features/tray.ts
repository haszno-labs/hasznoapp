// Tray icon, background run (close hides the window) and unread badge.
import { app, Menu, nativeImage, Notification, Tray, session } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { AppContext } from './context'
import { paintTrayBadge } from './linux-tray-badge'
import { trayTitle } from './mac-logic'
import { buildTrayMenu } from './tray-menu'
import { normalizeBadge, parseTodaySummary, todayStatsLabel, trayTooltip, type TodaySummary } from './tray-helpers'
import { setTaskbarBadge } from './windows'

export { isLaunchedHidden } from './autostart'

let tray: Tray | null = null
let activeCtx: AppContext | null = null
let lastExtra: MenuItemConstructorOptions[] = []
let badge = 0
let todayStatsText: string | null = null
let statsTimer: NodeJS.Timeout | null = null
let statsRunning = false
let statsDisposed = false
let statsFailures = 0
let statsAccount = 0

/** True once a tray icon exists (some desktops have no status area). */
export function hasTray(): boolean {
  return tray !== null
}

function ownSettings(ctx: AppContext): MenuItemConstructorOptions[] {
  const s = ctx.settings.get()
  return [
    {
      label: 'Futtatás a háttérben',
      type: 'checkbox',
      checked: s.runInBackground,
      click: (item) => {
        ctx.settings.set({ runInBackground: item.checked })
        ctx.refreshMenus()
      },
    },
    {
      label: 'Indítás bejelentkezéskor',
      type: 'checkbox',
      checked: s.launchAtLogin,
      click: (item) => {
        ctx.settings.set({ launchAtLogin: item.checked })
        ctx.refreshMenus()
      },
    },
  ]
}

/** Tray menu template; pass the other features' „Beállítások” items (not the two registered by the tray itself). */
export function buildTrayMenuTemplate(extraSettings: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  lastExtra = extraSettings
  const ctx = activeCtx
  if (!ctx) return [{ label: 'Kilépés', click: () => app.quit() }]
  return buildTrayMenu(
    { showWindow: () => ctx.showWindow(), quit: () => ctx.quit(), ownSettings: () => ownSettings(ctx), todayStats: () => todayStatsText },
    extraSettings,
  )
}

/** Re-apply the tray context menu (call from ctx.refreshMenus handling). */
export function refreshTrayMenu(extraSettings: MenuItemConstructorOptions[] = lastExtra): void {
  try {
    tray?.setContextMenu(Menu.buildFromTemplate(buildTrayMenuTemplate(extraSettings)))
  } catch {
    /* ignore */
  }
}

export function setBadgeCount(n: number): void {
  badge = normalizeBadge(n)
  try {
    app.setBadgeCount(badge)
  } catch {
    /* unsupported platform */
  }
  setTaskbarBadge(badge) // Windows: app.setBadgeCount does nothing there
  try {
    tray?.setToolTip(trayTooltip(badge))
    if (process.platform === 'darwin') tray?.setTitle(trayTitle(badge))
  } catch {
    /* ignore */
  }
  if (process.platform === 'linux' && tray && activeCtx) {
    try {
      paintTrayBadge(tray, path.join(activeCtx.assetsDir, 'icon.png'), badge)
    } catch (err) {
      activeCtx.log('tray badge', err)
    }
  }
}

function showHintOnce(ctx: AppContext): void {
  try {
    const marker = path.join(app.getPath('userData'), 'tray-hint-shown')
    if (fs.existsSync(marker)) return
    fs.writeFileSync(marker, '1')
    if (Notification.isSupported()) {
      new Notification({ title: 'Haszno', body: 'A Haszno a háttérben fut — a tálcaikonról nyithatod meg.' }).show()
    }
  } catch (err) {
    ctx.log('tray hint', err)
  }
}

/** Today's summary, or null when there is nothing to show (signed out, no shop, older server). Throws on network
 *  errors and other failures, so the poll backs off instead of hammering a struggling server. */
async function fetchTodayStats(ctx: AppContext): Promise<TodaySummary | null> {
  // Only the day's count and total (GET /api/orders/today-summary) — never the order list with customer data.
  const res = await session.defaultSession.fetch(ctx.appOrigin + '/api/orders/today-summary', {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  })
  if (res.status === 401 || res.status === 403 || res.status === 404) return null
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return parseTodaySummary(await res.json().catch(() => null))
}

function scheduleStatsPoll(ctx: AppContext): void {
  if (statsTimer) clearTimeout(statsTimer)
  statsTimer = null
  if (statsDisposed) return
  // Base 5 min, double on failure, cap at 30 min
  const delay = statsFailures === 0 ? 5 * 60_000 : Math.min(30 * 60_000, 5 * 60_000 * 2 ** Math.min(statsFailures, 10))
  statsTimer = setTimeout(() => void pollStats(ctx), delay)
}

async function pollStats(ctx: AppContext): Promise<void> {
  if (statsRunning || statsDisposed) return
  statsRunning = true
  let ok = false
  const account = statsAccount
  try {
    const result = await fetchTodayStats(ctx)
    // Read for the account that was signed in before a switch: drop it.
    todayStatsText = result && account === statsAccount ? todayStatsLabel(result) : null
    ok = true
  } catch (err) {
    // Hide rather than show a figure that may belong to another account or an earlier day.
    todayStatsText = null
    ctx.log('tray stats: poll failed', err)
  } finally {
    refreshTrayMenu()
    statsRunning = false
    statsFailures = ok ? 0 : statsFailures + 1
    scheduleStatsPoll(ctx)
  }
}

function refreshStatsOnMenuOpen(ctx: AppContext): void {
  // Fire-and-forget immediate refresh when menu opens (no debounce needed, pollStats guards against concurrent runs)
  void pollStats(ctx)
}

export function installTray(ctx: AppContext): { dispose: () => void } {
  activeCtx = ctx
  ctx.registerSettingsItems(() => ownSettings(ctx))

  // Reset stats state on (re)install
  statsDisposed = false
  statsFailures = 0
  todayStatsText = null

  try {
    const mac = process.platform === 'darwin'
    const img = nativeImage.createFromPath(path.join(ctx.assetsDir, mac ? 'trayTemplate.png' : 'icon.png'))
    const icon = mac || img.isEmpty() ? img : img.resize({ width: 24, height: 24 })
    if (mac) icon.setTemplateImage(true)
    tray = new Tray(icon)
    tray.setToolTip(trayTooltip(badge))
    if (mac) tray.setTitle(trayTitle(badge))
    // macOS: a click already opens the context menu, so it must not toggle the window too.
    else tray.on('click', () => {
      const win = ctx.getWindow()
      if (win && win.isVisible() && !win.isMinimized() && win.isFocused()) win.hide()
      else ctx.showWindow()
    })
    // Refresh stats when the tray menu is about to open (right-click on Windows/Linux, left-click on macOS)
    tray.on('right-click', () => refreshStatsOnMenuOpen(ctx))
    tray.on('double-click', () => refreshStatsOnMenuOpen(ctx)) // fallback for some DEs
    refreshTrayMenu()
  } catch (err) {
    ctx.log('tray unavailable', err)
    tray = null
  }

  const win = ctx.getWindow()
  const onClose = (e: Electron.Event): void => {
    // Without a tray icon (no status area) a hidden window could never be reopened: close normally.
    if (ctx.isQuitting() || !ctx.settings.get().runInBackground || !tray) return
    e.preventDefault()
    win?.hide()
    showHintOnce(ctx)
  }
  win?.on('close', onClose)
  // Showing or leaving the window (e.g. after a sign-in or shop switch there) refreshes the figures.
  const onWindowFocusChange = () => void pollStats(ctx)
  win?.on('focus', onWindowFocusChange)
  win?.on('hide', onWindowFocusChange)
  const off = ctx.settings.onChange(() => refreshTrayMenu())

  const offAccount = ctx.onAccountChange(() => {
    statsAccount++
    todayStatsText = null
    refreshTrayMenu()
    void pollStats(ctx)
  })

  // Start periodic stats polling
  void pollStats(ctx)

  return {
    dispose: () => {
      off()
      offAccount()
      win?.removeListener('close', onClose)
      win?.removeListener('focus', onWindowFocusChange)
      win?.removeListener('hide', onWindowFocusChange)
      tray?.destroy()
      tray = null
      activeCtx = null
      statsDisposed = true
      if (statsTimer) clearTimeout(statsTimer)
      statsTimer = null
    },
  }
}
