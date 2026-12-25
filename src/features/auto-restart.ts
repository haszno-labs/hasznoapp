import { BrowserWindow, powerMonitor, session, webContents, type WebContents } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { AppContext } from './context'
import { markValid, mayRestart } from './auto-restart-logic'

const CHECK_MS = 60_000
const markFile = (userData: string): string => path.join(userData, 'restart-hidden')
const triedFile = (userData: string): string => path.join(userData, 'restart-tried')
const workspaceFile = (userData: string): string => path.join(userData, 'restart-workspace')
/** This long the owner's „Frissítés most” from the phone holds. */
const ASKED_MS = 2 * 60 * 60_000

const pathOf = (url: string): string => URL.parse(url)?.pathname ?? ''

/** Read once at start: the app restarted itself while it was in the tray. */
export const takeHiddenRestart = (userData: string): boolean => takeMark(markFile(userData))
/** Read once at start: the workspace was open when the app restarted itself. */
export const takeWorkspaceRestart = (userData: string): boolean => takeMark(workspaceFile(userData))
function takeMark(file: string): boolean {
  try {
    const raw = fs.readFileSync(file, 'utf8')
    fs.rmSync(file, { force: true })
    return markValid(raw, Date.now())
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
  deps: { /** The version that waits for a restart. */ ready(): string | null; /** asked: only what a restart would really cut off counts. */ busy(asked: boolean): boolean; ignoreWindow(): BrowserWindow | null; workspace(): BrowserWindow | null; restart(): void }
): { /** The owner wants the new version: as soon as nothing works, without waiting for a quiet hour. */ ask(): void; asked(): boolean; /** There is nothing newer, or it cannot be had: the wish is over. */ forget(): void; dispose(): void } {
  let hiddenSince: number | null = null
  // Kept over the restart: an install that brings the old version back is not tried over and over.
  let tried: string | null = null
  try { tried = fs.readFileSync(triedFile(userData), 'utf8') } catch { /* none yet */ }
  let downloads = 0
  let askedAt = -Infinity
  const asked = (): boolean => Date.now() - askedAt < ASKED_MS
  let typed = false

  const seen = new WeakSet<BrowserWindow>()
  const watch = (w: BrowserWindow): void => {
    if (seen.has(w)) return
    seen.add(w)
    w.on('show', () => { hiddenSince = null })
    const wc = w.webContents
    // The restart was refused: the next start is an ordinary one.
    wc.on('will-prevent-unload', () => { for (const file of [markFile(userData), workspaceFile(userData)]) fs.rmSync(file, { force: true }) })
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
    const mini = deps.ignoreWindow(), workspace = deps.workspace()
    const onScreen = (x: BrowserWindow): boolean => x.isVisible() || x.isMinimized()
    return mayRestart({
      enabled: ctx.settings.get().autoUpdate,
      ready: version !== null && version !== tried,
      busy: deps.busy(asked()) || downloads > 0,
      asked: asked(),
      workspace: workspace !== null && onScreen(workspace),
      otherWindow: BrowserWindow.getAllWindows().some((x) => x !== w && x !== mini && x !== workspace && onScreen(x)),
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
      try { if (version) fs.writeFileSync(triedFile(userData), version) } catch { /* only this run knows it */ }
      if (!w.isVisible() && !w.isMinimized()) {
        try { fs.writeFileSync(markFile(userData), String(Date.now())) } catch { /* it comes back on screen */ }
      }
      const workspace = deps.workspace()
      if (workspace?.isVisible()) try { fs.writeFileSync(workspaceFile(userData), String(Date.now())) } catch { /* it stays closed */ }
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
    ask: () => {
      askedAt = Date.now()
      tried = null
      // The answer to the phone goes first.
      setTimeout(check, 5000).unref?.()
    },
    asked,
    forget: () => { askedAt = -Infinity },
    dispose: () => {
      clearInterval(timer)
      session.defaultSession.removeListener('will-download', onDownload)
    }
  }
}
