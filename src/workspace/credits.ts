// The shop's Haszno credits as haszno.com's menu shows them (web/src/lib/credits.ts there): how many are left, and how much of the whole is used. Pure.

export interface CreditState {
  /** All that can be spent now. */ total: number
  /** The plan's monthly part; null without a paid plan. renewsAt null: the next month waits for its payment. */ monthly: { renewsAt: string | null } | null
  /** Used since the plan's month began, or without a plan in the last 30 days. null: haszno.com does not tell. */ used: number | null
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const count = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** The answer of GET /api/blue/cloud/credits; null when it is something else. */
export function parseCredits(v: unknown): CreditState | null {
  if (!isObject(v) || !count(v.total) || (v.monthly !== null && !isObject(v.monthly))) return null
  const renewsAt = v.monthly?.renewsAt
  return {
    total: Math.max(0, v.total),
    monthly: v.monthly && { renewsAt: typeof renewsAt === 'string' && Number.isFinite(Date.parse(renewsAt)) ? renewsAt : null },
    used: isObject(v.period) && count(v.period.used) ? Math.max(0, v.period.used) : null
  }
}

/** Of the whole (used and left) so many percent: 1 at the first credit used, 100 only when none is left. null: not known, or there is no whole. */
export function usedPct({ used, total }: CreditState): number | null {
  if (used === null) return null
  if (!used) return total ? 0 : null
  return total ? Math.min(99, Math.max(1, Math.round((used / (used + total)) * 100))) : 100
}

export const creditNumber = (n: number): string => n.toLocaleString('hu-HU', { useGrouping: 'always', maximumFractionDigits: 0 } as unknown as Intl.NumberFormatOptions)

const LOW = new Set([2, 3, 6, 8, 13, 16, 18, 20, 23, 26, 28, 30])
/** „jan. 27-én” */
export function onDay(iso: string): string {
  const date = new Date(iso), day = date.getDate()
  return `${date.toLocaleDateString('hu-HU', { month: 'short' })} ${day}-${day === 1 ? 'jén' : LOW.has(day) ? 'án' : 'én'}`
}

/** The lines under the number, in the words of the website. */
export function creditLines(c: CreditState): string[] {
  const pct = usedPct(c)
  if (pct === null && !c.monthly) return ['BLUE-ra, reelsre és az Adat-APIra']
  return [
    ...(pct === null ? [] : [`${c.monthly ? `${pct}% elfogyott` : `30 nap alatt ${pct}% fogyott el`}, ${100 - pct}% megvan`]),
    ...(c.monthly ? [c.monthly.renewsAt ? `A havi rész ${onDay(c.monthly.renewsAt)} újul meg` : 'A csomagod díja még nincs rendezve'] : [])
  ]
}
