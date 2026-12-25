// The words of a Word, Excel or PowerPoint file: a zip of XML parts. Nothing in it is run, no link in it is followed, and
// every size is bounded, for a small file can unpack to a huge one.
import { inflateRawSync } from 'node:zlib'

const PARTS_MAX = 5000
const PART_BYTES = 12 * 1024 * 1024, ALL_BYTES = 30 * 1024 * 1024
export const TEXT_MAX = 1_000_000
const COLUMNS_MAX = 200
/** Excel itself keeps no more in a cell. */
const CELL_MAX = 32_767
/** Even an empty part costs something, so that a list naming the same one again and again comes to an end. */
const PART_COST = 200

interface Part { method: number; size: number; at: number }
/** The parts of a zip by name, from its list at the end; null when it is none. */
export function partsOf(b: Buffer): Map<string, Part> | null {
  if (b.length < 22 || b.readUInt32LE(0) !== 0x04034b50) return null
  let end = b.length - 22
  while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) if (--end < b.length - 22 - 65_535) return null
  if (end < 0) return null
  const parts = new Map<string, Part>()
  let at = b.readUInt32LE(end + 16)
  for (let left = Math.min(b.readUInt16LE(end + 10), PARTS_MAX); left > 0; left--) {
    if (at + 46 > b.length || b.readUInt32LE(at) !== 0x02014b50) return null
    const name = b.readUInt16LE(at + 28)
    // An encrypted part is left out.
    if (!(b.readUInt16LE(at + 8) & 1)) parts.set(b.subarray(at + 46, at + 46 + name).toString('utf8'), { method: b.readUInt16LE(at + 10), size: b.readUInt32LE(at + 20), at: b.readUInt32LE(at + 42) })
    at += 46 + name + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32)
  }
  return parts
}

type Token = { open: string; attrs: string; empty: boolean } | { close: string } | { text: string }
const CODES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' }
const plain = (t: string): string => t.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|lt|gt|quot|apos));/gi, (all, dec?: string, hex?: string, word?: string) => {
  if (word) return CODES[word.toLowerCase()]!
  const n = dec ? Number(dec) : parseInt(hex!, 16)
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all
})
/** Tags without their prefix, and the words between them. Entities a file defines itself are not known, so they cannot grow. */
function* tokens(xml: string): Generator<Token> {
  for (const [, tag, text] of xml.matchAll(/<([^<>]*)>|([^<>]+)/g)) {
    if (text !== undefined) { yield { text: plain(text) }; continue }
    const name = /^\/?(?:[\w.-]+:)?([\w.-]+)/.exec(tag!)?.[1]
    if (!name) continue // a declaration or a comment
    yield tag!.startsWith('/') ? { close: name } : { open: name, attrs: tag!, empty: tag!.endsWith('/') }
  }
}
const attr = (attrs: string, name: string): string | undefined => {
  const m = new RegExp(`\\s(?:[\\w.-]+:)?${name}=(?:"([^"]*)"|'([^']*)')`).exec(attrs)
  return m ? plain(m[1] ?? m[2] ?? '') : undefined
}

