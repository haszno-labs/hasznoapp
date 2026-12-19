import { powerMonitor, type MenuItemConstructorOptions } from 'electron'
import type { AppContext } from './context'
import { signInUrl } from '../auth-guard-logic'
import { AUTO_LOCK_CHOICES } from './settings'
import { getLockedMarker, getSignedOutMarker } from './saved-login'
import { performLock, shouldAutoLock } from './saved-login-logic'

const CHECK_MS = 30_000

/**
 * „Automatikus zárolás”: after the set system idle time, while signed in, the account is signed out (POST
 * /api/auth/logout with the window's session; the cookie is removed locally even if that fails), the signed-out and
 * locked markers are set and the sign-in page opens with the current page as its return address.
 * The decision lives in the main process; the saved password alone never reopens a locked account (see saved-login.ts).
 */
export function installAutoLock(
  ctx: AppContext, userData: string, deps: { isSignedIn(): Promise<boolean | null>; resetSignIn(): void }
): { dispose(): void } {
  const locked = getLockedMarker(userData)
  const signedOut = getSignedOutMarker(userData)
  let busy = false

  async function lockNow(): Promise<void> {
    const w = ctx.getWindow()
    if (!w) return
    const ses = w.webContents.session
    const current = w.webContents.getURL()
    await performLock({
      setMarkers: () => { signedOut.set(); locked.set() },
      async logout() {
        const res = await ses.fetch(`${ctx.appOrigin}/api/auth/logout`, {
          method: 'POST',
          credentials: 'include',
          headers: { accept: 'application/json', 'user-agent': w.webContents.getUserAgent() },
          signal: AbortSignal.timeout(5000)
        })
        if (!res.ok) throw new Error(`logout ${res.status}`)
      },
      async removeSessionCookies() {
        for (const c of await ses.cookies.get({ url: ctx.appOrigin })) {
          await ses.cookies.remove(ctx.appOrigin, c.name)
        }
      },
      afterSignedOut: () => deps.resetSignIn(),
      showSignIn: () => {
        if (!w.isDestroyed()) void w.webContents.loadURL(signInUrl(ctx.appOrigin, URL.parse(current)))
      }
    })
  }

  async function tick(): Promise<void> {
    const minutes = ctx.settings.get().autoLockMinutes
    if (busy || minutes <= 0 || !ctx.getWindow()) return
    const idleSeconds = powerMonitor.getSystemIdleTime()
    if (!shouldAutoLock({ minutes, idleSeconds, signedIn: true, locked: locked.isSet() })) return
    busy = true
    try {
      // The session may already be gone: only a signed-in account is locked.
      const signedIn = await deps.isSignedIn()
      if (shouldAutoLock({ minutes, idleSeconds: powerMonitor.getSystemIdleTime(), signedIn, locked: locked.isSet() })) await lockNow()
    } catch (err) {
      ctx.log('auto-lock failed', err)
    } finally {
      busy = false
    }
  }

  const timer = setInterval(() => void tick(), CHECK_MS)
  timer.unref?.()

  ctx.registerSettingsItems(() => [autoLockItems(ctx)])
  return { dispose: () => clearInterval(timer) }
}

function autoLockItems(ctx: AppContext): MenuItemConstructorOptions {
  const current = ctx.settings.get().autoLockMinutes
  return {
    label: 'Automatikus zárolás',
    submenu: AUTO_LOCK_CHOICES.map((minutes) => ({
      label: minutes === 0 ? 'Kikapcsolva' : `${minutes} perc tétlenség után`,
      type: 'radio' as const,
      checked: current === minutes,
      click: () => void ctx.settings.set({ autoLockMinutes: minutes })
    }))
  }
}
