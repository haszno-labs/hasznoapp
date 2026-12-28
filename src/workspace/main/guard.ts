// The agents this app starts (Claude Code in its terminals and in tmux) stop at their own question before a command that cannot be
// undone. Claude Code runs the hook below before each Bash call; it only ever answers "ask" or nothing, so it can make an agent ask
// more, never less. The settings go on the agent's command line: the owner's own settings and the project stay as they are.
import { chmodSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import * as path from 'node:path'
import { CHECKER, MEMORY_MB } from './blue/danger'

const quote = (s: string): string => `'${s.replaceAll("'", "'\\''")}'`
/** Seconds until Claude Code goes on without an answer. The look itself ends sooner. */
export const HOOK_SECONDS = 3
const LOOK_MS = 1500

/**
 * What Claude Code runs. Most commands of an agent only look (ls, git status, a search…): the shell tells these apart by itself, in a few
 * thousandths of a second, and only the rest is worth starting the program for. A line passes here only when each of its parts begins with
 * a word of the list; whatever the shell could read in another way (", \, $, `, a bracket, a file written to) goes to the program.
 * A sum of processor time and the exit code 0 at the end: when anything here fails, the agent goes on as without it.
 * A project can set variables for its agent. So the program gets none but the two that say what ~ and $TMPDIR mean in the command.
 * And it is started only when it and its folder still belong to whom they belonged to when this was written: the folder of an AppImage that
 * was killed is gone, and in /tmp anybody can make one of that name.
 */
export const guardScript = (exec: string, checker: string): string => `# Written by the Haszno app at each start. Asks before a command that cannot be undone; never allows anything.
LC_ALL=C
PATH=/usr/bin:/bin
unset LD_LIBRARY_PATH LD_PRELOAD LD_AUDIT DYLD_LIBRARY_PATH DYLD_INSERT_LIBRARIES
input=$(cat)
harmless() {
  case $input in *'"tool_input":{"command":"'*) ;; *) return 1 ;; esac
  text=\${input#*'"tool_input":{"command":"'}
  text=\${text%%'"'*}
  rest=
  while :; do
    case $text in
      *' 2>&1'*) rest=$rest\${text%%' 2>&1'*}; text=\${text#*' 2>&1'} ;;
      *' 2>/dev/null'*) rest=$rest\${text%%' 2>/dev/null'*}; text=\${text#*' 2>/dev/null'} ;;
      *) break ;;
    esac
  done
  text=$rest$text
  case $text in ''|*[!A-Za-z0-9_./=:,@%+\\ \\'\\|\\&\\;*?^-]*) return 1 ;; esac
  set -f
  IFS='|&;'
  set -- $text
  IFS=' '
  for part in "$@"; do
    set -- $part
    case $1 in
      ''|ls|cat|grep|egrep|rg|head|tail|wc|pwd|cd|echo|true|uniq|cut|which|date|sleep|test|mkdir|stat|file|du|df|ps|jq|diff|tsc) ;;
      git) case $2 in status|diff|log|show|add|fetch|blame|rev-parse|ls-files|merge-base|describe) ;; *) return 1 ;; esac ;;
      pnpm|npm|yarn|bun) case $2 in test|build|lint|typecheck|install|i|ls|why|outdated) ;; *) return 1 ;; esac ;;
      *) return 1 ;;
    esac
  done
  return 0
}
( harmless ) && exit 0
[ -x ${quote(exec)} ] || exit 0
set -f
IFS=' '
of() {
  set -- "$1" $(ls -nd "$2" 2>/dev/null)
  [ "$4" = "$1" ]
}
of ${owner(path.dirname(exec))} ${quote(path.dirname(exec))} && of ${owner(exec)} ${quote(exec)} || exit 0
ulimit -t 2 2>/dev/null
printf '%s' "$input" | /usr/bin/env -i PATH=/usr/bin:/bin \${HOME:+"HOME=$HOME"} \${TMPDIR:+"TMPDIR=$TMPDIR"} ELECTRON_RUN_AS_NODE=1 ${quote(exec)} --max-old-space-size=${MEMORY_MB} ${quote(checker)} hook ${LOOK_MS} 2>/dev/null
exit 0
`

/** Its number, as `ls -n` says it. Not of what a link points to: whoever made the link decides that. */
function owner(p: string): string { try { return String(lstatSync(p).uid) } catch { return 'none' } }

const off = (file: string): boolean => {
  try { return (JSON.parse(readFileSync(file, 'utf8')) as { disableAllHooks?: unknown } | null)?.disableAllHooks === true } catch { return false }
}
/**
 * The owner's own settings for this one project, .claude/settings.local.json, which git is told to leave out. One that came with the project
 * is not theirs: it counts only where git's list of the project's files can be read and does not have it.
 */
function offHere(folder: string): boolean {
  const name = '.claude/settings.local.json'
  if (!off(path.join(folder, name))) return false
  try {
    let top = folder
    while (!lstatSync(path.join(top, '.git'), { throwIfNoEntry: false })) { if (path.dirname(top) === top) return false; top = path.dirname(top) }
    let git = path.join(top, '.git')
    if (lstatSync(git).isFile()) git = path.resolve(top, readFileSync(git, 'utf8').replace(/^gitdir: /, '').trim())
    const list = readFileSync(path.join(git, 'index'))
    // From version 4 on the names in it are shortened.
    return list.readUInt32BE(4) < 4 && !list.includes(name)
  } catch { return false }
}
/** The owner has switched all hooks off in Claude Code's own settings, for one of their accounts at least. */
function hooksOff(env: NodeJS.ProcessEnv): boolean {
  const home = env.HOME || homedir(), accounts = path.join(home, '.claude-accounts')
  let more: string[] = []
  try { more = readdirSync(accounts).map((a) => path.join(accounts, a)) } catch { /* no such accounts */ }
  return [path.join(home, '.claude'), ...(env.CLAUDE_CONFIG_DIR ? [env.CLAUDE_CONFIG_DIR] : []), ...more].some((dir) => off(path.join(dir, 'settings.json')))
}

export interface GuardSettings { hooks: Record<string, unknown>; disableAllHooks?: false }
/**
 * The hook as Claude Code's settings have it. A file that is gone (the app was removed) is no reason for an error on each call. A project
 * could switch every hook off in its own settings, and this one with them: that is taken back, unless the owner did so themselves.
 * folder: where the agent starts.
 */
export const guardSettings = (script: string, folder: string | null, env: NodeJS.ProcessEnv = process.env): GuardSettings => ({
  hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: `if [ -f ${quote(script)} ]; then exec /bin/sh ${quote(script)}; fi`, timeout: HOOK_SECONDS }] }] },
  ...(hooksOff(env) || (folder !== null && offHere(folder)) ? {} : { disableAllHooks: false as const })
})

