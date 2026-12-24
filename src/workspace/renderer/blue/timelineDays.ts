// "Idővonal": the runs cut into days, newest first; no React here.
import type { BlueRun } from '../../types'
import { fold } from '../shell/model'
import { STEP } from './fleet'
import { pageName, whoName } from './model'

export interface Happening { key: string; kind: 'save' | 'message' | 'step'; at: string; who: string; text: string }
/** One conversation on one day. last: its newest day, where the summary belongs. */
export interface Talk { run: BlueRun; current: boolean; last: boolean; at: string; events: Happening[] }
export interface Day { key: string; label: string; talks: Talk[] }

const dayKey = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** "Ma", "Tegnap", otherwise "december 22., kedd"; the year only when it is another one. */
export function dayLabel(at: Date, now: Date): string {
  if (dayKey(at) === dayKey(now)) return 'Ma'
  if (dayKey(at) === dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return 'Tegnap'
  return at.toLocaleDateString('hu', { year: at.getFullYear() === now.getFullYear() ? undefined : 'numeric', month: 'long', day: 'numeric', weekday: 'long' })
}

function happenings(run: BlueRun): Happening[] {
  // Plan steps carry no time of their own: they stand where their conversation began.
  const steps = (run.plan?.steps ?? []).map((s, i): Happening => ({ key: `step-${i}`, kind: 'step', at: run.createdAt, who: s.name, text: `Terv ${i + 1}. lépése: ${STEP[s.state].word}` }))
  const seen: Record<string, number> = {}
  const said = run.messages.flatMap((m, i): Happening[] => {
    // The request itself is already the conversation's title.
    if (i === 0 && m.kind === 'message' && m.to === 'blue' && m.text === run.goal) return []
    const id = `${m.at}-${m.from}-${m.to}-${m.kind}`
    const key = `${id}-${seen[id] = (seen[id] ?? 0) + 1}`
    return [m.kind === 'save'
      ? { key, kind: 'save', at: m.at, who: whoName(run, m.from), text: `Vázlatot mentett: ${pageName(/^[a-z0-9][a-z0-9-]*$/.test(m.text) ? m.text : 'home')}` }
      : { key, kind: 'message', at: m.at, who: `${whoName(run, m.from)} → ${whoName(run, m.to)}`, text: m.text }]
  })
  return [...steps, ...said]
}

/** Every word of the query must be found. A hit in the goal or summary keeps the whole conversation, otherwise only the hits stay. */
export function timeline(run: BlueRun | null, past: readonly BlueRun[], query: string, now = Date.now()): Day[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  const has = (text: string): boolean => { const t = fold(text); return words.every((w) => t.includes(w)) }
  const today = new Date(now)
  const days = new Map<string, Day>()
  for (const r of run ? [run, ...past] : past) {
    const all = happenings(r)
    const whole = has(`${r.goal} ${r.summary ?? ''}`)
    const events = whole ? all : all.filter((e) => has(`${e.who} ${e.text}`))
    if (!whole && !events.length) continue
    const byDay = new Map<string, { date: Date; events: Happening[] }>()
    const add = (iso: string, event?: Happening): void => {
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return
      const key = dayKey(date)
      const d = byDay.get(key) ?? { date, events: [] }
      byDay.set(key, d)
      if (event) d.events.push(event)
    }
    if (whole) add(r.createdAt)
    for (const e of events) add(e.at, e)
    const newest = [...byDay.keys()].sort().pop()
    for (const [key, d] of byDay) {
      const day = days.get(key) ?? { key, label: dayLabel(d.date, today), talks: [] }
      days.set(key, day)
      d.events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
      day.talks.push({ run: r, current: r === run, last: key === newest, at: d.events[d.events.length - 1]?.at ?? r.createdAt, events: d.events })
    }
  }
  const out = [...days.values()].sort((a, b) => b.key.localeCompare(a.key))
  for (const d of out) d.talks.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  return out
}
