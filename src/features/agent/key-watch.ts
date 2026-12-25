// Notices when Haszno no longer takes the app's key (password change, or the owner has unlinked this computer), and files
// a new key under the name of the old one when it is of the same account and shop.
import type { createTokenStore, Who } from './token-store'
import type { PairResult } from './types'

/** 'unknown': no answer that is surely Haszno's own about this key. */
export type KeyAnswer = 'valid' | 'refused' | 'expired' | 'unknown'
/** revoked: the key is gone. again: it still works elsewhere, but Haszno wants one made by pairing anew. unsure: it was
 *  refused without a clear reason; it is looked into. unreadable: the keychain does not give it out. */
export type KeyTrouble = 'revoked' | 'again' | 'unsure' | 'unreadable'

export interface KeyWatch {
  /** fetch for calls made with the key; it looks at the answers only. */
  fetch: typeof fetch
  /** Asks Haszno about the stored key now, and forgets the key when it was withdrawn. */
  check(): Promise<KeyAnswer>
  trouble(): KeyTrouble | null
  /** Whether the app may connect without a click: never after a refusal, nor when that cannot be known. */
  mayPairAlone(): Promise<boolean>
  /** Stores a new key; still is asked right before. False when it said no. Throws words for the owner. A key that is not
   *  stored, and one that is replaced, is withdrawn at Haszno. kept: what BLUE keeps goes on with the new key. */
  save(result: PairResult, still?: () => boolean): Promise<false | { kept: boolean }>
  /** What BLUE keeps would go on with a new key of the same account and shop. */
  keeps(): boolean
  /** A new key that will not be used: withdrawn at Haszno, if it can be reached. */
  discard(token: string): void
}

/** After a refusal that was not confirmed, the next one is looked into only this much later. */
const QUIET_MS = 60_000
/** Whose key it is, is asked again only this much later. */
const MEET_MS = 5 * 60_000
/** What still runs with the old key may end. */
const LEAVE_MS = 60_000
const WHO_TRIES = 3
const WHO_WAIT_MS = 1000

const object = async (res: Response): Promise<Record<string, unknown> | null> => {
  const value: unknown = await res.json().catch(() => null)
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}
const later = (fn: () => void, ms: number): void => { setTimeout(fn, ms).unref() }

