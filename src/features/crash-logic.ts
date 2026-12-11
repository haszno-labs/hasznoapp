// Pure helpers for crash recovery (no 'electron' import, unit-tested).
// Adapted from stablyai/orca (MIT) — crash-reporting / error-boundary ideas, reduced to a desktop shell.

export const BACKOFF_MS = [1_000, 5_000, 30_000] as const
export const CRASH_WINDOW_MS = 5 * 60_000
export const UNRESPONSIVE_MS = 15_000
export const MAX_LOG_LINES = 200

export type RecoveryDecision =
  | { action: 'reload'; delayMs: number; attempt: number }
  | { action: 'give-up'; crashes: number }

export interface CrashTracker {
  /** Register one crash at `now` and decide what to do. */
  record(): RecoveryDecision
  /** Forget the history (user pressed „Újratöltés”, or the page has been healthy for a while). */
  reset(): void
  count(): number
}

/**
 * Crashes within CRASH_WINDOW_MS are counted; the 1st/2nd/3rd get a reload after 1 s / 5 s / 30 s,
 * the 4th inside the window gives up (error page) instead of looping.
 */
export function createCrashTracker(now: () => number = Date.now): CrashTracker {
  let times: number[] = []
  return {
    record() {
      const t = now()
      times = times.filter((x) => t - x < CRASH_WINDOW_MS)
      times.push(t)
      const n = times.length
      if (n > BACKOFF_MS.length) return { action: 'give-up', crashes: n }
      return { action: 'reload', delayMs: BACKOFF_MS[n - 1], attempt: n }
    },
    reset() {
      times = []
    },
    count() {
      const t = now()
      return times.filter((x) => t - x < CRASH_WINDOW_MS).length
    },
  }
}

/** Reasons that are not a failure (the process exited on purpose). */
export function isCrashReason(reason: string): boolean {
  return reason !== 'clean-exit'
}

export function clip(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

/** Origin + path only: no query, no hash, no credentials. Non-http(s) URLs → ''. */
export function pathOnly(url: string): string {
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return ''
    return clip(`${u.origin}${u.pathname}`, 200)
  } catch {
    return ''
  }
}

export interface CrashReportInput {
  version: string
  platform: string
  reason: string
  exitCode?: number
  url: string
  at?: number
}

export interface CrashReport {
  source: 'desktop'
  version: string
  platform: string
  reason: string
  exitCode: number | null
  url: string
  at: string
}

export function sanitizeReport(input: CrashReportInput, now: () => number = Date.now): CrashReport {
  const at = Number.isFinite(input.at) ? (input.at as number) : now()
  return {
    source: 'desktop',
    version: clip(input.version, 40),
    platform: clip(input.platform, 20),
    reason: clip(input.reason, 60),
    exitCode: typeof input.exitCode === 'number' && Number.isFinite(input.exitCode) ? Math.trunc(input.exitCode) : null,
    url: pathOnly(input.url),
    at: new Date(at).toISOString(),
  }
}

/**
 * Body for POST /api/usage (arfutar/api/src/usage/ingest.ts): one `kind:'error'` event, name 'js' —
 * the only code that fits a renderer crash; the detail text tells it apart on the „Hibák” page.
 */
export function usageBatchOf(report: CrashReport): { events: { kind: 'error'; path: string; name: 'js'; detail: string }[]; lang: 'hu' } {
  let path = '/app'
  try {
    if (report.url) path = new URL(report.url).pathname || '/app'
  } catch {
    /* keep default */
  }
  const code = report.exitCode === null ? '' : `, kód ${report.exitCode}`
  const detail = `Asztali app (${report.platform} v${report.version}): ${report.reason}${code}`.slice(0, 160)
  return { events: [{ kind: 'error', path: path.slice(0, 120), name: 'js', detail }], lang: 'hu' }
}

/** Append lines and keep only the newest `max`. Input/ output are JSONL file contents. */
export function appendCapped(existing: string, line: string, max: number = MAX_LOG_LINES): string {
  const lines = existing.split('\n').filter((l) => l.length > 0)
  lines.push(line.replace(/[\r\n]+/g, ' '))
  return lines.slice(-max).join('\n') + '\n'
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
}

/** Inline Hungarian error page shown instead of a reload loop. `retryUrl` is the (internal) app URL. */
export function errorPageHtml(retryUrl: string): string {
  return `<!doctype html><html lang="hu"><head><meta charset="utf-8"><title>Haszno</title>
<style>
html,body{height:100%;margin:0}body{display:grid;place-items:center;background:#f8fafc;color:#0f172a;font:15px/1.5 system-ui,sans-serif}
main{max-width:420px;padding:32px;background:#fff;border:1px solid #e2e8f0;border-radius:20px;box-shadow:0 1px 3px #0001}
h1{margin:0 0 8px;font-size:22px}p{margin:0 0 20px;color:#475569}
a{display:inline-block;padding:10px 18px;border-radius:12px;background:#0f766e;color:#fff;font-weight:600;text-decoration:none}
</style></head><body><main><h1>A Haszno most nem tudott betöltődni</h1>
<p>Az oldal többször egymás után összeomlott, ezért nem próbáljuk tovább automatikusan. Az adataid megmaradtak — próbáld újra.</p>
<a href="${esc(retryUrl)}">Újratöltés</a></main></body></html>`
}
