import { type Hide, HIDDEN, LONG_LINE, keyBlocks, longLine, shortOnes, hideFallbacks, SECRET_WORD } from '../../../blue-code/shared/hide'
export { hideSecrets, SECRET_WORD } from '../../../blue-code/shared/hide'

// ── On a card of a start, a message or a plan ───────────────────────────────

/** Words before a run of hex that say it is a commit: "commit 3f2a…", "SHA: …", "bolt@3f2a…", "/commit/3f2a…". */
const COMMIT = /(?:(?<![\p{L}\p{N}_])(?:commit\p{L}{0,8}|sha(?:-?1)?)(?:[ -](?:hash|sha|id)\p{L}{0,4})?[ \t]{0,3}[:#]?[ \t]{0,3}[`'"(]?|\/commit\/|\w@)$/iu
/** A branch or a folder: ordinary words, small numbers and dates with dashes between them. In a key letters and digits mix, or stand without vowels. */
function plainName(run: string): boolean {
  const parts = run.split(/[-_]/), words = parts.filter((p) => /^(?:[a-z]+|[A-Z][a-z]+)$/.test(p))
  return words.length >= 2 && words.every((w) => w.length <= 16 && (w.length <= 3 || /[aeiouy]/i.test(w)) && !/[^aeiouy]{6}/i.test(w))
    && parts.every((p) => words.includes(p) || /^(?:\d{1,4}|20\d{6}|v\d{1,3})$/.test(p)) && words.join('').length * 2 >= run.length - parts.length
}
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
