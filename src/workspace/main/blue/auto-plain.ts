// „Automata mód”: the small plain part of the shell's language in which a command may go without its owner. It reads a text by itself,
// word by word, and knows no more than what stands here; whatever else a shell would take is not read but refused, for a shell may
// evaluate it a second time or fill something in. What the words mean stands in auto-allow.ts; nothing is run, no file is read.
import { plainText } from './auto-rules'

/** Whatever is longer is not looked at. */
export const TEXT_MAX = 4096
export const COMMANDS_MAX = 30

export interface Tok {
  /** Without its quotes. */
  t: string
  quoted: boolean
  /** It holds a sign that a program, or a shell that reads it once more, may take for more than itself: only a pattern may. */
  raw: boolean
  /** * or ? in its last part. */
  glob: boolean
  /** More than one line. */
  lines: boolean
  /** Somebody has understood what is special about it. */
  known: boolean
  from: number
  to: number
}
export interface Cmd {
  /** NAME=value before it. */
  sets: string[]
  words: Tok[]
  /** > file, >> file */
  outs: { to: Tok; adds: boolean }[]
  /** The lines of a heredoc. */
  body?: string
  /** What stands before it: its input when that is a |. */
  before: Op
  after: Op
  /** The one whose output it gets. */
  feeds?: Cmd
}
type Op = '' | '&&' | '||' | ';' | '|' | '&' | '\n'

