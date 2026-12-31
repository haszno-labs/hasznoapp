// A work tree of its own for a step, next to the repository. Only trees written down here are ever removed, only with
// git's own unforced remove, and only when nothing in them would be lost. Branches are never deleted.
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises'
import * as path from 'node:path'
import { unfinishedOperation } from './check'
import { createSafeGit, type SafeGit } from './collide'
import { cleanText, oneLine, visible } from './logic'
import { repoAmong, walk } from './walk'

export interface OwnTree { path: string; branch: string }
/** The tree to build on has changes that are in no commit. */
export class DirtyTree extends Error {}
export interface Removed { removed: boolean; /** For the owner. */ text: string; /** For BLUE. */ line: string
  /** Only this keeps it: ignored files that exist nowhere else. The owner may remove it with them by handing this back. */ lost?: string
  /** …and each of them by name, for the owner to read before that yes. */ names?: string[] }
/** A tree as it is written down. An older app wrote down less. */
export interface MadeTree extends OwnTree { /** The repository's shared git folder and the folder git is asked from. */ common: string; root: string; /** The commit it began at. */ base?: string
  /** GitHub could not be asked, so it began at what had been downloaded last: that branch, and the day of its last commit. */ old?: { main: string; day: string }
  /** What the work is called, when it began, and which program it was given to. */ name?: string; at?: string; kind?: 'claude' | 'codex'
  /** It was made for this folder of the repository, not for its top. */ below?: string
  /** The owner started it, so BLUE does not remove it. An older app did not write down who did. */ owners?: boolean }

/** Past this many the ones whose folder is gone are forgotten. */
const MAX_RECORDS = 200
const MAX_BYTES = 5_000_000
/** Ignored folders that can be made again: dependencies and caches. Anything else (a .env, notes, hours of rendering in out/) may exist only there. */
const REBUILT = /^(?:.*\/)?(?:node_modules|\.venv|__pycache__|\.next|\.turbo|\.parcel-cache|\.pytest_cache|\.mypy_cache|\.ruff_cache)\/$/
/** What a build most likely made is named last: the owner's own files are to be read first. */
const BUILT = /(?:^|\/)(?:out|dist|build|coverage|target)\/$/
/** So many of them are named in a sentence, and so many are shown to the owner. A yes covers nothing that was not shown. */
const NAMED_MAX = 6, SHOWN_MAX = 200
/** File names are strangers' words. */
const clean = (file: string, max: number): string => oneLine(visible(cleanText(file, max))) || '?'
const named = (files: readonly string[], more: (n: number) => string): string =>
  files.slice(0, NAMED_MAX).map((f) => clean(f, 120)).join(', ') + (files.length > NAMED_MAX ? more(files.length - NAMED_MAX) : '')

/** A download that takes longer is given up, and the last one is used. */
const FETCH_MS = 60_000
/** The folder's own config could name a program for these, or send the download elsewhere. The owner's global config stays in force. */
export const STEERS = '^(core\\.(sshcommand|gitproxy|askpass)|credential\\..*|url\\..*|http\\..*|remote\\.origin\\.(uploadpack|vcs|proxy.*|promisor|partialclonefilter))$'

/** The remote's default branch as a work tree of it knows it; null without one. */
export async function mainOf(git: SafeGit, cwd: string): Promise<{ name: string; ref: string } | null> {
  const prefix = 'refs/remotes/origin/'
  const head = (await git.run(cwd, ['symbolic-ref', '--quiet', `${prefix}HEAD`], { ok: [1, 128] })).trim()
  for (const ref of [head, `${prefix}main`, `${prefix}master`]) {
    if (ref.startsWith(prefix) && (await git.run(cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { ok: [1] })).trim()) return { name: ref.slice(prefix.length), ref }
  }
  return null
}
/** For the owner and for BLUE; '' when the tree began at the newest. */
export const oldStart = (t: MadeTree): string => t.old ? ` A GitHubról most nem sikerült letölteni, ezért a legutóbb letöltött ${clean(t.old.main, 80)} az alapja (${t.old.day}).` : ''
export const oldStartLine = (t: MadeTree): string => t.old ? ` The newest ${clean(t.old.main, 80)} could not be downloaded, so it began at the last downloaded one, of ${t.old.day}.` : ''

