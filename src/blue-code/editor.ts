// The line one writes in: keys in, text and cursor out.
import { plain, split, width } from './text'

export type Key = { text: string } | { paste: string } | { name: 'enter' | 'newline' | 'esc' | 'up' | 'down' | 'left' | 'right' | 'home' | 'end' | 'back' | 'delete' | 'word' | 'all' | 'rest' | 'break' | 'eof' | 'redraw' }
type Name = Extract<Key, { name: string }>['name']

const SEQUENCES: Record<string, Name> = {
  '[A': 'up', '[B': 'down', '[C': 'right', '[D': 'left', 'OA': 'up', 'OB': 'down', 'OC': 'right', 'OD': 'left',
  '[H': 'home', '[F': 'end', 'OH': 'home', 'OF': 'end', '[1~': 'home', '[4~': 'end', '[3~': 'delete', '\r': 'newline', '\n': 'newline', '\x7f': 'word'
}
const CONTROLS: Record<string, Name> = {
  '\r': 'enter', '\n': 'newline', '\x7f': 'back', '\b': 'back', '\x01': 'home', '\x05': 'end', '\x02': 'left', '\x06': 'right',
  '\x10': 'up', '\x0e': 'down', '\x17': 'word', '\x15': 'all', '\x0b': 'rest', '\x03': 'break', '\x04': 'eof', '\x0c': 'redraw'
}
const PASTE = '\x1b[200~', PASTED = '\x1b[201~'

/** Over a slow line one key can come in two pieces: what may still go on is kept, and `flush` says that nothing more came. */
export function createKeys(on: (key: Key) => void): { feed(data: string): void; flush(): void; waits(): boolean } {
  let held = ''
  function read(last: boolean): void {
    while (held) {
      if (held.startsWith(PASTE)) {
        const end = held.indexOf(PASTED)
        if (end < 0) return
        on({ paste: held.slice(PASTE.length, end) })
        held = held.slice(end + PASTED.length)
        continue
      }
      if (held[0] === '\x1b') {
        const m = /^\x1b(\[[0-?]*[ -/]*[@-~]|O[A-Z]|[\r\n\x7f])/.exec(held)
        if (m) {
          held = held.slice(m[0].length)
          const name = SEQUENCES[m[1]!]
          if (name) on({ name })
          continue
        }
        if (/^\x1b(?:\[[0-?]*[ -/]*|O)?$/.test(held) && !last) return
        on({ name: 'esc' })
        held = /^\x1b(?:\[[0-?]*[ -/]*|O)?$/.test(held) ? '' : held.slice(1)
        continue
      }
      const words = /^[^\x00-\x1f\x7f]+/.exec(held)?.[0]
      if (words) { held = held.slice(words.length); on({ text: words }); continue }
      const name = CONTROLS[held[0]!]
      held = held.slice(1)
      if (name) on({ name })
    }
  }
  // Only a paste may take its time.
  return { feed(data) { held += data; read(false) }, flush() { if (!held.startsWith(PASTE)) read(true) }, waits: () => held !== '' && !held.startsWith(PASTE) }
}

export interface Editor { text(): string; set(text: string): void; press(key: Key): boolean; rows(columns: number): { rows: string[]; row: number; column: number }; remember(text: string): void }
export function createEditor(): Editor {
  let before: string[] = [], after: string[] = []
  const past: string[] = []
  let at = 0, draft = ''
  const text = (): string => [...before, ...after].join('')
  const put = (t: string): void => { before = split(t); after = [] }
  const go = (step: number): boolean => {
    const to = at + step
    if (to < 0 || to > past.length) return true
    if (at === past.length) draft = text()
    at = to
    put(at === past.length ? draft : past[at]!)
    return true
  }
  return {
    text,
    set(t) { put(t); at = past.length },
    remember(t) { if (t && past.at(-1) !== t) past.push(t); at = past.length },
    /** False: this key is not the editor's. */
    press(key) {
      if ('text' in key || 'paste' in key) { before.push(...split(plain('text' in key ? key.text : key.paste))); return true }
      switch (key.name) {
        case 'newline': before.push('\n'); return true
        case 'left': { const g = before.pop(); if (g !== undefined) after.unshift(g); return true }
        case 'right': { const g = after.shift(); if (g !== undefined) before.push(g); return true }
        case 'home': after = [...before, ...after]; before = []; return true
        case 'end': before = [...before, ...after]; after = []; return true
        case 'back': before.pop(); return true
        case 'delete': after.shift(); return true
        case 'word': before = split(before.join('').replace(/\S*\s*$/, '')); return true
        case 'all': before = []; return true
        case 'rest': after = []; return true
        case 'up': return go(-1)
        case 'down': return go(1)
        default: return false
      }
    },
    rows(columns) {
      // A row is broken where the last column is reached, not between words: so the cursor stands where one thinks it does.
      const cut = (t: string): string[] => t.split('\n').flatMap((l) => hard(l, columns))
      const all = cut(text()), upTo = cut(before.join(''))
      const last = upTo.at(-1)!, full = width(last) >= columns
      const row = upTo.length - 1 + (full ? 1 : 0)
      return { rows: full && row >= all.length ? [...all, ''] : all, row, column: full ? 0 : width(last) }
    }
  }
}
function hard(line: string, columns: number): string[] {
  const rows = ['']
  let n = 0
  for (const g of split(line)) {
    const w = width(g)
    if (n + w > columns) { rows.push(''); n = 0 }
    rows[rows.length - 1] += g
    n += w
  }
  return rows
}
