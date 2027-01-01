// A long answer of a Haszno tool (a list of products, orders, statistics) would stay in BLUE's conversation until the end and push
// the owner's words out. The app keeps it here instead: BLUE gets its beginning, and asks for the part it needs.
import type { ToolResult } from './gate'
import { ok, refused } from './gate'
import { cleanText } from './logic'
import { sameWord, words } from './memory'

/** Characters. A shorter answer goes through whole. */
export const LONG = 16_000
export const HEAD = 5_000
export const PART = 8_000
const PIECE = 1_200
const KEPT_MAX = 12
const CHARS_MAX = 8_000_000

/** Not between the two halves of an emoji. */
const edge = (text: string, at: number): number => (at > 0 && at < text.length && /[\ud800-\udbff]/.test(text[at - 1]!) ? at - 1 : at)
/** At the end of a record or a line, if there is one in the second half. */
function pieces(text: string): string[] {
  const out: string[] = []
  for (let at = 0; at < text.length;) {
    let end = Math.min(text.length, at + PIECE)
    if (end < text.length) {
      const half = text.slice(at + PIECE / 2, end), cut = Math.max(half.lastIndexOf('\n'), half.lastIndexOf('},'), half.lastIndexOf('", '))
      if (cut >= 0) end = at + PIECE / 2 + cut + 1
    }
    end = edge(text, end)
    out.push(text.slice(at, end))
    at = end
  }
  return out
}

export interface Aside {
  /** The same answer, or its beginning with how to get the rest. */
  fit(name: string, result: ToolResult): ToolResult
  /** The answer of look_in_result. */
  look(args: Record<string, unknown>): ToolResult
  clear(): void
}

export function createAside(): Aside {
  const kept = new Map<string, string>()
  let made = 0
  return {
    fit(name, result) {
      // An error is short, and a picture is no text.
      if (result.isError || result.content.some((c) => c.type !== 'text')) return result
      const text = result.content.map((c) => c.text ?? '').join('\n')
      if (text.length <= LONG || text.length > CHARS_MAX) return result
      const id = `r${++made}`
      kept.set(id, text)
      let chars = [...kept.values()].reduce((n, t) => n + t.length, 0)
      for (const [old, t] of kept) {
        if (kept.size <= KEPT_MAX && chars <= CHARS_MAX) break
        kept.delete(old)
        chars -= t.length
      }
      return ok(`${text.slice(0, edge(text, HEAD))}\n\n[Haszno app] This is only the beginning: ${HEAD} of ${text.length} characters of ${name}. The whole answer is kept as "${id}". Get what you need with look_in_result: words finds the places, part (1 to ${Math.ceil(text.length / PART)}) reads on. Never count, add up or say "all" from this beginning alone; a narrower question to the tool is often better.`)
    },
    look(args) {
      const id = cleanText(args.id, 20), text = kept.get(id)
      if (text === undefined) return refused('This answer is not kept any more. Ask the tool again.')
      const asked = words(cleanText(args.words, 200)), parts = Math.ceil(text.length / PART)
      if (asked.length) {
        const found = pieces(text).map((piece, i) => { const have = words(piece); return { piece, i, hits: asked.filter((a) => have.some((w) => sameWord(a, w))).length } }).filter((p) => p.hits)
        if (!found.length) return ok(`None of these words stands in "${id}".`)
        const shown = [...found].sort((a, b) => b.hits - a.hits || a.i - b.i).slice(0, Math.floor(PART / PIECE)).sort((a, b) => a.i - b.i)
        return ok(`${shown.map((p) => p.piece).join('\n[…]\n')}\n\n[Haszno app] ${shown.length} of ${found.length} places in "${id}" with these words.`)
      }
      const part = args.part === undefined ? 1 : args.part
      if (typeof part !== 'number' || !Number.isInteger(part) || part < 1 || part > parts) return refused(`part is 1 to ${parts}.`)
      return ok(`${text.slice(edge(text, (part - 1) * PART), edge(text, part * PART))}\n\n[Haszno app] Part ${part} of ${parts} of "${id}".`)
    },
    clear: () => kept.clear()
  }
}
