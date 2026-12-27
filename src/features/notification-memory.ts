// What the notifications remember over a restart (a new version installs itself at night), in one small file: numbers only,
// no name, text or address. Pure.
import { KIND_NAMES, parseCounts, type Counts, type KindName } from './notification-kinds'

/** Whose news it is: the user, and the shop they chose on the page. */
export interface Owner { account: number; shop: number }
/** A rarer kind at its last look. */
export interface SlowSeen { /** Asked for again from then on. */ due: number; scope: number; /** The number of each thing, and when it was last in the list. */ seen: Map<string, number> }
export interface Memory { owner: Owner | null; counts: Counts; slow: Map<KindName, SlowSeen>; /** Shop -> the end of the paid period its unpaid plan was told for. */ told: Map<number, number> }

/** After a day what was counted or seen is no measure of what is new. */
const KEEP_MS = 24 * 3600_000

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})
const numbers = (v: unknown): [string, number][] => Object.entries(record(v)).filter((e): e is [string, number] => /^\d+$/.test(e[0]) && isNumber(e[1]))

export function readMemory(raw: unknown, now: number): Memory {
  const { at, owner, counts, slow, told } = record(raw)
  const { account, shop } = record(owner)
  const memory: Memory = { owner: null, counts: {}, slow: new Map(), told: new Map(numbers(told).map(([id, until]) => [Number(id), until])) }
  if (!isNumber(at) || Math.abs(now - at) >= KEEP_MS || !isNumber(account) || !isNumber(shop)) return memory
  memory.owner = { account, shop }
  memory.counts = parseCounts(counts)
  for (const kind of KIND_NAMES) {
    const { due, scope, seen } = record(record(slow)[kind])
    if (isNumber(due) && isNumber(scope)) memory.slow.set(kind, { due, scope, seen: new Map(numbers(seen)) })
  }
  return memory
}

/** Null: there is nothing to remember. */
export function writeMemory({ owner, counts, slow, told }: Memory): object | null {
  if (!Object.keys(counts).length && !slow.size && !told.size) return null
  return {
    owner, counts, told: Object.fromEntries(told),
    slow: Object.fromEntries([...slow].map(([kind, { due, scope, seen }]) => [kind, { due, scope, seen: Object.fromEntries(seen) }])),
  }
}
