// Pure helpers for desktop notifications: new-vs-seen diff, Hungarian texts, poll backoff. No electron import.
import { isLabelUrl } from './printing-logic'

export const POLL_BASE_MS = 60_000
export const POLL_MAX_MS = 5 * 60_000
/** More new items than this at once collapse into one summary notification. */
export const SUMMARY_THRESHOLD = 3

export interface OrderLite {
  id: number
  externalId?: string
  customerName?: string
  totalGross?: number
  status?: string
  shopId?: number
}

export interface ConversationLite {
  id: number
  unread: number
  lastMessageAt: string
  counterpartName: string
  lastBody: string
  lastMine: boolean
}

export interface Note {
  title: string
  body: string
  /** Path under the app origin, e.g. /app/rendelesek */
  route: string
  /** The one order it is about. */
  orderId?: number
}

export const ORDERS_ROUTE = '/app/rendelesek'
/** The order opened in the list (web/src/components/assistant/orderDiagnostics.ts); one the list does not show yet leaves the list. */
export const orderRoute = (id: number): string => `${ORDERS_ROUTE}#order-detail-${id}`
export const MESSAGES_ROUTE = '/app/uzenetek'

/** Delay before the next poll: 60 s, doubling per consecutive failure, capped at 5 min. */
export function nextDelay(consecutiveFailures: number): number {
  if (!(consecutiveFailures > 0)) return POLL_BASE_MS
  return Math.min(POLL_MAX_MS, POLL_BASE_MS * 2 ** Math.min(consecutiveFailures, 10))
}

/** Defensive parse of GET /api/orders (array of orders). Returns null on an unexpected shape. */
export function parseOrders(json: unknown): OrderLite[] | null {
  if (!Array.isArray(json)) return null
  const out: OrderLite[] = []
  for (const o of json) {
    if (!o || typeof o !== 'object') continue
    const r = o as Record<string, unknown>
    if (typeof r.id !== 'number') continue
    out.push({
      id: r.id,
      externalId: typeof r.externalId === 'string' ? r.externalId : undefined,
      customerName: typeof r.customerName === 'string' ? r.customerName : undefined,
      totalGross: typeof r.totalGross === 'number' ? r.totalGross : undefined,
      status: typeof r.status === 'string' ? r.status : undefined,
      shopId: typeof r.shopId === 'number' ? r.shopId : undefined,
    })
  }
  return out
}

/** Defensive parse of GET /api/chat/conversations ({ conversations: [...] }). Null on an unexpected shape. */
export function parseConversations(json: unknown): ConversationLite[] | null {
  const list = json && typeof json === 'object' ? (json as Record<string, unknown>).conversations : null
  if (!Array.isArray(list)) return null
  const out: ConversationLite[] = []
  for (const c of list) {
    if (!c || typeof c !== 'object') continue
    const r = c as Record<string, unknown>
    if (typeof r.id !== 'number') continue
    const cp = (r.counterpart ?? {}) as Record<string, unknown>
    const lm = r.lastMessage && typeof r.lastMessage === 'object' ? (r.lastMessage as Record<string, unknown>) : null
    out.push({
      id: r.id,
      unread: typeof r.unread === 'number' && r.unread > 0 ? r.unread : 0,
      lastMessageAt: typeof r.lastMessageAt === 'string' ? r.lastMessageAt : '',
      counterpartName: typeof cp.name === 'string' ? cp.name : '',
      lastBody: lm && typeof lm.body === 'string' ? lm.body : '',
      lastMine: !!(lm && lm.mine === true),
    })
  }
  return out
}

export interface OrdersDiff {
  fresh: OrderLite[]
  /** Forwarding failed since the last poll. */
  failed: OrderLite[]
  /** The status of each order of the list. */
  seen: Map<number, string | undefined>
}

/**
 * What changed since the last poll. prev === null means baseline: nothing is new. The list holds the newest orders only,
 * so an older one can move up into it when another goes; one with a higher id than the oldest of the last list would
 * have been in it. Not only above the newest: two that come together may be saved in the other order.
 */
export function diffOrders(prev: ReadonlyMap<number, string | undefined> | null, current: OrderLite[]): OrdersDiff {
  const seen = new Map(current.map((o) => [o.id, o.status] as const))
  if (prev === null) return { fresh: [], failed: [], seen }
  const oldest = prev.size ? Math.min(...prev.keys()) : 0
  const fresh = current.filter((o) => !prev.has(o.id) && o.id > oldest)
  return { fresh, failed: current.filter((o) => o.status === 'error' && prev.get(o.id) !== 'error' && (prev.has(o.id) || fresh.includes(o))), seen }
}

/** What a conversation was like at the last poll. */
export interface SeenConversation { at: string; unread: number }

