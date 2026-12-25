// A work tree of its own for a step, next to the repository. Only trees written down here are ever removed, only with
// git's own unforced remove, and only when nothing in them would be lost. Branches are never deleted.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises'
import * as path from 'node:path'
import { unfinishedOperation } from './check'
import { createSafeGit } from './collide'
import { cleanText, oneLine, visible } from './logic'

export interface OwnTree { path: string; branch: string }
/** The tree to build on has changes that are in no commit. */
export class DirtyTree extends Error {}
export interface Removed { removed: boolean; /** For the owner. */ text: string; /** For BLUE. */ line: string
  /** Only this keeps it: ignored files that exist nowhere else, named in the text. The owner may remove it with them by handing this back. */ lost?: string }
/** A tree as it is written down. An older app wrote down less. */
export interface MadeTree extends OwnTree { /** The repository's shared git folder and the folder git is asked from. */ common: string; root: string; /** The commit it began at. */ base?: string
  /** What the work is called, when it began, and which program it was given to. */ name?: string; at?: string; kind?: 'claude' | 'codex'
  /** It was made for this folder of the repository, not for its top. */ below?: string
  /** The owner started it: BLUE does not remove it. */ owners?: true }

/** Past this many the ones whose folder is gone are forgotten. */
const MAX_RECORDS = 200
const MAX_BYTES = 5_000_000
/** Ignored folders that can be made again: dependencies and caches. Anything else (a .env, notes, hours of rendering in out/) may exist only there. */
const REBUILT = /^(?:.*\/)?(?:node_modules|\.venv|__pycache__|\.next|\.turbo|\.parcel-cache|\.pytest_cache|\.mypy_cache|\.ruff_cache)\/$/
/** So many of them are named. */
const NAMED_MAX = 6
/** File names are strangers' words. */
const named = (files: readonly string[], more: (n: number) => string): string =>
  files.slice(0, NAMED_MAX).map((f) => oneLine(visible(cleanText(f, 120))) || '?').join(', ') + (files.length > NAMED_MAX ? more(files.length - NAMED_MAX) : '')

export const shortName = (name: string): string =>
  name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24).replace(/^-+|-+$/g, '') || 'step'

