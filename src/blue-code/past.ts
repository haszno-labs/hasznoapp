// What was before: the owner's own messages behind ↑, kept from one terminal to the next, and the conversations that are over.
import { appendFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { CodePast } from '../workspace/main/blue/control'
import { hideSecrets, SECRET_WORD } from '../workspace/main/blue/hide'
import { fold } from '../workspace/renderer/shell/model'
import { blue, bold, cyan, dim, fit, oneLine, plain, width } from './text'

const KEPT = 200, LONG = 2000
/** !command, and /teszt with one. */
const isCommand = (text: string): boolean => text.startsWith('!') || /^\/teszt\s/.test(fold(text))

/** On this computer only, and for this user alone. What speaks of a password or a key is not written down, nor is a command, which often holds one.
 *  Other programs of this user can write there too: read back it steers no terminal and is no command. */
export function createTyped(file: string | null): { all(): string[]; add(text: string): void } {
  let last = ''
  return {
    all() {
      if (!file) return []
      try {
        const rows = readFileSync(file, 'utf8').split('\n').filter(Boolean)
        const found = rows.flatMap((r) => { try { const t = JSON.parse(r) as unknown, words = typeof t === 'string' ? plain(t).trim() : ''; return words && !isCommand(words) ? [words] : [] } catch { return [] } }).slice(-KEPT)
        // Two terminals may write at once: only cut when it has grown long, and never half.
        if (rows.length > 2 * KEPT) { writeFileSync(`${file}.new`, found.map((t) => `${JSON.stringify(t)}\n`).join(''), { mode: 0o600 }); renameSync(`${file}.new`, file) }
        return found
      } catch { return [] }
    },
    add(text) {
      // What could not go and is sent again stands there once.
      if (!file || !text || text === last || text.length > LONG || isCommand(text) || SECRET_WORD.test(text) || hideSecrets(text) !== text) return
      last = text
      try { appendFileSync(file, `${JSON.stringify(text)}\n`, { mode: 0o600 }) } catch { /* It is there until this terminal is closed. */ }
    }
  }
}

const day = new Intl.DateTimeFormat('hu', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
export const when = (at: string): string => Number.isNaN(Date.parse(at)) ? '' : day.format(Date.parse(at))
export function pastRows(list: readonly CodePast[], columns: number): string[] {
  const first = String(list.length).length + 1, times = list.map((p) => when(p.at)), wide = Math.max(0, ...times.map(width))
  return [
    bold(blue(fit(`Korábbi beszélgetések · ${list.length}`, columns))),
    ...list.map((p, i) => {
      const mark = p.state === 'finished' ? cyan('✓') : dim('■'), left = columns - first - wide - 6
      return `${dim(`${i + 1}.`.padStart(first))} ${mark} ${dim(times[i]!.padEnd(wide))}${left > 5 ? `  ${fit(oneLine(p.first) || 'Üres beszélgetés', left)}` : ''}`
    }),
    dim(fit('Megnyitás: /korabbi 1', columns))
  ]
}
