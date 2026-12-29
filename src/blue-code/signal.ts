// What reaches the owner who looks at another window: the bell, and a word in the title of this one.
import type { CodeScreen } from '../workspace/main/blue/control'

/** Shorter work than this ends while the owner still looks. */
const LONG_MS = 10_000
/** Not two for the same moment. */
const APART_MS = 3000

/** Who has pressed a key so lately is still here, also where the terminal does not tell. */
const HERE_MS = 5000

/** Never a word of the conversation: a title is seen in the list of windows, and in a shared screen. */
export const titleOf = (s: CodeScreen | null, away: boolean): string => away || !s || s.state === 'none' || s.state === 'stopped' ? 'BLUE'
  : s.asks.length ? '! BLUE rád vár'
  : s.trouble === 'signin' ? '! BLUE nincs bejelentkezve'
  : s.trouble === 'limit' ? '! BLUE kerete elfogyott'
  : s.trouble ? '! BLUE hibával leállt'
  : s.state === 'waiting' ? '! BLUE rád vár' : s.state === 'running' ? 'BLUE dolgozik' : '✓ BLUE kész'

/** Ring for a new approval, a failure or the end of longer work. Never at the first look. */
export function createBell(): (s: CodeScreen, now: number, /** null: the terminal does not tell. */ looked: boolean | null, /** When a key was last pressed. */ pressed?: number) => boolean {
  let before: Pick<CodeScreen, 'run' | 'asks' | 'turnKey' | 'state'> | null = null, last = -Infinity
  let since: number | null = null, failed: CodeScreen['trouble']
  /** After a recent key, wait only while the same event still matters. */
  let due: { at: number; asks: readonly string[] } | { at: number; failure: boolean } | null = null
  return (s, now, looked, pressed = -Infinity) => {
    const works = s.state === 'running', was = before?.run === s.run ? before : null
    before = { run: s.run, asks: s.asks, turnKey: s.turnKey, state: s.state }
    const trouble = s.state === 'none' || s.state === 'stopped' ? undefined : s.trouble
    // The marker can change on completion too. Only fresh work clears a failed turn.
    if (!was || (failed && works && !trouble && (was.state !== 'running' || !s.turnKey || was.turnKey !== s.turnKey))) {
      failed = undefined
      since = null
      due = null
    }
    const failure = !!trouble && !s.asks.length && trouble !== failed
    if (!s.asks.length && trouble) failed = trouble
    const done = !failed && !s.asks.length && (s.state === 'finished' || s.state === 'waiting')
    const over = done && since !== null && now - since >= LONG_MS
    // An approval pauses work without restarting the clock.
    since = !trouble && (works || s.asks.length) ? since ?? now : null
    if (!was) return false
    const fresh = s.asks.filter((a) => !was.asks.includes(a)), more = s.asks.length > was.asks.length
    if (fresh.length || more) due = { at: now, asks: fresh.length ? fresh : s.asks }
    else if (failure || over) due = { at: now, failure }
    if (!due) return false
    // In front of the owner, or dealt with meanwhile on the phone or in the app.
    const pending = 'asks' in due ? due.asks.some((a) => s.asks.includes(a)) : due.failure ? trouble && !s.asks.length : done
    if (looked === true || pressed > due.at || !pending) { due = null; return false }
    if (looked === null && now - pressed < HERE_MS) return false
    due = null
    if (now - last < APART_MS) return false
    last = now
    return true
  }
}
