// Before BLUE believes "kész": what the work tree really holds since the step began. Nothing of the folder is run,
// no test and no script; git only reads, with the same protections as in collide.ts.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, readFile, readlink, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import * as path from 'node:path'
import type { BlueCheck } from '../../types'

export interface SafeGit {
  /** `ok` lists exit codes that only mean "nothing there". `hooks`: a folder with no hooks in it. */
  run(cwd: string, args: string[], o?: { ok?: number[]; hooks?: string; timeout?: number }): Promise<string>
  /** Arguments that switch off the filters of the folder's own config. Throws when that cannot be done. */
  off(cwd: string): Promise<string[]>
}

export function createSafeGit(deps: { git: string; env: NodeJS.ProcessEnv }): SafeGit {
  const env: NodeJS.ProcessEnv = { ...deps.env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '', GIT_LFS_SKIP_SMUDGE: '1' }
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_NAMESPACE']) delete env[name]
  const run: SafeGit['run'] = (cwd, args, o = {}) => new Promise((resolve, reject) => {
    execFile(deps.git, ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', `core.hooksPath=${o.hooks ?? '/dev/null'}`, '-c', 'submodule.recurse=false', ...args],
      { cwd, env, timeout: o.timeout ?? 10_000, killSignal: 'SIGKILL', maxBuffer: 8_000_000, windowsHide: true },
      (err, out, stderr) => !err ? resolve(out) : typeof err.code === 'number' && o.ok?.includes(err.code) ? resolve('') : reject(Object.assign(err, { stderr })))
  })
  return {
    run,
    async off(cwd) {
      const found = (await run(cwd, ['config', '-z', '--show-scope', '--name-only', '--get-regexp', '^filter\\..*\\.(clean|smudge|process|required)$|^lfs\\.extension\\.|^hook\\.'], { ok: [1] })).split('\0')
      const off: string[] = []
      for (let i = 0; i + 1 < found.length; i += 2) {
        if (found[i] !== 'local' && found[i] !== 'worktree') continue
        const key = found[i + 1]
        // Hooks written into the config do not listen to core.hooksPath. -c ends a name at the first "=".
        if (key.includes('=') || key.startsWith('lfs.') || key.startsWith('hook.')) throw new Error('unsafe git config in this folder')
        off.push('-c', `${key}=${key.endsWith('.required') ? 'false' : ''}`)
      }
      return off
    }
  }
}

/** A merge, rebase or the like that was begun and not finished, in this work tree's own git folder. */
export function unfinishedOperation(gitDir: string): 'merge' | 'rebase' | 'cherry-pick' | 'revert' | null {
  const has = (name: string): boolean => existsSync(path.join(gitDir, name))
  return has('MERGE_HEAD') ? 'merge' : has('rebase-merge') || has('rebase-apply') ? 'rebase' : has('CHERRY_PICK_HEAD') ? 'cherry-pick' : has('REVERT_HEAD') ? 'revert' : null
}

/** "owner/name" when the origin is on github.com, else null. */
export function githubRepo(url: string): string | null {
  const m = /^(?:https:\/\/(?:[^@/\s]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com(?::22)?\/)([A-Za-z0-9][\w.-]*)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url.trim())
  return m && m[2] !== '.' && m[2] !== '..' ? `${m[1]}/${m[2]}` : null
}

/** How the work tree stood when a step began. Plain data, so it can be kept in a file. */
export interface CheckMark { top: string; head: string | null; dirty: Record<string, string> }
export interface Checked { check: BlueCheck; /** For BLUE: facts and numbers only, no name or text out of the folder. */ line: string }

