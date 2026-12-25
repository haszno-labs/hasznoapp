// The conversations the owner looks at on the phone, sent beside the sync: what is wanted comes with the sync's answer, and
// only what differs from the last time goes up.
import type { Chat } from './chat'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** The server names no more at a time. */
const WANTED_MAX = 3
/** No sync for this long (a computer that slept), and what the server still has is not known. */
const FORGET_MS = 60_000
/** What the server refuses for what it is goes up again after this, unless it has changed. */
const REFUSED_MS = 60_000
/** Too many in this minute, a fault of the server or no network: nothing goes up for so long, twice as long each time, up to the second. */
const REST_MS = 5000, REST_MAX = 30_000
/** A server that knew no chats is asked again after this. */
const NONE_MS = 60 * 60_000

export const wantedChats = (v: unknown): string[] => Array.isArray(v) ? v.filter((id): id is string => typeof id === 'string' && UUID.test(id)).slice(0, WANTED_MAX) : []

/** One look: for one key, while `same` holds. */
export interface ChatLook {
  /** Asked again after every wait. */
  same(): boolean
  /** Null: there is no such panel, or its words stay here. */
  read(id: string): Promise<Chat | null>
  /** The answer is the server's status. */
  send(id: string, chat: Chat, signal: AbortSignal): Promise<number>
}

export function createChatSender(deps: { now(): number; log(message: string, err?: unknown): void }) {
  let wanted: string[] = [], askedAt = -Infinity, busy = false, noneUntil = -Infinity, faults = 0, restUntil = -Infinity
  /** What the server has for certain, by panel. It deletes a chat when it likes: one it may have deleted must not stand here. */
  const sent = new Map<string, string>()
  const refused = new Map<string, { body: string; at: number }>()
  let stop = new AbortController()
  /** The one on its way. */
  let going: string | null = null
  /** One was opened during a round: what is wanted by now goes up right after it. */
  let next: { ids: string[]; look: ChatLook } | null = null

  async function round(ids: readonly string[], look: ChatLook, signal: AbortSignal): Promise<void> {
    const over = (): boolean => signal.aborted || !look.same()
    const rest = (): void => { restUntil = deps.now() + Math.min(REST_MAX, REST_MS * 2 ** Math.min(faults++, 5)) }
    let fault = false
    for (const id of ids) {
      if (!wanted.includes(id)) continue
      const chat = await look.read(id).catch((err) => { deps.log('blue: phone chat', err); return null })
      if (over()) return
      if (!chat) continue
      const body = JSON.stringify(chat), no = refused.get(id)
      if (sent.get(id) === body || (no?.body === body && deps.now() - no.at < REFUSED_MS)) continue
      going = id
      const status = await look.send(id, chat, signal).catch((err) => { if (!signal.aborted) deps.log('blue: phone chat', err); return 0 }).finally(() => { going = null })
      if (over()) return
      if (status === 204) { sent.set(id, body); faults = 0; continue }
      sent.delete(id)
      if (status === 404) { noneUntil = deps.now() + NONE_MS; return } // an older server
      if (status === 400 || status === 413) refused.set(id, { body, at: deps.now() })
      // Nobody looks at this one any more (409), or a fault of the server: the next sync says whether it is still wanted.
      // Too many in this minute, or no network: that goes for the others too.
      else if (status === 429 || !status) return rest()
      else if (status !== 409) fault = true
    }
    if (fault) rest()
  }

  function start(ids: string[], look: ChatLook): void {
    busy = true
    void round(ids, look, stop.signal).catch((err) => deps.log('blue: phone chat', err)).finally(() => {
      busy = false
      const then = next
      next = null
      if (then && deps.now() >= noneUntil && then.look.same()) start(then.ids, then.look)
    })
  }

  return {
    /** After every sync that went well, also when nothing is wanted. One round at a time, so what fails is tried again no sooner than with the next sync.
     *  True: the owner has just opened one. */
    want(ids: string[], look: ChatLook): boolean {
      const at = deps.now()
      if (at - askedAt > FORGET_MS) sent.clear()
      askedAt = at
      // They look at it now.
      const opened = ids.some((id) => !wanted.includes(id))
      if (opened) { faults = 0; restUntil = -Infinity }
      wanted = ids
      for (const kept of [sent, refused]) for (const id of kept.keys()) if (!ids.includes(id)) kept.delete(id)
      if (going !== null && !ids.includes(going)) { stop.abort(); stop = new AbortController() }
      if (busy) { if (opened || next) next = { ids, look } } else if (ids.length && at >= noneUntil && at >= restUntil) start(ids, look)
      return opened
    },
    /** Another key, or a switch turned off: nothing on its way may arrive. */
    forget(): void {
      stop.abort()
      stop = new AbortController()
      next = null
      wanted = []
      sent.clear()
      refused.clear()
      noneUntil = -Infinity
      faults = 0
      restUntil = -Infinity
    }
  }
}
