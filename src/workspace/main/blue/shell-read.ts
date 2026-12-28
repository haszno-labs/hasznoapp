// The text of a shell command as its parts: which programs it starts, with which words, where their output goes. It runs nothing and
// reads no file. For the warnings on a command's card (danger-rules.ts): what it does not understand it says, and still gives the rest.

export interface Word {
  /** Where it begins in the text. */
  from: number
  /** Without its quotes; an expansion stays as it was written. */
  text: string
  /** Exactly these characters: nothing in it is filled in by the shell. */
  plain: boolean
  /** It begins with a ~ that means the home folder. */
  tilde: boolean
  quoted: boolean
  /** It has a * ? [ or { outside its quotes. */
  pattern?: true
  /** …where the names of files that fit may begin with a -, so that a program takes them for options. */
  globs?: true
  /** The shell makes several words of it: {a,b}. {1..9} only counts. */
  spreads?: true
  /** A $ or ` that is only a sign here. Something later may still run what stands behind it. */
  raw?: true
  /** What stands in its $(…), `…` and <(…). */
  inner: string[]
}
export interface Command {
  words: Word[]
  /** > and >>; not to another output. */
  writes: { to: Word; adds: boolean }[]
  /** < file; the last one. */
  reads?: Word
  /** All of them, also those with a number: 3< file. */
  opens: Word[]
  /** Lines of a heredoc or the words of a <<<. */
  fed?: string
  /** What stands in the $( ) of those lines. */
  inner: string[]
  /** The one whose output it gets. */
  after?: Command
  /** Where it stands in the text, and the lines of its heredocs. */
  from: number
  to: number
  bodies: [number, number][]
  /** Where its <<X stand. */
  signs: [number, number][]
  /** How many ( ) it stands in, and how many were opened before it. */
  depth: number
  opened: number
}
export interface Read { commands: Command[]; /** false: something is not closed, so the shell may take it otherwise. */ whole: boolean }

