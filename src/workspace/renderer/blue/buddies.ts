// The little b's of BLUE's team, as on the phone (haszno: web/src/pages/blue-pixels.ts, web/src/lib/blue-nicknames.ts): the pixels
// of the body and of the clothes, and who wears what. Data and rules only, no React here.

/** One letter is one pixel: l light, m blue, d dark, f the face. */
export const BODY = ['lmmm', 'lmmmd', 'lmmmd', 'lmmmd', 'lmmmd', 'lmmmd', 'lmmmd', 'lmmmdmmmmm', 'lmmmmmmmmmmm', 'lmmmmmmmmmmmm', 'lmmmmffffmmmmd', 'lmmmffffffmmmd', 'lmmmffffffmmmd', 'lmmmffffffmmmd', 'lmmmmffffmmmmd', 'lmmmmmmmmmmmd', 'lmmmmmmmmmmd', 'dddddddddd']
const BODY_FILL: Record<string, string> = { l: '#7dd3fc', m: '#2f7df6', d: '#1d4ed8', f: '#f0f9ff' }
/** Of the clothes; d and the others of the body are not among them. */
const FILL: Record<string, string> = { k: '#1e293b', w: '#e2e8f0', g: '#64748b', y: '#fbbf24', o: '#c2772e', r: '#ef4444', e: '#16a34a', a: '#0d9488', t: '#d9ad6c', q: '#ea8a0c', p: '#ec4899', v: '#8b5cf6', c: '#0f766e' }

type Piece = [x: number, y: number, ...art: string[]]
/** In the phone's order: by it the same name gets the same clothes on both. */
const WORN: readonly (readonly Piece[])[] = [
  /* postman */ [[-1, -4, '.eeeee.', 'eeeyeee', 'eeyyyee', 'kkkkkkk', '..kkkkk'], [0, 15, 'eeeee....eee', 'eeeeeyyeeee', 'eeeeeeeeee'], [11, 8, 'o', 'o', 'o', 'o', 'o', 'o'], [9, 14, 'ooooo', 'ottto', 'ooyoo', 'ooooo']],
  /* detective */ [[-2, -4, '..tt.tt..', '..ttttt..', '..kkkkk..', 'ttttttttt'], [0, 15, 'tttt.....ttt', 'tttttkkttttt', 'tttttttttt'], [6, 10, '.qqq.', 'q...q', 'q...q', '.qqq.', '....q', '....q']],
  /* support */ [[5, 5, '.qqqqq..', 'q.....q.', '.......q', '.......q', '......qqq', '......qqq', '......qqq', '......qqq', '.......q', '....kkq.'], [4, 15, 'wwrrww', '.wrrw.', '..rr..']],
  /* shopkeeper */ [[-1, -4, '.awawaw', '.awawaw', '.awawaw', 'aaaaaaaa'], [1, 15, 'aawwaawwaaw', 'aawwaawwaaw', 'aawwaawwa', 'aawwaawwa']],
  /* writer */ [[-2, -4, '....k...', '.pppppp.', 'pppppppp', 'pppppppp', '..kkkkk.'], [0, 15, 'yyyyyyyyyyyyy', 'yqyyqyyqyyqy'], [1, 17, 'yyy', 'yyy', 'q.q']],
  /* builder */ [[-2, -4, '..yyyyy..', '.yyqyqyy.', '.yyqyqyy.', '.yyqyqyy.', 'yyyyyyyyyy'], [0, 15, 'qqqqqqqqqqqqq', 'yyyyyyyyyyyy', 'qqqqqqqqqq']],
  /* painter */ [[-3, -5, '....g....', '...gwg...', '..gwwrg..', '.gwywwwg.', 'gwwwwwawg', 'ggggggggg'], [0, 15, 'wwrwwwywwwaww', 'wwwyywwwwvvw', 'wawwwwrwww'], [10, 17, 'w']],
  /* wizard */ [[-3, -8, '......v..', '.....vv..', '....vvv..', '....vyvv.', '...vvvvv.', '...vvvyv.', '...yyyyy.', '.vvvvvvvvv'], [0, 15, 'vvvyvvvvvyvvv', 'vyvvvvyvvvvv', 'vvvvyvvvvy']],
  /* party */ [[-1, -6, '...y...', '...p...', '..ppp..', '..yyy..', '.ppppp.', '.yyyyy.', 'ppppppp'], [3, 15, 'pp...pp', '.ppkpp.', 'pp...pp']],
  /* courier */ [[-1, -4, '.cccc..', 'cccccc.', 'cwwccc.', 'kkkkkkk', '..kkkkk'], [0, 15, 'ccccc...cccc', 'yyyyyyyyyyyy', 'cccccccccc']],
  /* host */ [[-2, -3, '..ttttt..', '..rrrrr..', 'ttttttttt'], [3, 15, 'rr...rr', '.rrkrr.', 'rr...rr']]
]

const pathsOf = (x: number, y: number, art: readonly string[], fill: Record<string, string>): { fill: string; d: string }[] =>
  [...new Set(art.join('').replaceAll('.', ''))].map((color) => ({ fill: fill[color]!, d: art.flatMap((line, j) => [...line.matchAll(new RegExp(`${color}+`, 'g'))].map((run) => `M${x + run.index} ${y + j}h${run[0].length}v1h-${run[0].length}z`)).join('') }))
export const BODY_PATHS = pathsOf(0, 0, BODY, BODY_FILL)
/** The clothes of each place in the phone's order, over the body. */
export const WORN_PATHS = WORN.map((pieces) => pieces.flatMap(([x, y, ...art]) => pathsOf(x, y, art, FILL)))

/** What each wears (its place in WORN_PATHS), in the order of the names: what the name gives, or the next one that nobody before it has. */
export function clothesOf(names: readonly string[]): number[] {
  const taken = new Set<number>()
  return names.map((name) => {
    const from = [...name].reduce((sum, char) => (sum * 31 + char.codePointAt(0)!) % 9973, 7) % WORN.length
    const at = WORN.map((_, i) => (from + i) % WORN.length).find((i) => !taken.has(i)) ?? from
    taken.add(at)
    return at
  })
}
