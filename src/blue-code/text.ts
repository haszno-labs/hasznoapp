// Words on a terminal: how wide they are, how they break, and nothing in them that would steer the terminal.

const COLOURS = !process.env.NO_COLOR
const sgr = (on: string, off: string) => (s: string): string => COLOURS && s ? `\x1b[${on}m${s}\x1b[${off}m` : s
export const bold = sgr('1', '22')
export const dim = sgr('38;5;245', '39')
export const blue = sgr('38;5;75', '39')
export const green = sgr('38;5;114', '39')
export const amber = sgr('38;5;215', '39')
export const red = sgr('38;5;210', '39')

const SGR = /\x1b\[[\d;]*m/g
/** What others wrote may hold escape sequences, and signs that turn the direction of the writing. */
export const plain = (s: string): string => s.replace(/\r\n?/g, '\n').replace(/\t/g, '  ')
  .replace(/\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-_])/g, '').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/gu, '')
export const oneLine = (s: string): string => plain(s).replace(/\s+/g, ' ').trim()

const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Emoji_Presentation}|[\u{20000}-\u{3fffd}]/u
const NONE = /^[\p{Mn}\p{Me}\p{Cf}]$/u
const letters = new Intl.Segmenter('hu', { granularity: 'grapheme' })
export const split = (s: string): string[] => /^[\x20-\x7e]*$/.test(s) ? [...s] : [...letters.segment(s)].map((x) => x.segment)
const letterWidth = (g: string): number => NONE.test(g) ? 0 : WIDE.test(g) || g.includes('\ufe0f') ? 2 : 1
/** The most columns a terminal may take for it. They do not agree on the signs outside the usual alphabets, and a row must never be wider than the window. */
const most = (g: string): number => /^[\x20-\u02ff\u0370-\u052f\u2010-\u22ff\u2500-\u25ff]\p{Mn}*$/u.test(g) ? 1 : Math.max(letterWidth(g), [...g].reduce((n, c) => n + (/[\p{Mn}\p{Me}\p{Cf}]/u.test(c) ? 0 : WIDE.test(c) || c >= '\u{2e80}' ? 2 : 1), 0))
const mostOf = (s: string): number => split(s).reduce((n, g) => n + most(g), 0)
export const width = (s: string): number => split(s.replace(SGR, '')).reduce((n, g) => n + letterWidth(g), 0)

/** Cut to that many columns; without colours in it. */
export function fit(s: string, max: number): string {
  if (width(s) <= max) return s
  let out = '', n = 1
  for (const g of split(s)) {
    n += letterWidth(g)
    if (n > max) break
    out += g
  }
  return max > 0 ? `${out}…` : ''
}
/** Breaks between words where it can. Without colours in it: they go on afterwards. */
export function wrap(text: string, max: number): string[] {
  const room = Math.max(1, max)
  return text.split('\n').flatMap((line) => {
    // The rows of a list stand under each other.
    const mark = /^\s*(?:[-*•]|\d{1,3}[.)])\s+(?=\S)/.exec(line)?.[0]
    if (mark && mark.length < room / 3) return wrap(line.slice(mark.length), room - mark.length).map((r, i) => (i ? ' '.repeat(mark.length) : mark) + r)
    const rows: string[] = []
    let row = '', n = 0
    for (const word of line.match(/\s+|\S+/g) ?? []) {
      const w = mostOf(word)
      if (n + w <= room) { row += word; n += w; continue }
      if (!word.trim()) { rows.push(row); row = ''; n = 0; continue }
      if (row.trim()) { rows.push(row.trimEnd()); row = ''; n = 0 }
      if (w <= room) { row = word; n = w; continue }
      for (const g of split(word)) {
        const gw = most(g)
        if (n + gw > room) { rows.push(row); row = ''; n = 0 }
        row += g
        n += gw
      }
    }
    return [...rows, row.trimEnd()]
  })
}
/** The few signs of Markdown that BLUE uses; a bold text that goes on in the next row is closed and opened again. */
export function pretty(rows: string[]): string[] {
  let code = false, strong = false
  return rows.map((row) => {
    if (/^\s*```/.test(row)) { code = !code; return dim(row) }
    if (code) return blue(row)
    const head = /^#{1,4}\s+(.*)$/.exec(row)
    if (head) return bold(head[1]!)
    const parts = row.split('**')
    const out = parts.map((p, i) => {
      if (i) strong = !strong
      const words = p.replace(/`([^`]+)`/g, (_, c: string) => blue(c))
      return strong ? bold(words) : words
    }).join('')
    return out
  })
}
export function took(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s < 60 ? `${s} mp` : s < 3600 ? `${Math.floor(s / 60)} p ${s % 60} mp` : `${Math.floor(s / 3600)} ó ${Math.floor(s % 3600 / 60)} p`
}
export const tokens = (n: number): string => n < 1000 ? String(n) : n < 1e6 ? `${(n / 1000).toFixed(1).replace('.', ',')}K` : `${(n / 1e6).toFixed(1).replace('.', ',')}M`
