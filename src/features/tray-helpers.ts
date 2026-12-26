// Pure helpers for the tray + autostart features (no electron import, testable under plain node).

export const HIDDEN_FLAG = '--hidden'

/** Format an integer number of forints with Hungarian grouping (space as thousands separator). */
export function formatForints(n: number): string {
  if (!Number.isFinite(n)) return '0 Ft'
  const rounded = Math.round(n)
  const sign = rounded < 0 ? '-' : ''
  const abs = Math.abs(rounded)
  const grouped = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return `${sign}${grouped} Ft`
}

/** GET /api/orders/today-summary (haszno API): today's live orders of the signed-in shop. */
export interface TodaySummary { orders: number; /** null: this member may not see the revenue. */ totalGross: number | null }

/** The API answer, or null when it is not a well-formed summary (then the tray shows no stats item). */
export function parseTodaySummary(raw: unknown): TodaySummary | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const orders = r.orders
  const totalGross = r.totalGross
  if (typeof orders !== 'number' || !Number.isInteger(orders) || orders < 0) return null
  if (typeof totalGross !== 'number' || !Number.isFinite(totalGross) || totalGross < 0) return null
  return { orders, totalGross: r.revenueHidden === true ? null : totalGross }
}

/** „Ma: 3 rendelés · 45 990 Ft” (Hungarian: the noun stays singular after a number). */
export function todayStatsLabel(s: TodaySummary): string {
  return `Ma: ${s.orders} rendelés${s.totalGross === null ? '' : ` · ${formatForints(s.totalGross)}`}`
}

/** True when the app was started by the login autostart and should stay in the tray. */
export function isLaunchedHidden(argv: readonly string[]): boolean {
  return argv.includes(HIDDEN_FLAG)
}

/** Tray tooltip: „Haszno — 3 új” or just „Haszno”. */
export function trayTooltip(count: number): string {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
  return n > 0 ? `Haszno — ${n} új` : 'Haszno'
}

export function normalizeBadge(count: number): number {
  return Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
}

/**
 * Quote one Exec argument per the freedesktop Desktop Entry spec: arguments with spaces or reserved
 * characters go in double quotes; inside them `"`, "`", `$`, `\` are backslash-escaped, then every
 * backslash is doubled again for the desktop-file string layer. A literal % becomes %%.
 */
export function quoteExecArg(arg: string): string {
  const percent = arg.replace(/%/g, '%%')
  if (percent !== '' && !/[\s"'\\><~|&;$*?#()`]/.test(percent)) return percent
  const escaped = percent.replace(/(["`$\\])/g, '\\$1').replace(/\\/g, '\\\\')
  return `"${escaped}"`
}

export function buildDesktopEntry(execPath: string, iconPath?: string): string {
  const lines = [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Haszno',
    'Comment=Haszno asztali alkalmazás',
    `Exec=${quoteExecArg(execPath)} ${HIDDEN_FLAG}`,
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
  ]
  if (iconPath) lines.push(`Icon=${iconPath}`)
  return lines.join('\n') + '\n'
}
