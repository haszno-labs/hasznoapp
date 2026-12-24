// What the follower and the "Gépem" screen see of an agent beside its state: whether it seems stuck, and the last thing
// it said. A screen is a stranger's text: it is shown to the owner only, secrets hidden.
import { oneLine, visible } from './logic'
import { hideSecrets } from './machine'
import { createStuck, type Stuck } from './stuck'

const FRESH_MS = 15_000
const AT_ONCE = 3
const LINE_MAX = 160
/** The input box, its frame, spinners and the hints under them say nothing about the work. */
const CHROME = /esc to interrupt|shift\+tab|\? for shortcuts|context left|⏵⏵|^\s*[╭╰│─━╌❯›>]|^\s*[\u2800-\u28ff✢✳✶✻✽·∗*]\s/i

const OPTION = /^\s*(?:[❯›]\s*)?\d+\.\s/
const MARKED = /^\s*[❯›]\s*\d+\.\s/
/** A line that explains the option above it. */
const MORE = /^\s{4,}\S/
const BULLET = /^\s*[⏺●•⎿]\s*/
const LIST = /^\s*(?:[-*]|\d+[.)])\s/
const says = (l: string): boolean => /\p{L}/u.test(l) && !CHROME.test(l)

const lastWhere = (list: string[], fits: (l: string) => boolean): number => {
  for (let i = list.length - 1; i >= 0; i--) if (fits(list[i])) return i
  return -1
}

/** The line above the numbered menu that is open on the screen, or -1. */
function question(lines: string[]): number {
  const bare = lines.map((l) => l.replace(/^\s*│ ?|\s*│\s*$/g, ''))
  // A menu has one marked option among at least two; a numbered list in a text has no mark.
  let i = lastWhere(bare, (l) => MARKED.test(l))
  if (i < 0) return -1
  let count = 1
  for (let n = i + 1; n < bare.length && (OPTION.test(bare[n]) || MORE.test(bare[n])); n++) if (OPTION.test(bare[n])) count++
  while (i > 0 && (OPTION.test(bare[i - 1]) || MORE.test(bare[i - 1]))) if (OPTION.test(bare[--i])) count++
  return count < 2 ? -1 : lastWhere(bare.slice(0, i), (l) => /\p{L}/u.test(l))
}

export function lastLine(screen: string): string {
  const lines = hideSecrets(visible(screen)).split('\n')
  let at = question(lines)
  let text = at < 0 ? '' : lines[at].replace(/^\s*│|│\s*$/g, '')
  if (at < 0) {
    at = lastWhere(lines, says)
    if (at < 0) return ''
    text = lines[at]
    // A wrapped message: its lines are indented under the one with the sign.
    while (at > 0 && /^\s{2}/.test(lines[at]) && !BULLET.test(lines[at]) && !LIST.test(lines[at]) && says(lines[at - 1])) text = `${lines[--at]} ${text.trim()}`
  }
  const sentence = text.replace(BULLET, '').trim().split(/(?<=[.!?])\s+(?=\p{Lu})/u).at(-1) ?? ''
  return oneLine(sentence).trim().slice(0, LINE_MAX)
}

export function createWatch(deps: { read(id: string): Promise<string>; now(): number }) {
  let stuck = createStuck()
  const lines = new Map<string, { at: number; text: string }>()
  const reading = new Set<string>()
  const keep = (id: string, screen: string): void => void lines.set(id, { at: deps.now(), text: lastLine(screen) })
  return {
    /** For a followed agent. The reason only the first time it shows. */
    async look(id: string, state: string, changed?: number): Promise<Stuck | null> {
      const screen = await deps.read(id).catch(() => null)
      if (screen === null) return null
      keep(id, screen)
      return stuck.look(id, { at: deps.now(), state, screen, ...(changed === undefined ? {} : { changed }) })
    },
    /** Reads a few of those not read lately, without anyone waiting for it. */
    refresh(ids: readonly string[]): void {
      for (const id of lines.keys()) if (!ids.includes(id)) lines.delete(id)
      const old = ids.filter((id) => !reading.has(id) && deps.now() - (lines.get(id)?.at ?? -Infinity) >= FRESH_MS)
        .sort((a, b) => (lines.get(a)?.at ?? 0) - (lines.get(b)?.at ?? 0))
      for (const id of old.slice(0, Math.max(0, AT_ONCE - reading.size))) {
        reading.add(id)
        void deps.read(id).then((screen) => keep(id, screen), () => keep(id, '')).finally(() => reading.delete(id))
      }
    },
    stuck: (id: string): string | undefined => stuck.current(id)?.text,
    last: (id: string): string | undefined => lines.get(id)?.text || undefined,
    forget: (id: string): void => stuck.forget(id),
    clear(): void { stuck = createStuck() }
  }
}
