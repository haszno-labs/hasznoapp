// A project's own check: one of a short list of scripts, that stands on the disk exactly as in the project's main branch. The owner has let
// that text in already, so for „Automata mód” only its place and what it is told count, not what it holds (danger-rules.ts and
// auto-allow.ts ask here). One that somebody has changed, or a new one, is no such script.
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
/** The checks that may go by themselves, by their exact place in the project, and what each may be told: just these words. No rule looks at
 *  a name: „check-and-fix” and „test-email” say that they check, too. */
const CHECKS: Readonly<Record<string, readonly string[]>> = Object.assign(Object.create(null) as Record<string, never>, {
  'scripts/check.sh': [], 'scripts/gate.mjs': [], 'scripts/merge-gate.mjs': [], 'scripts/docs-coverage.mjs': [], 'scripts/build-docs.mjs': ['--check']
})
/** …and one that starts whole programs and fetches them: only where the next one runs it, not on the owner's computer. */
const THERE = 'bolt/check.sh'
/** This one runs a command somewhere else: it is told these, and then one command that is looked at like any other. */
const REMOTE = 'scripts/remote-check.sh', HOW = ['--db', '--ready']
/** Whether this script, told this, is one of them. at: from the project's root. command: which of the words is a command. remote:
 *  it stands in the command of remote-check.sh. */
export function knownCheck(at: string, told: readonly string[], remote = false): { command: number } | null {
  if (at === REMOTE) return told.length > 0 && told.at(-1)!.trim() !== '' && !told.at(-1)!.startsWith('-') && told.slice(0, -1).every((t, i, all) => HOW.includes(t) && all.indexOf(t) === i) ? { command: told.length - 1 } : null
  const its = remote && at === THERE ? [] : CHECKS[at]
  return its && its.length === told.length && its.every((t, i) => t === told[i]) ? { command: -1 } : null
}

/** Main as the remote has it, by the first that there is; only by its whole name, for a branch or a tag may be called origin/main, too. */
const MAIN = ['refs/remotes/origin/main', 'refs/remotes/origin/master']
/** Whether git may take „origin/main” for something else than the remote's: then nothing is merged by that name. */
export function twoMains(project: string, common: string, until: number): boolean {
  try { lstatSync(path.join(common, 'origin')); return true } catch { /* the usual */ }
  return askGit(project, ['for-each-ref', '--count=1', '--format=%(refname)', 'refs/origin', 'refs/heads/origin', 'refs/tags/origin', 'refs/heads/refs', 'refs/tags/refs', 'refs/heads/remotes', 'refs/tags/remotes'], until) !== ''
}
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
/** Whether the file stands on the disk as the last commit has it: then git can give it back, whatever is written over it. What is only added
 *  is not safe yet. */
export function inGit(project: string, at: string, until: number): boolean {
  const blob = /^100(?:644|755) blob ([0-9a-f]{40,64})\t/.exec(askGit(project, ['ls-tree', '-z', '--full-tree', 'HEAD', '--', at], until) ?? '')?.[1]
  return !!blob && standsAs(project, at, blob)
}
/** Whether the file on the disk is this one of git's. */
export function standsAs(project: string, at: string, blob: string): boolean {
  const had = read(path.join(project, ...at.split('/')))
  return !!had && blob === blobOf(had.bytes, blob.length)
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
