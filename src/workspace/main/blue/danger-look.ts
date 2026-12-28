// The whole look at one command: first the everyday cases read here (danger-rules.ts), then cc-safety-net for what is left. It runs in a
// small program of its own (danger-check.ts), for a file of a project may be made to keep it busy for ever.
import { LOST, UNCHECKED, WATCH } from '../../approvals'
import { allowed } from './auto-allow'
import { judge } from './danger-rules'
import { CANNOT, GRAVE, GRAVITY, MORE, NOT_ALL, SAYS, type Says } from './danger-words'

export type Row = { label: string; value: string }
/** stamp: how the file stood when it was read. */
export type Script = { path: string; stamp: string }
export interface Looked {
  rows: Row[]
  /** An agent, too, asks its owner before it. */
  stops: boolean
  /** …also when the owner lets BLUE lead without asking. */
  grave: boolean
  /** The files it takes its commands from. */
  scripts: Script[]
  /** What in it is the owner's to decide though nothing is lost (auto-rules.ts), for „Automata mód”. */
  owners: string | null
  /** The files it was told from. */
  stands: Script[]
  /** Nothing in it is the owner's to decide, and nothing is lost by it: „Automata mód” may let it go. The rows may still warn of what a
   *  check of the project holds. */
  clear?: boolean
  /** …and it changes files of the project, or its branch: not while another command still runs there. */
  changes?: boolean
}
type Settings = { level: 'standard' | 'strict'; secrets: boolean; allDeletes: boolean }
type Library = { rule(command: string, cwd: string, settings: Settings): string | null }

/** Bundled by scripts/build-safety-net.mjs. Read only when it is needed. */
let library: Library | undefined
const load = (): Library => library ??= require('./safety-net.js') as Library

/** What its rules are called here; the first that fits counts. null: the rule is about something else than a loss, so nobody could check it. */
const RULES: readonly (readonly [RegExp, Says | null])[] = [
  [/^git\.reset/, 'reset'], [/^git\.(?:checkout|switch|restore)/, 'restoreAll'], [/^git\.clean/, 'clean'], [/^git\.rm-/, 'gitRmAll'], [/^git\.push-delete/, 'unpush'], [/^git\.push/, 'push'],
  [/^git\.branch/, 'branch'], [/^git\.(?:rebase|merge)-abort/, 'abort'], [/^git\.tag/, 'tag'], [/^git\.reflog/, 'reflog'], [/^git\.stash/, 'stash'], [/^git\.worktree/, 'worktree'],
  [/^(?:git\.(?:ssh-env|alias)|unshare\.)/, null], [/git-metadata/, 'history'], [/root-or-home/, 'root'],
  [/^(?:rm|powershell|cmd|xargs\.rm|parallel\.rm).*dynamic|^powershell\.nested/, 'some'], [/^(?:rm|powershell|cmd)\./, 'all'], [/^find\./, 'find'], [/^rsync\./, 'sync'],
  [/^(?:dd|mkfs|disk|redirect)\./, 'disk'], [/^shred\./, 'shred'], [/^(?:secret|network\.cloud)/, 'secret'], [/^network\./, 'sends'],
  [/^(?:shell|xargs|parallel|awk)\.|^analysis\.dynamic/, 'unseen'], [/^(?:analysis|cwd|tool-call)\./, null]
]

/** The card's row takes no more on the phone (phone.ts). */
const LONG = 500
function rowsOf(found: ReadonlySet<Says>, unread: boolean, long: number): Row[] {
  const drop = new Set<Says>([...(found.has('all') ? ['file', 'files', 'outside'] as const : []), ...(found.has('files') || found.has('outside') || found.has('kept') ? ['file'] as const : []), ...(found.has('restoreAll') ? ['restore'] as const : []), ...(found.has('gitRmAll') ? ['gitRm'] as const : []), ...(found.has('cutsKept') ? ['cuts'] as const : []), ...(found.has('fetched') ? ['unseen'] as const : [])])
  const list = GRAVITY.filter((w) => found.has(w) && !drop.has(w)).map((w) => SAYS[w])
  const said = (label: string): Row[] => {
    let value = ''
    for (const s of list) {
      if (s.label !== label) continue
      if (value && value.length + s.value.length + MORE.length + 2 > long) { value += ` ${MORE}`; break }
      value += `${value && ' '}${s.value}`
    }
    return value ? [{ label, value }] : []
  }
  const rows = [...said(LOST), ...said(WATCH)]
  return unread ? [...rows, { label: UNCHECKED, value: rows.length ? NOT_ALL : CANNOT }] : rows
}

/** Without the names `git clean` is told to leave alone: they are not touched. */
const kept = (command: string): string => /\bclean\b/.test(command) ? command.split(/([;&|\n])/).map((s) => /^\s*git\s(?:.*\s)?clean\s/.test(s) ? s.replace(/(\s(?:-[a-z]*e|--exclude)[\s=]+)\S+/g, '$1x') : s).join('') : command

