// Small JSON state for the weekly Google Ads review (userData/ads-weekly.json): last run, last skip reason, last summary.
// Text only — never tokens. Summaries are redacted and capped before they are written.
import * as fs from 'node:fs'
import { redact } from '../diagnostics-logic'

export interface WeeklySummary { text: string; at: number; count: number }
export interface WeeklyState {
  lastRunAt: number | null
  lastFailedAt: number | null
  /** Last time a due run was skipped or failed, and why (shown in Diagnosztika). */
  note: { at: number; text: string } | null
  summary: WeeklySummary | null
}

export const EMPTY_WEEKLY_STATE: WeeklyState = { lastRunAt: null, lastFailedAt: null, note: null, summary: null }
const MAX_SUMMARY = 8000

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export function parseWeeklyState(raw: unknown): WeeklyState {
  const r = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const note = r.note && typeof r.note === 'object' ? r.note as Record<string, unknown> : null
  const sum = r.summary && typeof r.summary === 'object' ? r.summary as Record<string, unknown> : null
  return {
    lastRunAt: num(r.lastRunAt),
    lastFailedAt: num(r.lastFailedAt),
    note: note && num(note.at) !== null && typeof note.text === 'string' ? { at: num(note.at)!, text: note.text.slice(0, 300) } : null,
    summary: sum && num(sum.at) !== null && typeof sum.text === 'string'
      ? { text: sum.text.slice(0, MAX_SUMMARY), at: num(sum.at)!, count: Math.max(0, Math.min(999, Math.trunc(num(sum.count) ?? 0))) }
      : null,
  }
}

export function safeSummaryText(text: string): string {
  return redact(text).slice(0, MAX_SUMMARY)
}

export interface WeeklyStore {
  get(): WeeklyState
  update(patch: Partial<WeeklyState>): WeeklyState
}

export function createWeeklyStore(file: string): WeeklyStore {
  let current: WeeklyState
  try {
    current = parseWeeklyState(JSON.parse(fs.readFileSync(file, 'utf8')))
  } catch {
    current = { ...EMPTY_WEEKLY_STATE }
  }
  return {
    get: () => current,
    update(patch) {
      current = { ...current, ...patch }
      try {
        fs.writeFileSync(file, JSON.stringify(current, null, 2), { mode: 0o600 })
      } catch {
        /* non-fatal: keeps working in memory */
      }
      return current
    },
  }
}
