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

const PULL: Record<BlueWorkPull['state'], string> = { open: 'nyitva', draft: 'vázlat', merged: 'beolvasztva', closed: 'lezárva' }
const CHECKS: Record<BlueWorkPull['checks'], string> = { passed: 'az ellenőrzések zöldek', failed: 'hibás ellenőrzés', pending: 'az ellenőrzések még futnak', 'no-checks': '' }

/** "#91 · vázlat · hibás ellenőrzés"; of a pull request that is over, the checks say nothing any more. */
export const pullWords = (p: BlueWorkPull): string =>
  [`#${p.number}`, PULL[p.state], (p.state === 'open' || p.state === 'draft') && CHECKS[p.checks]].filter(Boolean).join(' · ')

/** The address is put together here, so nothing but a pull request on GitHub can be opened. null: not such a name or number. */
export const pullUrl = (p: BlueWorkPull): string | null =>
  /^[A-Za-z0-9][\w-]*\/(?!\.+$)[\w.-]+$/.test(p.repo) && Number.isSafeInteger(p.number) && p.number > 0 ? `https://github.com/${p.repo}/pull/${p.number}` : null

const count = (n: number): string => n.toLocaleString('hu-HU')
/** The added and the removed lines as shown and as read out; null when there are none. */
export function linesOf(w: BlueWork): { added: string; removed: string; spoken: string } | null {
  if (!w.added && !w.removed) return null
  // U+2212: the minus sign, as wide as the plus.
  return { added: `+${count(w.added)}`, removed: `−${count(w.removed)}`, spoken: `${count(w.added)} új sor, ${count(w.removed)} törölt sor` }
}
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
