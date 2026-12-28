// The key with which Claude Code works on the shop's Haszno credits instead of the owner's own Claude account. Haszno gives it to
// whoever is signed in in the main window. It stays in this process's memory: never saved, logged or shown.
import { UserError } from '../repos'
import { hideSecrets } from './hide'
import { cleanText, isObject, oneLine, visible } from './logic'

export const KEY_PATH = '/api/blue/code/key'
/** With less left a new one is asked for: a conversation may go on for hours with the one it began with. */
const RENEW_MS = 24 * 3_600_000
/** After no answer, unless the owner asks again: BLUE's thinkers would knock every few seconds. */
const SILENT_MS = 30_000
/** After a no of Haszno's. It gives a person 60 keys an hour, and a refusal counts too. */
const REFUSED_MS = 5 * 60_000

export interface CreditKey { token: string; baseUrl: string; maxOutputTokens: number; expiresAt: number }
/** empty: the credits ran out. limit: the shop's owner has set how much may be spent, so more credits do not help. offline: Haszno did not answer, which says nothing of the key there is. */
export type CreditFault = 'empty' | 'limit' | 'signin' | 'refused' | 'off' | 'offline'
export class NoCreditKey extends UserError { constructor(message: string, readonly kind: CreditFault, /** Haszno itself said it. */ readonly answered = false) { super(message) } }

export interface CreditKeyDeps {
  /** A POST with `{}` on haszno.com, with the main window's session. */
  post(path: string): Promise<Response>
  origin: string
  onAccountChange(listener: () => void): () => void
  /** Another shop of the same account begins with a new page, and credits belong to the shop. */
  onPageLoad(listener: () => void): () => void
  now?(): number
}
export interface CreditKeys { /** fresh: asks Haszno even if there is a key. */ get(fresh?: boolean): Promise<CreditKey>; forget(): void; dispose(): void }

export const LIMIT_REACHED = 'Betelt a bolt tulajdonosa által beállított kreditkorlát.'
/** Both are a 402; the older server has no code for it. */
export const isLimit = (words: string): boolean => /kreditkorlát|credit_rule_limit/i.test(words)
const WORDS: Record<CreditFault, string> = {
  empty: 'Elfogyott a Haszno-kredited.', limit: LIMIT_REACHED, signin: 'A Haszno-kredithez előbb lépj be a Hasznóba a főablakban.', refused: 'Ezzel a fiókkal nem költheted a bolt kreditjét.',
  off: 'BLUE Haszno-kredittel most nem érhető el.', offline: 'A Haszno most nem válaszolt, ezért BLUE nem tudott Haszno-kredittel elindulni. Próbáld újra egy perc múlva.'
}
const KINDS: Record<number, CreditFault> = { 401: 'signin', 402: 'empty', 403: 'refused', 404: 'off', 503: 'off' }
/** Haszno's own sentence for the person, in one clean line; '' when there is none. */
export const sentence = (v: unknown): string => hideSecrets(oneLine(visible(cleanText(v, 400)))).trim()

/** As Haszno makes it: a note, and its signature behind the dot. */
const TOKEN = /^hbc_[\w-]{20,600}\.[0-9a-f]{64}$/
/** null: not what was agreed. The address must be Haszno's own: the key goes there with everything BLUE reads. */
export function parseKey(v: unknown, origin: string, now: number): CreditKey | null {
  if (!isObject(v) || typeof v.token !== 'string' || !TOKEN.test(v.token) || typeof v.baseUrl !== 'string' || typeof v.expiresAt !== 'string') return null
  const url = URL.parse(v.baseUrl), expiresAt = Date.parse(v.expiresAt), max = v.maxOutputTokens
  if (url?.origin !== origin || url.username || url.password || url.search || url.hash || !(expiresAt > now) || typeof max !== 'number' || !Number.isSafeInteger(max) || max < 1) return null
  return { token: v.token, baseUrl: v.baseUrl, maxOutputTokens: max, expiresAt }
}

export function createCreditKeys(deps: CreditKeyDeps): CreditKeys {
  const now = deps.now ?? Date.now
  let key: CreditKey | null = null, asking: Promise<CreditKey> | null = null, refused: { until: number; err: NoCreditKey } | null = null
  /** Goes up when what is asked for may be another shop's. */
  let owner = 0
  async function load(): Promise<CreditKey> {
    let res: Response, body: unknown
    try {
      res = await deps.post(KEY_PATH)
      body = await res.json().catch(() => null)
    } catch { throw new NoCreditKey(WORDS.offline, 'offline') } // not the error itself: it may name the request
    const made = res.status === 201 ? parseKey(body, deps.origin, now()) : null
    if (made) return made
    const kind = res.ok ? 'off' : res.status === 402 && isObject(body) && isLimit(`${String(body.code)} ${String(body.error)}`) ? 'limit' : KINDS[res.status] ?? 'offline'
    // An older server's 404 speaks of a missing address, not to the person.
    throw new NoCreditKey((!res.ok && res.status !== 404 && isObject(body) && sentence(body.error)) || WORDS[kind], kind, res.status < 500 || res.status === 503)
  }
  function ask(): Promise<CreditKey> {
    const mine = owner
    const job: Promise<CreditKey> = load().then((made) => { if (mine === owner) { key = made; refused = null } return made }, (err: NoCreditKey) => {
      if (mine === owner) {
        refused = { until: now() + (err.answered && err.kind !== 'signin' ? REFUSED_MS : SILENT_MS), err }
        // Haszno said no: the key from before is not to be used either.
        if (err.kind !== 'offline') key = null
      }
      throw err
    }).finally(() => { if (asking === job) asking = null })
    return asking = job
  }
  function forget(): void { owner++; key = null; asking = null; refused = null }
  const off = [deps.onAccountChange(forget), deps.onPageLoad(forget)]
  return {
    forget,
    async get(fresh = false) {
      for (;;) {
        const mine = owner
        try {
          if (!fresh && key && key.expiresAt - now() > RENEW_MS) return key
          if (!fresh && refused && now() < refused.until) throw refused.err
          const made = await (asking ?? ask())
          if (mine === owner) return made
        } catch (err) {
          if (mine !== owner) continue
          const old = key as CreditKey | null
          if (old && old.expiresAt > now() && err instanceof NoCreditKey && err.kind === 'offline') return old
          throw err
        }
      }
    },
    dispose() { forget(); for (const f of off) f() }
  }
}
