// Does an agent seem stuck? Judged from looks at it every few seconds. Nothing of its screen goes into what is said:
// a screen is a stranger's text.
export interface Look { at: number; state: string; /** The last lines of the panel. */ screen: string; changed?: number }
export interface Stuck { kind: 'repeat' | 'quiet' | 'waiting'; /** For the owner. */ text: string; /** For BLUE. */ line: string }

export const QUIET_MS = 10 * 60_000
export const WAITING_MS = 20 * 60_000
export const REPEATS = 3
/** After a longer gap (the computer slept, nobody looked) the time in between does not count. */
const GAP_MS = 5 * 60_000
const AGENTS = 100
const LINES = 80

const SPINNER = /^\s*[\u2800-\u28ff✢✳✶✻✽·∗*]\s/
/** The line under work in progress and the frame of the input box: they move or stand by themselves. */
const CHROME = /esc to interrupt|shift\+tab|\? for shortcuts|context left|^\s*[╭╰│─━]/i
const TOOL = /^\s*(?:[⏺●•]\s|\$\s)/
const COMMAND = /^\s*(?:[⏺●•]\s*(?:Bash\(|Ran\s)|\$\s)/
const EDIT = /^\s*[⏺●•]\s*(?:Edit|Update|Write|MultiEdit|Edited|Added|Deleted)\b/
const ERROR = /\b(?:error|failed|failure|exception|traceback|panic|not found|no such file|ENOENT|EACCES)\b|[✖✗]/i
const NO_ERROR = /\b(?:0|no) (?:errors?|fail(?:ed|ures?)?)\b|\b(?:errors?|fail(?:ed|ures)?):? 0\b/i

/** Without what changes by itself: spinners, clocks, durations, counters. Other numbers stay: line 12 is not line 40. */
export const still = (line: string): string => line
  .replace(SPINNER, '')
  .replace(/[\u2800-\u28ff]/g, '')
  .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, '')
  .replace(/\b\d+(?:[.,]\d+)?\s?(?:ms|s|sec|m|min|h)\b/g, '')
  .replace(/[↑↓]?\s*\b\d+(?:[.,]\d+)?\s?k?\s?tokens?\b/gi, '')
  .replace(/\b\d+(?:[.,]\d+)?\s?%/g, '')
  .replace(/\b\d+\s?\/\s?\d+\b/g, '')
  .replace(/\s+/g, ' ')
  .trim()

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

/** Errors count once per tool call; a command counts again only while nothing was edited in between. */
function repeats(lines: string[]): { again: Set<number>; present: Set<number> } {
  const present = new Set<number>()
  const again = new Set<number>()
  const errors = new Map<number, Set<number>>()
  const commands = new Map<number, number>()
  let block = 0
  for (const raw of lines) {
    if (TOOL.test(raw)) block++
    if (EDIT.test(raw)) { commands.clear(); continue }
    const line = still(raw)
    if (line.length < 8) continue
    const key = hash(line)
    if (COMMAND.test(raw)) {
      present.add(key)
      const n = (commands.get(key) ?? 0) + 1
      commands.set(key, n)
      if (n >= REPEATS) again.add(key)
    } else if (ERROR.test(line) && !NO_ERROR.test(line)) {
      present.add(key)
      const blocks = errors.get(key) ?? new Set<number>()
      errors.set(key, blocks.add(block))
      if (blocks.size >= REPEATS) again.add(key)
    }
  }
  return { again, present }
}

const SAY: Record<Stuck['kind'], Stuck> = {
  repeat: { kind: 'repeat', text: 'Körbejárhat: ugyanaz a hiba vagy parancs legalább háromszor jött elő.', line: 'Seems stuck: the same error or the same command came up three times or more.' },
  quiet: { kind: 'quiet', text: 'Elakadhatott: dolgozik, de 10 perce semmi nem változik a képernyőjén.', line: 'Seems stuck: it says it is working, but its screen has not changed for 10 minutes.' },
  waiting: { kind: 'waiting', text: '20 perce rád vár a válaszoddal.', line: 'It has been waiting for the owner for 20 minutes.' }
}

interface Seen { at: number; state: string; screen: number; changed: number | undefined; since: number; told: Set<Stuck['kind']>; looped: Set<number>; now: Stuck | null }

export function createStuck(): {
  /** The reason, only the first time it shows; null otherwise. */
  look(id: string, look: Look): Stuck | null
  /** What holds now, for the screen "Gépem". */
  current(id: string): Stuck | null
  forget(id: string): void
  size(): number
} {
  const agents = new Map<string, Seen>()
  return {
    look(id, { at, state, screen, changed }) {
      const lines = screen.split('\n').slice(-LINES)
      const print = hash(lines.filter((l) => !CHROME.test(l) && !SPINNER.test(l)).map(still).filter(Boolean).join('\n'))
      let seen = agents.get(id)
      const moved = !seen || seen.state !== state || seen.screen !== print || (changed !== undefined && seen.changed !== undefined && seen.changed !== changed)
      if (!seen) seen = { at, state, screen: print, changed, since: at, told: new Set(), looped: new Set(), now: null }
      else if (moved || at - seen.at > GAP_MS) {
        if (moved) { seen.told.delete('quiet'); seen.told.delete('waiting') }
        seen.since = at
      }
      Object.assign(seen, { at, state, screen: print, changed: changed ?? seen.changed })
      // The oldest look goes first.
      agents.delete(id)
      agents.set(id, seen)
      if (agents.size > AGENTS) agents.delete(agents.keys().next().value!)

      const { again, present } = state === 'working' ? repeats(lines) : { again: new Set<number>(), present: new Set<number>() }
      // A loop is over when its line is gone from the screen, not when the count dips as it scrolls.
      if (state === 'working') for (const key of seen.looped) if (!present.has(key)) seen.looped.delete(key)
      const fresh = [...again].filter((key) => !seen.looped.has(key))
      for (const key of fresh) seen.looped.add(key)

      const idle = at - seen.since
      const kind: Stuck['kind'] | null = again.size ? 'repeat'
        : state === 'working' && idle >= QUIET_MS ? 'quiet'
        : (state === 'question' || state === 'permission') && idle >= WAITING_MS ? 'waiting' : null
      seen.now = kind ? SAY[kind] : null
      if (kind === 'repeat') return fresh.length ? SAY.repeat : null
      if (!kind || seen.told.has(kind)) return null
      seen.told.add(kind)
      return SAY[kind]
    },
    current: (id) => agents.get(id)?.now ?? null,
    forget: (id) => void agents.delete(id),
    size: () => agents.size
  }
}
