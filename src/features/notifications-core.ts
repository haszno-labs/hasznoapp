// Pure helpers for desktop notifications: new-vs-seen diff, Hungarian texts, poll backoff. No electron import.

export const POLL_BASE_MS = 60_000
export const POLL_MAX_MS = 5 * 60_000
/** More new items than this at once collapse into one summary notification. */
export const SUMMARY_THRESHOLD = 3

export interface OrderLite {
  id: number
  externalId?: string
  customerName?: string
  totalGross?: number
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
}

export const ORDERS_ROUTE = '/app/rendelesek'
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

/** Orders not seen before. prev === null means baseline: nothing is new. */
export function diffOrders(prev: ReadonlySet<number> | null, current: OrderLite[]): { fresh: OrderLite[]; seen: Set<number> } {
  const seen = new Set(current.map((o) => o.id))
  if (prev === null) return { fresh: [], seen }
  return { fresh: current.filter((o) => !prev.has(o.id)), seen }
}

/**
 * Conversations with a new incoming message since the last poll: unread > 0, last message not mine,
 * and lastMessageAt differs from what we saw. prev === null means baseline.
 */
export function diffConversations(
  prev: ReadonlyMap<number, string> | null,
  current: ConversationLite[],
): { fresh: ConversationLite[]; seen: Map<number, string> } {
  const seen = new Map(current.map((c) => [c.id, c.lastMessageAt] as const))
  if (prev === null) return { fresh: [], seen }
  return {
    fresh: current.filter((c) => c.unread > 0 && !c.lastMine && prev.get(c.id) !== c.lastMessageAt),
    seen,
  }
}

export function totalUnread(conversations: ConversationLite[]): number {
  return conversations.reduce((n, c) => n + c.unread, 0)
}

function clip(s: string, max: number): string {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > max ? t.slice(0, max - 1) + '…' : t
}

function formatFt(n: number): string {
  return `${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} Ft`
}

export function orderNotes(fresh: OrderLite[]): Note[] {
  if (fresh.length === 0) return []
  if (fresh.length > SUMMARY_THRESHOLD) {
    return [{ title: `${fresh.length} új rendelés`, body: 'Nyisd meg a Hasznót a részletekért.', route: ORDERS_ROUTE }]
  }
  return fresh.map((o) => {
    const parts = [o.customerName ? clip(o.customerName, 40) : '', typeof o.totalGross === 'number' ? formatFt(o.totalGross) : '']
    return {
      title: o.externalId ? `Új rendelés: ${clip(o.externalId, 30)}` : 'Új rendelés',
      body: parts.filter(Boolean).join(' · ') || 'Nyisd meg a Hasznót a részletekért.',
      route: ORDERS_ROUTE,
    }
  })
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
