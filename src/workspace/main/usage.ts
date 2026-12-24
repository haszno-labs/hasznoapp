// Plan usage of the agent CLIs, from what they left on this computer. No login data is read and nothing is sent anywhere.
// Display adapted from Orca (MIT): main/rate-limits.
import { existsSync } from 'node:fs'
import { open, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import * as path from 'node:path'
import type { ProviderUsage, UsageWindow, WorkspaceMainContext } from '../types'

const TAIL = 256 * 1024

const label = (minutes: number): string =>
  minutes === 300 ? '5 óra' : minutes === 10_080 ? '7 nap' : minutes >= 1440 ? `${Math.round(minutes / 1440)} nap` : `${Math.round(minutes / 60)} óra`

/** The newest rate limit report in a Codex session log. A window that has reset since then counts as unused. */
export function parseCodexUsage(text: string, now = Date.now()): ProviderUsage | null {
  for (const line of text.split('\n').reverse()) {
    if (!line.includes('"rate_limits":{')) continue
    let e: any
    try { e = JSON.parse(line) } catch { continue }
    const limits = e?.payload?.rate_limits ?? e?.payload?.info?.rate_limits
    const measured = Date.parse(e?.timestamp)
    if (!limits || !Number.isFinite(measured)) continue
    const windows = [limits.primary, limits.secondary].flatMap((w: any): UsageWindow[] => {
      if (typeof w?.used_percent !== 'number' || typeof w.window_minutes !== 'number') return []
      const reset = typeof w.resets_at === 'number' ? w.resets_at * 1000 : typeof w.resets_in_seconds === 'number' ? measured + w.resets_in_seconds * 1000 : null
      const over = reset !== null && reset <= now
      return [{ label: label(w.window_minutes), usedPct: over ? 0 : Math.min(100, Math.max(0, w.used_percent)), resetsAt: reset === null || over ? null : new Date(reset).toISOString() }]
    })
    if (!windows.length) continue
    return {
      provider: 'codex', state: windows.some((w) => w.usedPct >= 100) ? 'limited' : 'ok',
      plan: typeof limits.plan_type === 'string' ? limits.plan_type : null, windows, measuredAt: new Date(measured).toISOString()
    }
  }
  return null
}

async function tail(file: string): Promise<string> {
  const handle = await open(file, 'r')
  try {
    const { size } = await handle.stat()
    const length = Math.min(size, TAIL)
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, size - length)
    return buffer.toString('utf8', 0, bytesRead)
  } finally {
    await handle.close()
  }
}

async function codexUsage(home: string): Promise<ProviderUsage> {
  const none = (state: ProviderUsage['state']): ProviderUsage => ({ provider: 'codex', state, plan: null, windows: [], measuredAt: null })
  if (!existsSync(home)) return none('not-installed')
  const children = async (dir: string): Promise<string[]> => (await readdir(dir).catch(() => [])).sort().reverse().map((n) => path.join(dir, n))
  let days = 0
  let best: ProviderUsage | null = null
  for (const year of await children(path.join(home, 'sessions'))) {
    for (const month of await children(year)) {
      for (const day of await children(month)) {
        if (++days > 14) return best ?? none('unavailable')
        const files = await Promise.all((await children(day)).filter((f) => f.endsWith('.jsonl')).map(async (f) => ({ f, at: await stat(f).then((s) => s.mtimeMs, () => 0) })))
        for (const { f } of files.sort((a, b) => b.at - a.at).slice(0, 8)) {
          const found = parseCodexUsage(await tail(f).catch(() => ''))
          if (found && (!best || found.measuredAt! > best.measuredAt!)) best = found
        }
        if (best) return best
      }
    }
  }
  return none('unavailable')
}

/** Returns the same list the screen gets, for BLUE's limits. */
export function installUsage(main: WorkspaceMainContext, claudeUsage: () => ProviderUsage | null): (refresh?: unknown) => Promise<ProviderUsage[]> {
  let cache: { at: number; codex: ProviderUsage } | null = null
  const get = async (refresh?: unknown): Promise<ProviderUsage[]> => {
    if (!cache || refresh === true || Date.now() - cache.at >= 60_000) cache = { at: Date.now(), codex: await codexUsage(process.env.CODEX_HOME || path.join(homedir(), '.codex')) }
    const claudeHome = process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), '.claude')
    // Claude Code hands its numbers to the status line of the terminals opened here; the login token is never read.
    const claude: ProviderUsage = claudeUsage() ?? { provider: 'claude', state: existsSync(claudeHome) ? 'unavailable' : 'not-installed', plan: null, windows: [], measuredAt: null }
    return [claude, cache.codex]
  }
  main.handle('usage.get', get)
  return get
}