export const shortName = (name: string): string =>
  name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24).replace(/^-+|-+$/g, '') || 'step'

export function createTrees(deps: { git: string; env: NodeJS.ProcessEnv; /** The app's own list of the trees it made. */ file: string; /** So many ignored files are looked through; for tests. */ most?: number }): {
  /** on: an earlier tree of the same repository whose commits this one begins with (anyway: although it has uncommitted changes). */
  create(folder: string, name: string, on?: OwnTree & { anyway?: boolean }, kind?: MadeTree['kind'], owners?: true): Promise<MadeTree>
  /** lost: what the owner has read would go with it (Removed.lost), and said yes to. */
  remove(tree: string, lost?: string): Promise<Removed>
  /** As remove, and only when nothing was done in the tree since it was made. */
  removeUntouched(tree: string): Promise<Removed>
  /** What git status says nothing about and a removal would take along, so no yes covers it: text for the owner, line for BLUE. Null: nothing. Rejects when it cannot be looked at. */
  unsaid(dir: string): Promise<Pick<Removed, 'text' | 'line'> | null>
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

  /** Where new work begins: the newest commit of the remote's default branch, not what the folder happens to stand at. null: there is no such branch. */
  async function newest(top: string): Promise<{ head: string; old?: MadeTree['old'] } | null> {
    const main = await mainOf(git, top)
    if (!main) return null
    const fetched = async (): Promise<boolean> => {
      const steered = (await git.run(top, ['config', '-z', '--show-scope', '--name-only', '--get-regexp', STEERS], { ok: [1] })).split('\0')
      if (steered.some((scope, i) => i % 2 === 0 && (scope === 'local' || scope === 'worktree'))) return false
      // FETCH_HEAD belongs to whoever works in the folder.
      const args = ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--no-auto-maintenance', '--no-recurse-submodules', 'origin', `+refs/heads/${main.name}:${main.ref}`]
      const get = (): Promise<string> => git.run(top, args, { net: true, timeout: FETCH_MS })
      // Another download of the same branch may hold it for a moment.
      await get().catch((err: { stderr?: string }) => { if (/cannot lock ref/.test(err.stderr ?? '')) return get(); throw err })
      return true
    }
    const fresh = await fetched().catch(() => false)
    const [head, day] = (await git.run(top, ['log', '-1', '--no-show-signature', '--format=%H %cs', main.ref, '--'])).trim().split(' ') as [string, string]
    return { head, ...(fresh ? {} : { old: { main: main.name, day } }) }
  }

  async function create(folder: string, name: string, on?: OwnTree & { anyway?: boolean }, kind?: MadeTree['kind'], owners?: true): Promise<MadeTree> {
    const cwd = await realpath(folder)
    const top = await realpath((await git.run(cwd, ['rev-parse', '--show-toplevel'])).trim())
    const common = await commonOf(cwd)
    const root = path.basename(common) === '.git' ? path.dirname(common) : top
    const built = on ? await tipOf(on, top, common) : ''
    const start = built ? null : await newest(top)
    const head = built || start?.head || (await git.run(top, ['rev-parse', '--verify', '--quiet', 'HEAD'], { ok: [1] })).trim()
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
      const made: MadeTree = { path: await realpath(dir), branch, common, root, base: head, ...(start?.old ? { old: start.old } : {}), name: name.slice(0, 80), at: new Date().toISOString(), ...(kind ? { kind } : {}), owners: owners === true }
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
  /** Its commits and files would go without a word, so no yes covers it. */
  const inIt = (repo: string): { text: string; line: string } => ({ text: `egy másik git-munkafa vagy repó van benne: ${clean(repo, 200)}. Azt előbb vidd ki onnan, vagy töröld, ha már nem kell.`, line: `another git work tree or repository lies in it: ${clean(repo, 200)}` })
  /** Another work tree of the repository that lies in this one. */
  async function treeIn(dir: string): Promise<string | undefined> {
    const all = (await git.run(dir, ['worktree', 'list', '--porcelain', '-z'])).split('\0').flatMap((l) => l.startsWith('worktree ') ? [l.slice(9)] : [])
    for (const at of all) {
      const inside = path.relative(dir, await realpath(at).catch(() => dir))
      if (inside && inside !== '..' && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside)) return inside
    }
  }

  async function unsaid(dir: string): Promise<{ text: string; line: string } | null> {
    const own = (await git.run(dir, ['rev-parse', '--absolute-git-dir'])).trim()
    if (unfinishedOperation(own)) return { text: 'befejezetlen git-művelet van benne.', line: 'a git operation is unfinished in it' }
    // status says nothing about files git was told not to look at. One that a sparse checkout left out is not there at all.
    const files = (await git.run(dir, ['ls-files', '-v', '-z'])).split('\0').filter(Boolean)
    if (files.some((l) => /^[a-z] /.test(l) || (l.startsWith('S ') && existsSync(path.join(dir, l.slice(2)))))) return { text: 'van benne a git elől elrejtett fájl.', line: 'some files are hidden from git status' }
    const repo = await treeIn(dir) ?? repoAmong(dir, files.map((l) => l.slice(2)))
    if (repo) return inIt(repo)
    const listed = async (folder: string): Promise<string[]> => readdir(folder).catch((err: NodeJS.ErrnoException) => { if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return []; throw err })
    for (const l of (await git.run(dir, ['ls-files', '-s', '-z'])).split('\0')) {
      const sub = l.startsWith('160000 ') ? l.slice(l.indexOf('\t') + 1) : ''
      if (sub && (await listed(path.join(dir, sub))).length) return inIt(sub)
    }
    // The commits of a submodule lie here, also when its folder is gone.
    const [module] = await listed(path.join(own, 'modules'))
    return module ? inIt(module) : null
  }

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
      const kept = await unsaid(dir)
      if (kept) return stays(kept.text, kept.line)
      const off = await git.off(dir)
      const status = (await git.run(dir, [...off, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--ignored=matching', '--ignore-submodules=all'])).split('\0').filter(Boolean)
      if (status.some((l) => !l.startsWith('!! '))) return stays('nem commitolt módosítás van benne.', 'it has uncommitted changes')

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
      const only = status.map((l) => l.slice(3)).filter((f) => !REBUILT.test(f)).sort((a, b) => Number(BUILT.test(a)) - Number(BUILT.test(b)) || (a < b ? -1 : 1))
      if (only.length > SHOWN_MAX) return stays(`${only.length} olyan fájl és mappa van csak itt, amit a git nem követ, és ennyit nem tudok megmutatni. Előbb nézd át őket, és töröld, ami nem kell.`, 'it holds too many ignored files that exist only there')
      const walked = await walk(dir, only, deps.most)
      if (!walked) return stays(`túl sok fájl van abban, amit a git nem követ, ezért nem tudom végignézni: ${named(only, (n) => ` és még ${n}`)}. Előbb nézd át, és töröld, ami nem kell.`, `it holds ignored folders with too many files to look through: ${named(only, (n) => ` and ${n} more`)}`)
      if (walked.repo) { const { text, line } = inIt(walked.repo); return stays(text, line) }
      // Only what the owner has read of may go with it, nothing that came or changed since.
      if (only.length && lost !== walked.print) {
        return { ...stays(`ezek csak itt vannak meg, mert a git nem követi őket: ${named(only, (n) => ` és még ${n}`)}.`, `it holds ignored files that exist only there: ${named(only, (n) => ` and ${n} more`)}`),
          lost: walked.print, names: only.map((f, i) => `${clean(f, 4096)}${f.endsWith('/') ? ` (${walked.files[i]} fájl)` : ''}`) }
      }
      // The looking took a while: once more, right before it goes.
      const late = await unsaid(dir)
      if (late) return stays(late.text, late.line)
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
    unsaid,
    list: load
  }
}
