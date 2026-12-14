import { createHash, randomBytes } from 'node:crypto'
import { PAIR_DEEPLINK_HOST, type PairResult } from './types'

const codePattern = /^[A-HJ-KM-NP-Z2-9]{10}$/
const pairPrefix = `haszno://${PAIR_DEEPLINK_HOST}?code=`

export function parsePairLink(url: string): string | null {
  if (!url.startsWith(pairPrefix) || url.length !== pairPrefix.length + 10) return null
  const code = url.slice(pairPrefix.length)
  return codePattern.test(code) ? code : null
}

export function isPairResult(value: unknown): value is PairResult {
  if (!value || typeof value !== 'object') return false
  const { token, scope, expiresAt, shopName } = value as Partial<PairResult>
  return typeof token === 'string' && token.trim().length > 0 && (scope === 'read' || scope === 'write') &&
    (expiresAt === null || (typeof expiresAt === 'string' && Number.isFinite(Date.parse(expiresAt)))) &&
    (shopName === null || typeof shopName === 'string')
}

/**
 * PKCE-style binding (RFC 7636 S256). The app keeps the verifier; haszno.com only ever sees the challenge.
 * Another local app that grabs the haszno://pair link cannot redeem the code without the verifier.
 */
export function createPkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url') // 43 chars
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }
}

/** The haszno.com pairing page, opened with this app's challenge. */
export function pairingPageUrl(pairUrl: string, challenge: string): string {
  const u = new URL(pairUrl)
  u.searchParams.set('challenge', challenge)
  return u.href
}

/** Only the configured setup route may start or complete pairing. */
export function isPairingPage(url: string, pairUrl: string, challenge?: string | null): boolean {
  const page = URL.parse(url)
  const expected = URL.parse(pairUrl)
  if (!page || !expected || page.username || page.password || page.origin !== expected.origin ||
      page.pathname !== expected.pathname) return false
  if (challenge === undefined) return true
  const values = page.searchParams.getAll('challenge')
  return challenge === null ? values.length === 0 : values.length === 1 && values[0] === challenge
}

export async function exchangePairCode(
  appOrigin: string, code: string, verifier: string, device: string, fetchImpl: typeof fetch = fetch
): Promise<PairResult> {
  const invalid = 'A párosítási kód érvénytelen. Kérj új kódot a Haszno oldalán.'
  const failed = 'Nem sikerült párosítani a Haszno-fiókot. Próbáld újra.'
  if (code.length !== 10 || !codePattern.test(code)) throw new Error(invalid)

  let response: Response
  try {
    response = await fetchImpl(new URL('/api/auth/desktop-pair/exchange', appOrigin).href, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, verifier, device: device.trim().slice(0, 60) }),
      redirect: 'error',
      signal: AbortSignal.timeout(15_000)
    })
  } catch {
    throw new Error('Nem sikerült elérni a Hasznót. Ellenőrizd az internetkapcsolatot, majd próbáld újra.')
  }
  if (response.status === 400) throw new Error(invalid)
  if (response.status === 410) throw new Error('A párosítási kód lejárt. Kérj új kódot a Haszno oldalán.')
  if (!response.ok) throw new Error(failed)

  const value: unknown = await response.json().catch(() => null)
  if (!isPairResult(value)) throw new Error(failed)
  return value
}
