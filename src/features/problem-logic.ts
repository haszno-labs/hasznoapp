// „Hiba jelentése”: what goes with the owner's words, and how it gets into their own conversation with the Haszno team.
// Pure; the requests are the caller's. The conversation is the one of haszno.com's „Üzenetek” page, used as that page does.
import { isIPv6 } from 'node:net'
import { hideSecrets } from '../workspace/main/blue/hide'
import { E_MAIL, HOME_USER } from './personal'
import { within } from './within'

/** The most the server takes in one message. */
export const BODY_MAX = 4000
const DIAG_MAX = 1800
const BETWEEN = '\n\n--- Az app adatai ---\n'
export const SUPPORT_PATH = '/app/uzenetek?beszelgetes=ugyfelszolgalat'

/** Whose computer it is; none of it leaves. */
export interface Who { home: string; user: string; host: string }

/** The app's own data as they may be told: without keys, e-mail and network addresses, and the names of the computer and its user. */
export function tellable(text: string, who: Who): string {
  const plain = (name: string): string => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  let out = hideSecrets(text)
  // Longest first: the home folder holds the name. Windows and macOS write names in any case.
  if (who.home.length > 3) out = out.replace(new RegExp(plain(who.home), 'giu'), '~')
  out = out.replace(HOME_USER, '$1[név]').replace(E_MAIL, '[e-mail]')
    // As its owner writes it: also inside [ ] and with a network card's name. A time of day has colons too, but is no address.
    .replace(/(?<![\p{L}\p{N}:.])[\da-f:]*:[\da-f]*:[\da-f:.]*(?:%[\w-]+)?/giu, (all) => {
      const address = all.replace(/[.:]$/, '')
      return isIPv6(all) ? '[cím]' : isIPv6(address) ? `[cím]${all.slice(address.length)}` : all
    })
    .replace(/(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g, '[cím]')
  for (const [name, instead] of [[who.host, '[gép]'], [who.user, '[név]']] as const) {
    if (name.length < 3) continue
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${plain(name)}(?![\\p{L}\\p{N}])`, 'giu'), instead)
  }
  return out
}

/** Which page was open. Its name is the first part of the path, behind the language and /app; what comes further back may be a
 *  token (/futar/<token>) or a number, and a token can look like a word. */
export function openPage(url: string): string {
  const parts = (URL.parse(url)?.pathname ?? '/').split('/').filter(Boolean)
  const before = parts.slice(0, /^[a-z]{2}$/.test(parts[0] ?? '') ? 1 : 0)
  if (parts[before.length] === 'app') before.push('app')
  const [name, ...rest] = parts.slice(before.length)
  return `/${[...before, ...(name === undefined ? [] : [/^[a-z-]{1,30}$/.test(name) ? name : '…']), ...(rest.length ? ['…'] : [])].join('/')}`
}

/** Whole lines, as many as fit beside the owner's words. */
export function shorten(diag: string, max = DIAG_MAX): string {
  const text = diag.trim()
  if (text.length <= max) return text
  const cut = text.slice(0, max - 2)
  return `${cut.slice(0, Math.max(cut.lastIndexOf('\n'), 0) || cut.length)}\n…`
}

/** How long the owner's words may be beside this. */
export const roomFor = (diag: string): number => BODY_MAX - BETWEEN.length - diag.length

/** The owner's words as they may go. Not the same as what was written: something in them looked like a key or a password. */
export const ownWords = (text: string): string => hideSecrets(text.replace(/\r\n?/g, '\n').trim())

/** Exactly what is sent, and what „Másolás” copies. */
export const wholeReport = (words: string, diag: string): string => `${words}${BETWEEN}${diag}`.slice(0, BODY_MAX)

export interface Thread { id: string; token: string }
export function readThread(v: unknown): Thread | null {
  const t = v as Partial<Record<keyof Thread, unknown>> | null
  return typeof t === 'object' && t !== null && typeof t.id === 'string' && /^[\w-]{1,100}$/.test(t.id) && typeof t.token === 'string' && /^[\w-]{1,200}$/.test(t.token)
    ? { id: t.id, token: t.token } : null
}
/** The last message of the conversation, as the page of haszno.com notes it for its unread dot. */
export interface Last { id: number; author: string }
function readLast(v: unknown): Last | null {
  const messages = (v as { messages?: unknown } | null)?.messages
  const last = Array.isArray(messages) ? messages.at(-1) as Partial<Last> | undefined : undefined
  return typeof last?.id === 'number' && typeof last.author === 'string' ? { id: last.id, author: last.author.slice(0, 20) } : null
}

/** What the page of haszno.com keeps of the conversation, in its own storage: the answer shows there only if it is noted there.
 *  run: in that page. It may hang; the report goes without it then. */
export function pageNotes(run: (code: string) => Promise<unknown>, ms = 4000) {
  const key = (what: 'thread' | 'last', id: number): string => JSON.stringify(`haszno.support.${what}.${id}`)
  const ask = (code: string): Promise<unknown> => within(run(code).catch(() => null), ms, null)
  return {
    async thread(id: number): Promise<Thread | null> {
      const raw = await ask(`localStorage.getItem(${key('thread', id)})`)
      try { return typeof raw === 'string' ? readThread(JSON.parse(raw)) : null } catch { return null }
    },
    async keep(id: number, thread: Thread, last: Last | null): Promise<boolean> {
      const put = (what: 'thread' | 'last', v: unknown): string => `localStorage.setItem(${key(what, id)},${JSON.stringify(JSON.stringify(v))})`
      return await ask(`${put('thread', thread)};${last ? put('last', last) : ''};true`) === true
    }
  }
}

/** status 0: no answer. */
export type Post = (path: string, body: Record<string, string>, headers: Record<string, string>) => Promise<{ status: number; json: unknown }>
export type Sent = { ok: true; thread: Thread; last: Last | null } | { ok: false; why: 'unsure' | 'limit' | 'refused' }

const START = '/api/support/conversations'

/** Into the conversation there is, else (it is gone or full) into a new one. Never twice: when the answer is lost, the report may be there. */
export async function sendReport(post: Post, o: { thread: Thread | null; body: string; email: string | null }): Promise<Sent> {
  const failed = (status: number): Sent => ({ ok: false, why: status === 429 ? 'limit' : status >= 400 && status < 500 ? 'refused' : 'unsure' })
  if (o.thread) {
    const { status, json } = await post(`${START}/${o.thread.id}/messages`, { body: o.body }, { 'x-support-token': o.thread.token })
    if (status === 200 || status === 201) return { ok: true, thread: o.thread, last: readLast(json) }
    if (status !== 404 && status !== 429) return failed(status)
  }
  // The field „website” is a trap for robots there: it must never be sent.
  const { status, json } = await post(START, { body: o.body, topic: 'egyeb', locale: 'hu', ...(o.email ? { email: o.email } : {}) }, {})
  const thread = status === 200 || status === 201 ? readThread(json) : null
  return thread ? { ok: true, thread, last: readLast(json) } : failed(status)
}

export const FAILED: Record<Extract<Sent, { ok: false }>['why'] | 'signedOut', string> = {
  unsure: 'A haszno.com nem válaszolt, de lehet, hogy a bejelentésed megérkezett. Nézd meg az Üzenetekben, mielőtt újra elküldöd.',
  limit: 'Most túl sok új beszélgetés indult erről a hálózatról. Próbáld újra egy óra múlva, vagy másold ki a szöveget.',
  refused: 'A haszno.com nem fogadta el a bejelentést. Másold ki a szöveget, és írd meg az Üzenetekben.',
  signedOut: 'A küldéshez be kell lépned a Hasznóba. Addig is kimásolhatod a szöveget.'
}