const HEREDOC = /<<(-?)[ \t]*(['"]?)([A-Za-z_][\w.-]*)\2/y
/** From `at` on lines come that are only text, up to the one that says `end`. */
function pastLines(text: string, at: number, end: string, tabs: boolean): { to: number; past: number; ends: boolean } {
  while (at < text.length) {
    const stop = text.indexOf('\n', at), line = text.slice(at, stop < 0 ? undefined : stop), past = stop < 0 ? text.length : stop + 1
    if ((tabs ? line.replace(/^\t+/, '') : line) === end) return { to: at, past, ends: true }
    at = past
  }
  return { to: text.length, past: text.length, ends: false }
}

/** The end of what opened just before `at`: `close` is the sign that ends it. Quotes and further brackets inside are followed. -1: it has no end. */
function endOf(text: string, at: number, close: string): number {
  const open = [close]
  let lines: { end: string; tabs: boolean }[] = []
  for (let i = at; i < text.length; i++) {
    const c = text[i]!, now = open[open.length - 1]!
    if (now === '\'') { if (c === '\'') open.pop(); continue }
    if (c === '\\') { i++; continue }
    if (c === now) { open.pop(); if (!open.length) return i; continue }
    if (c === '$' && (text[i + 1] === '(' || text[i + 1] === '{')) { open.push(text[++i] === '(' ? ')' : '}'); continue }
    if (c === '`') { open.push('`'); continue }
    if (now === '"') continue
    if (c === '<' && text[i + 1] === '<') {
      HEREDOC.lastIndex = i
      const found = HEREDOC.exec(text)
      if (found) { lines.push({ end: found[3]!, tabs: found[1] === '-' }); i += found[0].length - 1 } else while (text[i + 1] === '<') i++
      continue
    }
    if (c === '\n' && lines.length) {
      for (const { end, tabs } of lines) i = pastLines(text, i + 1, end, tabs).past - 1
      lines = []
      continue
    }
    if (c === '"' || (c === '\'' && now !== '}')) open.push(c)
    else if (c === '(' && now === ')') open.push(')')
  }
  return -1
}

/** What stands in a $( ) is a sum, $(( )): its first ( is closed by its last ). $((a); (b)) are two commands. */
const counts = (inside: string): boolean => inside.startsWith('(') && endOf(inside, 1, ')') === inside.length - 1

/** What may stand before the first word of a command. */
const BEFORE = /^(?:if|then|else|elif|do|while|until|time|!|\{)$/
const SPACE = /[ \t\r]/, ENDS = /[ \t\r\n;&|()<>]/

export function readShell(text: string): Read {
  const commands: Command[] = []
  let whole = true, i = 0, depth = 0, opened = 0, piped: Command | undefined
  let now: Command | undefined
  let waiting: { of: Command; end: Word; tabs: boolean }[] = []
  /** Where the last word ended: a number right before a > is none of the words. */
  let ended = -1
  /** So many (( are followed to their end; nobody writes more. */
  let tries = 100
  /** The case … esac that are open, each with the depth it stands at. pattern: what comes now is not a command but what fits, up to its ). */
  const cases: number[] = []
  let pattern = false
  /** One had no ): no more are looked for, or a long text of them would take for ever. */
  let broken = false
  const begin = (): Command => now ??= { words: [], writes: [], opens: [], from: i, to: i, bodies: [], signs: [], inner: [], depth, opened, ...(piped ? { after: piped } : {}) }
  const finish = (pipes = false): void => {
    if (now) commands.push(now)
    piped = pipes ? now ?? piped : undefined
    now = undefined
  }
  /** One word from i on. */
  const word = (): Word => {
    const w: Word = { from: i, text: '', plain: true, tilde: text[i] === '~', quoted: false, inner: [] }
    /** After a $ or at a `: what the shell fills in. */
    const filled = (): void => {
      w.plain = false
      const from = i
      if (text[i] === '`') {
        const end = endOf(text, i + 1, '`')
        if (end < 0) whole = false
        w.inner.push(text.slice(i + 1, end < 0 ? undefined : end))
        i = end < 0 ? text.length : end + 1
      } else if (text[i + 1] === '(' || text[i + 1] === '{') {
        const round = text[i + 1] === '(', end = endOf(text, i + 2, round ? ')' : '}')
        if (end < 0) whole = false
        const inside = text.slice(i + 2, end < 0 ? undefined : end)
        // $(( )) only counts, and what ${ } fills in may hold a command of its own.
        if (round && !counts(inside)) w.inner.push(inside)
        else if (/\$\(|`/.test(inside)) w.inner.push(...insides(inside))
        i = end < 0 ? text.length : end + 1
      } else i++
      w.text += text.slice(from, i)
    }
    let brace = false
    while (i < text.length) {
      const c = text[i]!
      if (c === '\\') {
        if (/[$`]/.test(text[i + 1] ?? '')) w.raw = true
        if (text[i + 1] !== '\n') w.text += text[i + 1] ?? ''
        if (i + 1 >= text.length) whole = false
        w.quoted = true
        i += 2
      } else if (c === '\'') {
        const end = text.indexOf('\'', i + 1)
        if (end < 0) whole = false
        if (/[$`]/.test(text.slice(i + 1, end < 0 ? undefined : end))) w.raw = true
        w.text += text.slice(i + 1, end < 0 ? undefined : end)
        w.quoted = true
        i = end < 0 ? text.length : end + 1
      } else if (c === '"') {
        w.quoted = true
        i++
        for (;;) {
          if (i >= text.length) { whole = false; break }
          const d = text[i]!
          if (d === '"') { i++; break }
          if (d === '\\' && /[$`"\\\n]/.test(text[i + 1] ?? '')) { if (/[$`]/.test(text[i + 1]!)) w.raw = true; if (text[i + 1] !== '\n') w.text += text[i + 1]; i += 2 }
          else if (d === '`' || (d === '$' && /[\w({@*#?!$-]/.test(text[i + 1] ?? ''))) filled()
          else { w.text += d; i++ }
        }
      } else if (c === '`' || (c === '$' && /[\w({@*#?!$-]/.test(text[i + 1] ?? ''))) filled()
      else if (c === '$' && (text[i + 1] === '\'' || text[i + 1] === '"')) i++
      else if ((c === '<' || c === '>') && text[i + 1] === '(') {
        const end = endOf(text, i + 2, ')')
        if (end < 0) whole = false
        w.plain = false
        w.inner.push(text.slice(i + 2, end < 0 ? undefined : end))
        w.text += text.slice(i, end < 0 ? undefined : end + 1)
        i = end < 0 ? text.length : end + 1
      } else if (ENDS.test(c)) break
      else {
        if (/[*?[{]/.test(c)) w.pattern = true
        if (/[*?[]/.test(c) && /^(?:-|$)/.test(w.text)) w.globs = true
        if (c === '{') brace = true
        else if (brace && (c === ',' || (c === '.' && text[i + 1] === '.'))) w.spreads = true
        w.text += c
        i++
      }
    }
    if (w.spreads && /^\{\d+\.\.\d+\}$/.test(text.slice(w.from, i))) delete w.spreads
    return w
  }
  const spaces = (): void => { while (i < text.length && (SPACE.test(text[i]!) || (text[i] === '\\' && text[i + 1] === '\n'))) i += text[i] === '\\' ? 2 : 1 }
  while (i < text.length) {
    spaces()
    if (i >= text.length) break
    const c = text[i]!, next = text[i + 1]
    if (pattern && c !== '#' && c !== '\n') {
      pattern = false
      const from = c === '(' ? i + 1 : i, none = broken || /^esac(?![^\s;&|)])/.test(text.slice(i, i + 5)), end = none ? -1 : endOf(text, from, ')')
      if (end < 0 && !none) { broken = true; whole = false }
      if (end >= 0) {
        // What stands in a $( ) there runs too.
        const inner = insides(text.slice(from, end))
        if (inner.length) { begin().inner.push(...inner); finish() }
        i = end + 1
        continue
      }
    }
    if (c === '#') { while (i < text.length && text[i] !== '\n') i++; continue }
    if (c === '\n') {
      if (now) finish()
      i++
      for (const { of, end, tabs } of waiting) {
        const { to, past, ends } = pastLines(text, i, end.text, tabs)
        if (!ends) whole = false
        of.fed = text.slice(i, to)
        if (!end.quoted) of.inner.push(...insides(of.fed))
        of.bodies.push([i, past])
        i = past
      }
      waiting = []
      continue
    }
    if (c === '&' && next === '>') {
      const of = begin()
      i += 2
      const adds = text[i] === '>'
      if (adds) i++
      spaces()
      of.writes.push({ to: word(), adds })
      of.to = i
      continue
    }
    if (c === ';' && (next === ';' || next === '&') && cases[cases.length - 1] === depth) { finish(); i += next === ';' && text[i + 2] === '&' ? 3 : 2; pattern = true; continue }
    if (c === ';' || c === '&') { finish(); i++; continue }
    if (c === '|') { finish(next !== '|'); i += next === '|' || next === '&' ? 2 : 1; continue }
    if (c === '(') {
      // (( )) only counts.
      const end = next === '(' && !now?.words.length && tries-- > 0 ? endOf(text, i + 2, ')') : -1
      if (end > 0 && text[end + 1] === ')') {
        finish()
        // …but a $( ) in it runs.
        const inner = insides(text.slice(i + 2, end))
        if (inner.length) { begin().inner.push(...inner); finish() }
        i = end + 2
        continue
      }
      finish(); i++; depth++; opened++
      continue
    }
    if (c === ')') { finish(); i++; depth = Math.max(0, depth - 1); continue }
    const of = begin()
    if ((c === '<' || c === '>') && next !== '(') {
      if (c === '<' && next === '<' && text[i + 2] === '<') {
        i += 3
        spaces()
        const w = word()
        of.fed = w.text
        of.inner.push(...w.inner)
      } else if (c === '<' && next === '<') {
        const from = i
        i += 2
        const tabs = text[i] === '-'
        if (tabs) i++
        spaces()
        waiting.push({ of, end: word(), tabs })
        of.signs.push([from, i])
      } else {
        if (ended === i && /^\d+$/.test(of.words[of.words.length - 1]?.text ?? '')) of.words.pop()
        i++
        // <> opens it for both.
        const adds = c === '>' && text[i] === '>', both = c === '<' && text[i] === '>'
        const other = text[i] === '&'
        if (adds || other || text[i] === '|' || text[i] === '>') i++
        spaces()
        const to = word()
        if (c === '<') { of.reads = to; of.opens.push(to) }
        if (both) of.writes.push({ to, adds: false })
        else if (c === '>' && !(other && /^(?:\d+|-)$/.test(to.text))) of.writes.push({ to, adds })
      }
    } else { of.words.push(word()); ended = i }
    of.to = i
    const last = of.words[of.words.length - 1]
    if (of.words.length > 20 || last?.quoted || (last?.text !== 'in' && last?.text !== 'esac')) continue
    const begins = of.words.slice(of.words.findIndex((w) => w.quoted || !BEFORE.test(w.text)))
    if (last.text === 'in' && begins.length === 3 && begins[0]!.text === 'case' && !begins[0]!.quoted) { finish(); cases.push(depth); pattern = true }
    else if (last.text === 'esac' && begins.length === 1 && cases[cases.length - 1] === depth) cases.pop()
  }
  finish()
  if (waiting.length) whole = false
  return { commands, whole }
}

/** The $( ) and ` ` that stand somewhere in a text. */
export function insides(text: string): string[] {
  const list: string[] = []
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '\\') { i++; continue }
    const from = c === '`' ? i + 1 : c === '$' && text[i + 1] === '(' ? i + 2 : -1
    if (from < 0) continue
    const end = endOf(text, from, c === '`' ? '`' : ')')
    const inside = text.slice(from, end < 0 ? undefined : end)
    if (counts(inside)) list.push(...insides(inside.slice(1, -1)))
    else list.push(inside)
    if (end < 0) break
    i = end
  }
  return list
}
