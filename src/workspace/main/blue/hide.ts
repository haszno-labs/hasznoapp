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

/** Keys and passwords in a panel are nobody's business; BLUE also reads web pages that would like to have them. Some callers
 *  refuse a text of which this hides anything, so ordinary words must stay; and each step takes time by the length only. */
export function hideSecrets(t: string): string {
  return shortOnes(hideFallbacks(keyBlocks(t).replace(LONG_LINE, longLine(() => HIDDEN))), () => HIDDEN, () => false)
}
/** The whole key first: its beginning may stand after a name. */
const keyBlocks = (t: string): string => headless(t.replace(/-----BEGIN [^-]*PRIVATE KEY(?: BLOCK)?-----[^]*?(?:-----END [^-]*-----|$)/g, HIDDEN))
type Hide = (part: string) => string
const longLine = (hide: Hide) => (all: string, margin: string, key: string): string => /\d/.test(key) && /[a-z]/.test(key) && /[A-Z]/.test(key) ? margin + hide(all.slice(margin.length)) : all
/** keep: a long run that is known to be no key, by what stands before and behind it. */
function shortOnes(t: string, hide: Hide, keep: (run: string, before: string, after: string) => boolean): string {
  let out = t
  for (const r of [...SECRETS, ...COMMANDS]) out = out.replace(r, (all: string, before: string) => ELSEWHERE.test(all.slice(before.length)) ? all : before + hide(all.slice(before.length)))
  out = out.replace(/(:\/\/)([^\s/@]+)@/g, (_all, before: string, user: string) => `${before}${hide(user)}@`)
  // The key of the credits BLUE works on (credit-key.ts).
  out = out.replace(/(?<![A-Za-z\d])hbc_[\w-]{8,}(?:\.[\da-f]{4,})?/g, hide)
  // The commit a merge is tied to is no key, and the owner has to see which one it is.
  return out.replace(/(--match-head-commit(?:=|\s+))?(\w[\w-]{30,}\w)/g, (all: string, flag: string | undefined, run: string, at: number, text: string) =>
    !(/\d/.test(run) && /[A-Za-z]/.test(run)) || (flag && /^[0-9a-f]{40}$/.test(run)) || keep(run, text.slice(Math.max(0, at - 200), at), text.slice(at + all.length, at + all.length + 80)) ? all : `${flag ?? ''}${hide(run)}`)
}

// ── On a card of a start, a message or a plan ───────────────────────────────

