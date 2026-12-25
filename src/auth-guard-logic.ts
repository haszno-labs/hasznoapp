// The desktop app is Éles-only and needs a signed-in account (owner 2026-12-11).
// Pure rules (no electron import) so they can be unit tested under plain node.

/** haszno.com serves its pages under an optional language prefix (/hu/belepes, /en/app…). */
export function stripLang(pathname: string): string {
  const m = /^\/(hu|en|sk|de|ro|es|pl|zh|cs|uk)(?=\/|$)/.exec(pathname)
  return m ? pathname.slice(m[0].length) || '/' : pathname
}

/** Pages that require a signed-in account inside the desktop app: the whole app and the marketplace.
 *  The public home page (/, /hu, /en…) stays open: forcing sign-in there sent every visit of haszno.com/hu to /belepes. */
export function needsSignIn(pathname: string): boolean {
  const p = stripLang(pathname)
  return p === '/app' || p.startsWith('/app/') || p === '/shop' || p.startsWith('/shop/')
}

/** The sign-in / sign-up pages: leaving them means the session may just have changed. */
export function isAuthPage(pathname: string): boolean {
  const p = stripLang(pathname)
  return p === '/belepes' || p.startsWith('/belepes/') || p === '/regisztracio' || p.startsWith('/regisztracio/')
}

/** Where a signed-out visitor goes instead, keeping where they wanted to be. */
export function signInUrl(origin: string, wanted: URL | null): string {
  const u = new URL('/belepes', origin)
  if (wanted && wanted.origin === origin && stripLang(wanted.pathname) !== '/' && needsSignIn(wanted.pathname)) {
    u.searchParams.set('next', wanted.pathname + wanted.search)
  }
  return u.href
}

/**
 * The first page the window loads. Signed out → the sign-in page with the cold-start deep link (else /app) as next=.
 * Signed in or unknown (offline/slow check) → the deep link itself, else the app.
 */
export function firstPageUrl(signedIn: boolean | null, deepLink: string | null, origin: string, appUrl: string): string {
  if (signedIn === false) return signInUrl(origin, URL.parse(deepLink ?? appUrl))
  return deepLink ?? appUrl
}

/**
 * The start may open a page before the sign-in check has answered. It stays behind the splash until the answer keeps it
 * (null) or names another page, and that one has arrived.
 */
export function createFirstPage(early: string | null) {
  let instead: string | null = null
  let arrived = false
  let decided = false
  let loaded = false
  return {
    answer(url: string | null): void {
      if (url) instead = url
      else decided = true
    },
    /** A page is asked for. The early one again, after the answer: somebody opened it, and its first load will not arrive any more. */
    started(url: string): void {
      if (instead && url === early) arrived = true
    },
    navigated(url: string): void {
      loaded = false
      // The early page can still arrive after its replacement was asked for, but only once: a second time somebody opened it.
      if (instead && (url !== early || instead === early || arrived)) decided = true
      if (url === early) arrived = true
    },
    finished(): void { loaded = true },
    /** The page to show is open. */
    decided: (): boolean => decided,
    /** … and has loaded. */
    ready: (): boolean => decided && loaded
  }
}

/** Ignore fragment changes, but never redirect a newer destination using an older auth check. */
export function signInForCurrentPage(origin: string, checked: URL, currentHref: string): string | null {
  const current = currentHref ? URL.parse(currentHref) : checked
  if (!current || current.origin !== checked.origin || current.pathname !== checked.pathname ||
      current.search !== checked.search) return null
  return signInUrl(origin, current)
}

export function createPageSignInGuard(origin: string, check: (fresh: boolean) => Promise<boolean | null>, reset: () => void) {
  let previousPath = ''
  let generation = 0
  return async (href: string, currentHref: () => string): Promise<string | null> => {
    const url = URL.parse(href)
    if (!url) return null
    const currentGeneration = ++generation
    const fresh = previousPath === '' || isAuthPage(previousPath)
    previousPath = url.pathname
    if (url.origin !== origin || !needsSignIn(url.pathname)) {
      if (url.origin === origin && isAuthPage(url.pathname)) reset()
      return null
    }
    const signedIn = await check(fresh)
    return signedIn === false && currentGeneration === generation ? signInForCurrentPage(origin, url, currentHref()) : null
  }
}

/** Only explicit session answers can replace a cached result; failures leave it alone. */
export function isSignedInAnswer(status: number, body: unknown): boolean | null {
  if (status === 401) return false
  if (status !== 200) return null
  const account = typeof body === 'object' && body !== null ? body as { id?: unknown; demo?: unknown } : null
  return account?.demo !== true && typeof account?.id === 'number'
}

export async function readSignInResponse(response: Pick<Response, 'status' | 'json'>): Promise<boolean | null> {
  if (response.status !== 200) return isSignedInAnswer(response.status, null)
  try {
    return isSignedInAnswer(response.status, await response.json())
  } catch (error) {
    return error instanceof SyntaxError ? false : null
  }
}

export function createSignInCache(request: () => Promise<boolean | null>) {
  let cached: { value: boolean; at: number } | null = null
  let generation = 0
  let pending: Promise<boolean | null> | null = null
  return {
    async check(maxAgeMs: number): Promise<boolean | null> {
      if (maxAgeMs > 0 && pending) return pending
      if (cached && Date.now() - cached.at < maxAgeMs) return cached.value
      const current = ++generation
      pending = request().then((value) => {
        if (value !== null && current === generation) cached = { value, at: Date.now() }
        return value
      }).finally(() => { if (current === generation) pending = null })
      return pending
    },
    reset() { cached = null; pending = null; generation++ }
  }
}

/** User-agent marker the web app reads (web/src/lib/desktop-app.ts) to hide the demo and the Demó ↔ Éles switch. */
export function desktopUserAgent(base: string, version: string): string {
  const clean = base.replace(/\s*HasznoDesktop\/\S+/g, '').replace(/\s*Electron\/\S+/g, '').replace(/\s*hasznoapp\/\S+/gi, '')
  return `${clean} HasznoDesktop/${version}`
}
