// Browser ↔ app sign-in handoff: „Belépés a böngészővel” on the app's sign-in page, and
// „Megnyitás a böngészőben”, which opens the current page in the system browser already signed in.
// The app never reads the browser's cookies: the signed-in side mints a one-time code on haszno.com
// (api/src/auth/session-handoff.ts) and the other side redeems it. Browser → app is PKCE-bound like pairing.
import { dialog, ipcMain, session } from 'electron'
import { createPkce } from './agent/pairing'
import type { AppContext } from './context'
import {
  APP_EXCHANGE_PATH, BROWSER_START_PATH, createPendingLogins, currentPath, exchangeErrorMessage, isLoginLink,
  loginPageUrl, parseLoginLink, safeNextPath
} from './session-sync-logic'

export const SIGN_IN_WITH_BROWSER_CHANNEL = 'haszno:sign-in-with-browser'

export interface SessionSyncDeps {
  /** Forget the cached „signed in?” answer so the sign-in guard asks the server again. */
  resetSignIn(): void
  checkSignedIn(maxAgeMs: number): Promise<boolean | null>
  /** The browser's sign-in landed in the app. */
  signedIn(): void
}

export function installSessionSync(ctx: AppContext, deps: SessionSyncDeps) {
  const pending = createPendingLogins()
  let exchanging = false

  const fromOwnWindow = (e: Electron.IpcMainEvent): boolean => {
    const wc = ctx.getWindow()?.webContents
    if (!wc || e.sender !== wc) return false
    const frameUrl = URL.parse(e.senderFrame?.url ?? '')
    return frameUrl?.origin === ctx.appOrigin
  }

  const signInWithBrowser = (next?: unknown): void => {
    const { verifier, challenge } = createPkce()
    pending.start(verifier, safeNextPath(next))
    ctx.openExternal(loginPageUrl(ctx.appOrigin, challenge))
  }

  const onSignIn = (e: Electron.IpcMainEvent, next?: unknown): void => {
    if (!fromOwnWindow(e)) return
    signInWithBrowser(next)
  }
  ipcMain.on(SIGN_IN_WITH_BROWSER_CHANNEL, onSignIn)

  const showError = (message: string): void => {
    const w = ctx.getWindow()
    const opts = { type: 'warning' as const, title: 'Belépés', message: 'A belépés nem sikerült', detail: message, buttons: ['Rendben'] }
    void (w ? dialog.showMessageBox(w, opts) : dialog.showMessageBox(opts))
  }

  async function redeem(code: string): Promise<void> {
    ctx.showWindow()
    // The OS may deliver one link twice (open-url + second-instance): the first one is already being redeemed.
    if (exchanging) return
    const p = pending.current()
    if (!p) {
      // Not started here (or too long ago): an unexpected link must not sign anyone in.
      ctx.log('haszno://login link without a pending browser sign-in ignored')
      if ((await deps.checkSignedIn(0)) === false) showError('Ez a belépési link nem ehhez a kéréshez tartozik. Kattints újra a „Belépés a böngészővel” gombra.')
      return
    }
    exchanging = true
    try {
      let status: number | null = null
      try {
        const res = await session.defaultSession.fetch(new URL(APP_EXCHANGE_PATH, ctx.appOrigin).href, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ code, verifier: p.verifier }),
          // The Set-Cookie of the answer must land in the app's own cookie jar.
          credentials: 'include',
          redirect: 'error',
          signal: AbortSignal.timeout(15_000)
        })
        status = res.status
      } catch {
        status = null
      }
      if (status !== 200) {
        showError(exchangeErrorMessage(status))
        return
      }
      pending.finish(p)
      deps.resetSignIn()
      if ((await deps.checkSignedIn(0)) === false) {
        showError(exchangeErrorMessage(500))
        return
      }
      deps.signedIn()
      ctx.navigate(new URL(p.next, ctx.appOrigin).href)
    } finally {
      exchanging = false
    }
  }

  /** Opens the window's current page in the system browser, signed in to the same account when the app is. */
  async function openInBrowser(): Promise<void> {
    const wc = ctx.getWindow()?.webContents
    const next = currentPath(wc && !wc.isDestroyed() ? wc.getURL() : '', ctx.appOrigin)
    const plain = new URL(next, ctx.appOrigin).href
    try {
      const res = await session.defaultSession.fetch(new URL(BROWSER_START_PATH, ctx.appOrigin).href, {
        method: 'POST',
        // Same-origin marker for haszno.com's CSRF check on cookie-authenticated writes.
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', Origin: ctx.appOrigin },
        body: JSON.stringify({ next }),
        credentials: 'include',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000)
      })
      const data = res.status === 201 ? await res.json().catch(() => null) as { path?: unknown } | null : null
      const path = typeof data?.path === 'string' && data.path.startsWith('/api/auth/session-handoff/browser?') ? data.path : null
      ctx.openExternal(path ? new URL(path, ctx.appOrigin).href : plain)
    } catch {
      ctx.openExternal(plain)
    }
  }

  return {
    signInWithBrowser,
    openInBrowser,
    /** For installDeepLinks: true when the link was a haszno://login link (handled or rejected here). */
    intercept(url: string): boolean {
      if (!isLoginLink(url)) return false
      const code = parseLoginLink(url)
      if (code) void redeem(code)
      else ctx.log('Elutasított haszno://login hivatkozás')
      return true
    },
    dispose(): void {
      ipcMain.removeListener(SIGN_IN_WITH_BROWSER_CHANNEL, onSignIn)
    }
  }
}
