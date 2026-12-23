import { ipcMain, safeStorage, session, systemPreferences } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { AppContext } from './context'
import { classifySignIn, createLoginCapture, createSavedLoginStore, createSignedOutMarker, decideSavedSignIn, isSignInPage, isTrustedSignInSender, mayOfferSavedEmail, mayUseSavedPair, signInCompleted, type SignInOutcome, SIGN_IN_PATHS } from './saved-login-logic'

type Store = ReturnType<typeof createSavedLoginStore>
let sharedStore: Store | null = null

/** The one store of the app, created on first use (startUrl needs it before the features install). */
export function getSavedLoginStore(userData: string): Store {
  return (sharedStore ??= createSavedLoginStore(path.join(userData, 'saved-login.enc'), safeStorage))
}

type Marker = ReturnType<typeof createSignedOutMarker>
let sharedMarker: Marker | null = null

/** Set after the user signs out on purpose; automatic sign-in at startup stays off until the next sign-in. */
export function getSignedOutMarker(userData: string): Marker {
  return (sharedMarker ??= createSignedOutMarker(path.join(userData, 'signed-out'), fs))
}

let sharedLocked: Marker | null = null

/** Set by the auto-lock; while set, the saved password alone never reopens the account. Cleared by a completed sign-in. */
export function getLockedMarker(userData: string): Marker {
  return (sharedLocked ??= createSignedOutMarker(path.join(userData, 'locked'), fs))
}

/** Touch ID is the only confirmation Electron offers (macOS). Windows Hello is not available: nothing is faked. */
export function touchIdAvailable(): boolean {
  try {
    return process.platform === 'darwin' && systemPreferences.canPromptTouchID()
  } catch {
    return false
  }
}

/** True only after a successful Touch ID; cancelled or failed → false. */
export async function confirmWithTouchId(reason: string): Promise<boolean> {
  try {
    await systemPreferences.promptTouchID(reason)
    return true
  } catch {
    return false
  }
}

/**
 * Signs in with the saved pair from the main process (the pair never leaves it). The cookie lands in `ses`.
 * A 401/403 means the password changed elsewhere: the saved pair is deleted.
 */
export async function signInWithSaved(
  ses: Electron.Session, appOrigin: string, userAgent: string, store: Store, timeoutMs = 15_000
): Promise<{ status: number; body: unknown; outcome: SignInOutcome }> {
  const saved = store.get()
  if (!saved) return { status: 0, body: null, outcome: 'error' }
  try {
    const res = await ses.fetch(`${appOrigin}/api/auth/login`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': userAgent },
      body: JSON.stringify(saved),
      signal: AbortSignal.timeout(timeoutMs)
    })
    const body: unknown = await res.json().catch(() => ({}))
    const outcome = classifySignIn(res.status, body)
    if (outcome === 'rejected') store.clear()
    if (outcome === 'ok') { sharedMarker?.clear(); sharedLocked?.clear() }
    return { status: res.status, body, outcome }
  } catch {
    return { status: 0, body: null, outcome: 'error' }
  }
}

/**
 * „Belépési adatok megjegyzése ezen a gépen”. The page never receives the saved password:
 * - before its own sign-in request the page says whether to keep it (`remember`); main then reads the e-mail and
 *   password from that request and stores (or forgets) them once the server answered 200;
 * - on the next visit the page only learns the saved e-mail (`email`) and asks main to sign in (`signIn`): main sends
 *   the request with the window's session, so the session cookie lands in the window, and returns the API's answer.
 * Every call is answered only for the main window's top frame on haszno.com/belepes.
 */
