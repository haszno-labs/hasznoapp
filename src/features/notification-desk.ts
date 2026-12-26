// Decides what is told and when: asks the server, compares with the last time, keeps silent in the quiet hours.
// No electron import: the requests, the clock and the showing come from notifications.ts.
import { addCount, diffItems, isOn, KIND_NAMES, parseCounts, slowNotes, SLOW_KINDS, summaryNote, type Counts, type KindName } from './notification-kinds'
import {
  diffConversations, diffOrders, failedOrderNotes, messageNotes, orderNotes, parseConversations, parseOrders, totalUnread,
  type Note, type SeenConversation,
} from './notifications-core'
import { isQuiet, quietEnded } from './quiet-hours'
import type { Settings } from './settings'

export interface Answer { status: number; json: unknown }
export interface DeskDeps {
  settings(): Settings
  get(path: string): Promise<Answer>
  /** The app is in front of the user: what is new can be seen there. */
  watching(): boolean
  show(notes: Note[]): void
  setBadge(unread: number): void
  now(): Date
  /** The counts of the quiet hours, over a restart (a new version installs itself at night). Nothing but numbers. */
  keep: { read(): unknown; write(kept: Kept | null): void }
}
interface Kept { at: number; account: number | null; counts: Counts }

/** The rarer kinds wait for the page to load first. */
const SLOW_AFTER_MS = 45_000
const KEEP_MS = 24 * 3600_000
const signedOut = (status: number): boolean => status === 401 || status === 403
/** Not for this caller, or this server does not have it. */
const refusal = (status: number): boolean => signedOut(status) || status === 404

export function createDesk(d: DeskDeps) {
  let generation = 0
  let seenOrders: Map<number, string | undefined> | null = null
  let seenConvs: Map<number, SeenConversation> | null = null
  let slowSeen = new Map<KindName, Map<string, number>>()
  let slowDue = new Map<KindName, number>()
  let refused = new Set<KindName>()
  let slowFrom = d.now().getTime() + SLOW_AFTER_MS
  /** The last poll that got an answer. */
  let last: Date | null = null
  let counts: Counts = {}
  /** Whose counts they are. */
  let account: number | null = null
  const kept = d.keep.read() as Partial<Record<keyof Kept, unknown>> | null
  if (typeof kept?.at === 'number' && Math.abs(d.now().getTime() - kept.at) < KEEP_MS && typeof kept.account === 'number') {
    counts = parseCounts(kept.counts)
    account = kept.account
  }

  const counted = (): boolean => Object.keys(counts).length > 0
  function setCounts(next: Counts): void {
    counts = next
    d.keep.write(counted() ? { at: d.now().getTime(), account, counts } : null)
  }
  /** What is there now is not news: after a sign-in, in another shop, or after a time switched off. */
  function forget(): void {
    seenOrders = null
    seenConvs = null
    slowSeen = new Map()
    slowDue = new Map()
    refused = new Set()
    slowFrom = d.now().getTime() + SLOW_AFTER_MS
    last = null
  }
  const dropCounts = (): void => { if (counted()) setCounts({}) }

  type News = { kind: KindName; n: number; notes: Note[] }

  async function slowNews(quiet: boolean, ended: boolean, current: () => boolean): Promise<News[]> {
    const news: News[] = []
    for (const kind of KIND_NAMES) {
      const slow = SLOW_KINDS[kind], now = d.now().getTime()
      if (!slow) continue
      if (!isOn(d.settings(), kind)) {
        slowSeen.delete(kind)
        slowDue.delete(kind)
        continue
      }
      const seen = slowSeen.get(kind) ?? null
      // In the quiet hours they rest, and are asked once at the end, for the summary.
      if (refused.has(kind) || (quiet && seen) || (now < (slowDue.get(kind) ?? slowFrom) && !(ended && seen))) continue
      slowDue.set(kind, now + slow.everyMs)
      const answer = await d.get(slow.path).catch((): Answer => ({ status: 0, json: null }))
      if (!current()) return []
      if (refusal(answer.status)) {
        refused.add(kind)
        continue
      }
      const items = answer.status === 200 ? slow.read(answer.json, now) : null
      if (!items) continue
      const diff = diffItems(seen, items, now)
      slowSeen.set(kind, diff.seen)
      news.push({ kind, n: diff.fresh.length, notes: slowNotes(kind, diff.fresh) })
    }
    return news
  }

  return {
    /** Switched off. The answers that are still on their way are dropped, here and below. */
    stop(): void {
      generation++
      forget()
      dropCounts()
      d.setBadge(0)
    },
    /** Another account is signed in (null: none). The counts wait for their own to come back. */
    accountChanged(id: number | null): void {
      generation++
      forget()
      if (id !== null && id !== account) {
        dropCounts()
        account = id
      }
      d.setBadge(0)
    },
    /** False: the server gave no answer (offline, signed out), ask it more rarely. */
    async poll(): Promise<boolean> {
      const mine = generation, current = (): boolean => mine === generation
      const s = d.settings()
      const skipped: Answer = { status: 0, json: null }
      const askOrders = isOn(s, 'orders') || isOn(s, 'failedOrders')
      // The messages are asked for in any case: the badge counts them.
      const [o, c] = await Promise.all([askOrders ? d.get('/api/orders') : skipped, d.get('/api/chat/conversations')])
      if (!current()) return true
      const orders = o.status === 200 ? parseOrders(o.json) : null
      const convs = c.status === 200 ? parseConversations(c.json) : null
      if (!orders && !convs) {
        // Signed out: a different sign-in starts fresh.
        if (signedOut(c.status) && (!askOrders || signedOut(o.status))) {
          forget()
          d.setBadge(0)
        }
        return false
      }
      const news: News[] = []
      if (!askOrders) seenOrders = null
      if (orders) {
        const diff = diffOrders(seenOrders, orders, last ? d.now().getTime() - last.getTime() : 0)
        if (diff.otherShop) {
          forget()
          dropCounts()
        }
        seenOrders = diff.seen
        const failed = isOn(s, 'failedOrders') ? diff.failed : []
        // One that came and failed at once is told once.
        const fresh = diff.fresh.filter((order) => !failed.includes(order))
        news.push({ kind: 'orders', n: fresh.length, notes: orderNotes(fresh) }, { kind: 'failedOrders', n: failed.length, notes: failedOrderNotes(failed) })
      }
      if (convs) {
        const { fresh, seen } = diffConversations(seenConvs, convs)
        seenConvs = seen
        news.push({ kind: 'messages', n: fresh.reduce((n, conv) => n + conv.added, 0), notes: messageNotes(fresh) })
        d.setBadge(totalUnread(convs))
      }
      const now = d.now()
      const quiet = isQuiet(s.quietHours, now), ended = last !== null && quietEnded(s.quietHours, last, now)
      last = now
      news.push(...await slowNews(quiet, ended, current))
      if (!current()) return true
      const settings = d.settings()
      for (const { kind, n, notes } of news) {
        if (!n || !isOn(settings, kind)) continue
        if (quiet || ended) setCounts(addCount(counts, kind, n))
        else if (!d.watching()) d.show(notes)
      }
      if (!quiet && counted()) {
        const note = summaryNote(Object.fromEntries(Object.entries(counts).filter(([kind]) => isOn(settings, kind as KindName))))
        setCounts({})
        // Also with the app in front: it may have stood there, open, all night.
        if (note) d.show([note])
      }
      return true
    },
  }
}
