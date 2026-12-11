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

export async function exchangePairCode(
  appOrigin: string, code: string, device: string, fetchImpl: typeof fetch = fetch
): Promise<PairResult> {
  const invalid = 'A párosítási kód érvénytelen. Kérj új kódot a Haszno oldalán.'
  const failed = 'Nem sikerült párosítani a Haszno-fiókot. Próbáld újra.'
  if (code.length !== 10 || !codePattern.test(code)) throw new Error(invalid)

  let response: Response
  try {
    response = await fetchImpl(new URL('/api/auth/desktop-pair/exchange', appOrigin).href, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, device: device.trim().slice(0, 60) }),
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
