// Pure rules of the browser ↔ app session handoff (no electron import) so they can be unit tested under plain node.
// Server side: haszno-labs/haszno api/src/auth/session-handoff.ts.

export const LOGIN_DEEPLINK_PREFIX = 'haszno://login?code='
export const APP_EXCHANGE_PATH = '/api/auth/session-handoff/app/exchange'
export const BROWSER_START_PATH = '/api/auth/session-handoff/browser/start'
/** The browser page that hands its session to the app (web/src/pages/DesktopPair.tsx, ?belepes=). */
export const LOGIN_PAGE_PATH = '/app/asztali-app'
/** How long the app waits for the browser to send the code back. */
export const PENDING_TTL_MS = 10 * 60_000

const CODE_RE = /^[A-Za-z0-9_-]{43}$/

/** haszno://login?code=<43 base64url chars> → the code; null for anything else. */
export function parseLoginLink(url: string): string | null {
  if (typeof url !== 'string' || !url.startsWith(LOGIN_DEEPLINK_PREFIX)) return null
  const code = url.slice(LOGIN_DEEPLINK_PREFIX.length)
  return CODE_RE.test(code) ? code : null
}

/** True for every haszno://login link, valid or not (so a broken one is not opened as a page). */
export function isLoginLink(url: string): boolean {
  return /^haszno:\/\/login(?:[/?#]|$)/i.test(url)
}

export function loginPageUrl(origin: string, challenge: string): string {
  const u = new URL(LOGIN_PAGE_PATH, origin)
  u.searchParams.set('belepes', challenge)
  return u.href
}

/** A same-origin path to return to after signing in; anything else (and the sign-in pages) becomes /app. */
export function safeNextPath(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length > 512 || !raw.startsWith('/') || raw.startsWith('//')) return '/app'
  if (/[\\\u0000-\u001f\u007f\s]/.test(raw)) return '/app'
  // Judge the normalized path: dot segments ('/app/../api/…', '/.//x') must not get past the checks below.
  const u = URL.parse(raw, 'https://x.invalid')
  if (!u || u.origin !== 'https://x.invalid' || u.pathname.startsWith('//')) return '/app'
  if (/^\/api\//i.test(u.pathname)) return '/app'
  if (/^\/(?:(?:hu|en|sk|de|ro|es|pl|zh|cs|uk)\/)?(?:belepes|regisztracio)(?:\/|$)/i.test(u.pathname)) return '/app'
  return u.pathname + u.search + u.hash
}

/** The page the window shows, as a path for the browser to open; /app when it is not on haszno.com. */
export function currentPath(currentUrl: string, origin: string): string {
  const u = URL.parse(currentUrl)
  if (!u || u.origin !== origin) return '/app'
  return safeNextPath(u.pathname + u.search + u.hash)
}

export type PendingLogin = { verifier: string; next: string; at: number }

/**
 * One browser sign-in at a time: a new click replaces the earlier verifier. It stays pending until a sign-in succeeds or
 * it expires, so a network error or a stray link does not cancel it; the server redeems each code at most once.
 */
export function createPendingLogins(now: () => number = Date.now) {
  let pending: PendingLogin | null = null
  return {
    start(verifier: string, next: string): void {
      pending = { verifier, next: safeNextPath(next), at: now() }
    },
    current(): PendingLogin | null {
      return pending && now() - pending.at <= PENDING_TTL_MS ? pending : null
    },
    /** Forgets `p` after it signed in, unless a newer click has replaced it meanwhile. */
    finish(p: PendingLogin): void {
      if (pending === p) pending = null
    },
    get active(): boolean {
      return pending !== null && now() - pending.at <= PENDING_TTL_MS
    }
  }
}

/** Hungarian message for a failed exchange (status from POST /api/auth/session-handoff/app/exchange). */
export function exchangeErrorMessage(status: number | null): string {
  if (status === 410) return 'A belépési link lejárt vagy már felhasználták. Kattints újra a „Belépés a böngészővel” gombra.'
  if (status === 400) return 'Érvénytelen belépési link. Kattints újra a „Belépés a böngészővel” gombra.'
  if (status === 429) return 'Túl sok próbálkozás. Próbáld újra néhány perc múlva.'
  if (status === null) return 'Nem sikerült elérni a Hasznót. Ellenőrizd az internetkapcsolatot, majd próbáld újra.'
  return 'Nem sikerült belépni a böngészővel. Próbáld újra, vagy lépj be e-mail-címmel és jelszóval.'
}
