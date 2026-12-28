// Who works on the same files: two agents in one work tree, or the same changed files in two worktrees of a repository.
// Git only reads here, in folders nobody vouched for, so it may run nothing that their own config names.
import { execFile } from 'node:child_process'
import { lstat, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import * as path from 'node:path'
import type { MachineAgent } from './machine'

export interface Collision { agents: [string, string]; /** the same folder, or the same files in two worktrees of one repository */ kind: 'folder' | 'files'; repo: string; files: string[] /* at most 20, relative */ }
export interface Places { collisions: Collision[]; /** agent id -> its repository's name and branch */ places: Record<string, { repo: string; branch: string | null; changed: number }>; /** agent id -> its work tree, or its folder outside git; known also when git could not tell the rest */ tops: Record<string, string> }

const AT_ONCE = 4
const TIMEOUT = 5000
const KEEP = 20_000
const MAX_FILES = 20
/** Many agents are started in one folder and work elsewhere: the same folder counts only while it is being written. */
const LATELY = 30 * 60_000
/** Lock files and generated output change everywhere and say nothing about who does what. */
const NOISE = /(^|\/)(pnpm-lock\.yaml$|package-lock\.json$|yarn\.lock$|dist\/|build\/)/

// ── The one protected git, for every module that looks into a folder nobody vouched for ──

export interface SafeGit {
  /** `ok` lists exit codes that only mean "nothing there". `hooks`: a folder with no hooks in it. */
  run(cwd: string, args: string[], o?: { ok?: number[]; hooks?: string; timeout?: number; /** It downloads. Everything else may reach no other computer. */ net?: true }): Promise<string>
  /** Arguments that switch off the filters of the folder's own config. Throws when that cannot be done. */
  off(cwd: string): Promise<string[]>
}

export function createSafeGit(deps: { git: string; env: NodeJS.ProcessEnv }): SafeGit {
  const env: NodeJS.ProcessEnv = { ...deps.env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_ALLOW_PROTOCOL: '', GIT_LFS_SKIP_SMUDGE: '1' }
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_NAMESPACE']) delete env[name]
  // Nobody sits in front of it: what would ask for a password fails instead.
  const net: NodeJS.ProcessEnv = { ...env, GIT_ALLOW_PROTOCOL: 'https:ssh:file', GIT_ASKPASS: '', SSH_ASKPASS_REQUIRE: 'never' }
  const run: SafeGit['run'] = (cwd, args, o = {}) => new Promise((resolve, reject) => {
    execFile(deps.git, ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', `core.hooksPath=${o.hooks ?? '/dev/null'}`, '-c', 'submodule.recurse=false', ...args],
      { cwd, env: o.net ? net : env, timeout: o.timeout ?? 10_000, killSignal: 'SIGKILL', maxBuffer: 8_000_000, windowsHide: true },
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

/** `top` is the work tree, or the plain folder when it is not in git (`common` null). */
interface Spot { top: string; common: string | null }
/** `fresh`: something not committed yet was written here lately. */
interface Tree { branch: string | null; files: string[]; fresh: boolean }

export function createCollide(deps: { git: string; env: NodeJS.ProcessEnv }): (agents: readonly MachineAgent[]) => Promise<Places> {
  const safe = createSafeGit(deps)
  let running = 0
  const queue: (() => void)[] = []
  /** `ok` lists exit codes that only mean "nothing there". */
  async function git(cwd: string, args: string[], ok: number[] = []): Promise<string> {
    if (running < AT_ONCE) running++
    else await new Promise<void>((go) => queue.push(go))
    try {
      return await safe.run(cwd, args, { ok, timeout: TIMEOUT })
    } finally {
      // The place goes straight to the next one in the line.
      const next = queue.shift()
      if (next) next()
      else running--
    }
  }

  /** Kept for a while, and one question for all who ask at the same time. A failure is kept too: a slow git is not asked again at once. */
  function kept<T>(work: (key: string) => Promise<T>): (key: string) => Promise<T | null> {
    const cache = new Map<string, { until: number; value: Promise<T | null> }>()
    return (key) => {
      const now = Date.now()
      for (const [k, e] of cache) if (e.until <= now) cache.delete(k)
      const found = cache.get(key)
      if (found) return found.value
      const entry = { until: Infinity, value: work(key).catch(() => null) }
      cache.set(key, entry)
      void entry.value.then(() => { entry.until = Date.now() + KEEP })
      return entry.value
    }
  }

  const spotOf = kept(async (folder): Promise<Spot> => {
    const cwd = await realpath(folder)
    try {
      const [top, common] = (await git(cwd, ['rev-parse', '--show-toplevel', '--git-common-dir'])).split('\n')
      return { top: await realpath(top), common: await realpath(path.resolve(cwd, common)) }
    } catch (err) {
      if (/not a git repository/.test((err as { stderr?: string }).stderr ?? '')) return { top: cwd, common: null }
      throw err
    }
  })

  const treeOf = kept(async (top): Promise<Tree> => {
    // A filter of the repository's own config would be run by status; the owner's global ones stay.
    const off = await safe.off(top)
    const status = await git(top, [...off, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--ignore-submodules=all'])
    const files = new Set(status.split('\0').filter(Boolean).map((l) => l.slice(3)))
    const open = [...files].filter((f) => !NOISE.test(f)).slice(0, 200)
    const written = await Promise.all(open.map((f) => lstat(path.join(top, f)).then((s) => s.mtimeMs, () => 0)))
    const fresh = written.some((at) => Date.now() - at < LATELY)
    for (const ref of ['origin/HEAD', 'origin/main', 'origin/master']) {
      const base = (await git(top, ['merge-base', 'HEAD', `refs/remotes/${ref}`], [1, 128])).trim()
      if (!base) continue
      const committed = await git(top, ['diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all', base, 'HEAD', '--'])
      for (const file of committed.split('\0')) if (file) files.add(file)
      break
    }
    const branch = (await git(top, ['symbolic-ref', '--quiet', '--short', 'HEAD'], [1])).trim()
    return { branch: branch || null, files: [...files].sort(), fresh }
  })

  // "unknown" is what an idle Codex looks like, so it does not count as busy.
  const busy = (a: MachineAgent): boolean => a.state !== 'idle' && a.state !== 'unknown'
  const repoName = ({ top, common }: Spot): string => common === null ? path.basename(top)
    : path.basename(common) === '.git' ? path.basename(path.dirname(common)) : path.basename(common).replace(/\.git$/, '')

  return async (agents) => {
    const home = await realpath(deps.env.HOME || homedir()).catch(() => null)
    const found = (await Promise.all(agents.map(async (agent) => {
      if (agent.kind === 'worker' || !agent.folder) return []
      const spot = await spotOf(agent.folder)
      return spot ? [{ agent, spot, tree: spot.common === null ? null : await treeOf(spot.top) }] : []
    }))).flat()

    const places: Places['places'] = {}
    const tops: Places['tops'] = {}
    const collisions: Collision[] = []
    found.forEach(({ agent, spot, tree }, i) => {
      tops[agent.id] = spot.top
      if (tree) places[agent.id] = { repo: repoName(spot), branch: tree.branch, changed: tree.files.length }
      for (const other of found.slice(i + 1)) {
        const pair = { agents: [agent.id, other.agent.id] as [string, string], repo: repoName(spot) }
        if (spot.top === other.spot.top) {
          const both = busy(agent) && busy(other.agent)
          if (both && (spot.common === null ? spot.top !== home : tree?.fresh)) collisions.push({ ...pair, kind: 'folder', files: tree?.files.slice(0, MAX_FILES) ?? [] })
        } else if (spot.common !== null && spot.common === other.spot.common && tree && other.tree) {
          const theirs = new Set(other.tree.files)
          const files = tree.files.filter((f) => theirs.has(f) && !NOISE.test(f))
          // Two finished ones may well have left the same files behind.
          if (files.length && (busy(agent) || busy(other.agent))) collisions.push({ ...pair, kind: 'files', files: files.slice(0, MAX_FILES) })
        }
      }
    })
    return { collisions, places, tops }
  }
}
