// What a program calls that Codex's newer models write: they do everything through one tool, "exec", that gets JavaScript.
// The program is never run here, only read: a hostile one of any length is gone through once.

export interface Call { tool: string; input: unknown }

/** Every place of a program is the beginning of one of these, and each ends by itself: also a text or a comment that is never closed. */
const TOKEN = /\s+|\/\/[^\n]*|\/\*(?:[^*]|\*(?!\/))*(?:\*\/)?|"(?:[^"\\\n]|\\[^]?)*"?|'(?:[^'\\\n]|\\[^]?)*'?|`(?:[^`\\]|\\[^]?)*`?|[\w$.]+|[^]/g
const CLEAR = /^(?:\s|\/\/|\/\*)/
const NAMES: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0', '\n': '', '\r\n': '' }
/** The words of a quoted text. */
const quoted = (t: string): string => t.slice(1, t.length > 1 && t.endsWith(t[0]!) ? -1 : undefined)
  .replace(/\\(?:u\{([\da-f]{1,6})\}|u([\da-f]{4})|x([\da-f]{2})|(\r\n|[^]))/gi, (_, a?: string, b?: string, c?: string, one = '') => { const code = parseInt(a ?? b ?? c ?? '', 16); return code <= 0x10ffff ? String.fromCodePoint(code) : NAMES[one] ?? one })
/** More calls in one program are not looked for, nor anything deeper in what they get. */
const CALLS_MAX = 20
const DEEP_MAX = 8

/** The calls in the order they stand there, with what can be read of their input. */
export function callsOf(program: string): Call[] {
  const t = (program.match(TOKEN) ?? []).filter((x) => !CLEAR.test(x))
  const isText = (x = ''): boolean => /^["'`]/.test(x)
  let i = 0
  /** On to the comma or the bracket that ends this value. */
  const skip = (): void => {
    for (let deep = 0; i < t.length; i++) {
      if (/^[([{]$/.test(t[i]!)) deep++
      else if (/^[)\]}]$/.test(t[i]!)) { if (!deep--) return } else if (t[i] === ',' && !deep) return
    }
  }
  /** A value as it stands there; undefined for what only the running program knows. */
  const value = (deep: number): unknown => {
    const from = i, first = t[i] ?? ''
    let v: unknown
    if (isText(first)) { v = quoted(first); i++ } else if (/^-?[\d.]/.test(first)) { v = Number(first); i++ } else if (first === 'true' || first === 'false') { v = first === 'true'; i++ } else if (first === '[' && deep < DEEP_MAX) {
      const all: unknown[] = []
      for (i++; i < t.length && t[i] !== ']'; i++) { const one = value(deep + 1); if (one !== undefined) all.push(one); if (t[i] !== ',') break }
      if (t[i] === ']') i++
      v = all
    } else if (first === '{' && deep < DEEP_MAX) {
      const all: [string, unknown][] = []
      for (i++; i < t.length && t[i] !== '}'; i++) {
        const key = t[i]!
        if (t[i + 1] === ':' && (isText(key) || /^[\w$]/.test(key))) { i += 2; const one = value(deep + 1); if (one !== undefined) all.push([isText(key) ? quoted(key) : key, one]) } else skip()
        if (t[i] !== ',') break
      }
      if (t[i] === '}') i++
      v = Object.fromEntries(all)
    }
    const end = i
    skip()
    // A text that is put together stays as it is written.
    return i === end ? v : isText(first) ? t.slice(from, i).join(' ') : undefined
  }
  const found: Call[] = []
  for (let at = 0; at < t.length && found.length < CALLS_MAX; at++) {
    const tool = t[at + 1] === '(' ? /^tools\.(\w{1,200})$/.exec(t[at]!)?.[1] : undefined
    if (tool) { i = at + 2; found.push({ tool, input: value(0) }) }
  }
  return found
}