export function createKeyWatch(deps: {
  origin: string
  tokens: ReturnType<typeof createTokenStore>
  /** The trouble is another one now, or the key is gone. */
  changed(): void
  fetch?: typeof fetch
  now?: () => number
  later?: (fn: () => void, ms: number) => void
}): KeyWatch {
  const { origin, tokens, now = Date.now } = deps
  const after = deps.later ?? later
  const send: typeof fetch = (input, init) => (deps.fetch ?? fetch)(input, init)
  let again: string | null = null, unsure: string | null = null
  let asking: { token: string; answer: Promise<KeyAnswer> } | null = null
  let quiet: { token: string; until: number } | null = null
  /** The keys of which a good answer was noted since the start, and whose owner is known; when to ask for that again. */
  let good: string | null = null, met: string | null = null, meetAt = -Infinity
  const current = (token: string): boolean => tokens.get()?.token === token

  async function ask(token: string, expiresAt: string | null = null): Promise<{ said: KeyAnswer | 'doubt'; who?: Who }> {
    try {
      // The cheapest call a key of either scope may make. No cookie goes with it, so the answer is about the key alone.
      const res = await send(new URL('/api/auth/me', origin).href, {
        headers: { accept: 'application/json', authorization: `Bearer ${token}` }, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10_000)
      })
      if (res.status !== 200 && res.status !== 401) return { said: 'unknown' }
      // A proxy or a sign-in page of a network answers with a page of its own.
      if (!res.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return { said: 'unknown' }
      const body = await object(res)
      if (res.status === 200) {
        if (typeof body?.id !== 'number') return { said: 'unknown' }
        return { said: 'valid', ...(typeof body.shopId === 'number' ? { who: { user: body.id, shop: body.shopId } } : {}) }
      }
      if (body?.code === 'key_revoked') return { said: 'refused' }
      if (body?.code === 'key_expired') return { said: 'expired' }
      if (typeof body?.error !== 'string') return { said: 'unknown' }
      // The clock here may be behind: by Haszno's own the key is over its time.
      return { said: expiresAt && Date.parse(res.headers.get('date') ?? '') >= Date.parse(expiresAt) ? 'expired' : 'doubt' }
    } catch {
      return { said: 'unknown' }
    }
  }

  function mark(token: string | null): void {
    if (unsure === token) return
    unsure = token
    deps.changed()
  }

  async function look(token: string, expiresAt: string | null): Promise<KeyAnswer> {
    const { said, who } = await ask(token, expiresAt)
    if (said === 'valid') {
      tokens.sure(token, who)
      if (unsure === token) mark(null)
      return said
    }
    if (said === 'expired') {
      if (tokens.expire(token)) deps.changed()
      return said
    }
    if (said === 'doubt') {
      // Haszno names its reason when it has withdrawn a key. Without one the key stays, however often this comes.
      tokens.doubt(token)
      good = null
      if (current(token)) mark(token)
      return 'unknown'
    }
    // Not when another key has taken its place meanwhile.
    if (said !== 'unknown' && tokens.refuse(token)) deps.changed()
    return said === 'unknown' ? said : 'refused'
  }

  function check(): Promise<KeyAnswer> {
    const key = tokens.get()
    if (!key) return Promise.resolve('unknown')
    const { token, expiresAt } = key
    if (asking?.token === token) return asking.answer
    const answer = look(token, expiresAt).finally(() => { if (asking?.answer === answer) asking = null })
    asking = { token, answer }
    return answer
  }

  async function notice(url: string, init: RequestInit | undefined, res: Response): Promise<void> {
    if ((!res.ok && res.status !== 401 && res.status !== 403) || new URL(url).origin !== new URL(origin).origin) return
    const token = /^Bearer (.+)$/.exec(new Headers(init?.headers).get('authorization') ?? '')?.[1]
    if (!token || !current(token)) return
    if (res.ok) {
      if (good !== token) { good = token; tokens.sure(token) }
      if (unsure === token) mark(null)
      // Whose key it is must be known before it is refused: then nobody says it any more.
      if (met === token) return
      if (!tokens.who() && now() >= meetAt) { meetAt = now() + MEET_MS; await check() }
      if (current(token) && tokens.who()) met = token
      return
    }
    if (res.status === 403) {
      if ((await object(res.clone()))?.code !== 'pair_again' || again === token || !current(token)) return
      again = token
      return deps.changed()
    }
    if (quiet?.token === token && now() < quiet.until) return
    quiet = { token, until: now() + QUIET_MS }
    if (await check() === 'unknown' && current(token)) mark(token)
  }

  function discard(token: string): void {
    void send(new URL('/api/auth/tokens/revoke-current', origin).href, {
      method: 'POST', headers: { accept: 'application/json', authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(10_000)
    }).catch(() => undefined)
  }

  /** The new key takes the place of the old one, or nothing changes. */
  async function replace(result: PairResult, still: () => boolean): Promise<false | { kept: boolean }> {
    const live = tokens.get()?.token
    const old = live ? await check() : null
    let who: Who | undefined
    for (let i = 0; i < WHO_TRIES && !who; i++) {
      if (i) await new Promise<void>((r) => after(r, WHO_WAIT_MS))
      who = (await ask(result.token)).who
    }
    if (!still()) return false
    // Without it BLUE's notes and times of before could not be found again.
    if (!who && tokens.status() !== 'none') throw new Error('Most nem derült ki, melyik fiókhoz és bolthoz tartozik az új kulcs, ezért minden a régiben maradt. Próbáld újra.')
    const before = tokens.who()
    if (old === 'valid' && before && who && (before.user !== who.user || before.shop !== who.shop)) {
      throw new Error('Az új kulcs másik Haszno-fiókhoz vagy bolthoz tartozik, ezért a mostani maradt, és BLUE munkája nem szakadt meg. Fiókot a Fiókok menüben válthatsz.')
    }
    const kept = tokens.keeps()
    // What the phone may do here goes on only from a key that works to the next.
    tokens.set(result, { who, trusted: old === 'valid' })
    if (live && live !== result.token) after(() => discard(live), LEAVE_MS)
    return { kept }
  }

  return {
    fetch: async (input, init) => {
      const res = await send(input, init)
      void notice(input instanceof Request ? input.url : String(input), init, res).catch(() => undefined)
      return res
    },
    check,
    trouble: () => {
      const status = tokens.status()
      if (status === 'refused') return 'revoked'
      if (status === 'unreadable') return status
      if (status !== 'key') return null
      return again !== null && current(again) ? 'again' : unsure !== null && current(unsure) ? 'unsure' : null
    },
    async mayPairAlone() {
      const status = tokens.status()
      if (status !== 'expired') return status === 'none'
      // It may have been withdrawn while this computer was off. Without a clear word it is renewed, as ever.
      const token = tokens.stored()
      const { said, who } = token ? await ask(token) : { said: 'unknown' as const }
      if (token && said === 'valid') {
        tokens.sure(token, who)
        if (current(token)) deps.changed()
      }
      if (!token || said !== 'refused') return ['none', 'expired'].includes(tokens.status())
      if (tokens.refuse(token)) deps.changed()
      return false
    },
    async save(result, still = () => true) {
      let saved: false | { kept: boolean } = false
      try { return saved = await replace(result, still) } finally { if (!saved) discard(result.token) }
    },
    keeps: tokens.keeps,
    discard
  }
}
