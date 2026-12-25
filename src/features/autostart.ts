// Launch at login. Linux: ~/.config/autostart/hasznoapp.desktop; Windows/macOS: login item settings.
import { app } from 'electron'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { AppContext } from './context'
import { buildDesktopEntry, HIDDEN_FLAG } from './tray-helpers'

export { isLaunchedHidden } from './tray-helpers'

function desktopFile(): string {
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')
  return path.join(base, 'autostart', 'hasznoapp.desktop')
}

function apply(ctx: AppContext, enabled: boolean): void {
  try {
    if (!app.isPackaged) return
    if (process.platform === 'linux') {
      const file = desktopFile()
      if (enabled) {
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, buildDesktopEntry(process.env.APPIMAGE || process.execPath))
      } else {
        fs.rmSync(file, { force: true })
      }
    } else {
      app.setLoginItemSettings({ openAtLogin: enabled, args: [HIDDEN_FLAG] })
    }
  } catch (err) {
    ctx.log('autostart', err)
  }
}

export function installAutostart(ctx: AppContext): { refresh: () => void; dispose: () => void } {
  let last = ctx.settings.get().launchAtLogin
  apply(ctx, last)
  const off = ctx.settings.onChange((s) => {
    if (s.launchAtLogin === last) return
    last = s.launchAtLogin
    apply(ctx, last)
  })
  // refresh: an update renamed the AppImage; the old name would no longer start at login.
  return { refresh: () => apply(ctx, ctx.settings.get().launchAtLogin), dispose: off }
}
