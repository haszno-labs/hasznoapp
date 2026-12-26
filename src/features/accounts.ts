// Several accounts in one app: „Fiókok” in the settings menu (app menu and tray) and in the command palette.
// The rules are in accounts-logic.ts; this file connects them to Electron.
import * as path from 'node:path'
import { dialog, safeStorage, type MenuItemConstructorOptions } from 'electron'
import { signInUrl } from '../auth-guard-logic'
import { adoptAgentToken, createAccounts, createAccountStore, readAccount, type Account, type SwitchResult } from './accounts-logic'
import type { AppContext } from './context'
import type { PaletteAction } from './palette'
import { confirmWithTouchId, getLockedMarker, getSignedOutMarker, touchIdAvailable } from './saved-login'
import { decideSavedSignIn, mayUseSavedPair } from './saved-login-logic'

const COOKIE = 'haszno_session'

const MESSAGES: Partial<Record<SwitchResult, string>> = {
  offline: 'A Haszno most nem érhető el. Ellenőrizd az internetkapcsolatot, majd próbáld újra.',
  refused: 'Az app zárolva van. Előbb lépj be a jelszavaddal.',
  unsaved: 'A megnyitott oldalon nem mentett módosítás van. Mentsd el, majd válts fiókot.',
  full: 'Legfeljebb öt másik fiókot őriz meg az app. Előbb távolíts el egyet.',
}

const nameOf = (a: Account): string => (a.shopName ? `${a.email} (${a.shopName})` : a.email)

export function installAccounts(ctx: AppContext, userData: string, deps: { resetSignIn(): void; accountChanged(id: number | null): void }) {
  const win = ctx.getWindow()
  if (!win) throw new Error('A fiókokhoz szükség van a főablakra.')
  const ses = win.webContents.session
  const locked = getLockedMarker(userData)
  const signedOut = getSignedOutMarker(userData)
  let previousUrl = ctx.appUrl

  const accounts = createAccounts({
    store: createAccountStore(path.join(userData, 'accounts.enc'), safeStorage),
    async me() {
      try {
        const res = await ses.fetch(`${ctx.appOrigin}/api/auth/me`, { headers: { accept: 'application/json' }, credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(8000) })
        return readAccount(res.status, await res.json().catch(() => null))
      } catch {
        return null
      }
    },
    async getCookie() {
      const [c] = await ses.cookies.get({ url: ctx.appOrigin, name: COOKIE })
      return c ? { value: c.value, ...(c.session ? {} : { expires: c.expirationDate }) } : null
    },
    async setCookie(c) {
      await ses.cookies.set({
        url: ctx.appOrigin, name: COOKIE, value: c.value, path: '/', httpOnly: true, sameSite: 'lax',
        secure: ctx.appOrigin.startsWith('https:'), ...(c.expires === undefined ? {} : { expirationDate: c.expires })
      })
      deps.resetSignIn()
    },
    async removeCookie() {
      await ses.cookies.remove(ctx.appOrigin, COOKIE)
      deps.resetSignIn()
    },
    async leavePage() {
      const w = ctx.getWindow()
      if (!w) return false
      previousUrl = w.webContents.getURL() || ctx.appUrl
      // A page with unsaved changes keeps itself open (beforeunload); the load then never finishes.
      await Promise.race([w.loadURL('about:blank').catch(() => undefined), new Promise((r) => setTimeout(r, 3000))])
      return !w.isDestroyed() && w.webContents.getURL() === 'about:blank'
    },
    async clearCaches() {
      await ses.clearStorageData({ origin: ctx.appOrigin, storages: ['serviceworkers', 'cachestorage'] })
      await ses.clearCache()
    },
    async revoke(c) {
      // Not the window's session: the request carries only the removed account's cookie.
      const res = await fetch(`${ctx.appOrigin}/api/auth/logout`, {
        method: 'POST', headers: { accept: 'application/json', origin: ctx.appOrigin, cookie: `${COOKIE}=${c.value}` },
        redirect: 'error', signal: AbortSignal.timeout(8000)
      })
      if (!res.ok && res.status !== 401) throw new Error(`logout ${res.status}`)
    },
    async allowed() {
      const decision = decideSavedSignIn({ locked: locked.isSet(), confirmSetting: ctx.settings.get().confirmSavedLogin, touchAvailable: touchIdAvailable() })
      return mayUseSavedPair(decision, decision === 'touch' && await confirmWithTouchId('a fiókváltáshoz'))
    },
    show(page) {
      if (page === 'app') { signedOut.clear(); locked.clear() }
      ctx.navigate(page === 'app' ? ctx.appUrl : page === 'back' ? previousUrl : signInUrl(ctx.appOrigin, null))
    },
    changed(account) {
      try { if (account) adoptAgentToken(userData, account.id) } catch (err) { ctx.log('agent key of the account', err) }
      deps.accountChanged(account?.id ?? null)
      ctx.refreshMenus()
    }
  })

  const warn = (message: string, detail: string): void => {
    const w = ctx.getWindow()
    const opts = { type: 'warning' as const, title: 'Fiókok', message, detail, buttons: ['Rendben'] }
    void (w ? dialog.showMessageBox(w, opts) : dialog.showMessageBox(opts))
  }
  const run = (action: Promise<SwitchResult>): void => {
    void action.then((result) => {
      ctx.refreshMenus()
      const detail = MESSAGES[result]
      if (detail) warn('Nem sikerült fiókot váltani', detail)
    }, (err) => ctx.log('account switch failed', err))
  }
  const add = () => run(accounts.addAnother())

  function items(): MenuItemConstructorOptions[] {
    const active = accounts.active()
    const all = accounts.list()
    const others = all.filter((a) => a.id !== active?.id)
    return [{
      label: 'Fiókok',
      submenu: [
        ...all.map((a) => ({ label: nameOf(a), type: 'checkbox' as const, checked: a.id === active?.id, click: () => { run(accounts.switchTo(a.id)) } })),
        ...(all.length ? [{ type: 'separator' as const }] : []),
        { label: 'Másik fiók hozzáadása…', enabled: active !== null, click: add },
        ...(others.length ? [{
          label: 'Fiók eltávolítása',
          submenu: others.map((a) => ({ label: nameOf(a), click: () => void accounts.remove(a.id).then((done) => {
            ctx.refreshMenus()
            if (!done) warn('Nem sikerült eltávolítani a fiókot', MESSAGES.offline!)
          }) }))
        }] : [])
      ]
    }]
  }
  ctx.registerSettingsItems(items)
  void accounts.sync()

  return {
    /** The signed-in account as the server sees it now; null also while switching. */
    current: () => accounts.sync(),
    /** A sign-in finished in the window or in the app. */
    signedIn: () => void accounts.sync(),
    signedOut: () => accounts.signedOut(),
    paletteActions(): PaletteAction[] {
      const active = accounts.active()
      const keywords = ['fiók', 'váltás', 'account', 'switch', 'bolt']
      return [
        ...accounts.list().filter((a) => a.id !== active?.id).map((a) => ({
          id: `account-${a.id}`, title: `Váltás: ${a.email}`, subtitle: a.shopName || undefined, keywords, run: () => run(accounts.switchTo(a.id))
        })),
        ...(active ? [{ id: 'account-add', title: 'Másik fiók hozzáadása', subtitle: 'A mostani fiókod is belépve marad', keywords, run: add }] : [])
      ]
    }
  }
}
