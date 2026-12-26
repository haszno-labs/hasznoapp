// The conversations the owner looks at on the phone, sent beside the sync: what is wanted comes with the sync's answer, and
// only what differs from the last time goes up.
import type { Chat } from './chat'
import { isObject } from './logic'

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

const MARK = /^[A-Za-z0-9_-]{1,64}$/
/** The page before a mark of that agent's chat. */
export interface Before { agent: string; before: string }
/** Undefined: the server does not know marks. */
export const wantedBefore = (v: unknown): Before[] | undefined => Array.isArray(v)
  ? v.filter((x): x is Before => isObject(x) && typeof x.agent === 'string' && UUID.test(x.agent) && typeof x.before === 'string' && MARK.test(x.before)).slice(0, WANTED_MAX) : undefined
export const wantedChats = (v: unknown): string[] => Array.isArray(v) ? v.filter((id): id is string => typeof id === 'string' && UUID.test(id)).slice(0, WANTED_MAX) : []

/** One look: for one key, while `same` holds. */
export interface ChatLook {
  /** Asked again after every wait. */
  same(): boolean
  /** Null: there is no such panel, or its words stay here. before: not the chat, but the page before that mark. */
  read(id: string, before?: string): Promise<Chat | null>
  /** The answer is the server's status. */
  send(id: string, chat: Chat, signal: AbortSignal, before?: string): Promise<number>
}

export function createChatSender(deps: { now(): number; log(message: string, err?: unknown): void }) {
  let wanted: string[] = [], askedAt = -Infinity, busy = false, noneUntil = -Infinity, faults = 0, restUntil = -Infinity
  /** What the server has for certain, by panel. It deletes a chat when it likes: one it may have deleted must not stand here. */
  const sent = new Map<string, string>()
  const refused = new Map<string, { body: string; at: number }>()
  let stop = new AbortController()
  /** The one on its way. */
  let going: string | null = null
  /** The pages that were asked for with the last sync. */
  let pages: string[] = []
  /** One was opened during a round: what is wanted by now goes up right after it. */
  let next: { ids: string[]; older: Before[] | undefined; look: ChatLook } | null = null

  /** older: the pages the owner waits for, which go first; undefined for a server that would refuse the marks. */
  async function round(ids: readonly string[], older: readonly Before[] | undefined, look: ChatLook, signal: AbortSignal): Promise<void> {
    const over = (): boolean => signal.aborted || !look.same()
    const rest = (): void => { restUntil = deps.now() + Math.min(REST_MAX, REST_MS * 2 ** Math.min(faults++, 5)) }
    let fault = false
    for (const { id, before } of [...(older ?? []).map((o) => ({ id: o.agent, before: o.before })), ...ids.map((id) => ({ id, before: undefined }))]) {
      const key = id + (before ?? ''), no = refused.get(key), fresh = no && deps.now() - no.at < REFUSED_MS
      if (!wanted.includes(id) || (before && fresh)) continue
      const read = await look.read(id, before).catch((err) => { deps.log('blue: phone chat', err); return null })
      if (over()) return
      if (!read) continue
      const { before: mark, ...plain } = read, chat: Chat = older && mark ? { ...plain, before: mark } : plain
      const body = JSON.stringify(chat)
      if (sent.get(key) === body || (fresh && no.body === body)) continue
      going = id
      const status = await look.send(id, chat, signal, before).catch((err) => { if (!signal.aborted) deps.log('blue: phone chat', err); return 0 }).finally(() => { going = null })
      if (over()) return
      // A page asked for once more has to go again.
      if (status === 204) { if (!before) sent.set(id, body); faults = 0; restUntil = -Infinity; continue }
      sent.delete(key)
      if (status === 404) { noneUntil = deps.now() + NONE_MS; return } // an older server
      if (status === 400 || status === 413) refused.set(key, { body, at: deps.now() })
      // Nobody looks at this one any more (409), or a fault of the server: the next sync says whether it is still wanted.
      // Too many in this minute, or no network: that goes for the others too.
      else if (status === 429 || !status) return rest()
      else if (status !== 409) fault = true
    }
    if (fault) rest()
  }

  function start(ids: string[], older: Before[] | undefined, look: ChatLook): void {
    busy = true
    void round(ids, older, look, stop.signal).catch((err) => deps.log('blue: phone chat', err)).finally(() => {
      busy = false
      const then = next
      next = null
      if (then && deps.now() >= noneUntil && then.look.same()) start(then.ids, then.older, then.look)
    })
  }

  return {
    /** After every sync that went well, also when nothing is wanted. One round at a time, so what fails is tried again no sooner than with the next sync.
     *  True: the owner has just opened one, or asked for a page. */
    want(ids: string[], asked: Before[] | undefined, look: ChatLook): boolean {
      const at = deps.now()
      if (at - askedAt > FORGET_MS) sent.clear()
      askedAt = at
      // They look at it now.
      const older = asked?.filter((o) => ids.includes(o.agent)), keys = (older ?? []).map((o) => o.agent + o.before)
      const opened = ids.some((id) => !wanted.includes(id)) || keys.some((k) => !pages.includes(k))
      pages = keys
      if (opened) { faults = 0; restUntil = -Infinity }
      wanted = ids
      for (const kept of [sent, refused]) for (const id of kept.keys()) if (!ids.some((i) => id.startsWith(i))) kept.delete(id)
      if (going !== null && !ids.includes(going)) { stop.abort(); stop = new AbortController() }
      if (busy) { if (opened || next) next = { ids, older, look } } else if (ids.length && at >= noneUntil && at >= restUntil) start(ids, older, look)
      return opened
    },
    /** Goes up with the next look, also when it reads the same. */
    again(id: string): void { sent.delete(id) },
    /** Another key, or a switch turned off: nothing on its way may arrive. */
    forget(): void {
      stop.abort()
      stop = new AbortController()
      next = null
      wanted = []
      pages = []
      sent.clear()
      refused.clear()
      noneUntil = -Infinity
      faults = 0
      restUntil = -Infinity
    }
  }
}
