import { textOf, withNotes as sharedNotes, type Block, type Inline } from '../../../blue-code/shared/markdownTree'
export * from '../../../blue-code/shared/markdownTree'

/** "Codex" and "Claude Code" as words of a sentence, also with an ending ("Codexet", "Codex-ügynök"); not in a path, an address or a file's name. */
const PROGRAM = /(?<![\p{L}\p{N}_./\\@#-])(Codex|Claude[ \u00a0]Code)(?:\p{Ll}{0,8})(?![\p{L}\p{N}_/\\@]|\.[\p{L}\p{N}])/gu
function named(nodes: Inline[]): Inline[] {
  return nodes.flatMap((n): Inline[] => {
    if (n.t === 'strong' || n.t === 'em' || n.t === 'del') return [{ ...n, c: named(n.c) }]
    if (n.t !== 'text') return [n]
    const out: Inline[] = []
    let from = 0
    for (const m of n.v.matchAll(PROGRAM)) {
      if (m.index > from) out.push({ t: 'text', v: n.v.slice(from, m.index) })
      out.push({ t: 'program', kind: m[1] === 'Codex' ? 'codex' : 'claude', v: m[0] })
      from = m.index + m[0].length
    }
    return from ? [...out, ...(from < n.v.length ? [{ t: 'text' as const, v: n.v.slice(from) }] : [])] : [n]
  })
}
/** The same answer with the names of the programs marked; code and links stay as they are. */
export function withPrograms(blocks: Block[]): Block[] {
  return blocks.map((b): Block => b.t === 'p' || b.t === 'h' || b.t === 'note' ? { ...b, c: named(b.c) } : b.t === 'quote' ? { ...b, c: withPrograms(b.c) }
    : b.t === 'list' ? { ...b, items: b.items.map(withPrograms) } : b.t === 'table' ? { ...b, head: b.head.map(named), rows: b.rows.map((r) => r.map(named)) } : b)
}

type Note = Extract<Block, { t: 'note' }>
export interface NoteRow {
  kind: Note['kind']
  label: string
  body: Inline[]
  list?: Extract<Block, { t: 'list' }>
  quote?: string
}
export interface NoteCard { t: 'card'; rows: NoteRow[] }

const labels = new Map<string, Note['kind']>()
for (const [kind, words] of [
  ['important', 'fontos|important|wichtig|importante|ważne|dôležité|důležité|belangrijk|важно|важливо|重要|중요|مهم'],
  ['warning', 'figyelem|warning|caution|achtung|warnung|atención|advertencia|attention|avertissement|uwaga|ostrzeżenie|atenție|atenţie|avertisment|pozor|upozornění|upozornenie|attenzione|atenção|aviso|waarschuwing|let op|внимание|предупреждение|увага|попередження|dikkat|uyarı|注意|警告|注意事項|경고|주의|تحذير|تنبيه'],
  ['next', 'következő lépés|next step|nächster schritt|siguiente paso|próximo paso|prochaine étape|étape suivante|następny krok|următorul pas|ďalší krok|další krok|prossimo passo|próximo passo|volgende stap|следующий шаг|наступний крок|次のステップ|次の一歩|下一步|다음 단계|الخطوة التالية']
] as const) {
  for (const word of words.split('|')) labels.set(word, kind)
}

function rowOf(line: Inline[], known?: Note['kind']): NoteRow | undefined {
  const [first, ...body] = line
  if (first?.t !== 'strong') return
  let label = textOf(first.c).trim()
  const second = body[0]
  if (second?.t === 'text') {
    const colon = /[:：]$/.test(label) ? '' : second.v.match(/^\s*[:：]/)?.[0] ?? ''
    label += colon
    body[0] = { t: 'text', v: second.v.slice(colon.length) }
    while (body[0]?.t === 'text') {
      const v = body[0].v.trimStart()
      if (v) { body[0] = { t: 'text', v }; break }
      body.shift()
    }
  }
  if (!/[:：]$/.test(label)) return
  const kind = known ?? labels.get(label.slice(0, -1).trim().normalize().toLowerCase())
  if (kind) return { kind, label, body }
}

/** Keep the shared reader's labels and recognise translated lines and standalone headings too. */
export function withNotes(blocks: Block[]): Block[] {
  return sharedNotes(blocks).flatMap((b, index, all): Block[] => {
    if (b.t !== 'p' || !b.c.some(n => n.t === 'strong')) return [b]
    const lines: Inline[][] = [[]]
    for (const n of b.c) {
      if (n.t !== 'text') lines.at(-1)!.push(n)
      else n.v.split('\n').forEach((v, i) => {
        if (i) lines.push([])
        if (v) lines.at(-1)!.push({ t: 'text', v })
      })
    }
    const result: Block[] = []
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      const row = rowOf(line)
      const prev = result.at(-1)
      const after = all[index + 1]?.t
      // Alone only over what the card can take in: else the words would stand outside an empty row.
      if (row && (row.body.length || i + 1 < lines.length || after === 'list' || (row.kind === 'next' && after === 'quote'))) {
        // A label on its own can introduce the next line, never the rest of the paragraph.
        const next = lines[i + 1]
        if (!row.body.length && next && !rowOf(next)) {
          result.push({ t: 'note', kind: row.kind, c: [...line, { t: 'text', v: '\n' }, ...next] })
          i++
        } else result.push({ t: 'note', kind: row.kind, c: line })
      } else if (prev?.t === 'p') prev.c.push({ t: 'text', v: '\n' }, ...line)
      else result.push({ t: 'p', c: [...line] })
    }
    return result.some(n => n.t === 'note') ? result : [b]
  })
}

function plain(nodes: Inline[]): string {
  return nodes.map(n => {
    if ('v' in n) return n.v
    const label = plain(n.c)
    if (n.t !== 'link') return label
    return label && label !== n.url ? `${label} (${n.url})` : n.url
  }).join('')
}

function quoteText(blocks: Block[]): string {
  return blocks.map(b => {
    switch (b.t) {
      case 'quote': return quoteText(b.c)
      case 'code': return b.v
      case 'hr': return '---'
      case 'table': return [b.head, ...b.rows].map(row => row.map(plain).join('\t')).join('\n')
      case 'list': return b.items.map((item, i) => `${b.ordered ? b.start + i + '.' : '-'} ${quoteText(item).replace(/\n(?=[^\n])/g, '\n   ')}`).join('\n')
      default: return plain(b.c)
    }
  }).join('\n\n')
}

/** Only siblings in this answer can share a card. A following quote keeps its own place. */
export function noteCards(blocks: Block[]): (Block | NoteCard)[] {
  const out: (Block | NoteCard)[] = []
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]
    const row = b.t === 'note' && rowOf(b.c, b.kind)
    if (!row) { out.push(b); continue }
    const next = blocks[i + 1]
    if (!row.body.length && next?.t === 'list') {
      row.list = next
      const first = next.items[0]?.[0]
      if (first?.t === 'p') row.body = first.c
      i++
    } else if (row.kind === 'next' && next?.t === 'quote') row.quote = quoteText(next.c)
    const last = out.at(-1)
    if (last?.t === 'card') last.rows.push(row)
    else out.push({ t: 'card', rows: [row] })
  }
  return out
}

export function canFold(row: NoteRow, overflow: boolean): boolean {
  if (row.kind === 'warning') return false
  const items = row.list?.items
  return overflow || !!items && (items.length > 1 || items[0]?.length > 1)
}

export async function copyQuote(text: string, write: (text: string) => Promise<void>): Promise<string> {
  try {
    await write(text)
    return 'Kimásolva'
  } catch {
    return 'Másolási hiba'
  }
}
