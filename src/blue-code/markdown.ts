// An answer as rows of a terminal, none wider than the window. It is read by the same reader as in the app; the text is plain() already,
// so what steers the terminal comes from here only.
import { parse, textOf, tokens, withNotes, type Align, type Block, type Inline } from '../workspace/renderer/blue/markdownTree'
import { blue, bold, COLOURS, cyan, diffBand, dim, italic, most, split, struck, under, width, wrap } from './text'

const BOLD = 1, ITALIC = 2, CODE = 4, LINK = 8, FAINT = 16, STRUCK = 32, TITLE = 64
interface Cell { g: string; s: number }
const cells = (text: string, s = 0): Cell[] => split(text).map((g) => ({ g, s }))
const styled = (nodes: Inline[], s = 0): Cell[] => nodes.flatMap((n): Cell[] => {
  switch (n.t) {
    case 'text': case 'program': return cells(n.v, s)
    // Without colours only the signs around it tell what it is.
    case 'code': return cells(COLOURS === 'none' ? `\`${n.v}\`` : n.v, s | CODE)
    case 'strong': return styled(n.c, s | BOLD)
    case 'em': return styled(n.c, s | ITALIC)
    case 'del': return styled(n.c, s | STRUCK)
    // Where it leads always stands there: a link that shows only its own words could lead anywhere.
    case 'link': return !n.c.length || textOf(n.c) === n.url ? cells(n.url, s | LINK) : [...styled(n.c, s | LINK), ...cells(` (${n.url})`, s | FAINT)]
  }
})
const blank = (c: Cell): boolean => c.g !== '\n' && !c.g.trim()
/** As wrap, with the styles kept. */
function flow(all: Cell[], max: number): Cell[][] {
  const room = Math.max(1, max), rows: Cell[][] = []
  let row: Cell[] = [], n = 0, i = 0
  const next = (): void => { while (row.length && blank(row.at(-1)!)) row.pop(); rows.push(row); row = []; n = 0 }
  while (i < all.length) {
    if (all[i]!.g === '\n') { next(); i++; continue }
    const space = blank(all[i]!)
    let to = i, w = 0
    while (to < all.length && all[to]!.g !== '\n' && blank(all[to]!) === space) w += most(all[to++]!.g)
    if (n + w > room && n) { next(); if (space) { i = to; continue } }
    for (; i < to; i++) {
      const one = most(all[i]!.g)
      if (n + one > room && n) next()
      row.push(all[i]!)
      n += one
    }
  }
  next()
  return rows
}
function look(text: string, s: number): string {
  let t = s & CODE ? cyan(text) : s & LINK ? cyan(under(text)) : s & FAINT ? dim(text) : s & TITLE ? blue(text) : text
  if (s & ITALIC) t = italic(t)
  if (s & STRUCK) t = struck(t)
  return s & BOLD ? bold(t) : t
}
function drawn(row: Cell[]): string {
  let out = '', from = 0
  for (let i = 1; i <= row.length; i++) if (i === row.length || row[i]!.s !== row[from]!.s) { out += look(row.slice(from, i).map((c) => c.g).join(''), row[from]!.s); from = i }
  return out
}
const inked = (all: Cell[], columns: number): string[] => flow(all, columns).map(drawn)

/** Broken where the window ends, not cut: what is cut could not be copied. */
function hard(line: Cell[], columns: number): Cell[][] {
  const rows: Cell[][] = [[]]
  let n = 0
  for (const c of line) {
    if (n + most(c.g) > columns && n) { rows.push([]); n = 0 }
    rows.at(-1)!.push(c)
    n += most(c.g)
  }
  return rows
}
function code(text: string, tag: string, columns: number): string[] {
  const lines = text.split('\n'), diff = /^(?:diff|patch)(?!\S)/i.test(tag) || (!tag && lines.some((l) => /^@@ .+ @@/.test(l)))
  const paint = (l: string): ((s: string) => string) => /^(?:\+\+\+ |--- |diff |index )/.test(l) ? dim : l.startsWith('@@') ? cyan : /^[+-]/.test(l) ? (s) => diffBand(s, l[0] === '+', 0) : (s) => s
  let body: string[]
  if (diff) body = lines.flatMap((l) => hard(cells(l), columns - 2).map((r) => paint(l)(r.map((c) => c.g).join(''))))
  else {
    // As in the app: strings, comments and keywords, for a language that is named.
    const all = tokens(text, tag).flatMap((t) => cells(t.v, t.k === 'str' ? CODE : t.k === 'com' ? FAINT : t.k === 'kw' ? TITLE : 0)), rows: Cell[][] = [[]]
    for (const c of all) if (c.g === '\n') rows.push([]); else rows.at(-1)!.push(c)
    body = rows.flatMap((r) => hard(r, columns - 2).map(drawn))
  }
  const [name, ...more] = wrap(tag, columns - 3)
  return [`${blue('╭─')}${name ? ` ${dim(name)}` : ''}`, ...more.map((r) => `${blue('├╴')} ${dim(r)}`), ...body.map((r) => `${blue('│')} ${r}`), blue('╰─')]
}

