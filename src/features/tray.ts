// Tray icon, background run (close hides the window) and unread badge.
import { app, Menu, nativeImage, Notification, Tray } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { AppContext } from './context'
import { buildTrayMenu } from './tray-menu'
import { normalizeBadge, trayTooltip } from './tray-helpers'

export { isLaunchedHidden } from './autostart'

let tray: Tray | null = null
let activeCtx: AppContext | null = null
let lastExtra: MenuItemConstructorOptions[] = []
let badge = 0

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
  return buildTrayMenu({ showWindow: () => ctx.showWindow(), quit: () => ctx.quit(), ownSettings: () => ownSettings(ctx) }, extraSettings)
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
  try {
    tray?.setToolTip(trayTooltip(badge))
  } catch {
    /* ignore */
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

export function installTray(ctx: AppContext): { dispose: () => void } {
  activeCtx = ctx
  ctx.registerSettingsItems(() => ownSettings(ctx))

  try {
    const img = nativeImage.createFromPath(path.join(ctx.assetsDir, 'icon.png'))
    const icon = img.isEmpty() ? img : img.resize({ width: 24, height: 24 })
    tray = new Tray(icon)
    tray.setToolTip(trayTooltip(badge))
    tray.on('click', () => {
      const win = ctx.getWindow()
      if (win && win.isVisible() && !win.isMinimized() && win.isFocused()) win.hide()
      else ctx.showWindow()
    })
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
  const off = ctx.settings.onChange(() => refreshTrayMenu())

  return {
    dispose: () => {
      off()
      win?.removeListener('close', onClose)
      tray?.destroy()
      tray = null
      activeCtx = null
    },
  }
}
