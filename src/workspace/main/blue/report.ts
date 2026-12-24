// What BLUE tells Haszno about its own work, for the team's diagnostics (admin: BLUE diagnosztika): which tool said
// no or failed, and how a run ended. Names and categories only: never a text of the owner, of BLUE or of a page.
// Best effort: a batch that cannot be sent is dropped, and nothing here may slow or fail the work itself.
import { isKnownTool } from './logic'

export type ReportEvent =
  | { kind: 'refused' | 'failed'; target: string; who: 'blue' | 'worker' }
  | { kind: 'run'; target: 'finished' | 'stopped'; who: 'owner' | 'phone' | 'schedule' | 'survey' }

/** Haszno takes 20 events a request. */
const BATCH = 20
const KEPT = 100
const WAIT_MS = 20_000
/** Haszno takes 6 requests a minute; one is left free, as two may arrive closer together than they were sent. */
const REQUESTS = 5
const WINDOW_MS = 60_000

/** Haszno's 429: too many requests. */
export class ReportBusy extends Error {}

export interface ReporterDeps {
  /** The active key with its account (the hash, as on the events), read before each request; null without a key. */
  active(): { token: string; account: string } | null
  send(token: string, events: ReportEvent[]): Promise<void>
  log?(message: string, err?: unknown): void
  /** In ms, and never set back: a computer's clock may be. */
  now?(): number
}
export interface Reporter {
  /** account: whose work it was, as a hash. Without one it is not reported. */
  note(account: string | null | undefined, event: ReportEvent): void
  flush(): Promise<void>
}

export function createReporter({ active, send, log = () => undefined, now = () => performance.now() }: ReporterDeps): Reporter {
  let waiting: { account: string; event: ReportEvent }[] = []
  let timer: ReturnType<typeof setTimeout> | null = null
  /** When the requests of the last minute were sent. */
  let sent: number[] = []
  let busyUntil = 0
  function later(ms: number): void {
    timer ??= setTimeout(() => { timer = null; void flush() }, ms)
    timer.unref()
  }
  /** How long until the next request may go. */
  function hold(): number {
    const at = now()
    sent = sent.filter((x) => at - x < WINDOW_MS)
    return Math.max(busyUntil - at, sent.length < REQUESTS ? 0 : sent[0]! + WINDOW_MS - at)
  }
  async function flush(): Promise<void> {
    if (timer) { clearTimeout(timer); timer = null }
    for (;;) {
      // The key may change between two requests. What belongs to another account never goes out with this one's key.
      const key = active()
      waiting = waiting.filter((x) => x.account === key?.account)
      if (!key || !waiting.length) return
      const ms = hold()
      if (ms > 0) return later(Math.ceil(ms))
      const batch = waiting.slice(0, BATCH).map((x) => x.event)
      waiting = waiting.slice(BATCH)
      sent.push(now())
      try { await send(key.token, batch) } catch (err) {
        log('blue: report', err)
        // Too many: only this batch is lost, the rest waits for the next minute.
        if (err instanceof ReportBusy) busyUntil = now() + WINDOW_MS
        else { waiting = []; return }
      }
    }
  }
  return {
    note(account, event) {
      if (!account) return
      // An agent can call any name, and a made-up one could hold anything.
      const safe: ReportEvent = event.kind === 'run' || isKnownTool(event.target) ? event : { ...event, target: 'unknown' }
      // The newest are kept: a storm of the same refusal must not grow without end.
      waiting = [...waiting, { account, event: safe }].slice(-KEPT)
      later(WAIT_MS)
    },
    flush
  }
}
