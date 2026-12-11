// Pure URL/permission policy (no electron import) so it can be unit tested.

export const DEFAULT_APP_URL = 'https://haszno.com/app'

const EXTERNAL_SCHEMES = new Set(['http:', 'https:', 'mailto:'])
const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write', 'notifications'])

function parse(url: string): URL | null {
  try {
    return new URL(url)
  } catch {
    return null
  }
}

function isLocalDev(u: URL): boolean {
  return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')
}

/** Same origin as baseUrl; https only, plus http://localhost for development. */
export function isInternalUrl(url: string, baseUrl: string): boolean {
  const u = parse(url)
  const b = parse(baseUrl)
  if (!u || !b) return false
  if (u.protocol !== 'https:' && !isLocalDev(u)) return false
  return u.origin === b.origin
}

/** Only http/https/mailto may be handed to the system browser / mail client. */
export function isSafeExternalUrl(url: string): boolean {
  const u = parse(url)
  return u !== null && EXTERNAL_SCHEMES.has(u.protocol)
}

export function isPermissionAllowed(permission: string): boolean {
  return ALLOWED_PERMISSIONS.has(permission)
}
