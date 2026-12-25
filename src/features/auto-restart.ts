import { BrowserWindow, powerMonitor, type WebContents } from 'electron'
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

/** „Automatikus frissítés”: a downloaded update is installed by itself once nobody uses the app. Else at the next quit. */
export function installAutoRestart(
  ctx: AppContext, userData: string,
  deps: { ready(): boolean; busy(): boolean; ignoreWindow(): BrowserWindow | null; restart(): void }
): { dispose(): void } {
  let hiddenSince: number | null = null
  let watched: WebContents | null = null
  let typed = false

  const watch = (wc: WebContents): void => {
    if (watched === wc) return
    watched = wc
    typed = false
    // Paste counts too: its key is one character long.
    wc.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && (input.key.length === 1 || input.key === 'Process')) typed = true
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

  const tick = (): void => {
    const w = ctx.getWindow()
    if (!w) return
    watch(w.webContents)
    const visible = w.isVisible() && !w.isMinimized()
    hiddenSince = visible ? null : hiddenSince ?? Date.now()
    const mini = deps.ignoreWindow()
    if (!mayRestart({
      enabled: ctx.settings.get().autoUpdate,
      ready: deps.ready(),
      busy: deps.busy(),
      otherWindow: BrowserWindow.getAllWindows().some((x) => x !== w && x !== mini && x.isVisible()),
      hiddenMs: hiddenSince === null ? null : Date.now() - hiddenSince,
      idleSeconds: powerMonitor.getSystemIdleTime(),
      // An editor is changed with the mouse too.
      typed: typed || pathOf(w.webContents.getURL()).includes('editor')
    })) return
    if (!w.isVisible()) {
      try { fs.writeFileSync(markFile(userData), String(Date.now())) } catch { /* it comes back on screen */ }
    }
    ctx.log('update: restarting into the new version')
    deps.restart()
  }
  tick()
  const timer = setInterval(tick, CHECK_MS)
  timer.unref?.()

  ctx.registerSettingsItems(() => [{
    label: 'Automatikus frissítés',
    type: 'checkbox',
    checked: ctx.settings.get().autoUpdate,
    click: (item) => void ctx.settings.set({ autoUpdate: item.checked })
  }])
  return { dispose: () => clearInterval(timer) }
}
