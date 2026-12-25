import { app, BrowserWindow, powerMonitor, session, webContents, type WebContents } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { AppContext } from './context'
import { hiddenMarkValid, mayRestart } from './auto-restart-logic'

const CHECK_MS = 60_000
const markFile = (userData: string): string => path.join(userData, 'restart-hidden')

const pathOf = (url: string): string => URL.parse(url)?.pathname ?? ''

/** Read once at start: the app restarted itself while it was in the tray. */
export function takeHiddenRestart(userData: string): boolean {
  try {
    const raw = fs.readFileSync(markFile(userData), 'utf8')
    fs.rmSync(markFile(userData), { force: true })
    return hiddenMarkValid(raw, Date.now())
  } catch {
    return false
  }
}

/** Asks the page what it would answer to closing it: true when it would keep itself open. */
const keepsOpen = (wc: WebContents): Promise<boolean> => Promise.race([
  wc.executeJavaScript("!window.dispatchEvent(new Event('beforeunload', { cancelable: true }))").then((v) => v !== false, () => true),
  new Promise<boolean>((r) => setTimeout(() => r(true), 5000))
])

/** „Automatikus frissítés”: a downloaded update is installed by itself once nobody uses the app. Else at the next quit. */
export function installAutoRestart(
  ctx: AppContext, userData: string,
  deps: { /** The version that waits for a restart. */ ready(): string | null; busy(): boolean; ignoreWindow(): BrowserWindow | null; restart(): void }
): { dispose(): void } {
  let hiddenSince: number | null = null
  let tried: string | null = null
  let downloads = 0
  const typed = new Set<WebContents>()

  // Every page of the app, BLUE's panel too: a draft there is as easily lost.
  const watch = (wc: WebContents): void => {
    // Paste counts too: its key is one character long. Enter sends the small ones (BLUE, quick search), Escape leaves them.
    wc.on('before-input-event', (_e, input) => {
      if (input.type !== 'keyDown') return
      if (input.key.length === 1 || input.key === 'Process') typed.add(wc)
      else if (wc !== ctx.getWindow()?.webContents && (input.key === 'Escape' || input.key === 'Enter' && !input.shift)) typed.delete(wc)
    })
    wc.on('did-navigate', () => typed.delete(wc))
    // Another page, not only another address of the same one: a form may write itself into the address while it is filled.
    let page = pathOf(wc.getURL())
    wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (!isMainFrame || pathOf(url) === page) return
      page = pathOf(url)
      typed.delete(wc)
    })
    wc.once('destroyed', () => typed.delete(wc))
  }
  const onCreated = (_e: unknown, wc: WebContents): void => watch(wc)
  for (const wc of webContents.getAllWebContents()) watch(wc)
  app.on('web-contents-created', onCreated)
  const onDownload = (_e: unknown, item: Electron.DownloadItem): void => {
    downloads++
    item.once('done', () => { downloads-- })
  }
  session.defaultSession.on('will-download', onDownload)

  const allowed = (w: BrowserWindow, version: string | null): boolean => {
    const mini = deps.ignoreWindow()
    return mayRestart({
      enabled: ctx.settings.get().autoUpdate,
      ready: version !== null && version !== tried,
      busy: deps.busy() || downloads > 0,
      otherWindow: BrowserWindow.getAllWindows().some((x) => x !== w && x !== mini && (x.isVisible() || x.isMinimized())),
      hiddenMs: hiddenSince === null ? null : Date.now() - hiddenSince,
      idleSeconds: powerMonitor.getSystemIdleTime(),
      // An editor is changed with the mouse too.
      typed: typed.size > 0 || pathOf(w.webContents.getURL()).includes('editor')
    })
  }

  let asking = false
  const tick = async (): Promise<void> => {
    const w = ctx.getWindow()
    if (!w || asking) return
    hiddenSince = w.isVisible() || w.isMinimized() ? null : hiddenSince ?? Date.now()
    const version = deps.ready()
    if (!allowed(w, version)) return
    asking = true
    try {
      if (await keepsOpen(w.webContents) || w.isDestroyed() || !allowed(w, version)) return
      // Once per version: whatever stops the restart, the next quit installs it.
      tried = version
      if (!w.isVisible() && !w.isMinimized()) {
        try { fs.writeFileSync(markFile(userData), String(Date.now())) } catch { /* it comes back on screen */ }
      }
      ctx.log('update: restarting into the new version')
      deps.restart()
    } finally {
      asking = false
    }
  }
  const check = (): void => void tick().catch((err) => ctx.log('auto-restart', err))
  check()
  const timer = setInterval(check, CHECK_MS)
  timer.unref?.()

  ctx.registerSettingsItems(() => [{
    label: 'Automatikus frissítés',
    type: 'checkbox',
    checked: ctx.settings.get().autoUpdate,
    click: (item) => void ctx.settings.set({ autoUpdate: item.checked })
  }])
  return {
    dispose: () => {
      clearInterval(timer)
      app.removeListener('web-contents-created', onCreated)
      session.defaultSession.removeListener('will-download', onDownload)
    }
  }
}
