// Of its own, importing only secrets.ts, which imports nothing: logic.ts needs it by way of tries.ts, and machine.ts needs logic.ts while it loads.
import { ELSEWHERE, hideFallback, NEXT } from './secrets'

const HIDDEN = '[elrejtve]'
/** A key or password after its name: up to the next space, or a quoted one up to its closing quote (escaped ones are JSON in JSON). */
const QUOTED = ['"', "'", '`'].map((q) => String.raw`\\{1,8}${q}[^${q}\n]{0,300}(?:${q}|(?=\n|$))|${q}(?:[^${q}\\\n]|\\.){0,300}(?:${q}|(?=\n|$))`).join('|')
/** The sign that a command goes on in the next line is none. */
const VALUE = String.raw`(?!\\{1,8}(?:\s|$))(?:(?:${QUOTED})(?=[\s,;}\])]|\\n|$)|(?:${QUOTED})?\S+)`
const NAMED = String.raw`(?:token|secret|password|passwd|passphrase|jelsz[oó]|jelmondat|api[_-]?(?:key|kulcs)|(?:access|secret|private|encryption|signing)[_-]?key|_pass|_pwd|pgpass)(?:[_-]?value)?`
const IS = String.raw`\s*(?:[:=]{1,3}>?)\s*(?:[*_]{1,3}\s+)?(?:${NEXT})?`
/** The rest of a command, also where it goes on in an indented line. */
const ON = String.raw`(?:[^\n]|\n(?=[ \t]{2}))`
/** A word that is only looked for: grep "password:" file. */
const SOUGHT = String.raw`(?!${['"', "'"].map((q) => String.raw`(?<=\b(?:grep|rg)\b[^|;&\n"'\`]{0,60}${q})\w{1,30}[:=]${q}(?=[\s;|&)]|$)`).join('|')})`
const SECRETS = [
  String.raw`(${SOUGHT}${NAMED}(?:[\\"'*]{1,8}\]?)?${IS})${VALUE}`,
  // Only with a quoted text: "3 pass: …" is what tests say, and after a name in backquotes it is often explained.
  String.raw`(${SOUGHT}(?:${NAMED}|\b(?:pass|pwd))(?:[\\"'\`*]{1,8}\]?)?${IS})(?=\\{0,8}["'\`])${VALUE}`,
  // As an option of a command, but not in a sentence about the option, nor one that says there is none.
  String.raw`(--(?!no-)(?:[\w-]{0,40}-)?(?:token|secret|password|passwd|passphrase|pass|(?:api|access|secret|private)-?key)(?:[ \t]*${NEXT}|(?: |\\{0,8}["'\`]\s*,\s*)(?!-)))(?![\s<>|&;)(]|(?:flag|option|opci|kapcsol|param|is|to|or|and|in|for|if|with|when|from|és|vagy|a|az|nélkül)(?![\w-]))${VALUE}`,
  String.raw`(\b(?:Bearer|Basic)\s+(?:${NEXT})?)(?!\\{1,8}(?:\s|$))\S+`
].map((r) => new RegExp(r, 'gi'))
/** The words of a command up to its option. Where the command stands once more it begins anew: so each place is looked at once. */
const upTo = (start: string, stop: string, most: number): string => String.raw`${start}(?:(?!${stop}${start})${ON}){0,${most}}?`
const COMMANDS = [
  String.raw`(${upTo(String.raw`\bcurl\b`, '', 500)}\s(?:-[a-zA-Z]{0,6}[uU]\s*|--(?:proxy-)?user[\s=]+)(?:${NEXT})?)${VALUE}`,
  String.raw`(${upTo(String.raw`\b(?:mysql|mariadb)[\w-]{0,40}(?![\w./-])`, '[|;&]|', 300)}\s-p(?:\\\r?\n(?=[^\s-]))?)(?!\d+:\d)${VALUE}`,
  String.raw`(${upTo(String.raw`\b(?:sshpass|mongo\w{0,40}|(?:docker|podman|helm)(?:\s+registry)?\s+login)\b`, '[|;&]|', 300)}\s-p\s*(?:${NEXT})?)${VALUE}`,
  String.raw`(${upTo(String.raw`\bredis-cli\b`, '[|;&]|', 300)}\s-a\s*(?:${NEXT})?)${VALUE}`
].map((r) => new RegExp(r, 'g'))
const hideFallbacks = hideFallback(String.raw`(?:${NAMED}|\b(?:pass|pwd))`, 'gi')
/** Before a line of a key: its number, or the sign of a difference or a frame. */
const MARGIN = String.raw`[^\w\n]{0,12}(?:\d{1,6}[^\w\n]{1,3})?`
const KEY_LINE = new RegExp(String.raw`^${MARGIN}[A-Za-z0-9+/]{2,}={0,2}[^\w\n]{0,4}$`)
const LONG_LINE = new RegExp(String.raw`^(${MARGIN})([A-Za-z0-9+/]{40,}={0,2})(?:\n${MARGIN}(?=[A-Za-z]*[\d+/=])[A-Za-z0-9+/]{4,39}={0,2})?(?=[^\w\n]{0,4}$)`, 'gm')

/** The lines of a private key whose first one is not there (it has scrolled off): up from its last one, as far as they look like it. */
function headless(t: string): string {
  if (!/-----END [^-\n]{0,40}PRIVATE KEY/.test(t)) return t
  const lines = t.split('\n')
  /** From here up it was looked already: what is hidden looks like a line of a key itself. */
  let done = -1
  for (let i = 0; i < lines.length; i++) {
    const last = /-----END [^-\n]{0,40}PRIVATE KEY(?: BLOCK)?-{0,5}/.exec(lines[i])
    if (!last) continue
    let from = last.index
    while (from > 0 && /[\w+/=\\]/.test(lines[i][from - 1])) from--
    lines[i] = lines[i].slice(0, from) + HIDDEN + lines[i].slice(last.index + last[0].length)
    if (from !== last.index) continue
    for (let up = i - 1; up > done && KEY_LINE.test(lines[up]); up--) lines[up] = HIDDEN
    done = i
  }
  return lines.join('\n')
}

/** Words before a run of hex that say it is a commit or a digest: "commit 3f2a…", "SHA: …", "bolt@3f2a…", "/commit/3f2a…". */
const COMMIT = /(?:(?<![\p{L}\p{N}_])(?:commit\p{L}{0,8}|sha(?:-?1)?)(?:[ -](?:hash|sha|id)\p{L}{0,4})?[ \t]{0,3}[:=#]?[ \t]{0,3}[`'"(]?|\/commit\/|[\w)\]]@)$/iu
/** A branch or a folder: ordinary words, small numbers and dates with dashes between them. In a key letters and digits mix, or stand without vowels. */
function plainName(run: string): boolean {
  const parts = run.split(/[-_]/), words = parts.filter((p) => /^(?:[a-z]+|[A-Z][a-z]+)$/.test(p))
  return words.length >= 2 && words.every((w) => w.length <= 16 && (w.length <= 3 || /[aeiouy]/i.test(w)) && !/[^aeiouy]{6}/i.test(w))
    && parts.every((p) => words.includes(p) || /^(?:\d{1,4}|20\d{6}|v\d{1,3})$/.test(p)) && words.join('').length * 2 >= run.length - parts.length
}
const named = (run: string, before: string): boolean => (/^[0-9a-f]{40}$/.test(run) && COMMIT.test(before)) || (/^[0-9a-f]{64}$/.test(run) && /\bsha-?256:$/i.test(before)) || plainName(run)

/** Keys and passwords in a panel are nobody's business; BLUE also reads web pages that would like to have them. Some callers
 *  refuse a text of which this hides anything, so ordinary words must stay; and each step takes time by the length only.
 *  names: for the cards the owner decides by, where a commit, a digest and the name of a branch or folder may stand. */
export function hideSecrets(t: string, names = false): string {
  // The whole key first: its beginning may stand after a name.
  let out = headless(t.replace(/-----BEGIN [^-]*PRIVATE KEY(?: BLOCK)?-----[^]*?(?:-----END [^-]*-----|$)/g, HIDDEN)).replace(LONG_LINE, (all, margin: string, key: string) => /\d/.test(key) && /[a-z]/.test(key) && /[A-Z]/.test(key) ? margin + HIDDEN : all)
  out = hideFallbacks(out)
  for (const r of [...SECRETS, ...COMMANDS]) out = out.replace(r, (all: string, before: string) => ELSEWHERE.test(all.slice(before.length)) ? all : before + HIDDEN)
  out = out.replace(/(:\/\/)[^\s/@]+@/g, `$1${HIDDEN}@`)
  // The commit a merge is tied to is no key, and the owner has to see which one it is.
  return out.replace(/(--match-head-commit(?:=|\s+))?(\w[\w-]{30,}\w)/g, (all, flag: string | undefined, run: string, at: number, text: string) => !(/\d/.test(run) && /[A-Za-z]/.test(run)) || (flag && /^[0-9a-f]{40}$/.test(run)) || (names && named(run, text.slice(Math.max(0, at - 40), at))) ? all : `${flag ?? ''}${HIDDEN}`)
}