/** Words before a run of hex that say it is a commit: "commit 3f2a…", "SHA: …", "bolt@3f2a…", "/commit/3f2a…". */
const COMMIT = /(?:(?<![\p{L}\p{N}_])(?:commit\p{L}{0,8}|sha(?:-?1)?)(?:[ -](?:hash|sha|id)\p{L}{0,4})?[ \t]{0,3}[:#]?[ \t]{0,3}[`'"(]?|\/commit\/|\w@)$/iu
/** A branch or a folder: ordinary words, small numbers and dates with dashes between them. In a key letters and digits mix, or stand without vowels. */
function plainName(run: string): boolean {
  const parts = run.split(/[-_]/), words = parts.filter((p) => /^(?:[a-z]+|[A-Z][a-z]+)$/.test(p))
  return words.length >= 2 && words.every((w) => w.length <= 16 && (w.length <= 3 || /[aeiouy]/i.test(w)) && !/[^aeiouy]{6}/i.test(w))
    && parts.every((p) => words.includes(p) || /^(?:\d{1,4}|20\d{6}|v\d{1,3})$/.test(p)) && words.join('').length * 2 >= run.length - parts.length
}
/** A word for a secret, in Hungarian with any ending; a "kulcsszó" is none. */
export const SECRET_WORD = /jelsz|jelmondat|kulcs(?!sz[óoa])|kulcc|tit(?:ok|k(?!ár))|passw|passz?phrase|passcode|secret|token|credential|(?<!\p{L})(?:(?:pass|pwd?|pin)(?:-\p{L}{1,6}|j[ae]\p{L}{0,3}|[aeo]?t)?|auth|hiteles\p{L}*)(?!\p{L})|(?<!\p{L})(?:\p{L}{2,12}[ _-]?)?keys?(?!\p{L})|(?<=\p{Ll})Keys?(?!\p{Ll})/iu
/** These also stand in plain sentences about the work ("a login oldal ága"), so they count only where the run is not plainly a commit, a path or a branch. */
const SIGN_IN = /(?<!\p{L})(?:login|bel[ée]p[éeőo])\p{L}*/iu
/** "kód" is mostly the source: a secret only right beside the run, as in "a wifi kódja x", "kód: x" and "x a kódja". */
const CODE_BEFORE = /(?<!forrás)kód\p{L}{0,6}[ \t]{0,3}[:=]?[ \t]{0,3}[`'"(]?$/iu, CODE_BEHIND = /^[`'")]?[ \t]{0,3}[-–(,:]?[ \t]{0,3}(?:(?:ez )?az? )?(?:\p{L}{1,12}[ -])?kód(?:ja|om|od|unk|)(?!\p{L})/iu
const IN_PATH = /[\w.-]\/[\w.-]+\/$/, BRANCH_BEFORE = /(?<!\p{L})(?:branch|ág)\p{L}{0,4}[ \t]{0,3}:?[ \t]{0,3}[`'"(]?$/iu, BRANCH_BEHIND = /^[`'")]?[ \t]{0,3}(?:branch|ág)(?:a|at|on|ban|ból|ról|ra|ba|en|)(?!\p{L})/iu
const KEY_PREFIX = /(?:^|[-_])(?:sk[-_]|[pr]k_|gh[opsur]_|github_pat_|glpat-|xox[a-z]-|xapp-|npm_|whsec_|re_|hf_|dop_v1_|hbc_)|^(?:A[KS]IA|AIza|eyJ)/i
/** A header of a request, or a value given to a name. */
const GIVEN = /(?:\bcurl\b|(?:^|\s)(?:-H|--header)\b|(?<![\w-])(?:x-[\w-]+|authorization|cookie)["']?\s*:)[^\n]*$|[\w\])]["']?\s?=\s?(?:["'`][^"'`\n]*|\S*)$/i
function knownName(run: string, before: string, after: string): boolean {
  const behind = /^[^\n]*/.exec(after)![0]
  if (after.startsWith('@') || KEY_PREFIX.test(run) || GIVEN.test(before) || SECRET_WORD.test(before.slice(-80)) || SECRET_WORD.test(behind)) return false
  if (CODE_BEFORE.test(before) || CODE_BEHIND.test(behind)) return false
  const plainly = COMMIT.test(before) || IN_PATH.test(before) || BRANCH_BEFORE.test(before) || BRANCH_BEHIND.test(behind)
  if (!plainly && (SIGN_IN.test(before.slice(-80)) || SIGN_IN.test(behind))) return false
  return (/^[0-9a-f]{40}$/.test(run) && COMMIT.test(before)) || (/^[0-9a-f]{64}$/.test(run) && /\bsha-?256:$/i.test(before)) || (plainName(run) && !SECRET_WORD.test(run))
}

/** A whole private key as programs write it: lines of base64, all as long as the first but the last, and none of them words. */
const BLOCK = /-----BEGIN ((?:[A-Z]{2,10} ){0,2}PRIVATE KEY)-----\r?\n((?:[A-Za-z0-9+/]{1,76}={0,2}\r?\n){1,70})-----END \1-----/g
function wellFormed(body: string): boolean {
  const lines = body.trimEnd().split(/\r?\n/), size = lines[0]!.length
  return size >= 60 && lines.every((l, i) => (i < lines.length - 1 ? l.length === size : l.length <= size) && (l.length < 60 || (/\d/.test(l) && /[a-z]/.test(l) && /[A-Z]/.test(l))))
}
/** One key or password: no spaces, no letters or signs a sentence or a command needs, and no longer than the keys of the known services. */
const ONE_KEY = /^[\\"'`]{0,8}[\w.~+/=:@%!?#*^,[\]-]{1,256}[\\"'`,.;:)\]}]{0,8}$/
const PLACES_MAX = 5
/** What a card may show with its keys masked, how many places and characters that takes; null: something else than a key would be
 *  hidden, which the owner would then allow without having read it. A commit, a digest and the name of a branch or folder stay readable. */
export function hideOnCard(t: string): { text: string; places: number; chars: number } | null {
  // Each hidden part is one private sign until the end, so what a later rule hides is known by its own words.
  if (/[\ue000-\uf8ff]/.test(t)) return null
  const parts: string[] = []
  const hide: Hide = (part) => /^[\ue000-\uf8ff]$/.test(part) ? part : String.fromCharCode(0xe000 + Math.min(parts.push(part), 6000) - 1)
  let out = t.replace(BLOCK, (all: string, _kind: string, body: string) => wellFormed(body) ? hide(all) : all)
  const blocks = parts.length
  if (keyBlocks(out) !== out) return null
  out = out.replace(LONG_LINE, longLine(hide))
  if (hideFallbacks(out) !== out) return null
  out = shortOnes(out, hide, knownName)
  if (parts.some((p, i) => i >= blocks && !ONE_KEY.test(p))) return null
  const shown = out.match(/[\ue000-\uf8ff]/g) ?? []
  if (shown.length !== parts.length || shown.length > PLACES_MAX) return null
  return { text: out.replace(/[\ue000-\uf8ff]/g, HIDDEN), places: parts.length, chars: parts.reduce((n, p) => n + p.length, 0) }
}
