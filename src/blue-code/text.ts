// Words on a terminal: how wide they are, how they break, and nothing in them that would steer the terminal.

/** What the terminal can draw. Without colours weight and inverse stay: they are not colours (no-color.org). */
export const COLOURS: 'none' | '256' | 'true' = process.env.NO_COLOR ? 'none' : /^(?:truecolor|24bit)$/i.test(process.env.COLORTERM ?? '') ? 'true' : '256'
/** Nothing moves by itself. */
export const STILL = COLOURS === 'none' || process.env.HASZNO_BLUE_STILL === '1'
const sgr = (on: string, off: string) => (s: string): string => s ? `\x1b[${on}m${s}\x1b[${off}m` : s
export const bold = sgr('1', '22')
export const italic = sgr('3', '23')
export const under = sgr('4', '24')
export const struck = sgr('9', '29')
export const inverse = sgr('7', '27')
type Rgb = readonly [number, number, number]
const colour = (ground: 38 | 48, rgb: Rgb, near: number): string => COLOURS === 'true' ? `${ground};2;${rgb.join(';')}` : `${ground};5;${near}`
export const ink = (rgb: Rgb, near: number): ((s: string) => string) => COLOURS === 'none' ? (s) => s : sgr(colour(38, rgb, near), '39')
export const ground = (rgb: Rgb, near: number): ((s: string) => string) => COLOURS === 'none' ? inverse : sgr(colour(48, rgb, near), '49')
// Of middle lightness each: nobody tells whether the window is dark or light, and they read on both.
export const dim = ink([120, 132, 154], 244)
export const themes = {
  blue: [[47, 125, 246], 33, [10, 136, 168], 31],
  codex: [[92, 178, 255], 75, [86, 211, 170], 79],
  claude: [[217, 119, 87], 173, [212, 165, 104], 180],
  midnight: [[168, 151, 255], 141, [119, 207, 240], 117],
  light: [[21, 76, 158], 25, [7, 105, 121], 24],
  dark: [[137, 186, 255], 111, [73, 220, 229], 80]
} as const
const wanted = process.env.HASZNO_BLUE_THEME ?? ''
const palette = Object.hasOwn(themes, wanted) ? themes[wanted as keyof typeof themes] : themes.blue
export const blue = ink(palette[0], palette[1])
export const cyan = ink(palette[2], palette[3])
export const teal = ink([21, 154, 108], 29)
export const mauve = ink([181, 101, 156], 133)
/** Only for what waits for the owner. */
export const amber = ink([184, 106, 6], 130)
/** Only for faults. */
export const red = ink([229, 72, 77], 167)

const added = ground([30, 58, 44], 22), removed = ground([71, 37, 39], 52)
const plus = ink([163, 230, 172], 157), minus = ink([255, 180, 179], 217)
/** Keep the sign and line number readable even without ANSI colours. */
export function diffBand(row: string, add: boolean, columns: number): string {
  if (COLOURS === 'none') return row
  const full = row + ' '.repeat(Math.max(0, columns - width(row)))
  return add ? added(plus(full)) : removed(minus(full))
}

export const diffCounts = (row: string): string => row.replace(/\(\+(\d+) ([-−])(\d+)\)/g,
  (_, a, sign, b) => `(${teal('+' + a)} ${red(sign + b)})`)

const SGR = /\x1b\[[\d;]*m/g
/** What others wrote may hold escape sequences, signs that turn the direction of the writing, and ones nobody sees. */
export const plain = (s: string): string => s.replace(/\r\n?/g, '\n').replace(/\t/g, '  ')
  .replace(/\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-_])/g, '').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f\u00ad\u034f\u061c\u115f\u1160\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\u3164\ufeff\uffa0\u{e0000}-\u{e007f}]/gu, '')
export const oneLine = (s: string): string => plain(s).replace(/\s+/g, ' ').trim()

const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Emoji_Presentation}|[\u{20000}-\u{3fffd}]/u
const NONE = /^[\p{Mn}\p{Me}\p{Cf}]$/u
const letters = new Intl.Segmenter('hu', { granularity: 'grapheme' })
export const split = (s: string): string[] => /^[\x20-\x7e]*$/.test(s) ? [...s] : [...letters.segment(s)].map((x) => x.segment)
const letterWidth = (g: string): number => NONE.test(g) ? 0 : WIDE.test(g) || g.includes('\ufe0f') ? 2 : 1
/** The most columns a terminal may take for it. They do not agree on the signs outside the usual alphabets, and a row must never be wider than the window. */
export const most = (g: string): number => /^[\x20-\u02ff\u0370-\u052f\u2010-\u22ff\u2500-\u25ff]\p{Mn}*$/u.test(g) ? 1 : Math.max(letterWidth(g), [...g].reduce((n, c) => n + (/[\p{Mn}\p{Me}\p{Cf}]/u.test(c) ? 0 : WIDE.test(c) || c >= '\u{2e80}' ? 2 : 1), 0))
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
/** The same, but the beginning goes: of a path the end tells more. */
export function fitEnd(s: string, max: number): string {
  if (width(s) <= max) return s
  let out = '', n = 1
  for (const g of split(s).reverse()) {
    n += letterWidth(g)
    if (n > max) break
    out = g + out
  }
  return max > 0 ? `…${out}` : ''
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
export function took(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s < 60 ? `${s} mp` : s < 3600 ? `${Math.floor(s / 60)} p ${s % 60} mp` : `${Math.floor(s / 3600)} ó ${Math.floor(s % 3600 / 60)} p`
}
const point = (n: number, digits: number): string => n.toFixed(digits).replace('.', ',')
/** From here on „ezer” and „millió” are written out, everywhere on the screen; on a narrower one it is K and M, everywhere. */
export const longIn = (columns: number): boolean => columns >= 60
/** 940 · 8,4K · 84K · 1,23M; long: 84 ezer · 1,23 millió. As the app's own page rounds (src/workspace/spent.ts), but two places from a million on: else one call more would not be seen. */
export const tokens = (n: number, long = false): string => n < 1000 ? String(Math.round(n)) : n < 999_500 ? `${n < 9950 ? point(n / 1000, 1).replace(/,0$/, '') : Math.round(n / 1000)}${long ? ' ezer' : 'K'}` : `${point(n / 1e6, 2)}${long ? ' millió' : 'M'}`
/** 1 234 567 */
export const digits = (n: number): string => String(Math.round(n)).replace(/\B(?=(?:\d{3})+$)/g, ' ')
/** As many of these, in their order, as fit behind each other. The later ones in `rank` give way first; one may have shorter forms. */
export function fitting(parts: readonly { forms: readonly string[]; rank: number }[], room: number, between = 3): string[] {
  const taken = new Map<number, string>()
  let left = room + between
  for (const i of parts.map((_, n) => n).sort((a, b) => parts[a]!.rank - parts[b]!.rank)) {
    const form = parts[i]!.forms.find((f) => f && width(f) + between <= left)
    if (form === undefined) continue
    taken.set(i, form)
    left -= width(form) + between
  }
  return parts.flatMap((_, i) => taken.get(i) ?? [])
}
