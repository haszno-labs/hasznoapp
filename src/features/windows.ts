// Windows integration: app identity for notifications, unread badge on the taskbar button, jump list.
// Everything here does nothing on the other systems.
import { app, nativeImage, type BrowserWindow, type NativeImage } from 'electron'
import { APP_ID, badgeBitmap, badgeDescription, badgeLabel, jumpTasks } from './windows-logic'

const isWindows = process.platform === 'win32'

let unread = 0
let target: BrowserWindow | null = null

/** Call at module load, before any notification is shown. */
export function setAppIdentity(): void {
  if (isWindows) app.setAppUserModelId(APP_ID)
}

/** Call once at 'ready', before the autostart feature runs. */
export function installJumpList(): void {
  if (!isWindows || !app.isPackaged) return
  try {
    // The login item is named after the app id: drop the one written under Electron's default id, or it would stay
    // on after „Indítás bejelentkezéskor” is switched off. Autostart writes it again under the new name.
    app.setLoginItemSettings({ openAtLogin: false, name: `electron.app.${app.getName()}` })
    app.setUserTasks(jumpTasks(process.execPath))
  } catch (err) {
    console.warn('[haszno] jump list', err)
  }
}

function badgeImage(label: string): NativeImage {
  const one = badgeBitmap(label, 1)
  const two = badgeBitmap(label, 2)
  const image = nativeImage.createFromBitmap(one.buffer, { width: one.width, height: one.height, scaleFactor: 1 })
  image.addRepresentation({ buffer: two.buffer, width: two.width, height: two.height, scaleFactor: 2 })
  return image
}

function apply(): void {
  if (!target || target.isDestroyed()) return
  const label = badgeLabel(unread)
  try {
    target.setOverlayIcon(label ? badgeImage(label) : null, badgeDescription(unread))
  } catch (err) {
    console.warn('[haszno] taskbar badge', err)
  }
}

/** Call for every new main window. Hiding it removes the taskbar button, so the badge is set again on show. */
export function attachTaskbarBadge(win: BrowserWindow): void {
  if (!isWindows) return
  target = win
  win.on('show', () => {
    apply()
    // Windows creates the taskbar button a moment after the window is shown.
    setTimeout(apply, 500)
  })
  apply()
}

export function setTaskbarBadge(count: number): void {
  if (!isWindows) return
  unread = count
  apply()
}
