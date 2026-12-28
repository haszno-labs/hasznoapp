// What reaches the owner who looks at another window: the bell, and a word in the title of this one.
import type { CodeScreen } from '../workspace/main/blue/control'

/** Shorter work than this ends while the owner still looks. */
const LONG_MS = 10_000
/** Not two for the same moment. */
const APART_MS = 3000

/** Never a word of the conversation: a title is seen in the list of windows, and in a shared screen. */
export const titleOf = (s: CodeScreen | null, away: boolean): string => away || !s || s.state === 'none' || s.state === 'stopped' ? 'BLUE'
  : s.asks.length || s.state === 'waiting' ? '! BLUE rád vár' : s.state === 'running' ? 'BLUE dolgozik' : '✓ BLUE kész'

/** Whether this look is worth a bell: something new waits for a yes, or longer work is over. Never at the first look. */
export function createBell(): (s: CodeScreen, now: number, /** null: the terminal does not tell. */ looked: boolean | null) => boolean {
  let before: { run: string | null; asks: readonly string[]; since: number | null } | null = null, last = -Infinity
  return (s, now, looked) => {
    const works = s.state === 'running', was = before?.run === s.run ? before : null
    // While something waits for a yes the work is not over: it goes on afterwards, from the same beginning.
    before = { run: s.run, asks: s.asks, since: works || s.asks.length ? was?.since ?? now : null }
    if (!was) return false
    const over = was.since !== null && before.since === null && (s.state === 'finished' || s.state === 'waiting') && now - was.since >= LONG_MS
    if (!(s.asks.length > was.asks.length || s.asks.some((a) => !was.asks.includes(a)) || over) || looked === true || now - last < APART_MS) return false
    last = now
    return true
  }
}
