import { BrowserWindow, powerMonitor, session, webContents, type WebContents } from 'electron'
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

/** `silent`: the answer for a page that gives none (crashed, hung). */
const ask = (wc: WebContents, script: string, silent = true): Promise<boolean> => Promise.race([
  wc.executeJavaScript(script).then((v) => v !== false, () => silent),
  new Promise<boolean>((r) => setTimeout(() => r(silent), 5000))
])

/** Asks the page what it would answer to closing it: true when it would keep itself open. */
export const keepsOpen = (wc: WebContents, silent = true): Promise<boolean> => ask(wc, `(() => {
  const e = new Event('beforeunload', { cancelable: true })
  let said = false
  Object.defineProperty(e, 'returnValue', { get: () => '', set: () => { said = true } })
  return !window.dispatchEvent(e) || said
})()`, silent)

/** A message being written: also what was pasted with the mouse, and a draft left in BLUE's closed panel. */
const hasDraft = (wc: WebContents): Promise<boolean> => ask(wc, "[...document.querySelectorAll('textarea')].some((t) => t.value.trim() !== '')")

/** „Automatikus frissítés”: a downloaded update is installed by itself once nobody uses the app. Else at the next quit. */
export function installAutoRestart(
  ctx: AppContext, userData: string,
  deps: { /** The version that waits for a restart. */ ready(): string | null; busy(): boolean; ignoreWindow(): BrowserWindow | null; restart(): void }
): { dispose(): void } {
  let hiddenSince: number | null = null
  let tried: string | null = null
  let downloads = 0
  let typed = false

  const seen = new WeakSet<BrowserWindow>()
  const watch = (w: BrowserWindow): void => {
    if (seen.has(w)) return
    seen.add(w)
    w.on('show', () => { hiddenSince = null })
    const wc = w.webContents
    // The restart was refused: the next start is an ordinary one.
    wc.on('will-prevent-unload', () => fs.rmSync(markFile(userData), { force: true }))
    // Paste counts too: its key is one character long.
    wc.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && (input.key.length === 1 || ['Process', 'Backspace', 'Delete'].includes(input.key))) typed = true
    })
    wc.on('did-navigate', () => { typed = false })
    // Another page, not only another address of the same one: a form may write itself into the address while it is filled.
    let page = pathOf(wc.getURL())
    wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (!isMainFrame || pathOf(url) === page) return
      page = pathOf(url)
      typed = false
    })
  }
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
      typed: typed || pathOf(w.webContents.getURL()).includes('editor')
    })
  }

  let asking = false
  const tick = async (): Promise<void> => {
    const w = ctx.getWindow()
    if (!w || asking) return
    watch(w)
    hiddenSince = w.isVisible() || w.isMinimized() ? null : hiddenSince ?? Date.now()
    const version = deps.ready()
    if (!allowed(w, version)) return
    asking = true
    try {
      const pages = webContents.getAllWebContents().filter((wc) => !wc.isDestroyed() && !wc.isLoadingMainFrame())
      if ((await Promise.all([keepsOpen(w.webContents), ...pages.map(hasDraft)])).some(Boolean)) return
      if (w.isDestroyed() || !allowed(w, version)) return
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
      session.defaultSession.removeListener('will-download', onDownload)
    }
  }
}
