// How much of its plan each further Claude account of the owner has left (the profiles of authmux). Every Claude Code reports
// its own percentages to Haszno through its status line, by the profile's name; the app reads them back with its Haszno key.
// No Claude login is read. What cannot be had is unknown, and unknown holds nothing back.
import type { ProviderUsage, UsageWindow } from '../../types'
import { isObject } from './logic'
import type { Account } from './programs'

const FRESH_MS = 60_000
const TIMEOUT_MS = 5000

export interface AccountsDeps {
  fetch: typeof fetch
  origin: string
  /** The active Haszno key, read before each request; null without one. */
  token(): string | null
  now(): number
}

/** The answer of /api/auth/ai-usage, by account. */
export function parseAccountUsage(body: unknown): Map<string, ProviderUsage> {
  const out = new Map<string, ProviderUsage>()
  for (const u of isObject(body) && Array.isArray(body.usage) ? body.usage : []) {
    if (!isObject(u) || u.provider !== 'claude' || typeof u.account !== 'string' || !u.account) continue
    const windows = ([['5 óra', u.fiveHour], ['7 nap', u.weekly]] as const).flatMap(([label, w]): UsageWindow[] =>
      isObject(w) && typeof w.usedPct === 'number' ? [{ label, usedPct: w.usedPct, resetsAt: typeof w.resetsAt === 'string' ? w.resetsAt : null }] : [])
    if (!windows.length) continue
    out.set(u.account, { provider: 'claude', state: windows.some((w) => w.usedPct >= 100) ? 'limited' : 'ok', plan: null, windows, measuredAt: typeof u.reportedAt === 'string' ? u.reportedAt : null })
  }
  return out
}

const measured = (u: ProviderUsage | undefined): number => Date.parse(u?.measuredAt ?? '') || 0
/** Two names of one Claude login have one plan: the newest report of either counts for both. */
export function withUsage(accounts: readonly Account[], usage: ReadonlyMap<string, ProviderUsage>): (Account & { usage?: ProviderUsage })[] {
  const login = (a: Account): string => a.sameLoginAs ?? a.name
  return accounts.map((a) => ({
    ...a,
    usage: accounts.filter((b) => login(b) === login(a)).map((b) => usage.get(b.name)).reduce((x, y) => y && (!x || measured(y) > measured(x)) ? y : x, undefined)
  }))
}

export function createAccountUsage(deps: AccountsDeps): () => Promise<Map<string, ProviderUsage>> {
  let cache: { token: string; at: number; usage: Promise<Map<string, ProviderUsage>> } | null = null
  async function load(token: string): Promise<Map<string, ProviderUsage>> {
    try {
      const res = await deps.fetch(new URL('/api/auth/ai-usage', deps.origin).href, {
        headers: { authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS)
      })
      return res.ok ? parseAccountUsage(await res.json()) : new Map()
    } catch { return new Map() }
  }
  return async () => {
    const token = deps.token()
    if (!token) return new Map()
    // A failure is kept as long, so that nobody waits for a dead line again and again.
    if (cache?.token !== token || deps.now() - cache.at >= FRESH_MS) cache = { token, at: deps.now(), usage: load(token) }
    return cache.usage
  }
}
