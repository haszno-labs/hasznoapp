import { ipcMain, safeStorage, session } from 'electron'
import * as path from 'node:path'
import type { AppContext } from './context'
import { ARM_MS, createSavedLoginStore, isTrustedSignInSender, parseLoginBody, type SavedLogin } from './saved-login-logic'

/**
 * „Belépési adatok megjegyzése ezen a gépen”. The page never receives the saved password:
 * - before its own sign-in request the page says whether to keep it (`remember`); main then reads the e-mail and
 *   password from that request and stores (or forgets) them once the server answered 200;
 * - on the next visit the page only learns the saved e-mail (`email`) and asks main to sign in (`signIn`): main sends
 *   the request with the window's session, so the session cookie lands in the window, and returns the API's answer.
 * Every call is answered only for the main window's top frame on haszno.com/belepes.
 */
export function installSavedLogin(ctx: AppContext, userData: string): void {
  const store = createSavedLoginStore(path.join(userData, 'saved-login.enc'), safeStorage)
  const ses = session.defaultSession
  const loginUrl = `${ctx.appOrigin}/api/auth/login`
  let armed: { keep: boolean; until: number } | null = null
  const pending = new Map<number, SavedLogin>()

  const fromSignInPage = (e: Electron.IpcMainInvokeEvent): boolean =>
    isTrustedSignInSender({ sender: e.sender, senderFrame: e.senderFrame, mainFrame: e.sender.mainFrame }, ctx.getWindow()?.webContents ?? null, ctx.appUrl)

  const filter = { urls: [loginUrl, `${loginUrl}?*`] }
  ses.webRequest.onBeforeRequest(filter, (d, callback) => {
    const w = ctx.getWindow()
    if (armed && armed.until > Date.now() && d.method === 'POST' && w && d.webContentsId === w.webContents.id) {
      const login = parseLoginBody(d.uploadData)
      if (login) pending.set(d.id, login)
    }
    callback({})
  })
  ses.webRequest.onCompleted(filter, (d) => {
    const login = pending.get(d.id)
    pending.delete(d.id)
    if (!login || !armed || d.statusCode !== 200) return
    const keep = armed.keep
    armed = null
    if (keep) store.set(login)
    else store.clear()
  })
  ses.webRequest.onErrorOccurred(filter, (d) => void pending.delete(d.id))

  ipcMain.handle('saved-login:email', (e) => (fromSignInPage(e) ? store.get()?.email ?? null : null))
  ipcMain.handle('saved-login:remember', (e, keep: unknown) => {
    if (fromSignInPage(e)) armed = { keep: keep === true, until: Date.now() + ARM_MS }
  })
  ipcMain.handle('saved-login:sign-in', async (e) => {
    const w = ctx.getWindow()
    const saved = fromSignInPage(e) ? store.get() : null
    if (!w || !saved) return { status: 0, body: null }
    try {
      const res = await ses.fetch(loginUrl, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': w.webContents.getUserAgent() },
        body: JSON.stringify(saved),
        signal: AbortSignal.timeout(15_000)
      })
      const body: unknown = await res.json().catch(() => ({}))
      return { status: res.status, body }
    } catch {
      return { status: 0, body: null }
    }
  })
}