/** until: when it has to be ready; what is not looked at by then is said so. tell: hears what is known before the slower part begins, and
 *  whether something was not understood in it. losses: keys are not asked about. long: of a row, in characters. */
export function look(command: string, folder: string, o: { until?: number; tell?: (now: Looked, unread: boolean) => void; losses?: boolean; long?: number; /** The project's own checks count by their name (own-check.ts). */ checks?: boolean } = {}): Looked {
  const until = o.until ?? Infinity
  const { found, unread: unknown, scripts, rest, parts, wrapped, fetchers, owners, stands, told } = judge(command, folder, until - (o.checks ? 100 : 400), o.checks)
  let unread = unknown
  const now = (more = false): Looked => ({ rows: rowsOf(found, unread || more, o.long ?? LONG), stops: [...found].some((w) => SAYS[w].stops), grave: [...found].some((w) => GRAVE.has(w)), scripts: [...scripts].map(([path, stamp]) => ({ path, stamp })), owners, stands: [...stands].map(([path, stamp]) => ({ path, stamp })) })
  o.tell?.(now(true), unread)
  /** null: nothing; undefined: there was no time left. */
  const ask = (text: string, more: Partial<Settings> = {}): string | null | undefined => {
    if (Date.now() >= until) { unread = true; return undefined }
    return load().rule(text, folder, { level: 'strict', secrets: true, allDeletes: false, ...more })
  }
  /** What the rule of the library means here. Only what is not known for a part of the command is not known at all. */
  const take = (rule: string | null | undefined, part = false): boolean | null => {
    if (!rule) return false
    const what = (RULES.find(([sign]) => sign.test(rule)) ?? [null, 'general' as const])[1]
    if (what) found.add(what)
    else if (!part) unread = true
    return what ? true : null
  }
  // Only whether it may go is wanted then, and that is known.
  if (o.checks && (unread || found.size || owners)) return now()
  /** Keys, and what is sent out: also of a command that is judged already. */
  const first = o.losses ? null : ask(kept(command))
  if (first && /^(?:secret|network)\./.test(first)) take(first)
  // Before an agent sends something out it asks its owner. The library names one rule for a text, so each is asked by itself.
  if (o.losses) for (const text of new Set(fetchers)) {
    if (found.has('sends')) break
    const rule = ask(kept(text), { secrets: false })
    if (rule?.startsWith('network.upload')) take(rule)
  }
  // The folder itself is gone, or cannot be read.
  if (first?.startsWith('cwd.')) unread = true
  for (const inner of wrapped) {
    const rule = o.losses ? null : ask(kept(inner))
    if (rule && /^(?:secret|network)\./.test(rule)) take(rule)
    if (rest) take(ask(inner, { secrets: false }) ?? ask(inner, { secrets: false, allDeletes: true }), true)
  }
  if (rest) {
    // Its own settings lie in the home folder: whoever touches that is asked about once more, as a shell of its own.
    const again = (text: string, more: Partial<Settings>): string | null | undefined => {
      const rule = ask(text, { secrets: false, ...more })
      return rule === 'guard.policy-config' ? ask(`bash -c '${text.replaceAll('\'', '\'\\\'\'')}'`, { secrets: false }) ?? rule : rule
    }
    const whole = again(rest, {}) ?? again(rest, { allDeletes: true }), said = take(whole, true)
    // It names one thing only: a small loss must not stand there alone when a big one comes after it. And what it cannot read as a whole
    // (case … esac, lines with a $ in them) it often can part by part.
    if (said === null && !parts.some(Boolean)) unread = true
    if (said === null || (said && parts.length > 1)) for (const part of parts) if (part) take(again(part, {}) ?? again(part, { allDeletes: true }), said === true)
  }
  for (const text of told) { take(ask(kept(text))); take(ask(text, { secrets: false, allDeletes: true })) }
  return now()
}
/** The same for a card, and whether the command may go without one: only when both locks let it, the list of what may go (auto-allow.ts) and
 *  this look. The project's own checks are taken by their name only for that: the card goes on warning of what they hold, and is told
 *  before the second look begins. */
export function lookBoth(command: string, folder: string, o: { until?: number; tell?: (now: Looked) => void } = {}): Looked {
  const card = look(command, folder, o), until = o.until ?? Infinity, free = (l: Looked): boolean => !l.rows.length && l.owners === null
  o.tell?.(card)
  const { why, stands, changes } = allowed(command, folder, { until })
  if (why) return { ...card, owners: card.owners ?? why }
  const files = [...card.stands, ...[...stands].map(([path, stamp]) => ({ path, stamp }))]
  if (free(card)) return { ...card, clear: true, changes, stands: files }
  const auto = look(command, folder, { until, checks: true })
  return free(auto) ? { ...card, clear: true, changes, owners: null, stands: [...files, ...auto.scripts, ...auto.stands] } : card
}