const END = '(?=[\\s;&|]|$)'
/** Unquoted: only signs that no shell takes for more than themselves there; a ~ only as ~/ at the start, or as in HEAD~2. */
const WORD = new RegExp(`[A-Za-z0-9_./:=@,+%^~-]+${END}`, 'y')
const TILDES = /^(?:~\/)?(?:[^~]|(?<=[\w)^])~\d*(?=$|[:.^~]))*$/
const GLOB = new RegExp(`/?(?:[A-Za-z0-9_.@+-]+/)*[A-Za-z0-9_*?][A-Za-z0-9_.@+*?-]*${END}`, 'y')
const SINGLE = new RegExp(`(--?[\\w-]+=|-[dtFg]|[A-Z][A-Z0-9_]*=)?'([^']*)'${END}`, 'y')
const DOUBLE = new RegExp(`(--?[\\w-]+=|-[dtFg]|[A-Z][A-Z0-9_]*=)?"([^"$\`\\\\!]*)"${END}`, 'y')
/** How the last command ended, only to be shown. */
const ENDED = new RegExp(`[\\w.:=-]*\\$\\?${END}|"[^"$\`\\\\!]*\\$\\?[^"$\`\\\\!]*"${END}`, 'y')
const QUIET = new RegExp(`(?:2>&1|2> ?/dev/null|&> ?/dev/null|1?> ?/dev/null)${END}`, 'y')
const OUT = /(>>?) ?(?=[\w./~'"])/y
const HERE = new RegExp(`<<-?'([A-Za-z_]+)'${END}`, 'y')
const SAID = /"\$\(cat <<'([A-Za-z_]+)'\n/y

/** null: something in it does not belong to the plain part. script: from a file, where a # begins a remark. mac: its bash is an old one. */
export function readPlain(text: string, o: { script?: boolean; mac?: boolean } = {}): Cmd[] | null {
  if (!text.trim() || text.length > TEXT_MAX || !plainText(text)) return null
  const all: Cmd[] = [], fresh = (before: Op): Cmd => ({ sets: [], words: [], outs: [], before, after: '' })
  let i = 0, now = fresh(''), open: { sign: string; of: Cmd } | null = null, m: RegExpExecArray | null = null
  const at = (sign: RegExp): boolean => { sign.lastIndex = i; m = sign.exec(text); return m !== null }
  const empty = (): boolean => !now.words.length && !now.sets.length && !now.outs.length
  const tok = (t: string, to: number, more: Partial<Tok> = {}): Tok => { const from = i; i = to; return { t, quoted: false, raw: false, glob: false, lines: false, known: false, from, to, ...more } }
  /** false: it cannot end here. */
  const close = (op: Op): boolean => {
    if (empty()) return op === '\n' ? true : op === '' ? !/^(?:&&|\|\||\|)$/.test(now.before) : false
    if (!now.words.length) return false
    now.after = op
    if (now.before === '|') now.feeds = all[all.length - 1]!
    all.push(now)
    now = fresh(op)
    return all.length <= COMMANDS_MAX
  }
  /** One word; null: none that is known. */
  const word = (): Tok | null => {
    const first = now.words[0]?.t ?? '', last = now.words[now.words.length - 1]?.t ?? ''
    const message = first === 'git' && now.words.some((w) => w.t === 'commit') && (/^-[a-z]*m$/.test(last) || last === '--message')
    if (at(SAID)) return message ? said(m![1]!, SAID.lastIndex) : null
    if (at(SINGLE)) {
      const [whole, name = '', inside] = m! as unknown as [string, string | undefined, string]
      // To fish \' is a quote inside of quotes.
      return inside.endsWith('\\') ? null : tok(name + inside, i + whole.length, { quoted: true, raw: !message && /[$`\\!]/.test(inside), lines: !message && /[\t\n]/.test(inside) })
    }
    if (at(DOUBLE)) return tok((m![1] ?? '') + m![2]!, i + m![0].length, { quoted: true, lines: !message && /[\t\n]/.test(m![2]!) })
    if (first === 'echo' && at(ENDED)) return tok('$?', i + m![0].length, { quoted: true })
    // Signs of one program each.
    if ((!first && at(/\[(?= )/y)) || (first === '[' && at(/!(?= )|\](?=[\s;&|]|$)/y)) || (first === 'test' && at(/!(?= )/y)) || (/^(?:\[|test)$/.test(first) && at(/!?=(?= )/y)) || (first === 'find' && at(/!(?= )/y))) return tok(m![0], i + m![0].length)
    if (first === 'find' && now.words.some((w) => w.t === '-exec') && at(/\{\}(?= )|\\;(?=[\s;&|]|$)/y)) return tok(m![0], i + m![0].length)
    if (at(WORD)) return m![0].startsWith('=') || !TILDES.test(m![0]) ? null : tok(m![0], i + m![0].length)
    if (at(GLOB)) return m![0].includes('**') ? null : tok(m![0], i + m![0].length, { glob: true })
    return null
  }
  /** "$(cat <<'EOF' … EOF )", the way an agent writes a long message, and nothing else of the kind. */
  const said = (sign: string, from: number): Tok | null => {
    const lines = text.slice(from).split('\n'), n = lines.indexOf(sign)
    if (n < 0) return null
    const body = lines.slice(0, n).join('\n'), end = /^\s*\)"(?=[\s;&|]|$)/.exec(text.slice(from + body.length + (n ? 1 : 0) + sign.length))
    if (!end) return null
    const to = from + body.length + (n ? 1 : 0) + sign.length + end[0].length
    // The bash of macOS is so old that it looks for the ) without knowing of the heredoc: a quote or a ) in there may end it for it.
    if (o.mac ?? process.platform === 'darwin') {
      let deep = 0
      for (const c of body) if (c === '(') deep++; else if (c === ')' && --deep < 0) return null
      if (deep || (/['"`\\]/.test(body) && (/[()]/.test(body) || text.slice(to).includes(')')))) return null
    }
    return tok(body, to, { quoted: true })
  }

  while (i < text.length) {
    const c = text[i]!
    if (c === ' ') { i++; continue }
    if (o.script && c === '#' && empty()) { while (i < text.length && text[i] !== '\n') i++; continue }
    if (c === '\n') {
      i++
      if (!close('\n')) return null
      if (open === null) continue
      const lines = text.slice(i).split('\n'), n = lines.indexOf(open.sign)
      if (n < 0) return null
      const body = lines.slice(0, n).join('\n')
      open.of.body = body
      i += body.length + (n ? 1 : 0) + open.sign.length
      open = null
      continue
    }
    if (at(QUIET)) { if (!now.words.length) return null; i += m![0].length; continue }
    if (at(/&&|\|\||;|\||&/y)) { if (text.startsWith('|&', i) || text.startsWith(';;', i) || !close(m![0] as Op)) return null; i += m![0].length; continue }
    if (at(HERE)) {
      if (now.words[0]?.t !== 'cat' || now.words.length > 1 || open !== null) return null
      // With <<- a tab before the last line does not count.
      if (m![0].startsWith('<<-')) return null
      open = { sign: m![1]!, of: now }
      i += m![0].length
      continue
    }
    if (at(OUT)) {
      const adds = m![1] === '>>'
      i += m![0].length
      const to = word()
      if (!to || to.raw || to.glob || to.lines || now.outs.length || !now.words.length) return null
      now.outs.push({ to, adds })
      continue
    }
    const w = word()
    if (!w) return null
    if (!now.words.length && /^[A-Za-z_]\w*=/.test(w.t)) { if (w.raw || w.lines || w.glob) return null; now.sets.push(w.t) } else now.words.push(w)
  }
  return open === null && close('') && all.length ? all : null
}
