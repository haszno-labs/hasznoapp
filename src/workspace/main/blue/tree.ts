// A work tree of its own for a step, next to the repository. Only trees written down here are ever removed, only with
// git's own unforced remove, and only when nothing in them would be lost. Branches are never deleted.
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, realpath, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises'
import * as path from 'node:path'
import { unfinishedOperation } from './check'
import { createSafeGit } from './collide'

export interface OwnTree { path: string; branch: string }
export interface Removed { removed: boolean; /** For the owner. */ text: string; /** For BLUE. */ line: string }
interface Made extends OwnTree { /** The repository's shared git folder and the folder git is asked from. */ common: string; root: string }

const MAX_RECORDS = 200
const MAX_BYTES = 500_000
/** Ignored folders that can be made again. Any other ignored file (a .env, notes) exists only there. */
const REBUILT = /^(?:.*\/)?(?:node_modules|dist|build|out|coverage|target|\.next|\.turbo|\.venv|__pycache__)\/$/

export const shortName = (name: string): string =>
  name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24).replace(/^-+|-+$/g, '') || 'step'

export function createTrees(deps: { git: string; env: NodeJS.ProcessEnv; /** The app's own list of the trees it made. */ file: string }): {
  create(folder: string, name: string): Promise<OwnTree>
  remove(tree: string): Promise<Removed>
  list(): Promise<OwnTree[]>
} {
  const git = createSafeGit(deps)

  async function load(): Promise<Made[]> {
    try {
      if ((await stat(deps.file)).size > MAX_BYTES) return []
      const v: unknown = JSON.parse(await readFile(deps.file, 'utf8'))
      return Array.isArray(v) ? v.filter((m): m is Made => !!m && ['path', 'branch', 'common', 'root'].every((k) => typeof (m as Record<string, unknown>)[k] === 'string')).slice(-MAX_RECORDS) : []
    } catch { return [] }
  }
  async function save(all: Made[]): Promise<void> {
    await mkdir(path.dirname(deps.file), { recursive: true })
    const tmp = `${deps.file}.${randomUUID()}.tmp`
    await writeFile(tmp, JSON.stringify(all.slice(-MAX_RECORDS)), { mode: 0o600 })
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
    for (let n = 1; n <= 20; n++) {
      const dir = n === 1 ? base : `${base}-${n}`
      try { await mkdir(dir); return dir } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
      }
    }
    throw new Error('Too many work trees of this name already.')
  }

  async function create(folder: string, name: string): Promise<OwnTree> {
    const cwd = await realpath(folder)
    const top = await realpath((await git.run(cwd, ['rev-parse', '--show-toplevel'])).trim())
    const common = await commonOf(cwd)
    const root = path.basename(common) === '.git' ? path.dirname(common) : top
    const head = (await git.run(top, ['rev-parse', '--verify', '--quiet', 'HEAD'], { ok: [1] })).trim()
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
      const made = { path: await realpath(dir), branch, common, root }
      // Asked again inside the new tree: config can be included for one branch or one folder only.
      const inside = await git.off(made.path)
      await git.run(made.path, [...inside, 'reset', '--hard', '--quiet'], { hooks, timeout: 300_000 })
      await save([...(await load()).filter((m) => m.path !== made.path), made])
      return { path: made.path, branch }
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

  async function remove(tree: string): Promise<Removed> {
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
      if (status.some((l) => !REBUILT.test(l.slice(3)))) return stays('olyan figyelmen kívül hagyott fájl van benne, amely csak itt létezik (például .env).', 'it holds ignored files that exist only there')
      // status says nothing about files git was told not to look at.
      const hidden = (await git.run(dir, ['ls-files', '-v', '-z'])).split('\0').some((l) => /^[a-zS] /.test(l))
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
      // Without --force: git looks once more and refuses what is not clean.
      await git.run(made.root, [...off, 'worktree', 'remove', '--', dir], { timeout: 60_000 })
    } catch {
      return stays('a git nem engedte, vagy nem lehetett biztonságosan megnézni.', 'git refused or it could not be looked at safely')
    }
    await forget()
    return { removed: true, text: `A munkafa törölve; a(z) ${made.branch} ág megmaradt.`, line: `Work tree removed; branch ${made.branch} is kept.` }
  }

  return {
    create: (folder, name) => inTurn(() => create(folder, name)),
    remove: (tree) => inTurn(() => remove(tree)),
    list: async () => (await load()).map(({ path, branch }) => ({ path, branch }))
  }
}