export function createTrees(deps: { git: string; env: NodeJS.ProcessEnv; /** The app's own list of the trees it made. */ file: string }): {
  /** on: an earlier tree of the same repository whose commits this one begins with (anyway: although it has uncommitted changes). */
  create(folder: string, name: string, on?: OwnTree & { anyway?: boolean }, kind?: MadeTree['kind'], owners?: true): Promise<MadeTree>
  /** lost: what the owner has read would go with it (Removed.lost), and said yes to. */
  remove(tree: string, lost?: string): Promise<Removed>
  /** As remove, and only when nothing was done in the tree since it was made. */
  removeUntouched(tree: string): Promise<Removed>
  /** The oldest first. */
  list(): Promise<MadeTree[]>
} {
  const git = createSafeGit(deps)

  async function load(): Promise<MadeTree[]> {
    try {
      if ((await stat(deps.file)).size > MAX_BYTES) return []
      const v: unknown = JSON.parse(await readFile(deps.file, 'utf8'))
      return Array.isArray(v) ? v.filter((m): m is MadeTree => !!m && ['path', 'branch', 'common', 'root'].every((k) => typeof (m as Record<string, unknown>)[k] === 'string')) : []
    } catch { return [] }
  }
  async function save(all: MadeTree[]): Promise<void> {
    await mkdir(path.dirname(deps.file), { recursive: true })
    const tmp = `${deps.file}.${randomUUID()}.tmp`
    // One that is still there is never forgotten: the app could not remove it any more.
    await writeFile(tmp, JSON.stringify(all.length > MAX_RECORDS ? all.filter((m) => existsSync(m.path)) : all), { mode: 0o600 })
    await rename(tmp, deps.file)
  }

  let last: Promise<unknown> = Promise.resolve()
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const job = last.then(work)
    last = job.catch(() => undefined)
    return job
  }

  const commonOf = async (cwd: string): Promise<string> => realpath(path.resolve(cwd, (await git.run(cwd, ['rev-parse', '--git-common-dir'])).trim()))

  /** mkdir takes the name only when nothing is there, so nothing is ever written over. */
  async function claim(base: string): Promise<string> {
    for (let n = 1; n <= MAX_RECORDS; n++) {
      const dir = n === 1 ? base : `${base}-${n}`
      try { await mkdir(dir); return dir } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
      }
    }
    throw new Error('Too many work trees of this name already.')
  }

  /** The commit a tree built on `on` begins with; '' when it is of another repository or nothing of it is left. */
  async function tipOf(on: OwnTree & { anyway?: boolean }, top: string, common: string): Promise<string> {
    if (!existsSync(on.path)) return (await git.run(top, ['rev-parse', '--verify', '--quiet', `refs/heads/${on.branch}`], { ok: [1] })).trim()
    if (await commonOf(on.path) !== common) return ''
    const status = await git.run(on.path, [...await git.off(on.path), 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--ignore-submodules=all'])
    if (status && !on.anyway) throw new DirtyTree('The tree to build on has uncommitted changes.')
    return (await git.run(on.path, ['rev-parse', '--verify', '--quiet', 'HEAD'], { ok: [1] })).trim()
  }

  async function create(folder: string, name: string, on?: OwnTree & { anyway?: boolean }, kind?: MadeTree['kind'], owners?: true): Promise<MadeTree> {
    const cwd = await realpath(folder)
    const top = await realpath((await git.run(cwd, ['rev-parse', '--show-toplevel'])).trim())
    const common = await commonOf(cwd)
    const root = path.basename(common) === '.git' ? path.dirname(common) : top
    const head = (on ? await tipOf(on, top, common) : '') || (await git.run(top, ['rev-parse', '--verify', '--quiet', 'HEAD'], { ok: [1] })).trim()
    if (!head) throw new Error('This repository has no commit yet, so no work tree can be made of it.')
    const off = await git.off(top)
    const short = shortName(name)
    const branch = `blue/${short}-${randomBytes(3).toString('hex')}`

    await mkdir(path.dirname(deps.file), { recursive: true })
    const hooks = await mkdtemp(path.join(path.dirname(deps.file), 'no-hooks-'))
    let dir = ''
    let added = false
    try {
      dir = await claim(path.join(path.dirname(root), `${path.basename(root)}-blue-${short}`))
      await git.run(top, [...off, 'worktree', 'add', '--quiet', '--no-checkout', '-b', branch, '--', dir, head], { hooks, timeout: 60_000 })
      added = true
      const made: MadeTree = { path: await realpath(dir), branch, common, root, base: head, name: name.slice(0, 80), at: new Date().toISOString(), ...(kind ? { kind } : {}), ...(owners ? { owners } : {}) }
      const below = path.relative(top, cwd)
      // Asked again inside the new tree: config can be included for one branch or one folder only.
      const inside = await git.off(made.path)
      await git.run(made.path, [...inside, 'reset', '--hard', '--quiet'], { hooks, timeout: 300_000 })
      if (below && existsSync(path.join(made.path, below))) made.below = below
      await save([...(await load()).filter((m) => m.path !== made.path), made])
      return made
    } catch (err) {
      // Only what this very call has just made.
      if (added) {
        await git.run(top, ['worktree', 'remove', '--force', '--', dir], { hooks }).catch(() => undefined)
        await git.run(top, ['branch', '-D', '--', branch], { hooks }).catch(() => undefined)
      } else if (dir) await rmdir(dir).catch(() => undefined)
      throw err
    } finally {
      await rm(hooks, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  const stays = (text: string, line: string): Removed => ({ removed: false, text: `A munkafa megmarad: ${text}`, line: `The work tree stays: ${line}.` })

  async function remove(tree: string, lost?: string): Promise<Removed> {
    const all = await load()
    const dir = await realpath(tree).catch(() => path.resolve(tree))
    const made = all.find((m) => m.path === dir)
    if (!made) return stays('nem az app hozta létre.', 'the app did not make it')
    const forget = async (): Promise<void> => save((await load()).filter((m) => m.path !== made.path))
    if (!existsSync(dir)) {
      await forget()
      return { removed: true, text: 'A munkafa mappája már nincs meg.', line: 'The work tree folder is already gone.' }
    }
    try {
      if (await commonOf(dir) !== made.common) return stays('ez a mappa már nem annak a repónak a munkafája.', 'it is no longer a work tree of that repository')
      if (unfinishedOperation((await git.run(dir, ['rev-parse', '--absolute-git-dir'])).trim())) return stays('befejezetlen git-művelet van benne.', 'a git operation is unfinished in it')
      const off = await git.off(dir)
      const status = (await git.run(dir, [...off, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--ignored=matching', '--ignore-submodules=all'])).split('\0').filter(Boolean)
      if (status.some((l) => !l.startsWith('!! '))) return stays('nem commitolt módosítás van benne.', 'it has uncommitted changes')
      // status says nothing about files git was told not to look at. One that a sparse checkout left out is not there at all.
      const hidden = (await git.run(dir, ['ls-files', '-v', '-z'])).split('\0').some((l) => /^[a-z] /.test(l) || (l.startsWith('S ') && existsSync(path.join(dir, l.slice(2)))))
      if (hidden) return stays('van benne a git elől elrejtett fájl.', 'some files are hidden from git status')

      const own = `refs/heads/${made.branch}`
      const tips = [
        (await git.run(dir, ['rev-parse', '--verify', '--quiet', 'HEAD'], { ok: [1] })).trim(),
        (await git.run(dir, ['rev-parse', '--verify', '--quiet', own], { ok: [1] })).trim()
      ].filter(Boolean)
      for (const tip of new Set(tips)) {
        const holders = (await git.run(dir, ['for-each-ref', '--contains', tip, '--format=%(refname)', 'refs/heads', 'refs/remotes'])).split('\n').filter((r) => r && r !== own)
        if (!holders.length) return stays(`a(z) ${made.branch} ág munkája nincs sem feltöltve, sem másik ágban.`, `the work of ${made.branch} is neither pushed nor in another branch`)
      }

      // The last question, so that a yes to it is a yes to the removal.
      const only = status.map((l) => l.slice(3)).filter((f) => !REBUILT.test(f)).sort()
      const times = await Promise.all(only.map((f) => lstat(path.join(dir, f)).then((s) => s.mtimeMs, () => 0)))
      const these = createHash('sha256').update(JSON.stringify([only, times])).digest('hex')
      // Only what the owner has read of may go with it, nothing that came since.
      if (only.length && lost !== these) return { ...stays(`ezek csak itt vannak meg, mert a git nem követi őket: ${named(only, (n) => ` és még ${n}`)}.`, `it holds ignored files that exist only there: ${named(only, (n) => ` and ${n} more`)}`), lost: these }
      // Without --force: git looks once more and refuses what is not clean.
      await git.run(made.root, [...off, 'worktree', 'remove', '--', dir], { timeout: 60_000 })
    } catch {
      return stays('a git nem engedte, vagy nem lehetett biztonságosan megnézni.', 'git refused or it could not be looked at safely')
    }
    await forget()
    return { removed: true, text: `A munkafa törölve; a(z) ${made.branch} ág megmaradt.`, line: `Work tree removed; branch ${made.branch} is kept.` }
  }

  async function removeUntouched(tree: string): Promise<Removed> {
    const dir = await realpath(tree).catch(() => path.resolve(tree))
    const made = (await load()).find((m) => m.path === dir)
    if (made && existsSync(dir)) {
      const head = await git.run(dir, ['rev-parse', '--verify', '--quiet', 'HEAD'], { ok: [1] }).then((s) => s.trim(), () => '')
      if (!made.base || head !== made.base) return stays('dolgoztak benne.', 'work was done in it')
    }
    return remove(tree)
  }

  return {
    create: (folder, name, on, kind, owners) => inTurn(() => create(folder, name, on, kind, owners)),
    remove: (tree, lost) => inTurn(() => remove(tree, lost)),
    removeUntouched: (tree) => inTurn(() => removeUntouched(tree)),
    list: load
  }
}
