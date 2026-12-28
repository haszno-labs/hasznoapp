// Words, order and numbers of the "Munkamenetek" screen; no React here.
import type { BlueWork, BlueWorkPull } from '../../types'
import { clock } from './model'
import { dayLabel } from './timelineDays'

const RANK: Record<BlueWork['state'], number> = { waiting: 0, working: 1, idle: 2, closed: 3 }
const madeOf = (w: BlueWork): number => (w.madeAt && Date.parse(w.madeAt)) || 0

/**
 * What waits for the owner first, then what works, is idle, is closed; the newest first in each.
 * held: the ids as they stood when a row was opened. While it is open nothing changes its place, and what is new goes to the end.
 */
export function arrange(works: readonly BlueWork[], held: readonly string[] | null): BlueWork[] {
  const sorted = [...works].sort((a, b) => RANK[a.state] - RANK[b.state] || madeOf(b) - madeOf(a))
  if (!held) return sorted
  const place = (w: BlueWork): number => { const i = held.indexOf(w.id); return i < 0 ? held.length : i }
  return sorted.sort((a, b) => place(a) - place(b))
}

export const nameOf = (w: BlueWork): string => w.name.trim() || 'Névtelen munkamenet'
export const branchOf = (w: BlueWork): string => [w.repo, w.branch].filter(Boolean).join(' · ')

const PULL: Record<BlueWorkPull['state'], string> = { open: 'Nyitva', draft: 'Vázlat', merged: 'Beolvasztva', closed: 'Lezárva' }
const CHECKS: Record<BlueWorkPull['checks'], string> = { passed: 'Az ellenőrzések zöldek', failed: 'Hibás ellenőrzés', pending: 'Az ellenőrzések még futnak', 'no-checks': '' }

/** "#91 · Vázlat"; the colour of its icon says the same. */
export const pullWords = (p: BlueWorkPull): string => `#${p.number} · ${PULL[p.state]}`
/** What the checks say, in words; null when there are none, or the pull request is over and they say nothing any more. */
export const checksOf = (p: BlueWorkPull): { state: 'passed' | 'failed' | 'pending'; text: string } | null =>
  p.checks === 'no-checks' || (p.state !== 'open' && p.state !== 'draft') ? null : { state: p.checks, text: CHECKS[p.checks] }

/** How it stands, in the words of the row and as the signs (marks.tsx) know it. */
export const STATE: Record<BlueWork['state'], { word: string; sign: string }> = {
  waiting: { word: 'Rád vár', sign: 'question' }, working: { word: 'Dolgozik', sign: 'working' }, idle: { word: 'Tétlen', sign: 'idle' }, closed: { word: 'Lezárva', sign: 'stopped' }
}

/** The address is put together here, so nothing but a pull request on GitHub can be opened. null: not such a name or number. */
export const pullUrl = (p: BlueWorkPull): string | null =>
  /^[A-Za-z0-9][\w-]*\/(?!\.+$)[\w.-]+$/.test(p.repo) && Number.isSafeInteger(p.number) && p.number > 0 ? `https://github.com/${p.repo}/pull/${p.number}` : null

const count = (n: number): string => n.toLocaleString('hu-HU')
export const uncommittedOf = (w: BlueWork): string => w.uncommitted > 0 ? `${count(w.uncommitted)} fájl nincs commitolva` : ''
/** Where there are no lines to show; "none yet" only when git has said so. */
export const quietOf = (w: BlueWork): string => uncommittedOf(w) || (w.looked ? 'még nincs' : 'még nem látszik')
export const filesOf = (w: BlueWork): string => w.files > 0 ? `${count(w.files)} fájl` : ''

/** "Ma, 13:45", "december 22., kedd, 8:05"; empty when it is not known. */
export function startedAt(iso: string | null, now: Date): string {
  const at = new Date(iso ?? NaN)
  return Number.isNaN(at.getTime()) ? '' : `${dayLabel(at, now)}, ${clock(at.toISOString())}`
}

/** What stays in a field after its words were sent: what was written since the press is the next task. */
export const leftOver = (now: string, sent: string): string => now === sent ? '' : now

export const countOf = (works: readonly BlueWork[], state: BlueWork['state']): number => works.filter((w) => w.state === state).length
