import type { Activity, ProviderUsage, UsageWindow } from '../types'

/**
 * Returns the JSON string suitable for passing to `claude --settings`.
 * The JSON contains hooks for various events that write a short activity
 * identifier to a file inside the provided absolute directory. It also
 * contains a statusLine command that writes JSON status information.
 * `more`: further settings, and hooks for events that are not used here.
 */
export function claudeSettings(dir: string, userStatusLine: string | null, more: { hooks?: Record<string, unknown> } = {}): string {
  // Quote the directory for safe use in a shell command. Single quotes are escaped as '\''
  const quote = (s: string) => "'" + s.replace(/'/g, "'\\''") + "'"
  const quotedDir = quote(dir)

  const activityCmd = (value: string) => `printf ${value} > ${quote(dir + '/activity')}`

  const hooks: Record<string, unknown> = {
    ...more.hooks,
    UserPromptSubmit: [{ hooks: [{ type: 'command', command: activityCmd('working') }] }],
    PostToolUse: [{ hooks: [{ type: 'command', command: activityCmd('working') }] }],
    Notification: [{ hooks: [{ type: 'command', command: activityCmd('waiting') }] }],
    Stop: [{ hooks: [{ type: 'command', command: activityCmd('done') }] }],
    SessionEnd: [{ hooks: [{ type: 'command', command: activityCmd('idle') }] }]
  }

  const statusCommand = userStatusLine
    ? `tee ${quote(dir + '/status.json')} | ( ${userStatusLine} )`
    : `cat > ${quote(dir + '/status.json')}`

  const settings = {
    ...more,
    hooks,
    statusLine: { type: 'command', command: statusCommand }
  }

  return JSON.stringify(settings)
}

/**
 * Parse a raw activity string into an {@link Activity}. Returns null when the
 * string does not exactly match one of the four known activity identifiers.
 */
export function parseActivity(text: string): Activity | null {
  const trimmed = text.trim()
  if (trimmed === 'working' || trimmed === 'waiting' || trimmed === 'done' || trimmed === 'idle') {
    return trimmed as Activity
  }
  return null
}

/**
 * Parse the JSON emitted by Claude Code on its status line.
 * It optionally contains `rate_limits` with `five_hour` and `seven_day`
 * windows. The function returns a {@link ProviderUsage} object that
 * captures those windows, clamping percentages to the range 0‑100.
 */
export function parseClaudeUsage(json: string, measuredAt: string): ProviderUsage | null {
  let limits: Record<string, { used_percentage?: unknown; resets_at?: unknown } | null | undefined> | null | undefined
  try {
    limits = (JSON.parse(json) as { rate_limits?: typeof limits } | null)?.rate_limits
  } catch { return null }
  if (!limits || typeof limits !== 'object') return null
  const windows = ([['five_hour', '5 óra'], ['seven_day', '7 nap']] as const).flatMap(([key, label]): UsageWindow[] => {
    const { used_percentage: used, resets_at: resets } = limits[key] ?? {}
    if (typeof used !== 'number' || !Number.isFinite(used)) return []
    // 1e11 seconds is far beyond any real date; larger numbers would make toISOString throw.
    const at = typeof resets === 'number' && resets > 0 && resets < 1e11 ? new Date(resets * 1000).toISOString() : null
    return [{ label, usedPct: Math.min(100, Math.max(0, used)), resetsAt: at }]
  })
  if (!windows.length) return null
  return { provider: 'claude', plan: null, state: windows.some((w) => w.usedPct >= 100) ? 'limited' : 'ok', windows, measuredAt }
}

/**
 * Determine the activity for programs that do not expose hooks. The function
 * returns "working" when the most recent output occurred within the last
 * 2000 ms and at least 400 ms after the most recent input.
 */
export function outputActivity(now: number, lastOutputAt: number, lastInputAt: number): 'working' | 'idle' {
  const recentOutput = now - lastOutputAt <= 2000
  const afterInput = lastOutputAt - lastInputAt >= 400
  return recentOutput && afterInput ? 'working' : 'idle'
}
