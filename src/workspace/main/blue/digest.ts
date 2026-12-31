// The morning summary, from facts the app has; nothing is made up. It is for the owner's screen only: titles and goals
// in it may be strangers' words, so they are short, quoted, secrets hidden, and never an instruction.
import { endedAt, runTitle, waitsForLook } from '../../timed-drafts'
import type { BlueAsk, BlueRun, BlueSuggestion, BlueWaiting } from '../../types'
import { oneLine, visible } from './logic'
import { hideSecrets } from './machine'
import { pendingToday, type Schedule } from './schedule'

export type DigestKind = 'orders' | 'run' | 'draft' | 'failed' | 'ask' | 'agent' | 'schedule' | 'suggestion'
/** id: what a click opens (a run, ask, agent, schedule or suggestion; 'orders' for the orders page). */
export interface DigestItem { id: string; kind: DigestKind; text: string }
/** A part with nothing in it is absent. */
export interface Digest { done?: DigestItem[]; waiting?: DigestItem[]; next?: DigestItem[] }
export interface DigestFacts {
  now: Date
  /** When the last summary was shown; null: the last day counts. */
  since: Date | null
  /** The running one and the past ones. */
  runs: BlueRun[]
  asks: BlueAsk[]
  agents: BlueWaiting[]
  suggestions: BlueSuggestion[]
  schedules: Schedule[]
  /** New orders since the last summary, only when the caller knows it. */
  orders?: number
}

export const DONE_MAX = 10
export const NEXT_MAX = 3
const DAY_MS = 24 * 3_600_000

const quoted = (t: string): string => {
  const plain = oneLine(visible(hideSecrets(t))).trim()
  return `„${plain.length > 80 ? `${plain.slice(0, 79)}…` : plain}”`
}
const two = (n: number): string => String(n).padStart(2, '0')

export function digest(facts: DigestFacts): Digest {
  const since = facts.since?.getTime() ?? facts.now.getTime() - DAY_MS
  const recent = facts.runs.map((r) => ({ r, at: endedAt(r) })).filter((x) => x.at > since).sort((a, b) => b.at - a.at)

  // A draft made while nobody was there waits for the owner, also when the run did not get to its end; looked at or taken back, it is only a run.
  const unseen = (r: BlueRun): boolean => r.state !== 'running' && waitsForLook(r)
  const failures = (r: BlueRun): DigestItem[] => {
    const steps = (r.plan?.steps ?? []).filter((s) => s.state === 'failed' || s.check?.ok === false)
    const tasks = (r.tasks ?? []).filter((t) => t.own && t.kind === 'computer' && !r.plan?.steps.some((s) => s.agent === t.agent))
    const solo = tasks.filter((t, i) => t.state === 'failed' && !tasks.slice(i + 1).some((next) => next.agent === t.agent && next.pid === t.pid && next.state === 'done'))
    return [
      ...steps.map((s): DigestItem => ({ id: r.id, kind: 'failed', text: `Nem sikerült egy lépés: ${quoted(s.name)} (${quoted(r.plan!.title)})` })),
      ...solo.map((t): DigestItem => ({ id: r.id, kind: 'failed', text: `Nem sikerült a feladat: ${quoted(t.name)}` }))
    ]
  }
  const failed = recent.flatMap(({ r }) => failures(r))
  const done: DigestItem[] = recent.filter((x) => x.r.state === 'finished' && !unseen(x.r) && !failed.some((f) => f.id === x.r.id)).slice(0, DONE_MAX)
    .map(({ r }) => ({ id: r.id, kind: 'run', text: `${r.survey ? 'Körülnéztem' : 'Elkészült'}: ${quoted(r.scheduled ? runTitle(r) : r.goal)}` }))
  if (facts.orders !== undefined && Number.isInteger(facts.orders) && facts.orders > 0) done.unshift({ id: 'orders', kind: 'orders', text: `Új rendelés: ${facts.orders}` })

  // What was made in the night, what needs an answer, then what waits at another agent, then what went wrong.
  const waiting: DigestItem[] = [
    ...recent.filter((x) => unseen(x.r)).map(({ r }): DigestItem => ({ id: r.id, kind: 'draft', text: `${r.state === 'finished' ? 'Vázlat kész, nézd át' : 'Félbemaradt vázlat, nézd át'}: ${quoted(runTitle(r))}` })),
    ...facts.asks.map((a): DigestItem => ({ id: a.id, kind: 'ask', text: `Jóváhagyásra vár: ${quoted(a.kind === 'message' ? `üzenet neki: ${a.to}` : a.title)}` })),
    ...facts.agents.map((a): DigestItem => ({ id: a.id, kind: 'agent', text: `${a.kind === 'permission' ? 'Engedélyt kér' : 'Kérdez'}: ${quoted(a.title)}` })),
    ...failed
  ]

  // Next: what runs by itself today, earliest first; then the suggestions, newest first.
  const next: DigestItem[] = [
    ...pendingToday(facts.schedules, facts.now).map(({ schedule, at }): DigestItem => ({ id: schedule.id, kind: 'schedule', text: `Ma ${two(at.getHours())}:${two(at.getMinutes())}: ${quoted(schedule.title)}` })),
    ...[...facts.suggestions].sort((a, b) => b.at.localeCompare(a.at)).map((s): DigestItem => ({ id: s.id, kind: 'suggestion', text: `Javaslat: ${quoted(s.title)}` }))
  ].slice(0, NEXT_MAX)

  return { ...(done.length ? { done } : {}), ...(waiting.length ? { waiting } : {}), ...(next.length ? { next } : {}) }
}
