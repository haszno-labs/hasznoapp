// A small markdown reader for BLUE's answers: text in, a tree out; no HTML, no React. The text is a stranger's:
// every step moves forward (no backtracking patterns, bounded depth), and what is not understood stays as written.
export type Inline =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  /** The name of a program in a sentence, only from withPrograms(). */
  | { t: 'program'; kind: 'claude' | 'codex'; v: string }
  | { t: 'strong' | 'em' | 'del'; c: Inline[] }
  /** href: null when the address may not be opened; url is what is shown. */
  | { t: 'link'; href: string | null; url: string; c: Inline[] }

export type Align = 'left' | 'center' | 'right' | null
export type NoteKind = 'important' | 'warning' | 'next'
export type Block =
  | { t: 'p'; c: Inline[] }
  | { t: 'h'; level: number; c: Inline[] }
  | { t: 'code'; lang: string; v: string }
  | { t: 'quote'; c: Block[] }
  | { t: 'list'; ordered: boolean; start: number; items: Block[][] }
  | { t: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] }
  | { t: 'hr' }
  /** A line the owner must not miss, only from withNotes(). */
  | { t: 'note'; kind: NoteKind; c: Inline[] }

const MAX_DEPTH = 8
const MAX_COLUMNS = 24

const FENCE = /^ {0,3}(`{3,}|~{3,})/
const HEADING = /^ {0,3}(#{1,6})(?=[ \t]|$)/
const ITEM = /^( {0,12})([-*+]|\d{1,9}[.)])(?:[ \t]+|$)/
const QUOTE = /^ {0,3}>/

const blank = (line: string): boolean => !line.trim()
const indentOf = (line: string): number => line.length - line.trimStart().length

function isRule(line: string): boolean {
  if (indentOf(line) > 3) return false
  const s = line.replace(/[ \t]/g, '')
  if (s.length < 3 || !'-*_'.includes(s[0])) return false
  for (let i = 1; i < s.length; i++) if (s[i] !== s[0]) return false
  return true
}

/** A table row cut at its unescaped pipes; the outer pipes are only a frame. */
function cells(line: string): string[] {
  const s = line.trim()
  const out: string[] = []
  let from = 0
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') i++
    else if (s[i] === '|') { out.push(s.slice(from, i)); from = i + 1 }
  }
  out.push(s.slice(from))
  if (out.length > 1 && s.startsWith('|')) out.shift()
  if (out.length > 1 && from === s.length) out.pop()
  return out.map((c) => c.trim())
}

/** The alignments, when these two lines open a table. */
function tableAt(head: string, rule: string | undefined): Align[] | null {
  if (rule === undefined || !head.includes('|') || !rule.includes('-') || !rule.includes('|')) return null
  const marks = cells(rule)
  if (marks.length > MAX_COLUMNS || marks.length !== cells(head).length || !marks.every((m) => /^:?-+:?$/.test(m))) return null
  return marks.map((m) => m.startsWith(':') ? m.endsWith(':') ? 'center' : 'left' : m.endsWith(':') ? 'right' : null)
}

/** Would this line end the paragraph or the list item before it? */
function opensBlock(line: string, next: string | undefined): boolean {
  if (FENCE.test(line) || HEADING.test(line) || QUOTE.test(line) || isRule(line) || tableAt(line, next)) return true
  const item = ITEM.exec(line)
  // "2026. december" at the start of a line is a sentence, not a list.
  return !!item && line.length > item[0].length && (!/\d/.test(item[2]) || parseInt(item[2], 10) === 1)
}

export function parse(source: string): Block[] {
  return blocks(source.replace(/\r\n?|\u2028|\u2029/g, '\n').split('\n'), 0)
}

function blocks(lines: string[], depth: number): Block[] {
  const out: Block[] = []
  const deeper = depth < MAX_DEPTH
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (blank(line)) { i++; continue }

    const fence = FENCE.exec(line)
    if (fence) {
      const mark = fence[1]
      const info = line.slice(fence[0].length).trim()
      if (mark[0] === '~' || !info.includes('`')) {
        const indent = indentOf(line)
        const body: string[] = []
        for (i++; i < lines.length; i++) {
          const end = lines[i].trim()
          if (indentOf(lines[i]) <= 3 && end.length >= mark.length && end === mark[0].repeat(end.length)) { i++; break }
          body.push(lines[i].slice(Math.min(indent, indentOf(lines[i]))))
        }
        out.push({ t: 'code', lang: info, v: body.join('\n') })
        continue
      }
    }

    const heading = HEADING.exec(line)
    if (heading) {
      let text = line.slice(heading[0].length).trim()
      // Closing #s count only after a space: "C#" stays.
      let end = text.length
      while (end && text[end - 1] === '#') end--
      if (end < text.length && (!end || text[end - 1] === ' ')) text = text.slice(0, end).trim()
      out.push({ t: 'h', level: heading[1].length, c: inline(text) })
      i++
      continue
    }

    if (isRule(line)) { out.push({ t: 'hr' }); i++; continue }

    if (deeper && QUOTE.test(line)) {
      const body: string[] = []
      for (; i < lines.length && QUOTE.test(lines[i]); i++) body.push(lines[i].replace(QUOTE, '').replace(/^ /, ''))
      out.push({ t: 'quote', c: blocks(body, depth + 1) })
      continue
    }

    const align = tableAt(line, lines[i + 1])
    if (align) {
      const head = cells(line).map(inline)
      const rows: Inline[][][] = []
      for (i += 2; i < lines.length && !blank(lines[i]) && lines[i].includes('|'); i++) {
        const row = cells(lines[i])
        // More cells than the head has: they stay, in the last one.
        if (row.length > align.length) row.push(row.splice(align.length - 1).join(' | '))
        while (row.length < align.length) row.push('')
        rows.push(row.map(inline))
      }
      out.push({ t: 'table', align, head, rows })
      continue
    }

    const first = deeper ? ITEM.exec(line) : null
    if (first) {
      const ordered = /\d/.test(first[2])
      const items: Block[][] = []
      const base = first[1].length
      let item: RegExpExecArray | null = first
      while (item) {
        // What is indented under the marker belongs to the item.
        const inner = item[1].length + item[2].length + 1
        const body = [lines[i].slice(item[0].length)]
        for (i++; i < lines.length; i++) {
          const next = lines[i]
          if (blank(next)) {
            let j = i + 1
            while (j < lines.length && blank(lines[j])) j++
            if (j >= lines.length || indentOf(lines[j]) < base + 2) break
            for (; i < j; i++) body.push('')
            i--
          } else if (indentOf(next) >= base + 2) body.push(next.slice(Math.min(inner, indentOf(next))))
          else if (!ITEM.test(next) && !opensBlock(next, lines[i + 1]) && !blank(body[body.length - 1])) body.push(next)
          else break
        }
        items.push(blocks(body, depth + 1))
        let j = i
        while (j < lines.length && blank(lines[j])) j++
        item = j < lines.length && !isRule(lines[j]) ? ITEM.exec(lines[j]) : null
        if (item && (/\d/.test(item[2]) !== ordered || item[1].length < base)) item = null
        if (item) i = j
      }
      out.push({ t: 'list', ordered, start: ordered ? parseInt(first[2], 10) : 1, items })
      continue
    }

    const body = [line]
    for (i++; i < lines.length && !blank(lines[i]) && !opensBlock(lines[i], lines[i + 1]); i++) body.push(lines[i])
    out.push({ t: 'p', c: inline(body.join('\n').trim()) })
  }
  return out
}

