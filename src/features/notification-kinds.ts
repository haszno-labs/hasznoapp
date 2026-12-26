// The kinds of news the app tells: their names and settings, what is counted in the quiet hours, and the four that are
// asked for more rarely. Pure (no electron import).
import { createHash } from 'node:crypto'
import { clip, orderRoute, orderTitle, ORDERS_ROUTE, MESSAGES_ROUTE, SUMMARY_THRESHOLD, type Note } from './notifications-core'
import type { Settings } from './settings'

export type KindName = 'orders' | 'messages' | 'failedOrders' | 'stuckOrders' | 'returns' | 'stock' | 'payment'
export interface Kind { label: string; setting: keyof Settings & `notify${string}`; route: string; /** In the summary after the quiet hours. */ counted(n: number): string }
export const KINDS: Record<KindName, Kind> = {
  orders: { label: 'Új rendelés', setting: 'notifyOrders', route: ORDERS_ROUTE, counted: (n) => `${n} új rendelés` },
  messages: { label: 'Új üzenet', setting: 'notifyMessages', route: MESSAGES_ROUTE, counted: (n) => `${n} üzenet` },
  failedOrders: { label: 'Hibás rendelés', setting: 'notifyFailedOrders', route: `${ORDERS_ROUTE}?szuro=error`, counted: (n) => `${n} hibás rendelés` },
  stuckOrders: { label: 'Elakadt rendelés', setting: 'notifyStuckOrders', route: ORDERS_ROUTE, counted: (n) => `${n} elakadt rendelés` },
  returns: { label: 'Visszaküldési kérelem', setting: 'notifyReturns', route: '/app/visszaruk', counted: (n) => `${n} visszaküldési kérelem` },
  stock: { label: 'Fogyó készlet', setting: 'notifyStock', route: '/app/utanrendeles', counted: (n) => `${n} fogyó termék` },
  payment: { label: 'Kifizetetlen Haszno-előfizetés', setting: 'notifyPayment', route: '/app/dijak', counted: () => 'kifizetetlen Haszno-előfizetés' },
}
export const KIND_NAMES = Object.keys(KINDS) as KindName[]

export const isOn = (s: Settings, kind: KindName): boolean => s.notifications && s[KINDS[kind].setting]

/** How many of each kind came in the quiet hours. */
export type Counts = Partial<Record<KindName, number>>

export function addCount(counts: Counts, kind: KindName, n: number): Counts {
  return n > 0 ? { ...counts, [kind]: (counts[kind] ?? 0) + n } : counts
}

/** From the file it is kept in over a restart. */
export function parseCounts(raw: unknown): Counts {
  let counts: Counts = {}
  if (raw && typeof raw === 'object') {
    for (const kind of KIND_NAMES) {
      const n = (raw as Record<string, unknown>)[kind]
      if (typeof n === 'number' && Number.isInteger(n)) counts = addCount(counts, kind, n)
    }
  }
  return counts
}

/** „Amíg csend volt: 3 új rendelés, 2 üzenet”; null when nothing came. */
export function summaryNote(counts: Counts): Note | null {
  const kinds = KIND_NAMES.filter((k) => counts[k])
  if (!kinds.length) return null
  return {
    title: 'Amíg csend volt', body: kinds.map((k) => KINDS[k].counted(counts[k]!)).join(', '),
    route: kinds.length === 1 ? KINDS[kinds[0]!].route : '/app',
  }
}

/** One thing a slow kind can tell; the key, a number, says whether it was seen before. */
export interface Item { key: string; title: string; body: string; route: string }

export interface SlowKind {
  /** Asked for this often. */
  everyMs: number
  path: string
  /** Null: not the answer that was expected, or not the whole of it. */
  read(json: unknown, now: number): Item[] | null
  /** What the list is made of; when that changes, the list is another one and what it holds is not news. */
  scope?(json: unknown): string
  /** Hard work for the server: not asked for in the quiet hours either. */
  restsAtNight?: true
  /** Something that is so, not something that happened: told also when it was there from the start, once per key and shop. */
  lasts?: true
  /** The title of more than three at once, and the line under it. */
  many(n: number): [string, string]
}

const rows = (json: unknown): Record<string, unknown>[] | null =>
  Array.isArray(json) ? json.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object') : null
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined)
/** The keys are kept on disk, and a store may name its products in its own way: only a number of it is kept. */
export const numberOf = (s: string): number => createHash('sha256').update(s).digest().readUIntBE(0, 6)
const stores = (json: unknown): Record<string, unknown>[] => rows((json as { stores?: unknown } | null)?.stores) ?? []

const TEN_MINUTES = 10 * 60_000
/** The server calls a subscription unpaid from the minute its period is over, but the card is only charged within the hour. */
const PAYMENT_GRACE_MS = 6 * 3600_000

