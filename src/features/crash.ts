// Crash recovery: reload the page after a renderer crash / hang (with backoff), report it, keep minidumps local.
// Adapted from stablyai/orca (MIT) — crash-reporting / error-boundary ideas.
import { app, crashReporter, session } from 'electron'
import { promises as fs } from 'fs'
import path from 'path'
import type { AppContext } from './context'
import {
  UNRESPONSIVE_MS,
  appendCapped,
  createCrashTracker,
  errorPageHtml,
  isCrashReason,
  sanitizeReport,
  usageBatchOf,
  type CrashReport,
} from './crash-logic'

let reporterStarted = false

/** Minidumps stay in userData/Crashpad (never uploaded). Safe to call more than once; ideally call before app ready. */
export function startLocalCrashReporter(): void {
  if (reporterStarted) return
  reporterStarted = true
  try {
    crashReporter.start({ uploadToServer: false, compress: true })
  } catch {
    /* already started or unsupported */
  }
}

export function installCrashRecovery(ctx: AppContext): { dispose: () => void } {
  startLocalCrashReporter()
  const win = ctx.getWindow()
  if (!win || win.isDestroyed()) return { dispose: () => undefined }
  const wc = win.webContents

  const tracker = createCrashTracker()
  let lastGoodUrl = ctx.appUrl
  let reloadTimer: NodeJS.Timeout | null = null
  let hangTimer: NodeJS.Timeout | null = null
  let errorShown = false
  const logFile = (): string => path.join(app.getPath('userData'), 'crash-log.jsonl')

  const isInternal = (url: string): boolean => {
    try {
      return new URL(url).origin === ctx.appOrigin
    } catch {
      return false
    }
  }

  const report = (reason: string, exitCode?: number): void => {
    const r: CrashReport = sanitizeReport({
      version: app.getVersion(),
      platform: process.platform,
      reason,
      exitCode,
      url: wc.isDestroyed() ? lastGoodUrl : wc.getURL() || lastGoodUrl,
    })
    // Local copy (kept for Diagnostics export), last 200 lines.
    void fs
      .readFile(logFile(), 'utf8')
      .catch(() => '')
      .then((old) => fs.writeFile(logFile(), appendCapped(old, JSON.stringify(r))))
      .catch((e) => ctx.log('crash: could not write crash-log.jsonl', e))
    // Server: POST /api/usage is public and its error events feed the admin „Hibák” page.
    void session.defaultSession
      .fetch(`${ctx.appOrigin}/api/usage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(usageBatchOf(r)),
        signal: AbortSignal.timeout(8_000),
      })
      .catch(() => undefined)
  }

  const clearReload = (): void => {
    if (reloadTimer) clearTimeout(reloadTimer)
    reloadTimer = null
  }

  const recover = (reason: string, exitCode?: number): void => {
    report(reason, exitCode)
    const d = tracker.record()
    clearReload()
    if (d.action === 'give-up') {
      ctx.log(`crash: ${d.crashes} crashes in 5 min — showing error page`)
      errorShown = true
      if (!wc.isDestroyed()) {
        void wc.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(errorPageHtml(ctx.appUrl))}`).catch(() => undefined)
      }
      return
    }
    ctx.log(`crash: ${reason} — reload #${d.attempt} in ${d.delayMs} ms`)
    reloadTimer = setTimeout(() => {
      reloadTimer = null
      if (wc.isDestroyed()) return
      void wc.loadURL(lastGoodUrl).catch(() => undefined)
    }, d.delayMs)
  }

  const onGone = (_e: unknown, details: { reason: string; exitCode: number }): void => {
    if (!isCrashReason(details.reason)) return
    recover(details.reason, details.exitCode)
  }
  const onUnresponsive = (): void => {
    if (hangTimer) return
    hangTimer = setTimeout(() => {
      hangTimer = null
      if (!wc.isDestroyed()) recover('unresponsive')
    }, UNRESPONSIVE_MS)
  }
  const onResponsive = (): void => {
    if (hangTimer) clearTimeout(hangTimer)
    hangTimer = null
  }
  const onLoaded = (): void => {
    if (wc.isDestroyed()) return
    const url = wc.getURL()
    if (!isInternal(url)) return
    lastGoodUrl = url
    if (errorShown) {
      // The user pressed „Újratöltés” on the error page: start with a clean slate.
      errorShown = false
      tracker.reset()
    }
  }
  const onChildGone = (_e: unknown, details: { type: string; reason: string; exitCode: number }): void => {
    if (details.type === 'GPU' && isCrashReason(details.reason)) {
      ctx.log(`crash: GPU process gone (${details.reason}, ${details.exitCode})`)
    }
  }

  wc.on('render-process-gone', onGone)
  wc.on('unresponsive', onUnresponsive)
  wc.on('responsive', onResponsive)
  wc.on('did-finish-load', onLoaded)
  app.on('child-process-gone', onChildGone)

  return {
    dispose: () => {
      clearReload()
      onResponsive()
      app.removeListener('child-process-gone', onChildGone)
      if (!wc.isDestroyed()) {
        wc.removeListener('render-process-gone', onGone)
        wc.removeListener('unresponsive', onUnresponsive)
        wc.removeListener('responsive', onResponsive)
        wc.removeListener('did-finish-load', onLoaded)
      }
    },
  }
}
