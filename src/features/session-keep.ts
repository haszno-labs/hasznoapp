// Keeps the sign-in: Chromium writes cookies to disk only about every 30 seconds, so an app that stopped soon after a
// sign-in (crash, power off, killed process) started signed out again. Write the session cookie out at once instead.
// Also notes locally when and why the session cookie went away (never its value), shown in „Diagnosztika”.
// No electron import: unit tested under plain node.
import * as fs from 'node:fs'
import * as path from 'node:path'

const SESSION_COOKIE = 'haszno_session'
const KEEP_LINES = 20

type CookieChange = (event: unknown, cookie: { name: string; domain?: string }, cause: string, removed: boolean) => void
export interface CookieStore {
  on(event: 'changed', listener: CookieChange): unknown
  flushStore(): Promise<void>
}

export interface SessionKeepOptions {
  cookies: CookieStore
  host: string
  userData: string
  /** Path of the page the window shows, without query. */
  currentPath: () => string
  now?: () => Date
}

const logFile = (userData: string): string => path.join(userData, 'session-ends.log')

function readLines(userData: string): string[] {
  try {
    return fs.readFileSync(logFile(userData), 'utf8').split('\n').filter(Boolean)
  } catch {
    return []
  }
}

export function installSessionKeep({ cookies, host, userData, currentPath, now = () => new Date() }: SessionKeepOptions): void {
  cookies.on('changed', (_event, cookie, cause, removed) => {
    if (cookie.name !== SESSION_COOKIE || (cookie.domain ?? '').replace(/^\./, '') !== host) return
    // A renewal arrives as „removed, overwrite” followed by the new cookie: the insert does the flush.
    if (removed && cause === 'overwrite') return
    void cookies.flushStore().catch(() => undefined)
    if (!removed) return
    try {
      const lines = [...readLines(userData), `${now().toISOString()} ${cause} ${currentPath()}`].slice(-KEEP_LINES)
      fs.writeFileSync(logFile(userData), lines.join('\n') + '\n', { mode: 0o600 })
    } catch {
      /* best effort: the note must never disturb the app */
    }
  })
}

/** The last noted end of a session, or null. */
export function lastSessionEnd(userData: string): string | null {
  return readLines(userData).at(-1) ?? null
}