export const SLOW_KINDS: Partial<Record<KindName, SlowKind>> = {
  stuckOrders: {
    everyMs: TEN_MINUTES,
    path: '/api/orders/dispatch-delay/alerts?limit=100',
    read: (json) => rows(json)?.flatMap((r) => typeof r.id !== 'number' || typeof r.orderId !== 'number' || r.resolved === true ? [] : [{
      key: String(r.id), title: orderTitle('Elakadt rendelés', text(r.externalId)),
      body: `${clip(text(r.supplierName) ?? 'A beszállító', 60)} még nem adta fel.${typeof r.deadlineHours === 'number' ? ` A határidő ${r.deadlineHours} óra volt.` : ''}`,
      route: orderRoute(r.orderId),
    }]) ?? null,
    many: (n) => [`${n} elakadt rendelés`, 'A beszállító határidőre nem adta fel őket.'],
  },
  returns: {
    everyMs: TEN_MINUTES,
    path: '/api/returns?limit=20',
    read: (json) => rows(json)?.flatMap((r) => typeof r.id !== 'number' || r.status !== 'pending' ? [] : [{
      key: String(r.id), title: 'Új visszaküldési kérelem', body: 'Egy vevő visszaküldene egy terméket. Te döntesz róla.', route: KINDS.returns.route,
    }]) ?? null,
    many: (n) => [`${n} új visszaküldési kérelem`, 'Te döntesz róluk.'],
  },
  stock: {
    // The server counts the sales of every product for it, and reads the connected stores again when its figures are old.
    everyMs: 4 * 3600_000,
    restsAtNight: true,
    path: '/api/restock?list=soon&limit=100',
    // A store it could not read is left out, and its products are there under another id.
    read: (json) => stores(json).some((s) => typeof s.readAt !== 'string') ? null : rows((json as { items?: unknown } | null)?.items)?.flatMap((r) => typeof r.id !== 'string' && typeof r.id !== 'number' ? [] : [{
      key: String(numberOf(String(r.id))), title: `${typeof r.stock === 'number' && r.stock <= 0 ? 'Elfogyott' : 'Fogyóban'}: ${clip(text(r.name) ?? 'egy termék', 60)}`,
      body: typeof r.stock === 'number' && r.stock <= 0 ? 'Nézd meg, mennyit érdemes rendelni.'
        : `${typeof r.stock === 'number' ? `Még ${r.stock} db van` : 'Kevés van'}${typeof r.daysLeft === 'number' ? `, kb. ${Math.max(1, Math.round(r.daysLeft))} napra elég` : ''}.`,
      route: KINDS.stock.route,
    }]) ?? null,
    scope: (json) => stores(json).map((s) => String(s.id)).sort().join(),
    many: (n) => [`${n} termék fogyóban`, 'Nézd meg, miből mennyit érdemes rendelni.'],
  },
  payment: {
    everyMs: TEN_MINUTES,
    lasts: true,
    path: '/api/billing/subscription',
    read(json, now) {
      if (!json || typeof json !== 'object') return null
      const { status, paidThroughAt, demo } = json as Record<string, unknown>
      const until = typeof paidThroughAt === 'string' ? Date.parse(paidThroughAt) : NaN
      if (typeof status !== 'string') return null
      return status === 'past_due' && demo !== true && now - until > PAYMENT_GRACE_MS ? [{
        key: String(until), title: 'Nem érkezett meg a Haszno-előfizetésed díja', body: 'Rendezd, mielőtt lejár a csomagod.', route: KINDS.payment.route,
      }] : []
    },
    many: (n) => [KINDS.payment.counted(n), ''],
  },
}

/** This long out of the list, it is news again: a product that runs out twice is told twice, one on the edge is not. */
const FORGET_MS = 24 * 3600_000

/** The longest list the server is asked for. */
const FULL = 100

/** Things that were not there at the last poll. prev === null means baseline. `seen`: when each was last in the list. */
export function diffItems(prev: ReadonlyMap<string, number> | null, items: Item[], now: number): { fresh: Item[]; seen: Map<string, number> } {
  const seen = new Map([...(prev ?? [])].filter(([, at]) => now - at < FORGET_MS))
  for (const i of items) seen.set(i.key, now)
  if (!prev) return { fresh: [], seen }
  // A full list hides the rest of the old ones: when one of it is solved, the next moves in at its end.
  const last = Math.max(...prev.values()), wasFull = [...prev.values()].filter((at) => at === last).length >= FULL
  const known = wasFull ? items.map((i) => prev.has(i.key)).lastIndexOf(true) : -1
  return { fresh: items.filter((i, n) => !prev.has(i.key) && (known < 0 || n < known)), seen }
}

export function slowNotes(kind: KindName, fresh: Item[]): Note[] {
  if (fresh.length <= SUMMARY_THRESHOLD) return fresh.map(({ title, body, route }) => ({ title, body, route }))
  const [title, body] = SLOW_KINDS[kind]!.many(fresh.length)
  return [{ title, body, route: KINDS[kind].route }]
}
