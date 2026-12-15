import type { ProviderUsage, UsageWindow } from '../../types'

/** "6 n 19 ó", "3 ó 5 p", "12 p" until the reset; empty when unknown. */
export function untilText(iso: string | null, now = Date.now()): string {
  const min = iso ? Math.ceil((Date.parse(iso) - now) / 60_000) : NaN
  if (!Number.isFinite(min) || min <= 0) return ''
  const [d, h, m] = [Math.floor(min / 1440), Math.floor((min % 1440) / 60), min % 60]
  return d ? `${d} n${h ? ` ${h} ó` : ''}` : h ? `${h} ó${m ? ` ${m} p` : ''}` : `${m} p`
}
export const fullest = (u: ProviderUsage): UsageWindow | null => u.windows.reduce<UsageWindow | null>((a, w) => !a || w.usedPct > a.usedPct ? w : a, null)
export const shownPct = (w: UsageWindow, mode: 'used' | 'left'): number => Math.round(mode === 'used' ? w.usedPct : 100 - w.usedPct)
export const STATE_TEXT: Record<ProviderUsage['state'], string> = {
  ok: '', limited: 'Elérte a keretet', 'signed-out': 'Nincs bejelentkezve', 'not-installed': 'Nincs telepítve', unavailable: 'Nincs helyi adat'
}