/** Words of Word and PowerPoint: a paragraph is a line, the cells of a table stand beside each other. */
function linesOf(xml: string): string {
  let out = '', cells = 0, inText = false
  for (const t of tokens(xml)) {
    if (out.length > TEXT_MAX) break
    if ('text' in t) { if (inText) out += t.text }
    else if ('open' in t) {
      if (t.open === 't' && !t.empty) inText = true
      else if (t.open === 'tab' && t.empty) out += '\t'
      else if (t.open === 'br' || t.open === 'cr') out += '\n'
      else if (t.open === 'tc' && !t.empty) cells++
    } else if (t.close === 't') inText = false
    else if (t.close === 'p') out += cells ? ' ' : '\n'
    else if (t.close === 'tc') { cells = Math.max(0, cells - 1); out += '\t' }
    else if (t.close === 'tr') out += '\n'
  }
  return out
}
/** The words Excel keeps once for all cells. */
function sharedOf(xml: string): string[] {
  const list: string[] = []
  let now = '', inText = false, aside = false
  for (const t of tokens(xml)) {
    if ('text' in t) { if (inText && !aside) now += t.text }
    else if ('open' in t) {
      if (t.open === 'si') { if (t.empty) list.push(''); else now = '' }
      else if (t.open === 't') inText = !t.empty
      else if (t.open === 'rPh') aside = !t.empty // how it is spoken
    } else if (t.close === 't') inText = false
    else if (t.close === 'rPh') aside = false
    else if (t.close === 'si') list.push(now)
  }
  return list
}
/** A cell in one line. Every run of spaces is looked at once: a pattern with spaces on both sides of the line break would try each of them again. */
const cellText = (t: string): string => t.slice(0, CELL_MAX).replace(/\s+/g, (run) => /[\n\t]/.test(run) ? ' ' : run)
/** room: how many characters all the sheets may still take, counted as they are read: a short file can name one long text in every cell. */
function sheetOf(xml: string, shared: readonly string[], room: { left: number }): string {
  let out = '', row: string[] = [], column = 0, kind = '', value = '', reads = false
  for (const t of tokens(xml)) {
    if (room.left < 0) break
    if ('text' in t) { if (reads) value += t.text }
    else if ('open' in t) {
      if (t.open === 'row') row = []
      else if (t.open === 'c') {
        const ref = /^([A-Z]{1,3})\d+$/.exec(attr(t.attrs, 'r') ?? '')?.[1]
        column = ref ? [...ref].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : row.length
        kind = attr(t.attrs, 't') ?? 'n'
        value = ''
      } else if (t.open === 'v' || t.open === 't') reads = !t.empty
    } else if (t.close === 'v' || t.close === 't') reads = false
    else if (t.close === 'c' && column < COLUMNS_MAX && value) {
      const text = kind === 's' ? shared[Number(value)] ?? '' : kind === 'b' ? value === '1' ? 'IGAZ' : 'HAMIS' : value
      // Once only: a file may close a cell more often than it opens one.
      value = ''
      room.left -= Math.min(text.length, CELL_MAX) + 1
      while (row.length < column) { row.push(''); room.left-- }
      row[column] = cellText(text)
    } else if (t.close === 'row' && row.length) { out += `${row.join('\t')}\n`; row = [] }
  }
  return out
}

/** null: it cannot be read. */
export function textOfOffice(kind: 'docx' | 'xlsx' | 'pptx', b: Buffer): string | null {
  const parts = partsOf(b)
  if (!parts) return null
  let left = ALL_BYTES
  const xml = (name: string): string | null => {
    const p = parts.get(name)
    if (!p || p.at + 30 > b.length || b.readUInt32LE(p.at) !== 0x04034b50) return null
    const from = p.at + 30 + b.readUInt16LE(p.at + 26) + b.readUInt16LE(p.at + 28)
    const raw = b.subarray(from, from + p.size), max = Math.min(PART_BYTES, left)
    if (max < 1 || (p.method !== 0 && p.method !== 8)) return null
    // Throws when it would unpack to more.
    const bytes = p.method === 8 ? inflateRawSync(raw, { maxOutputLength: max }) : raw
    // What had to be read counts as well: packed bytes can unpack to nothing.
    left -= Math.max(bytes.length, raw.length) + PART_COST
    return bytes.toString('utf8')
  }
  try {
    if (kind === 'docx') {
      const main = xml('word/document.xml')
      return main === null ? null : linesOf(main).slice(0, TEXT_MAX)
    }
    if (kind === 'pptx') {
      const slides = [...parts.keys()].flatMap((name) => { const n = /^ppt\/slides\/slide(\d{1,5})\.xml$/.exec(name)?.[1]; return n ? [{ n: Number(n), name }] : [] }).sort((x, y) => x.n - y.n)
      let out = ''
      for (const [i, s] of slides.entries()) {
        if (out.length > TEXT_MAX) break
        out += `— ${i + 1}. dia —\n${linesOf(xml(s.name) ?? '')}\n`
      }
      return out.slice(0, TEXT_MAX)
    }
    const book = xml('xl/workbook.xml')
    if (book === null) return null
    const targets = new Map([...tokens(xml('xl/_rels/workbook.xml.rels') ?? '')].flatMap((t): [string, string][] => 'open' in t && t.open === 'Relationship' ? [[attr(t.attrs, 'Id') ?? '', attr(t.attrs, 'Target') ?? '']] : []))
    const shared = sharedOf(xml('xl/sharedStrings.xml') ?? '')
    let out = ''
    const room = { left: TEXT_MAX }
    for (const t of tokens(book)) {
      if (out.length > TEXT_MAX || room.left < 0) break
      if (!('open' in t) || t.open !== 'sheet') continue
      const target = targets.get(/\s[\w.-]+:id=["']([^"']*)/.exec(t.attrs)?.[1] ?? '') ?? ''
      out += `— Munkalap: ${attr(t.attrs, 'name') ?? '?'} —\n${sheetOf(xml(target.startsWith('/') ? target.slice(1) : `xl/${target}`) ?? '', shared, room)}\n`
    }
    return out.slice(0, TEXT_MAX)
  } catch { return null }
}
