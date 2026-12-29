import type { Block, Inline } from '../../../blue-code/shared/markdownTree'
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