export function installSavedLogin(ctx: AppContext, userData: string, deps: { isSignedIn(): Promise<boolean | null>; resetSignIn(): void; signedIn(): void; signedOut(): void }): void {
  const store = getSavedLoginStore(userData)
  const locked = getLockedMarker(userData)
  // The main window's own session: the page's sign-in request is seen there, and the cookie of signIn lands there.
  const ses = ctx.getWindow()?.webContents.session ?? session.defaultSession
  const loginUrl = `${ctx.appOrigin}/api/auth/login`
  const capture = createLoginCapture(store)

  const fromSignInPage = (e: Electron.IpcMainInvokeEvent): boolean =>
    isTrustedSignInSender({ sender: e.sender, senderFrame: e.senderFrame, mainFrame: e.sender.mainFrame }, ctx.getWindow()?.webContents ?? null, ctx.appUrl)

  // Electron keeps one listener per webRequest event and session: no other feature of the app uses webRequest
  // (keep it that way, or move these into one shared dispatcher).
  const logoutUrl = `${ctx.appOrigin}/api/auth/logout`
  const marker = getSignedOutMarker(userData)
  const isLogin = (url: string) => url === loginUrl || url.startsWith(`${loginUrl}?`)
  const isLogout = (url: string) => url === logoutUrl || url.startsWith(`${logoutUrl}?`)
  const watched = [...SIGN_IN_PATHS.map((p) => ctx.appOrigin + p), logoutUrl]
  const filter = { urls: watched.flatMap((u) => [u, `${u}?*`]) }
  ses.webRequest.onBeforeRequest(filter, (d, callback) => {
    if (!isLogin(d.url)) return callback({})
    const w = ctx.getWindow()
    // Only the window's own top frame: an embedded frame must not be able to plant another account's sign-in.
    const fromOwnTopFrame = !!w && d.webContentsId === w.webContents.id && !!d.frame && d.frame === w.webContents.mainFrame
    capture.before(d.id, fromOwnTopFrame, d.method, d.uploadData)
    callback({})
  })
  ses.webRequest.onCompleted(filter, (d) => {
    if (isLogout(d.url)) {
      // A successful sign-out: the next start must not sign the user back in.
      if (d.method === 'POST' && d.statusCode >= 200 && d.statusCode < 300) {
        marker.set()
        deps.signedOut()
      }
      return
    }
    // 202 = the QR sign-in is still waiting for the phone.
    if (d.statusCode === 202 && !isLogin(d.url)) return
    // The password step's 200 can also mean „enter the 2FA code”: the markers go only when the session really exists.
    if (d.method === 'POST' && d.statusCode >= 200 && d.statusCode < 300) {
      const status = d.statusCode
      // null = no answer (network): asked again, or the app would keep counting as signed out.
      const confirmed = async (): Promise<boolean | null> => {
        for (const wait of [2000, 10_000]) {
          const after = await deps.isSignedIn()
          if (after !== null) return after
          await new Promise((resolve) => setTimeout(resolve, wait))
        }
        return deps.isSignedIn()
      }
      void confirmed().then((after) => {
        if (!signInCompleted(status, after)) return
        marker.clear()
        locked.clear()
        deps.signedIn()
      }, () => undefined)
    }
    if (isLogin(d.url)) capture.completed(d.id, d.statusCode)
  })
  ses.webRequest.onErrorOccurred(filter, (d) => { if (isLogin(d.url)) capture.failed(d.id) })

  const decision = () => decideSavedSignIn({ locked: locked.isSet(), confirmSetting: ctx.settings.get().confirmSavedLogin, touchAvailable: touchIdAvailable() })
  let prompting = false

  ipcMain.handle('saved-login:email', (e) => (fromSignInPage(e) && mayOfferSavedEmail(decision()) ? store.get()?.email ?? null : null))
  ipcMain.handle('saved-login:remember', (e, keep: unknown) => {
    if (fromSignInPage(e)) capture.arm(keep === true)
  })
  ipcMain.handle('saved-login:sign-in', async (e) => {
    const w = ctx.getWindow()
    if (!w || !fromSignInPage(e)) return { status: 0, body: null }
    const verdict = decision()
    if (verdict === 'refuse' || prompting) return { status: 0, body: null }
    let touchPassed = false
    if (verdict === 'touch') {
      prompting = true
      try { touchPassed = await confirmWithTouchId('a mentett belépés használatához') } finally { prompting = false }
      // The window may have moved on while the prompt was open: only the sign-in page's own request goes out.
      if (touchPassed && (w.isDestroyed() || !isSignInPage(w.webContents.getURL(), ctx.appUrl))) touchPassed = false
    }
    if (!mayUseSavedPair(verdict, touchPassed)) return { status: 0, body: null }
    const { status, body, outcome } = await signInWithSaved(ses, ctx.appOrigin, w.webContents.getUserAgent(), store)
    if (outcome === 'ok') deps.signedIn()
    return { status, body }
  })
}