const HASHED = 2 * 1024 * 1024
const LOOKED = 1000
const FAILED = new Set(['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'STALE'])
const GH_ENV = ['PATH', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'SystemRoot', 'XDG_CONFIG_HOME', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS', 'GH_CONFIG_DIR', 'GH_TOKEN', 'GITHUB_TOKEN', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY']
const OPERATION = { merge: 'egyesítés (merge)', rebase: 'rebase', 'cherry-pick': 'cherry-pick', revert: 'visszavonás (revert)' }

type Ci = 'passed' | 'failed' | 'pending' | 'stale' | 'no-pr' | 'no-checks' | 'unknown'

async function fingerprint(file: string): Promise<string> {
  try {
    const info = await lstat(file)
    if (info.isSymbolicLink()) return `l:${await readlink(file)}`
    if (!info.isFile()) return 'd'
    return info.size <= HASHED ? createHash('sha1').update(await readFile(file)).digest('hex') : `s:${info.size}:${info.mtimeMs}`
  } catch { return 'gone' }
}

async function conflicted(file: string): Promise<boolean> {
  const info = await lstat(file).catch(() => null)
  if (!info?.isFile() || info.size > HASHED) return false
  const text = await readFile(file, 'utf8').catch(() => '')
  return /^<{7}(?: |\r?$)/m.test(text) && /^>{7}(?: |\r?$)/m.test(text)
}

export function createCheck(deps: { git: string; env: NodeJS.ProcessEnv; /** null: no gh on this computer. */ gh: string | null; /** Instead of running gh; for tests. */ runGh?: (args: string[]) => Promise<string> }): {
  mark(folder: string): Promise<CheckMark | null>
  check(mark: CheckMark | null): Promise<Checked>
} {
  const git = createSafeGit(deps)

  const runGh = deps.runGh ?? (deps.gh === null ? null : (args: string[]): Promise<string> => new Promise((resolve, reject) => {
    const env: NodeJS.ProcessEnv = { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1', GH_HOST: 'github.com' }
    for (const name of GH_ENV) if (deps.env[name] !== undefined) env[name] = deps.env[name]
    // Not in the folder: everything gh needs is in the arguments.
    execFile(deps.gh!, args, { cwd: deps.env.HOME || homedir(), env, timeout: 20_000, maxBuffer: 2_000_000, windowsHide: true },
      (err, out, stderr) => err ? reject(Object.assign(err, { stderr })) : resolve(out))
  }))

  const headOf = async (top: string): Promise<string | null> => (await git.run(top, ['rev-parse', '--verify', '--quiet', 'HEAD'], { ok: [1] })).trim() || null

  async function status(top: string): Promise<{ file: string; unmerged: boolean }[]> {
    const off = await git.off(top)
    const out = await git.run(top, [...off, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--ignore-submodules=all'])
    return out.split('\0').filter(Boolean).map((l) => ({ file: l.slice(3), unmerged: /^(DD|AU|UD|UA|DU|AA|UU) /.test(l) }))
  }

  async function ci(top: string, head: string | null): Promise<{ state: Ci; failed: number }> {
    const none = (state: Ci): { state: Ci; failed: number } => ({ state, failed: 0 })
    const branch = (await git.run(top, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { ok: [1] })).trim()
    const repo = githubRepo(await git.run(top, ['config', '--get', 'remote.origin.url'], { ok: [1] }))
    if (!runGh || !branch || !repo || !head) return none('unknown')
    let pr: { headRefOid?: unknown; state?: unknown; statusCheckRollup?: unknown }
    try {
      pr = JSON.parse(await runGh(['pr', 'view', `--repo=${repo}`, '--json', 'headRefOid,state,statusCheckRollup', '--', branch])) as typeof pr
    } catch (err) {
      return none(/no pull requests found/i.test((err as { stderr?: string }).stderr ?? '') ? 'no-pr' : 'unknown')
    }
    if (pr?.state === 'CLOSED') return none('no-pr')
    // Checks of another commit say nothing about this work.
    if (pr?.headRefOid !== head) return none('stale')
    const all = (Array.isArray(pr.statusCheckRollup) ? pr.statusCheckRollup : []) as { status?: string; conclusion?: string; state?: string }[]
    if (!all.length) return none('no-checks')
    const failed = all.filter((c) => FAILED.has(c.conclusion || c.state || '')).length
    if (failed) return { state: 'failed', failed }
    return none(all.some((c) => (c.status ? c.status !== 'COMPLETED' : c.state !== 'SUCCESS')) ? 'pending' : 'passed')
  }

  const unchecked = (why: string, line: string): Checked => ({ check: { ok: null, files: 0, text: `${why} A munkát nem tudtam ellenőrizni.` }, line: `Check not possible: ${line}. Nothing is verified; do not call it done on the agent's word alone.` })

  return {
    async mark(folder) {
      try {
        const top = await realpath((await git.run(await realpath(folder), ['rev-parse', '--show-toplevel'])).trim())
        const open = await status(top)
        const dirty: Record<string, string> = {}
        for (const { file } of open.slice(0, LOOKED)) dirty[file] = await fingerprint(path.join(top, file))
        return { top, head: await headOf(top), dirty }
      } catch { return null }
    },
    async check(mark) {
      if (!mark) return unchecked('A lépés elején a mappa nem volt olvasható git-munkafa.', 'no readable git work tree was recorded at the start')
      try {
        const { top } = mark
        const open = await status(top)
        const head = await headOf(top)
        const changed = new Set<string>()
        let commits = 0
        let rewritten = false
        if (head && head !== mark.head) {
          const names = mark.head
            ? await git.run(top, ['diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all', mark.head, head, '--'])
            : await git.run(top, ['ls-tree', '-r', '--name-only', '-z', head])
          for (const file of names.split('\0')) if (file) changed.add(file)
          commits = Number((await git.run(top, ['rev-list', '--count', mark.head ? `${mark.head}..${head}` : head, '--'])).trim())
          rewritten = !!mark.head && (await git.run(top, ['merge-base', mark.head, head], { ok: [1] })).trim() !== mark.head
        }
        // What lay there uncommitted before the step is not its work, unless it was touched since.
        const now = new Set(open.map((o) => o.file))
        let uncommitted = 0
        for (const { file } of open) {
          const before = Object.hasOwn(mark.dirty, file) ? mark.dirty[file] : undefined
          if (before === undefined || before !== await fingerprint(path.join(top, file))) { changed.add(file); uncommitted++ }
        }
        for (const file of Object.keys(mark.dirty)) if (!now.has(file) && await fingerprint(path.join(top, file)) !== mark.dirty[file]) changed.add(file)

        let marked = 0
        for (const file of [...new Set([...changed, ...open.filter((o) => o.unmerged).map((o) => o.file)])].slice(0, LOOKED)) if (await conflicted(path.join(top, file))) marked++
        const unmerged = open.filter((o) => o.unmerged).length
        const operation = unfinishedOperation((await git.run(top, ['rev-parse', '--absolute-git-dir'])).trim())
        const checks = await ci(top, head)

        const files = changed.size
        const bad = !files || marked > 0 || unmerged > 0 || operation !== null || checks.state === 'failed'
        const ok = bad ? false : checks.state === 'pending' ? null : true
        const hu = [
          files ? `${files} fájl változott, ${commits} új commit.` : 'A lépés eleje óta nem változott semmi.',
          rewritten ? 'Az előzmény átíródott, vagy másik ágra váltott.' : '',
          uncommitted ? `${uncommitted} módosítás nincs commitolva.` : '',
          marked ? `Ütközésjelölő maradt ${marked} fájlban.` : '',
          unmerged ? `${unmerged} fájlban feloldatlan ütközés van.` : '',
          operation ? `Befejezetlen ${OPERATION[operation]} van a mappában.` : '',
          { passed: 'A pull request GitHub-ellenőrzései zöldek.', failed: `A pull request ${checks.failed} GitHub-ellenőrzése hibás.`, pending: 'A pull request GitHub-ellenőrzései még futnak.',
            stale: 'A pull request nem ezen a commiton áll, az ellenőrzései nem erre a munkára vonatkoznak.', 'no-pr': 'Nincs pull request.', 'no-checks': 'A pull requesthez nincs GitHub-ellenőrzés.', unknown: 'A GitHub-ellenőrzéseket nem tudtam megnézni.' }[checks.state],
          'A projekt tesztjeit az app nem futtatta.'
        ].filter(Boolean).join(' ')
        const line = `App check: ${ok === false ? 'PROBLEM' : ok === null ? 'not settled yet' : 'no problem seen'}. changed_files=${files} new_commits=${commits} uncommitted=${uncommitted} conflict_marker_files=${marked} unmerged=${unmerged} unfinished=${operation ?? 'none'} history_rewritten=${rewritten} pr_checks=${checks.state}${checks.failed ? `(${checks.failed})` : ''}. The project's tests and code were not run by the app.`
        return { check: { ok, files, text: hu }, line }
      } catch {
        return unchecked('A git nem adott választ, vagy a mappa beállításai nem biztonságosak.', 'git failed or the folder\'s git config is unsafe')
      }
    }
  }
}
