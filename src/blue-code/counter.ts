// The figures of BLUE Code: what the one number of tokens means, and how it goes up after every call: from the old one to the new
// one in a moment, and exactly the new one at its end.
import type { CodeSwarm, CodeUsed } from '../workspace/main/blue/control'
import { STILL, tokens } from './text'

/** The one number shown everywhere: all that went into the model, from its cache too, and all that it wrote. The app counts the use of a run the same way. */
export const allOf = (u: CodeUsed): number => intoOf(u) + u.output
export const intoOf = (u: CodeUsed): number => u.input + u.cacheWrite + u.cacheRead
/** Both ends of it, as in Claude Code: ↑ what went in, ↓ what it wrote. */
export const arrows = (u: CodeUsed, long: boolean): string => `↑ ${tokens(intoOf(u), long)} ↓ ${tokens(u.output, long)}`
/** What is still free of the context window, in percent; null where nothing tells how large the window is. */
export const freeOf = (c: { used: number; max?: number } | null | undefined): number | null => c?.max ? Math.max(0, Math.floor((1 - c.used / c.max) * 100)) : null

export const COUNT_MS = 600
export interface Counter {
  /** What it goes to. One not seen before begins at `from`, or stands there at once. One that got smaller is of something else: no counting down. */
  set(key: string, to: number, now: number, from?: number): void
  at(key: string, now: number): number
  /** Whether anything changes without a new figure: only then is it worth drawing. */
  moves(now: number): boolean
  /** Forgets those that are not among these. */
  keep(keys: ReadonlySet<string>): void
}
export function createCounter(still = STILL, ms = COUNT_MS): Counter {
  const all = new Map<string, { from: number; to: number; since: number }>()
  let until = 0
  function at(key: string, now: number): number {
    const c = all.get(key)
    if (!c) return 0
    const t = (now - c.since) / ms
    return t >= 1 || t < 0 ? c.to : Math.round(c.from + (c.to - c.from) * (1 - (1 - t) ** 3))
  }
  return {
    at,
    set(key, to, now, from) {
      const old = all.get(key), shown = old ? at(key, now) : from ?? to
      if (old?.to === to) return
      const jumps = still || shown >= to
      all.set(key, { from: jumps ? to : shown, to, since: now })
      if (!jumps) until = now + ms
    },
    moves: (now) => now < until,
    keep(keys) { for (const key of all.keys()) if (!keys.has(key)) all.delete(key) }
  }
}

const PARTS = ['input', 'output', 'cacheRead', 'cacheWrite'] as const
/** Every sum of tokens in it, with a name that stays the same. */
const sums = (s: CodeSwarm): [string, CodeUsed | null][] => [['total', s.total], ['team', s.team], [`turn/${s.turn.since}`, s.turn.used], ...s.workers.map((w): [string, CodeUsed | null] => [`of/${w.key}`, w.used])]
/** first: what stands there when somebody begins to look is no news, and does not count up from 0. */
export function follow(counter: Counter, run: string, s: CodeSwarm, now: number, first: boolean): void {
  const keys = new Set<string>()
  for (const [name, used] of sums(s)) for (const part of PARTS) {
    const key = `${run}/${name}/${part}`
    if (used) { keys.add(key); counter.set(key, used[part], now, first ? undefined : 0) }
  }
  counter.keep(keys)
}
/** The same with the figures as they stand at this moment. */
export function shownAt(counter: Counter, run: string, s: CodeSwarm, now: number): CodeSwarm {
  if (!counter.moves(now)) return s
  const now_ = (name: string, used: CodeUsed | null): CodeUsed | null => used && { ...used, ...Object.fromEntries(PARTS.map((part) => [part, counter.at(`${run}/${name}/${part}`, now)])) }
  return { ...s, total: now_('total', s.total), team: now_('team', s.team), turn: { ...s.turn, used: now_(`turn/${s.turn.since}`, s.turn.used) }, workers: s.workers.map((w) => ({ ...w, used: now_(`of/${w.key}`, w.used) })) }
}