/** The address when the app may open it (http and https only), in the form the browser will use. */
export function safeUrl(raw: string): string | null {
  if (!/^https?:\/\//i.test(raw)) return null
  try { return new URL(raw).href } catch { return null }
}

function link(raw: string, label: Inline[] | null): Inline {
  const href = safeUrl(raw)
  // A foreign letter or a hidden mark in an address is shown encoded, so it cannot pass for another one.
  const url = href && /[^\x21-\x7e]/.test(raw) ? href : raw
  return { t: 'link', href, url, c: label ?? [] }
}

/** A bare address at this place; the sentence's own punctuation is not part of it, nor a mark that closes an open emphasis. */
function bareUrl(s: string, at: number, closing: string): string | null {
  const re = /https?:\/\/[^\s<>"`|/][^\s<>"`|]*/iy
  re.lastIndex = at
  const found = re.exec(s)?.[0]
  if (!found) return null
  let open = 0, close = 0
  for (const ch of found) { if (ch === '(') open++; else if (ch === ')') close++ }
  let end = found.length
  for (; end; end--) {
    const ch = found[end - 1]
    if (ch === ')' && close > open) close--
    else if (!`.,;:!?'*]}${closing}`.includes(ch)) break
  }
  const url = found.slice(0, end)
  return /^https?:\/\/[^/]/i.test(url) ? url : null
}

/** Where the address of [label](address) ends, or -1. */
function closingParen(s: string, from: number): number {
  let level = 0
  const limit = Math.min(s.length, from + 2000)
  for (let i = from; i < limit; i++) {
    const ch = s[i]
    if (ch === '(') level++
    else if (ch === ')') { if (!level) return i; level-- }
    else if (ch === ' ' || ch === '\n') return -1
  }
  return -1
}

const plain = (c: Inline[]): string => c.map((n) => n.t === 'text' || n.t === 'code' || n.t === 'program' ? n.v : n.t === 'link' ? n.url : plain(n.c)).join('')
export const textOf = plain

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

interface Open { at: number; mark: string }

export function inline(s: string): Inline[] {
  const out: Inline[] = []
  /** How deeply each node of out is nested; a hostile pile of markers stays text instead of becoming a deep tree. */
  const deep: number[] = []
  const stacks: Record<string, Open[]> = { '**': [], '*': [], __: [], _: [], '~~': [], '[': [] }
  let text = ''
  const push = (node: Inline, depth = 0): void => { out.push(node); deep.push(depth) }
  const flush = (): void => { if (text) push({ t: 'text', v: text }); text = '' }

  // Backtick runs by their length, so that the closing one is found without searching again.
  const ticks = new Map<number, { at: number[]; next: number }>()
  for (const m of s.matchAll(/`+/g)) {
    const list = ticks.get(m[0].length) ?? { at: [], next: 0 }
    list.at.push(m.index)
    ticks.set(m[0].length, list)
  }

  /** Turns everything after the opener into one node; openers left inside stay as the text they are. */
  const wrap = (open: Open, make: (c: Inline[]) => Inline): void => {
    for (const stack of Object.values(stacks)) while (stack.length && stack[stack.length - 1].at >= open.at) stack.pop()
    let depth = 0
    for (let i = open.at + 1; i < out.length; i++) if (deep[i] > depth) depth = deep[i]
    const c = out.splice(open.at + 1)
    deep.length = open.at + 1
    out[open.at] = make(c)
    deep[open.at] = depth + 1
    if (depth + 1 >= MAX_DEPTH) for (const stack of Object.values(stacks)) stack.length = 0
  }

  for (let i = 0; i < s.length;) {
    const ch = s[i]
    if (ch === '\\' && i + 1 < s.length && '\\`*_[]()#+-.!|~>'.includes(s[i + 1])) { text += s[i + 1]; i += 2; continue }

    if (ch === '`') {
      let n = 1
      while (s[i + n] === '`') n++
      const list = ticks.get(n)
      while (list && list.next < list.at.length && list.at[list.next] <= i) list.next++
      const end = list?.at[list.next]
      if (end === undefined) { text += s.slice(i, i + n); i += n; continue }
      let v = s.slice(i + n, end).replace(/\n/g, ' ')
      if (v.length > 2 && v.startsWith(' ') && v.endsWith(' ')) v = v.slice(1, -1)
      flush()
      push({ t: 'code', v })
      i = end + n
      continue
    }

    if (ch === '[') {
      flush()
      stacks['['].push({ at: out.length, mark: '[' })
      push({ t: 'text', v: '[' })
      i++
      continue
    }
    if (ch === ']') {
      const open = stacks['['].pop()
      const end = open && s[i + 1] === '(' ? closingParen(s, i + 2) : -1
      if (open && end > i + 2) {
        flush()
        const url = s.slice(i + 2, end)
        // ![picture](address): no picture is loaded, it is a link like any other.
        const before = out[open.at - 1]
        if (before?.t === 'text' && before.v.endsWith('!')) out[open.at - 1] = { t: 'text', v: before.v.slice(0, -1) }
        wrap(open, (c) => link(url, c))
        i = end + 1
        continue
      }
      text += ch
      i++
      continue
    }

    if ((ch === 'h' || ch === 'H') && !stacks['['].length && !/[\p{L}\p{N}]/u.test(s[i - 1] ?? '')) {
      const url = bareUrl(s, i, (stacks._.length || stacks.__.length ? '_' : '') + (stacks['~~'].length ? '~' : ''))
      if (url) { flush(); push(link(url, null)); i += url.length; continue }
    }

    if (ch === '*' || ch === '_' || ch === '~') {
      let n = 1
      while (s[i + n] === ch) n++
      const before = s[i - 1] ?? ' ', after = s[i + n] ?? ' '
      const inWord = /[\p{L}\p{N}]/u.test(before) && /[\p{L}\p{N}]/u.test(after)
      // 2*3*4 and snake_case are not emphasis.
      const usable = ch === '~' ? n === 2 : n <= 3 && !(inWord && (ch === '_' || n === 1))
      if (!usable) { text += s.slice(i, i + n); i += n; continue }
      const canOpen = !/\s/.test(after), canClose = !/\s/.test(before)
      flush()
      const pair = ch + ch
      const marks = ch === '~' ? ['~~'] : n === 1 ? [ch] : n === 2 ? [pair] : [pair, ch]
      // ***: the one opened last is closed first.
      if (n === 3 && canClose && (stacks[ch].at(-1)?.at ?? -1) > (stacks[pair].at(-1)?.at ?? -1)) marks.reverse()
      for (const mark of marks) {
        const open = canClose ? stacks[mark].at(-1) : undefined
        if (open && open.at < out.length - 1) wrap(open, (c) => ({ t: mark === '~~' ? 'del' : mark.length === 2 ? 'strong' : 'em', c }))
        else {
          if (canOpen) stacks[mark].push({ at: out.length, mark })
          push({ t: 'text', v: mark })
        }
      }
      i += n
      continue
    }

    text += ch
    i++
  }
  flush()
  return out
}

const NOTES: Record<string, NoteKind> = { fontos: 'important', important: 'important', figyelem: 'warning', warning: 'warning', 'következő lépés': 'next', 'next step': 'next' }
/** "**Fontos:** …" at the start of a line: the sign may stand in the bold or right behind it. */
function noteOf(line: Inline[]): NoteKind | null {
  const [first, second] = line
  if (first?.t !== 'strong' || !second) return null
  const label = textOf(first.c).trim(), rest = textOf(line.slice(1))
  if (!label.endsWith(':') && !rest.startsWith(':')) return null
  return rest.replace(/^:/, '').trim() ? NOTES[label.replace(/:$/, '').toLowerCase()] ?? null : null
}
/** The same answer with those lines as blocks of their own; every word stays. */
export function withNotes(blocks: Block[]): Block[] {
  return blocks.flatMap((b): Block[] => {
    if (b.t !== 'p') return [b]
    const lines: Inline[][] = [[]]
    for (const n of b.c) {
      const [first, ...more] = n.t === 'text' ? n.v.split('\n') : []
      if (first === undefined) lines.at(-1)!.push(n)
      else {
        if (first) lines.at(-1)!.push({ t: 'text', v: first })
        for (const v of more) lines.push(v ? [{ t: 'text', v }] : [])
      }
    }
    if (!lines.some(noteOf)) return [b]
    const out: Block[] = []
    for (const line of lines) {
      const kind = noteOf(line), last = out.at(-1)
      if (kind) out.push({ t: 'note', kind, c: line })
      else if (last?.t === 'p') last.c.push({ t: 'text', v: '\n' }, ...line)
      else if (line.length) out.push({ t: 'p', c: [...line] })
    }
    return out
  })
}

export interface Token { k: '' | 'str' | 'com' | 'kw'; v: string }

const WORDS = new Set(('abstract and as async await begin break case catch class const continue def default del delete do elif else elsif end enum esac except export ' +
  'extends false fi final finally fn for from func function if implements import in insert instanceof interface is let match mod new nil none not null or ' +
  'package pass private protected pub public raise return select self static struct super switch this throw trait true try type typeof undefined update use ' +
  'var void where while with yield FROM SELECT WHERE INSERT UPDATE DELETE AND OR NOT NULL JOIN ON ORDER GROUP BY LIMIT CREATE TABLE ALTER True False None').split(' '))

/** Strings, comments and keywords; only for a block that says what it is written in. */
export function tokens(code: string, lang: string): Token[] {
  const name = lang.toLowerCase().split(/\s/)[0]
  if (!name || /^(text|txt|plain|md|markdown|log|diff|output)$/.test(name) || code.length > 20_000) return [{ k: '', v: code }]
  const hash = /^(sh|bash|shell|zsh|console|py|python|rb|ruby|yaml|yml|toml|ini|env|conf|dockerfile|make|makefile|r|perl|php)$/.test(name)
  const slash = !/^(sh|bash|shell|zsh|console|py|python|rb|ruby|yaml|yml|toml|ini|env|conf|dockerfile|make|makefile|sql|html|xml)$/.test(name)
  const sql = name === 'sql' || name === 'lua'
  const markup = /^(html|xml|svg|vue|svelte)$/.test(name)
  const out: Token[] = []
  let from = 0
  const take = (k: Token['k'], at: number, end: number): number => {
    if (at > from) out.push({ k: '', v: code.slice(from, at) })
    out.push({ k, v: code.slice(at, end) })
    return from = end
  }
  const until = (mark: string, at: number, keep: boolean): number => {
    const end = code.indexOf(mark, at)
    return end < 0 ? code.length : end + (keep ? mark.length : 0)
  }
  const word = /[A-Za-z_$][A-Za-z0-9_$]*/y
  for (let i = 0; i < code.length;) {
    const ch = code[i], start = i === 0 || /\s/.test(code[i - 1])
    if (slash && ch === '/' && code[i + 1] === '*') i = take('com', i, until('*/', i + 2, true))
    else if ((slash && ch === '/' && code[i + 1] === '/' && code[i - 1] !== ':') || (hash && ch === '#' && start) || (sql && ch === '-' && code[i + 1] === '-')) i = take('com', i, until('\n', i, false))
    else if (markup && code.startsWith('<!--', i)) i = take('com', i, until('-->', i + 4, true))
    else if (ch === '"' || ch === '\'' || ch === '`') {
      // Unclosed: the string runs to the end of the line, so no character is looked at twice.
      let j = i + 1
      while (j < code.length && code[j] !== ch && (ch === '`' || code[j] !== '\n')) j += code[j] === '\\' ? 2 : 1
      i = take('str', i, Math.min(code.length, code[j] === ch ? j + 1 : j))
    } else {
      word.lastIndex = i
      const found = word.exec(code)?.[0]
      if (!found) i++
      else if (WORDS.has(found)) i = take('kw', i, i + found.length)
      else i += found.length
    }
  }
  if (from < code.length) out.push({ k: '', v: code.slice(from) })
  return out
}