/**
 * Conversations with a new incoming message since the last poll: unread > 0, last message not mine,
 * and lastMessageAt differs from what we saw. prev === null means baseline. `added`: this many messages came.
 */
export function diffConversations(
  prev: ReadonlyMap<number, SeenConversation> | null,
  current: ConversationLite[],
): { fresh: (ConversationLite & { added: number })[]; seen: Map<number, SeenConversation> } {
  const seen = new Map(current.map((c) => [c.id, { at: c.lastMessageAt, unread: c.unread }] as const))
  if (prev === null) return { fresh: [], seen }
  return {
    fresh: current.filter((c) => c.unread > 0 && !c.lastMine && prev.get(c.id)?.at !== c.lastMessageAt)
      .map((c) => ({ ...c, added: Math.max(1, c.unread - (prev.get(c.id)?.unread ?? 0)) })),
    seen,
  }
}

export function totalUnread(conversations: ConversationLite[]): number {
  return conversations.reduce((n, c) => n + c.unread, 0)
}

export function clip(s: string, max: number): string {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > max ? t.slice(0, max - 1) + '…' : t
}

function formatFt(n: number): string {
  return `${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} Ft`
}

/** `what` with the order's number; one from a connected store is kept as `sc:<store>:<number>`, people know the number. */
export function orderTitle(what: string, externalId: string | undefined): string {
  const number = externalId?.replace(/^sc:\d+:/, '')
  return number ? `${what}: ${clip(number, 30)}` : what
}

export function orderNotes(fresh: OrderLite[]): Note[] {
  if (fresh.length === 0) return []
  if (fresh.length > SUMMARY_THRESHOLD) {
    return [{ title: `${fresh.length} új rendelés`, body: 'Nyisd meg a Hasznót a részletekért.', route: ORDERS_ROUTE }]
  }
  return fresh.map((o) => {
    const parts = [o.customerName ? clip(o.customerName, 40) : '', typeof o.totalGross === 'number' ? formatFt(o.totalGross) : '']
    return {
      title: orderTitle('Új rendelés', o.externalId),
      body: parts.filter(Boolean).join(' · ') || 'Nyisd meg a Hasznót a részletekért.',
      route: orderRoute(o.id),
      orderId: o.id,
    }
  })
}

export function failedOrderNotes(failed: OrderLite[]): Note[] {
  if (failed.length > SUMMARY_THRESHOLD) {
    return [{ title: `${failed.length} hibás rendelés`, body: 'Nem sikerült továbbítani őket a beszállítónak.', route: `${ORDERS_ROUTE}?szuro=error` }]
  }
  return failed.map((o) => ({
    title: orderTitle('Hibás rendelés', o.externalId), body: 'Nem sikerült továbbítani a beszállítónak. Nézd meg az okát.', route: orderRoute(o.id),
  }))
}

export function messageNotes(fresh: ConversationLite[]): Note[] {
  if (fresh.length === 0) return []
  if (fresh.length > SUMMARY_THRESHOLD) {
    const total = fresh.reduce((n, c) => n + c.unread, 0)
    return [{ title: `${total} új üzenet`, body: `${fresh.length} beszélgetésben`, route: MESSAGES_ROUTE }]
  }
  return fresh.map((c) => ({
    title: c.counterpartName ? `Új üzenet: ${clip(c.counterpartName, 40)}` : 'Új üzenet',
    body: c.lastBody ? clip(c.lastBody, 120) : 'Nyisd meg az Üzeneteket.',
    route: MESSAGES_ROUTE,
  }))
}

/** Its buttons, the first one is the click on it too. A notification stays in the list of the system: the label prints once. */
export function noteButtons(label: string | undefined, direct: boolean, act: { open(): void; label(url: string): void }): [string, () => void][] {
  const buttons: [string, () => void][] = [['Megnyitás', act.open]]
  let done = false
  if (label) buttons.push([direct ? 'Címke nyomtatása' : 'Címke letöltése', () => {
    if (done) return
    done = true
    act.label(label)
  }])
  return buttons
}

/** The finished labels in GET /api/fulfilment/one-click?ids=…: order -> the address of its PDF. */
export function readyLabels(json: unknown, appOrigin: string): Map<number, string> {
  const labels = new Map<number, string>()
  const list = (json as { orders?: unknown } | null)?.orders
  for (const o of Array.isArray(list) ? list : []) {
    const { orderId, steps } = (o ?? {}) as { orderId?: unknown; steps?: { label?: { state?: unknown; labelUrl?: unknown } } }
    const label = steps?.label
    if (typeof orderId !== 'number' || label?.state !== 'done' || typeof label.labelUrl !== 'string') continue
    const url = URL.parse(label.labelUrl, appOrigin)?.href
    if (url && isLabelUrl(url, appOrigin)) labels.set(orderId, url)
  }
  return labels
}
