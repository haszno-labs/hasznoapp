// Of its own, importing only secrets.ts, which imports nothing: logic.ts needs it by way of tries.ts, and machine.ts needs logic.ts while it loads.
import { ELSEWHERE, hideFallback, NEXT } from './secrets'

export const HIDDEN = '[elrejtve]'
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
export const hideFallbacks = hideFallback(String.raw`(?:${NAMED}|\b(?:pass|pwd))`, 'gi')
/** Before a line of a key: its number, or the sign of a difference or a frame. */
const MARGIN = String.raw`[^\w\n]{0,12}(?:\d{1,6}[^\w\n]{1,3})?`
const KEY_LINE = new RegExp(String.raw`^${MARGIN}[A-Za-z0-9+/]{2,}={0,2}[^\w\n]{0,4}$`)
export const LONG_LINE = new RegExp(String.raw`^(${MARGIN})([A-Za-z0-9+/]{40,}={0,2})(?:\n${MARGIN}(?=[A-Za-z]*[\d+/=])[A-Za-z0-9+/]{4,39}={0,2})?(?=[^\w\n]{0,4}$)`, 'gm')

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

/** Keys and passwords in a panel are nobody's business; BLUE also reads web pages that would like to have them. Some callers
 *  refuse a text of which this hides anything, so ordinary words must stay; and each step takes time by the length only. */
export function hideSecrets(t: string): string {
  return shortOnes(hideFallbacks(keyBlocks(t).replace(LONG_LINE, longLine(() => HIDDEN))), () => HIDDEN, () => false)
}
/** The whole key first: its beginning may stand after a name. */
export const keyBlocks = (t: string): string => headless(t.replace(/-----BEGIN [^-]*PRIVATE KEY(?: BLOCK)?-----[^]*?(?:-----END [^-]*-----|$)/g, HIDDEN))
export type Hide = (part: string) => string
export const longLine = (hide: Hide) => (all: string, margin: string, key: string): string => /\d/.test(key) && /[a-z]/.test(key) && /[A-Z]/.test(key) ? margin + hide(all.slice(margin.length)) : all
/** keep: a long run that is known to be no key, by what stands before and behind it. */
export function shortOnes(t: string, hide: Hide, keep: (run: string, before: string, after: string) => boolean): string {
  let out = t
  for (const r of [...SECRETS, ...COMMANDS]) out = out.replace(r, (all: string, before: string) => ELSEWHERE.test(all.slice(before.length)) ? all : before + hide(all.slice(before.length)))
  out = out.replace(/(:\/\/)([^\s/@]+)@/g, (_all, before: string, user: string) => `${before}${hide(user)}@`)
  // The key of the credits BLUE works on (credit-key.ts).
  out = out.replace(/(?<![A-Za-z\d])hbc_[\w-]{8,}(?:\.[\da-f]{4,})?/g, hide)
  // The commit a merge is tied to is no key, and the owner has to see which one it is.
  return out.replace(/(--match-head-commit(?:=|\s+))?(\w[\w-]{30,}\w)/g, (all: string, flag: string | undefined, run: string, at: number, text: string) =>
    !(/\d/.test(run) && /[A-Za-z]/.test(run)) || (flag && /^[0-9a-f]{40}$/.test(run)) || keep(run, text.slice(Math.max(0, at - 200), at), text.slice(at + all.length, at + all.length + 80)) ? all : `${flag ?? ''}${hide(run)}`)
}

/** A word for a secret, in Hungarian with any ending; a "kulcsszó" is none. */
export const SECRET_WORD = /jelsz|jelmondat|kulcs(?!sz[óoa])|kulcc|tit(?:ok|k(?!ár))|passw|passz?phrase|passcode|secret|token|credential|(?<!\p{L})(?:(?:pass|pwd?|pin)(?:-\p{L}{1,6}|j[ae]\p{L}{0,3}|[aeo]?t)?|auth|hiteles\p{L}*)(?!\p{L})|(?<!\p{L})(?:\p{L}{2,12}[ _-]?)?keys?(?!\p{L})|(?<=\p{Ll})Keys?(?!\p{Ll})/iu
