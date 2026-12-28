// How BLUE looks on a terminal: the mark (assets/blue.svg), the small one before its messages, the ribbon that moves while it works.
import { blue, bold, COLOURS, ground, ink, inverse, most, split, STILL } from './text'

type Rgb = readonly [number, number, number]
const NAVY: Rgb = [36, 72, 190], DEEP: Rgb = [29, 78, 216], MIDDLE: Rgb = [47, 125, 246], BRIGHT: Rgb = [56, 214, 245]
/** The ends of the gradient for words and thin lines: the bright one cannot be read on white, the deep one on black. */
const CALM: Rgb = [10, 136, 168], CLEAR: Rgb = [37, 99, 235]
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * t)) as unknown as Rgb
/** 0: the deep end of the ribbon, 1: the bright one. */
function shade(at: number, end: Rgb): { rgb: Rgb; near: number } {
  const t = Math.min(1, Math.max(0, at)), nears = end === BRIGHT ? [26, 27, 33, 39, 45] : [27, 33, 33, 32, 31]
  return { rgb: t < 0.5 ? mix(end === BRIGHT ? DEEP : CLEAR, MIDDLE, t * 2) : mix(MIDDLE, end, t * 2 - 1), near: nears[Math.min(4, Math.floor(t * 5))]! }
}
/** In at most so many steps: over a slow line every colour is twenty more signs. */
export function gradient(s: string, steps = 8): string {
  if (COLOURS === 'none') return s
  const g = split(s), n = Math.min(steps, g.length)
  return Array.from({ length: n }, (_, i) => {
    const c = shade(n < 2 ? 0 : i / (n - 1), CALM)
    return ink(c.rgb, c.near)(g.slice(Math.round(i * g.length / n), Math.round((i + 1) * g.length / n)).join(''))
  }).join('')
}

// n: the stem and the bowl, r: the ribbon. Two rows of dots in one of the terminal.
const LARGE = ['nnn.........', 'nnnn........', 'nnnn........', 'nnnn..rrrr..', 'nnn.rrrrrrr.', 'nn.rrrrrrrrr', 'n.rrrrrrrrrr', '.rrrr....rrr', 'rrrr.....nnn', 'rrrnn...nnnn', 'rr.nnnnnnnn.', 'r...nnnnnn..']
const SMALL = ['nn.......', 'nnn......', 'nnn.rrr..', 'nn.rrrrr.', 'n.rrrrrrr', '.rrr..rrr', 'rrrn..nnn', 'rr.nnnnn.']
export function mark(size: 'large' | 'small'): string[] {
  const dots = size === 'large' ? LARGE : SMALL, across = dots[0]!.length
  const at = (x: number, y: number): { rgb: Rgb; near: number } | null => {
    const d = dots[y]![x]
    return d === '.' ? null : d === 'n' ? { rgb: NAVY, near: 25 } : shade(0.4 + x / across * 0.75 - y / dots.length * 0.5, BRIGHT)
  }
  return Array.from({ length: dots.length / 2 }, (_, r) => Array.from({ length: across }, (_x, x) => {
    const top = at(x, r * 2), low = at(x, r * 2 + 1)
    if (top && low) return COLOURS === 'none' ? '█' : ground(low.rgb, low.near)(ink(top.rgb, top.near)('▀'))
    return top ? ink(top.rgb, top.near)('▀') : low ? ink(low.rgb, low.near)('▄') : ' '
  }).join(''))
}

const WHITE = ink([255, 255, 255], 231)
/** Two columns: a b on the blue of the stem, with the edge of the ribbon. Only signs that every terminal draws one column wide. */
export const ICON = `${COLOURS === 'none' ? inverse(bold('b')) : ground(DEEP, 26)(WHITE(bold('b')))}${ink(BRIGHT, 45)('▌')}`

// Neither amber nor red: those say something.
const CALMS: [Rgb, number][] = [[[79, 91, 213], 62], [[15, 131, 134], 30], [[122, 91, 199], 97], [[84, 100, 128], 60], [[38, 133, 94], 29], [[150, 82, 140], 96]]
/** An agent's own sign: its first letter, always on the same colour. One column. */
export function badge(name: string): string {
  const letter = split(name.toLocaleUpperCase('hu')).find((g) => /^[\p{L}\p{N}]/u.test(g)) ?? '', [rgb, near] = CALMS[[...name].reduce((n, c) => (n * 31 + c.codePointAt(0)!) % 9973, 7) % CALMS.length]!
  return ground(rgb, near)(WHITE(bold([...letter].length === 1 && most(letter) === 1 ? letter : '·')))
}

/** The ribbon in the wind, six columns of braille: a wave of twelve dots, one further at every step. */
const WAVE = 12
const ribbons: string[] = []
const DOTS = [[0x01, 0x02, 0x04, 0x40], [0x08, 0x10, 0x20, 0x80]]
export function ribbon(step: number): string {
  if (STILL) return blue('≈')
  const at = Math.floor(step) % WAVE
  return ribbons[at] ??= gradient(Array.from({ length: WAVE / 2 }, (_, c) => String.fromCharCode([0, 1].reduce((bits, x) => {
    const y = Math.round(1 + Math.sin((c * 2 + x - at) / WAVE * 2 * Math.PI) * 1.3)
    return [y, y + 1].reduce((b, r) => r < 0 || r > 3 ? b : b | DOTS[x]![r]!, bits)
  }, 0x2800))).join(''), 6)
}
