import type { ProviderUsage, UsageWindow } from '../../types'

const DAY = 24 * 60 * 60_000

/** "ma 20:17", "szerda 18:17"; a week away the name of the day would mean today, so the date: "jan. 4. 18:17". Empty when unknown. */
export function whenText(iso: string | null, now = Date.now()): string {
  const at = new Date(iso ?? NaN), far = at.getTime() - now
  if (!Number.isFinite(far)) return ''
  const clock = { hour: '2-digit', minute: '2-digit' } as const
  if (at.toDateString() === new Date(now).toDateString()) return `ma ${at.toLocaleTimeString('hu-HU', clock)}`
  return at.toLocaleString('hu-HU', far > 0 && far < 6 * DAY ? { weekday: 'long', ...clock } : { month: 'short', day: 'numeric', ...clock })
}

/** Renewed since it was measured: the number says nothing any more. */
export const isOver = (w: UsageWindow, now = Date.now()): boolean => !!w.resetsAt && Date.parse(w.resetsAt) <= now
export const fullest = (u: ProviderUsage, now = Date.now()): UsageWindow | null =>
  u.windows.reduce<UsageWindow | null>((a, w) => isOver(w, now) || (a && w.usedPct <= a.usedPct) ? a : w, null)
export const shownPct = (w: UsageWindow, mode: 'used' | 'left'): number => Math.round(mode === 'used' ? w.usedPct : 100 - w.usedPct)
export const shownText = (w: UsageWindow, mode: 'used' | 'left'): string => `${shownPct(w, mode)}% ${mode === 'used' ? 'felhasználva' : 'maradt'}`

const LIMIT: Record<string, string> = { '5 óra': '5 órás keret', '7 nap': 'Heti keret' }
export const limitName = (label: string): string => LIMIT[label] ?? label

/** Blue, then amber, then red: it warns before the work stops. */
export const levelOf = (used: number, warn = 70, bad = 90): 'calm' | 'warn' | 'bad' => used >= bad ? 'bad' : used >= warn ? 'warn' : 'calm'
export const LEVEL = { calm: { ring: 'text-live', bar: 'bg-live' }, warn: { ring: 'text-busy', bar: 'bg-busy' }, bad: { ring: 'text-destructive', bar: 'bg-destructive' } } as const

/** Whose numbers they are, or how the first ones come. */
export const SOURCE: Record<ProviderUsage['provider'], { measured: string; none: string }> = {
  claude: { measured: 'A Claude Code méri, az itt nyitott Claude-terminálokból.', none: 'Még nincs mérés. Egy itt nyitott Claude-terminál első válasza után jelenik meg.' },
  codex: { measured: 'A Codex helyi naplójából.', none: 'Még nincs mérés. A Codex első futása után jelenik meg.' }
}
export const STATE_TEXT: Record<ProviderUsage['state'], string> = {
  ok: '', limited: 'Elérte a keretet', 'signed-out': 'Nincs bejelentkezve', 'not-installed': 'Nincs telepítve', unavailable: 'Nincs helyi adat'
}
/** A limit that was reached and has renewed since holds nobody back. */
export const stateOf = (u: ProviderUsage, now = Date.now()): ProviderUsage['state'] =>
  u.state === 'limited' && u.windows.length > 0 && !u.windows.some((w) => w.usedPct >= 100 && !isOver(w, now)) ? 'ok' : u.state
