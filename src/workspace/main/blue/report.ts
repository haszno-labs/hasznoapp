// What BLUE tells Haszno about its own work, for the team's diagnostics (admin: BLUE diagnosztika): which tool said
// no or failed, and how a run ended. Names and categories only: never a text of the owner, of BLUE or of a page.
// Best effort: a batch that cannot be sent is dropped, and nothing here may slow or fail the work itself.

export type ReportEvent =
  | { kind: 'refused' | 'failed'; target: string; who: 'blue' | 'worker' }
  | { kind: 'run'; target: 'finished' | 'stopped'; who: 'owner' | 'phone' | 'schedule' | 'survey' }

/** As Haszno accepts a name; anything else is not sent at all. */
const NAME = /^[a-z][a-z0-9_]{0,79}$/
/** Haszno takes 20 events a request and 6 requests a minute: what is kept fits into one minute's worth. */
const BATCH = 20
const KEPT = 100
const WAIT_MS = 20_000

export interface Reporter { note(event: ReportEvent): void; flush(): Promise<void> }

export function createReporter(send: (events: ReportEvent[]) => Promise<void>, log: (message: string, err?: unknown) => void = () => undefined): Reporter {
  let waiting: ReportEvent[] = []
  let timer: ReturnType<typeof setTimeout> | null = null
  async function flush(): Promise<void> {
    if (timer) { clearTimeout(timer); timer = null }
    while (waiting.length) {
      const batch = waiting.slice(0, BATCH)
      waiting = waiting.slice(BATCH)
      try { await send(batch) } catch (err) { log('blue: report', err); waiting = []; return }
    }
  }
  return {
    note(event) {
      if (!NAME.test(event.target)) return
      // The newest are kept: a storm of the same refusal must not grow without end.
      waiting = [...waiting, event].slice(-KEPT)
      timer ??= setTimeout(() => { timer = null; void flush() }, WAIT_MS)
      timer.unref()
    },
    flush
  }
}
