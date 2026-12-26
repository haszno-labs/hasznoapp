// Decides what is told and when: asks the server, compares with the last time, keeps silent in the quiet hours.
// No electron import: the requests, the clock and the showing come from notifications.ts.
import { addCount, diffItems, isOn, KIND_NAMES, numberOf, slowNotes, SLOW_KINDS, summaryNote, type Counts, type KindName } from './notification-kinds'
import { readMemory, writeMemory, type Owner } from './notification-memory'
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
  /** Over a restart (notification-memory.ts). */
  keep: { read(): unknown; write(kept: object | null): void }
}

/** The rarer kinds wait for the page to load first. */
const SLOW_AFTER_MS = 45_000
const signedOut = (status: number): boolean => status === 401 || status === 403
/** Not for this caller, or this server does not have it. */
const refusal = (status: number): boolean => signedOut(status) || status === 404

export function createDesk(d: DeskDeps) {
  const time = (): number => d.now().getTime()
  let generation = 0
  let seenOrders: Map<number, string | undefined> | null = null
  let seenConvs: Map<number, SeenConversation> | null = null
  let refused = new Set<KindName>()
  let slowFrom = time() + SLOW_AFTER_MS
  /** The last poll that got an answer. */
  let last: Date | null = null
  /** `owner`: whose counts and lists these are. The slow kinds without a list yet are only in `slowDue`. */
  let { owner, counts, slow, told } = readMemory(d.keep.read(), time())
  let slowDue = new Map([...slow].map(([kind, { due }]) => [kind, Math.max(due, slowFrom)]))
  /** The server said that `owner` is signed in now. */
  let sure = false
  let written = ''

  const counted = (): boolean => Object.keys(counts).length > 0
  function save(): void {
    const memory = writeMemory({ owner, counts, slow, told }), now = JSON.stringify(memory)
    if (now === written) return
    written = now
    d.keep.write(memory && { at: time(), ...memory })
  }
  /** What is there now is not news: after a sign-in, in another shop, or after a time switched off. */
  function forget(): void {
    seenOrders = null
    seenConvs = null
    slow = new Map()
    slowDue = new Map()
    refused = new Set()
    slowFrom = time() + SLOW_AFTER_MS
    last = null
    sure = false
  }
  function dropCounts(): void {
    // Counted, but never read by anybody.
    if (counts.payment && owner) told.delete(owner.shop)
    counts = {}
  }

  /** Asks who is signed in and which shop they chose. True: somebody else than before, all is forgotten; null: no answer. */
  async function identify(current: () => boolean): Promise<boolean | null> {
    const { status, json } = await d.get('/api/auth/me').catch((): Answer => ({ status: 0, json: null }))
    const { id, shopId } = (status === 200 && json ? json : {}) as { id?: unknown; shopId?: unknown }
    if (!current() || typeof id !== 'number') return null
    const next: Owner = { account: id, shop: typeof shopId === 'number' ? shopId : 0 }
    const moved = owner !== null && (owner.account !== next.account || owner.shop !== next.shop)
    if (moved) {
      forget()
      dropCounts()
    }
    owner = next
    sure = true
    return moved
  }

  /** `lasting`: remembered as told once it is shown or counted. */
  type News = { kind: KindName; n: number; notes: Note[]; lasting?: number }

  async function slowNews(quiet: boolean, ended: boolean, current: () => boolean): Promise<News[]> {
    const news: News[] = []
    for (const kind of KIND_NAMES) {
      const from = SLOW_KINDS[kind], now = time()
      if (!from) continue
      if (!isOn(d.settings(), kind)) {
        slow.delete(kind)
        slowDue.delete(kind)
        continue
      }
      const before = slow.get(kind)
      // In the quiet hours they rest, and are asked once at the end, for the summary.
      if (refused.has(kind) || (quiet && (before || from.restsAtNight)) || (now < (slowDue.get(kind) ?? slowFrom) && !(ended && before))) continue
      const due = now + from.everyMs
      slowDue.set(kind, due)
      const answer = await d.get(from.path).catch((): Answer => ({ status: 0, json: null }))
      if (!current()) return []
      if (refusal(answer.status)) {
        refused.add(kind)
        continue
      }
      const items = answer.status === 200 ? from.read(answer.json, now) : null
      if (!items) continue
      const scope = numberOf(from.scope?.(answer.json) ?? '')
      const { fresh, seen } = diffItems(before?.scope === scope ? before.seen : null, items, now)
      slow.set(kind, { due, scope, seen })
      if (from.lasts) {
        for (const item of items.filter((i) => told.get(owner!.shop) !== Number(i.key))) news.push({ kind, n: 1, notes: slowNotes(kind, [item]), lasting: Number(item.key) })
      } else news.push({ kind, n: fresh.length, notes: slowNotes(kind, fresh) })
    }
    return news
  }

  async function look(): Promise<boolean> {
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
    // The orders say which shop they are of. Without any the server is asked: the user may have chosen another on the page.
    const shop = orders?.find((order) => order.shopId !== undefined)?.shopId
    if (!sure || shop !== owner?.shop) {
      const moved = await identify(current)
      if (!current()) return true
      if (moved === null) return false
      // These answers may still be of the shop before: the next look is the first one.
      if (moved || (shop ?? owner!.shop) !== owner!.shop) return true
    }
    const news: News[] = []
    if (!askOrders) seenOrders = null
    if (orders) {
      const diff = diffOrders(seenOrders, orders)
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
    const rarer = await slowNews(quiet, ended, current)
    // These took a while: still the same shop?
    if (current() && rarer.some(({ n }) => n) && await identify(current)) return true
    if (!current()) return true
    const settings = d.settings()
    for (const { kind, n, notes, lasting } of [...news, ...rarer]) {
      if (!n || !isOn(settings, kind)) continue
      if (quiet || ended) counts = addCount(counts, kind, n)
      else if (!d.watching()) d.show(notes)
      // Not seen on the page for sure: told the next time.
      else continue
      if (lasting !== undefined) told.set(owner!.shop, lasting)
    }
    if (!quiet && counted()) {
      const note = summaryNote(Object.fromEntries(Object.entries(counts).filter(([kind]) => isOn(settings, kind as KindName))))
      counts = {}
      // Also with the app in front: it may have stood there, open, all night.
      if (note) d.show([note])
    }
    return true
  }

  return {
    /** Switched off. The answers that are still on their way are dropped, here and below. */
    stop(): void {
      generation++
      forget()
      dropCounts()
      save()
      d.setBadge(0)
    },
    /** Another account is signed in (null: none). The counts wait for their own to come back. */
    accountChanged(id: number | null): void {
      generation++
      sure = false
      if (id === null) forget()
      else if (owner && owner.account !== id) {
        forget()
        dropCounts()
        owner = null
      }
      save()
      d.setBadge(0)
    },
    /** False: the server gave no answer (offline, signed out), ask it more rarely. */
    async poll(): Promise<boolean> {
      try { return await look() } finally { save() }
    },
  }
}
