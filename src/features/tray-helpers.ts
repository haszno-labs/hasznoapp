// Pure helpers for the tray + autostart features (no electron import, testable under plain node).

export const HIDDEN_FLAG = '--hidden'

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
