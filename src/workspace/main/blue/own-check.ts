// A project's own check: a script whose name says that it checks, and that stands on the disk exactly as in the project's main branch.
// The owner has let that text in already, so for „Automata mód” only its name and what it is told count, not what it holds
// (danger-rules.ts asks here). One that somebody has changed, or a new one, is no such script.
//
// Main is the last one that came from the remote. git reads it, and nothing a project can write into its git settings may run by that:
// no replaced object, nothing fetched for a part that is missing, none of the owner's or the computer's settings. It only names what
// stands there; the file itself is read and counted here.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, type Stats } from 'node:fs'
import * as path from 'node:path'

/** Such a script is written by hand; whatever is longer is something else. */
const SIZE_MAX = 512 * 1024
const GIT_MS = 1500
const CHECKS = /^(?:checks?|tests?|lint|gate|typecheck|verify|coverage)$/
/** A word of a name or an option that says that more happens than a check. */
const DOES = /^(?:deploy|releas|publish|upload|ship|push|post|prod$|production|live$|migrat|renumber|seed|sync|send|mail|sms|notif|pay|charge|order|invoice|merge|land$|train$|rollback|promot|delet|remov|destroy|drop|reset|wipe|purge|prune|truncat|clean|kill|restore|install|setup|admin|token|secret|key$|vercel|netlify|cloudflare|wrangler|fly$|heroku|aws$|gcloud|azure|kube|docker|terraform|stripe|ssh$|remote$)/
/** …of an option alone. */
const DARES = /^(?:force|yes|apply|write|fix|update|exec|eval|run|command|cmd|require|import|loader)$/
const wordsOf = (t: string): string[] => t.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z\d]+/).filter(Boolean)
/** „merge-gate” is a gate, and „remote-check” checks somewhere else. */
const doing = (words: string[]): boolean => words.some((w, i) => DOES.test(w) && !(w === 'merge' && words[i + 1] === 'gate') && !(w === 'remote' && words[i + 1] === 'check'))

/** Whether the name of this script says that it checks, and neither that nor its folder says more. at: from the project's root. docs: it is
 *  told to --check, and then one that makes the documentation only looks whether that is up to date. */
export function namedCheck(at: string, told: readonly string[] = []): boolean {
  const file = /^(?:[\w-][\w.-]*\/)*([\w-][\w.-]*)\.(?:sh|bash|mjs|cjs|js|ts)$/.exec(at)
  if (!file || at.split('/').some((p) => p === 'node_modules')) return false
  const own = wordsOf(file[1]!)
  return (own.some((w) => CHECKS.test(w)) || (own.includes('docs') && told.includes('--check'))) && !doing(wordsOf(at))
}
/** An option that only says how to check: letters, digits and - ; a value of the same signs may follow. */
export const plainOption = (t: string): boolean => /^--?[A-Za-z][\w-]*(?:=[\w.]+)?$/.test(t) && !doing(wordsOf(t)) && !wordsOf(t).some((w) => DARES.test(w))

/** Main as the remote has it, by the first name that there is. */
const MAIN = ['refs/remotes/origin/HEAD', 'refs/remotes/origin/main', 'refs/remotes/origin/master']
/** What git says of the project, or null when it says nothing, or no. It runs nothing by it that the project could have written into its
 *  settings (gitEnv). */
export function askGit(project: string, args: readonly string[], until: number, o: { max?: number; input?: string } = {}): string | null {
  const ms = Math.min(GIT_MS, until - Date.now())
  if (ms < 20) return null
  try { return execFileSync('git', [...args[0] === 'check-ignore' ? [] : ['--literal-pathspecs'], '-c', 'core.fsmonitor=false', '-c', 'protocol.allow=never', '-C', project, ...args], { env: gitEnv(project), timeout: ms, killSignal: 'SIGKILL', maxBuffer: o.max ?? 64 * 1024, encoding: 'utf8', stdio: [o.input === undefined ? 'ignore' : 'pipe', 'pipe', 'ignore'], input: o.input, windowsHide: true }) } catch { return null }
}
/** The text of a file as main has it; null: main has none, or there is no main. */
export function textInMain(project: string, at: string, until: number): string | null {
  const main = MAIN.find((ref) => askGit(project, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], until) !== null)
  const blob = main && /^100(?:644|755) blob ([0-9a-f]{40,64})\t/.exec(askGit(project, ['ls-tree', '-z', '--full-tree', main, '--', at], until) ?? '')?.[1]
  return blob ? askGit(project, ['cat-file', 'blob', blob], until, { max: SIZE_MAX }) : null
}
/** Whether the file stands on the disk as git has it: then git can give it back, whatever is written over it. */
export function inGit(project: string, at: string, until: number): boolean {
  const had = read(path.join(project, ...at.split('/'))), blob = had && /^100(?:644|755) ([0-9a-f]{40,64}) 0\t/.exec(askGit(project, ['ls-files', '-s', '-z', '--', at], until) ?? '')?.[1]
  return !!had && !!blob && blob === blobOf(had.bytes, blob.length)
}
const blobOf = (bytes: Buffer, length: number): string => createHash(length === 40 ? 'sha1' : 'sha256').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')

/** merged: main is merged into the branch before it runs. Then the script may also stand as it did where the branch left main: nobody has
 *  touched it since, so the merge brings main's own. */
export function asInMain(project: string, at: string, o: { merged: boolean; until: number }): { stat: Stats } | null {
  const had = read(path.join(project, ...at.split('/')))
  if (!had) return null
  const git = (...args: string[]): string | null => askGit(project, args, o.until)
  /** null: there is no such commit. */
  const same = (commit: string): boolean | null => {
    const said = git('ls-tree', '-z', '--full-tree', commit, '--', at)
    if (said === null) return null
    // Only a file: a link or another repository in that place is none.
    const found = /^100(?:644|755) blob ([0-9a-f]{40}|[0-9a-f]{64})\t([^\0]+)\0$/.exec(said)
    return !!found && found[2] === at && found[1] === blobOf(had.bytes, found[1]!.length)
  }
  for (const main of MAIN) {
    const it = same(main)
    if (it === null) continue
    if (it) return had
    const left = o.merged ? git('merge-base', main, 'HEAD')?.trim() : null
    return left && /^[0-9a-f]{40,64}$/.test(left) && same(left) ? had : null
  }
  return null
}
const gitEnv = (project: string): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(['PATH', 'SystemRoot', 'LD_LIBRARY_PATH'].flatMap((k) => process.env[k] === undefined ? [] : [[k, process.env[k]]])), LC_ALL: 'C',
  // A repository that is broken must not make git take the one around it.
  GIT_CEILING_DIRECTORIES: path.dirname(project), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0'
})
/** The bytes of a regular file, never through a link, with how it stood when they were read. */
function read(file: string): { bytes: Buffer; stat: Stats } | null {
  let at: number | undefined
  try {
    if (!lstatSync(file).isFile()) return null
    at = openSync(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0))
    const stat = fstatSync(at)
    if (!stat.isFile() || stat.size > SIZE_MAX) return null
    const bytes = Buffer.alloc(stat.size + 1)
    let n = 0
    for (let got = 1; got > 0 && n < bytes.length; n += got) got = readSync(at, bytes, n, bytes.length - n, n)
    return n === stat.size ? { bytes: bytes.subarray(0, n), stat } : null
  } catch { return null } finally { if (at !== undefined) closeSync(at) }
}