export interface Guard {
  script: string
  /** A file of settings with nothing but the hook, for an agent that gets no others from the app and starts in this folder. */
  settings(folder: string): string
}

/**
 * Writes the hook for the program that runs now: its place changes with an update, and an AppImage has a new one at each start. The
 * agents in tmux outlive the app and find the new one at the same path. Null on Windows, or when it cannot be written.
 */
export function writeGuard(userDataDir: string, log: (message: string, err?: unknown) => void, exec = process.execPath, checker = CHECKER): Guard | null {
  if (process.platform === 'win32') return null
  const dir = path.join(userDataDir, 'agent-guard')
  const script = path.join(dir, 'guard.sh'), usual = path.join(dir, 'settings.json'), plain = path.join(dir, 'settings-own.json')
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    chmodSync(dir, 0o700)
    for (const [file, text] of [[script, guardScript(exec, checker)], [usual, JSON.stringify(guardSettings(script, null))], [plain, JSON.stringify({ hooks: guardSettings(script, null).hooks })]] as const) {
      writeFileSync(`${file}.tmp`, text, { mode: 0o600 })
      renameSync(`${file}.tmp`, file)
    }
    return { script, settings: (folder) => offHere(folder) ? plain : usual }
  } catch (err) { log('agent guard', err); return null }
}

/** The AppImage's folder is gone with the app, and its name in /tmp is anybody's: the agents that go on do so without the hook. */
export function leaveGuard(userDataDir: string, env: NodeJS.ProcessEnv = process.env, exec = process.execPath): void {
  if (env.APPDIR && exec.startsWith(`${env.APPDIR}/`)) rmSync(path.join(userDataDir, 'agent-guard', 'guard.sh'), { force: true })
}
