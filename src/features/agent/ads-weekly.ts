// Weekly Google Ads review: an unattended READ-scope agent run + the scheduler that decides when it is due.
// Electron-free (everything is injected) so both parts are testable. Read scope means every execute=true is auto-denied
// by the session policy; on top of that this runner denies any permission prompt, since nobody is there to answer.
import { notificationBody, parseProposalCount, WEEKLY_PROMPT } from './ads-logic'
import { isRunDue, type WeeklySchedule } from './ads-schedule-logic'
import { safeSummaryText, type WeeklyState, type WeeklyStore, type WeeklySummary } from './ads-weekly-store'
import type { AgentSession } from './types'

export type WeeklyResult = { ok: true; summary: WeeklySummary } | { ok: false; reason: string }

export const WEEKLY_TIMEOUT_MS = 8 * 60_000

export async function runWeeklyReview(opts: {
  /** null = the adapter / token is missing. */
  createSession: () => AgentSession | null | Promise<AgentSession | null>
  now?: () => number
  timeoutMs?: number
}): Promise<WeeklyResult> {
  const session = await opts.createSession()
  if (!session) return { ok: false, reason: 'Az agent nem indítható (adapter vagy párosítás hiányzik).' }
  const now = opts.now ?? Date.now
  let text = ''
  let reason: string | null = null
  let finish: () => void = () => {}
  const finished = new Promise<void>((resolve) => { finish = resolve })
  session.onEvent((event) => {
    switch (event.type) {
      case 'text':
        if (event.role === 'agent') text += event.text
        break
      case 'permission':
        session.respondPermission(event.id, false) // unattended: never approve anything
        break
      case 'status':
        if (event.state === 'needs-login') { reason = 'A Claude Code nincs bejelentkezve.'; finish() }
        else if (event.state === 'missing-adapter') { reason = 'A Claude Code adapter nem található.'; finish() }
        else if (event.state === 'not-paired') { reason = 'Nincs párosított Haszno-fiók.'; finish() }
        else if (event.state === 'error') { reason = event.message ? `Az agent hibát jelzett: ${event.message.split('\n')[0]}` : 'Az agent hibát jelzett.'; finish() }
        break
      case 'turn-end':
        if (event.stopReason !== 'end_turn') reason = `A kör nem fejeződött be (${event.stopReason}).`
        finish()
        break
    }
  })
  const timer = setTimeout(() => { reason ??= 'Időtúllépés.'; session.cancel(); finish() }, opts.timeoutMs ?? WEEKLY_TIMEOUT_MS)
  try {
    // A stalled adapter start must not block the scheduler: the timeout's `finished` wins the race.
    const started = session.start()
    started.catch(() => {})
    await Promise.race([started, finished])
    if (reason) return { ok: false, reason }
    if (session.state !== 'ready') {
      if (!reason) reason = 'Az agent nem indult el.'
      return { ok: false, reason }
    }
    void session.prompt(WEEKLY_PROMPT)
    await finished
    if (reason) return { ok: false, reason }
    const clean = safeSummaryText(text.trim())
    if (!clean) return { ok: false, reason: 'Az agent nem adott összefoglalót.' }
    return { ok: true, summary: { text: clean, at: now(), count: parseProposalCount(clean) } }
  } catch {
    return { ok: false, reason: reason ?? 'Az áttekintés váratlanul megszakadt.' }
  } finally {
    clearTimeout(timer)
    session.dispose()
  }
}

export type GateResult = { ok: true } | { ok: false; reason: string }

export interface SchedulerDeps {
  now(): Date
  schedule(): WeeklySchedule
  store: WeeklyStore
  /** Signed in + paired + Google Ads available. A failing gate skips silently (reason is recorded for Diagnosztika). */
  gate(): Promise<GateResult>
  run(): Promise<WeeklyResult>
  notify(summary: WeeklySummary): void
  log(message: string): void
}

/** check() is called on start, on wake/resume and on a timer; it runs at most one review per call and never overlaps itself. */
export function createWeeklyScheduler(deps: SchedulerDeps): { check(): Promise<'ran' | 'skipped' | 'not-due' | 'busy'> } {
  let running = false
  return {
    async check() {
      if (running) return 'busy'
      const schedule = deps.schedule()
      if (!schedule.enabled) {
        // Switched off: forget the baseline so switching on again does not trigger a stale catch-up run.
        if (deps.store.get().lastRunAt !== null) deps.store.update({ lastRunAt: null, lastFailedAt: null })
        return 'not-due'
      }
      const now = deps.now()
      let state: WeeklyState = deps.store.get()
      if (state.lastRunAt === null) {
        // First time switched on: the next scheduled slot is the first run, no immediate catch-up.
        deps.store.update({ lastRunAt: now.getTime() })
        return 'not-due'
      }
      if (!isRunDue({ now, schedule, lastRunAt: state.lastRunAt, lastFailedAt: state.lastFailedAt })) return 'not-due'
      running = true
      try {
        const gate = await deps.gate()
        if (!gate.ok) {
          deps.store.update({ note: { at: now.getTime(), text: `Kihagyva: ${gate.reason}` } })
          return 'skipped'
        }
        const result = await deps.run()
        state = deps.store.get()
        if (!result.ok) {
          deps.log(`A heti Google Ads áttekintés nem sikerült: ${result.reason}`)
          deps.store.update({ lastFailedAt: now.getTime(), note: { at: now.getTime(), text: `Sikertelen: ${result.reason}` } })
          return 'skipped'
        }
        // lastRunAt moves to "now": all missed weeks are covered by this single run.
        deps.store.update({ lastRunAt: result.summary.at, lastFailedAt: null, summary: result.summary, note: { at: result.summary.at, text: `Lefutott: ${notificationBody(result.summary.count)}` } })
        deps.notify(result.summary)
        return 'ran'
      } finally {
        running = false
      }
    },
  }
}
