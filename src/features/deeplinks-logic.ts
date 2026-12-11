// Pure haszno:// deep-link mapping (no electron import) so it can be unit tested under plain node.

/** Path prefixes of haszno.com that a haszno:// link may open (verified in arfutar/web/src/boot.tsx routes). */
export const ALLOWED_PREFIXES = ['/app', '/shop'] as const

export const PROTOCOL = 'haszno'

/** Pick the first haszno:// URL out of an argv list (Linux passes the link as a plain argument). */
export function findDeepLink(argv: readonly string[]): string | null {
  for (const a of argv) if (typeof a === 'string' && /^haszno:/i.test(a)) return a
  return null
}

/**
 * haszno://app/rendelesek?status=uj  ->  https://haszno.com/app/rendelesek?status=uj
 * The first segment after haszno:// is the first path segment on the site. Returns null for anything that is not
 * an allow-listed path (other hosts/schemes, '..', '//', backslashes, control chars, encoded separators).
 */
export function toHttpsUrl(deepLink: string, appOrigin: string): string | null {
  if (typeof deepLink !== 'string' || deepLink.length > 2048) return null
  const m = /^haszno:\/\/([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(deepLink.trim())
  if (!m) return null
  const rawPath = '/' + m[1]
  const query = m[2] ?? ''
  if (/[\u0000-\u001f\u007f\\@\s]/.test(rawPath) || /[\u0000-\u001f\u007f\s]/.test(query)) return null
  let decoded: string
  try {
    decoded = decodeURIComponent(rawPath)
  } catch {
    return null
  }
  if (/[\u0000-\u001f\u007f\\]/.test(decoded) || decoded.includes('//') || rawPath.includes('//')) return null
  const segments = decoded.split('/').slice(1)
  if (segments.some((s) => s === '..' || s === '.' || s.includes('/'))) return null
  if (/%2e|%2f|%5c/i.test(rawPath)) return null
  const path = rawPath.replace(/\/+$/, '') || '/'
  if (!ALLOWED_PREFIXES.some((p) => path === p || path.startsWith(p + '/'))) return null
  let base: URL
  try {
    base = new URL(appOrigin)
  } catch {
    return null
  }
  let out: URL
  try {
    out = new URL(path + query, base.origin)
  } catch {
    return null
  }
  if (out.origin !== base.origin) return null
  return out.toString()
}

/** Fixed snippet run in the page: focus + select the header search input. Returns true when one was found. */
export const FOCUS_SEARCH_SNIPPET = `(() => {
  const inputs = document.querySelectorAll('input[name="haszno-kereses"], input[name="haszno-oldalkereses"]');
  for (const el of inputs) {
    if (el.closest('[inert]') || el.getClientRects().length === 0) continue;
    el.focus(); el.select(); return true;
  }
  return false;
})()`

/** Where to go when no visible search input exists (e.g. narrow window, search row collapsed). */
export const SEARCH_FALLBACK_PATH = '/app/katalogus'