function table(align: Align[], head: Inline[][], body: Inline[][][], columns: number): string[] {
  const n = head.length, all = [head.map((c) => styled(c, BOLD)), ...body.map((r) => r.map((c) => styled(c)))]
  const size = (c: Cell[]): number => c.reduce((w, x) => w + most(x.g), 0)
  const wide = head.map((_, i) => Math.max(1, ...all.map((r) => size(r[i]!)))), room = columns - (n - 1) * 3
  // The widest gives first; where even that is no help, every row stands as a small list.
  if (room < wide.reduce((sum, w) => sum + Math.min(w, 9), 0)) {
    return all.slice(1).flatMap((r, k) => [...(k ? [''] : []), ...r.flatMap((c, i) => inked([...all[0]![i]!, ...cells(': ', FAINT), ...c], columns - 2).map((x, j) => `${i || j ? ' ' : cyan('•')} ${x}`))])
  }
  for (let over = wide.reduce((a, b) => a + b, 0) - room; over > 0; over--) wide[wide.indexOf(Math.max(...wide))]!--
  const line = (row: Cell[][]): string[] => {
    const parts = row.map((c, i) => inked(c, wide[i]!))
    return Array.from({ length: Math.max(...parts.map((p) => p.length)) }, (_, k) => parts.map((p, i) => {
      const t = p[k] ?? '', free = Math.max(0, wide[i]! - width(t)), left = align[i] === 'right' ? free : align[i] === 'center' ? free >> 1 : 0
      return ' '.repeat(left) + t + (i < n - 1 ? ' '.repeat(free - left) : '')
    }).join(` ${dim('│')} `))
  }
  const rows = all.slice(1).map(line), rule = (a: string, b: string): string => dim(wide.map((w) => a.repeat(w)).join(b))
  // Where a cell takes several rows only a line tells where the next one begins.
  const tall = rows.some((r) => r.length > 1)
  return [...line(all[0]!), rule('─', '─┼─'), ...rows.flatMap((r, i) => tall && i ? [rule('┈', '┈┼┈'), ...r] : r)]
}

/** base: the style of all the words, of a quote. */
function blocks(all: Block[], columns: number, base = 0): string[] {
  return all.flatMap((b, i) => {
    const before = all[i - 1]
    // What belongs together stands together: a list under the sentence that opens it, a text under its title.
    const gap = before && before.t !== 'h' && !(before.t === 'p' && b.t === 'list' && textOf(before.c).endsWith(':')) && !(before.t === 'note' && b.t === 'note')
    return [...(gap ? [''] : []), ...rowsOf(b, columns, base)]
  })
}
function rowsOf(b: Block, columns: number, base: number): string[] {
  switch (b.t) {
    case 'p': return inked(styled(b.c, base), columns)
    // Every heading in blue, as bold alone is a stressed word; without colours the large ones are underlined.
    case 'h': return inked(styled(b.c, base | BOLD | TITLE), columns).map((r) => COLOURS === 'none' && b.level < 3 ? under(r) : r)
    case 'note': return inked(styled(b.c, base), columns - 2).map((r) => `${cyan('▌')} ${r}`)
    case 'hr': return [dim('─'.repeat(Math.max(1, Math.min(columns, 24))))]
    case 'code': return code(b.v, b.lang, columns)
    case 'quote': return blocks(b.c, Math.max(1, columns - 2), base).map((r) => `${dim('▏')} ${r}`)
    case 'table': return table(b.align, b.head, b.rows, columns)
    case 'list': {
      const items = b.items.map((item, i) => {
        const box = item[0]?.t === 'p' ? /^\[([ xX])\] /.exec(textOf(item[0].c)) : null
        const sign = box ? box[1] === ' ' ? '○' : '✓' : b.ordered ? `${b.start + i}.`.padStart(`${b.start + b.items.length - 1}.`.length) : '•', hang = sign.length + 1
        const [first, ...more] = item, room = Math.max(1, columns - hang)
        const own = first?.t === 'p' ? inked(styled(first.c, base).slice(box ? 4 : 0), room) : []
        const rows = first?.t === 'p' ? [...own, ...more.flatMap((x) => rowsOf(x, room, base))] : item.flatMap((x) => rowsOf(x, room, base))
        return { wraps: own.length > 1, rows: (rows.length ? rows : ['']).map((r, k) => k ? r && `${' '.repeat(hang)}${r}` : `${cyan(sign)} ${r}`) }
      })
      // Numbered steps of several rows each get air between them.
      const apart = b.ordered && items.some((x) => x.wraps)
      return items.flatMap((x, i) => [...(apart && i ? [''] : []), ...x.rows])
    }
  }
}
/** Where frames in frames leave no room for the words, they stand as they were written. */
export function markdown(text: string, columns: number): string[] {
  const rows = columns < 16 ? null : blocks(withNotes(parse(text)), columns)
  return !rows || rows.some((r) => width(r) > columns) ? wrap(text, columns) : rows
}
