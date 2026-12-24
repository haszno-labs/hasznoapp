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

export function lastLine(screen: string): string {
  const line = hideSecrets(visible(screen)).split('\n').reverse().find((l) => /\p{L}/u.test(l) && !CHROME.test(l))
  return line ? oneLine(line.replace(/^\s*[⏺●•⎿]\s*/, '')).trim().slice(0, LINE_MAX) : ''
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
