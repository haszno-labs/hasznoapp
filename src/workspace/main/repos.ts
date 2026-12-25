// Projects, git worktrees and read-only file access. Behaviour adapted from Orca (MIT): main/git, main/worktrees.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { open, readdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises'
import * as path from 'node:path'
import type { DirEntry, FileContent, Project, WorkspaceMainContext, Worktree, WorktreeLookup } from '../types'
import type { HasznoProjectsDeps } from './haszno-projects'
import { searchFileContents } from './file-content-search'
import { programFile } from './program'

const READ_MAX = 512 * 1024
const FIND_MAX = 100

/** A message written for the user; everything else git prints is shown only as its last line. */
export class UserError extends Error {}
const NO_GIT = 'A git nincs telepítve, vagy a mappa már nem létezik.'

/** No shell, no prompts, and no fsmonitor helper from the repository's own config. `ok` lists accepted exit codes. */
export function git(cwd: string, args: string[], opts: { input?: string; ok?: number[]; timeout?: number } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const file = programFile('git')
    if (!file) return reject(new UserError(NO_GIT))
    const child = execFile(file, ['-c', 'core.fsmonitor=false', ...args], {
      cwd, timeout: opts.timeout ?? 30_000, maxBuffer: 64 * 1024 * 1024, windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' }
    }, (err, stdout, stderr) => {
      if (!err || (typeof err.code === 'number' && opts.ok?.includes(err.code))) return resolve(stdout)
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return reject(new UserError(NO_GIT))
      if (err.killed) return reject(new UserError('A git nem válaszolt időben.'))
      const last = stderr.trim().split('\n').filter(Boolean).pop()?.replace(/^(?:fatal|error): /, '') ?? `kód: ${err.code}`
      reject(new Error(`A git művelet nem sikerült: ${last}`))
    })
    child.stdin?.on('error', () => undefined)
    if (opts.input !== undefined) child.stdin?.end(opts.input)
  })
}

export interface RawWorktree { path: string; branch: string | null; head: string; locked: boolean }

/** `git worktree list --porcelain -z`; bare and vanished entries are left out. The first one is the main worktree. */
export function parseWorktrees(out: string): RawWorktree[] {
  return out.split('\0\0').flatMap((block): RawWorktree[] => {
    const lines = block.split('\0').filter(Boolean)
    const value = (key: string): string | undefined => lines.find((l) => l === key || l.startsWith(`${key} `))?.slice(key.length + 1)
    const dir = value('worktree')
    if (!dir || value('bare') !== undefined || value('prunable') !== undefined) return []
    return [{ path: dir, branch: value('branch')?.replace(/^refs\/heads\//, '') ?? null, head: value('HEAD') ?? '', locked: value('locked') !== undefined }]
  })
}

/** "Új hero szöveg" → "uj-hero-szoveg"; slashes and dots typed as a branch name are kept for the branch. */
export function branchName(name: string): string {
  return name.trim().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w./-]+/g, '-').replace(/-{2,}/g, '-').replace(/^[-./]+|[-./]+$/g, '').slice(0, 80)
}

const idOf = (p: string): string => createHash('sha256').update(p).digest('hex').slice(0, 16)
const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const str = (v: unknown): string => {
  if (typeof v !== 'string' || v.length > 4096 || v.includes('\0')) throw new UserError('Hibás kérés.')
  return v
}
/** git writes C:/bolt where Node writes C:\\bolt. */
const samePath = (a: string, b: string): boolean => path.normalize(a) === path.normalize(b)
const inside = (root: string, target: string): boolean => {
  const rel = path.relative(root, target)
  return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`))
}

export function installRepos(main: WorkspaceMainContext, deps: { hasRunningTerminal(worktreeId: string): boolean }): WorktreeLookup & { projects: HasznoProjectsDeps['projects'] } {
  const file = path.join(main.userDataDir, 'workspace-projects.json')
  let projects: Project[] | null = null
  const worktrees = new Map<string, Worktree>()

  async function load(): Promise<Project[]> {
    if (projects) return projects
    let saved: unknown = []
    try { saved = JSON.parse(await readFile(file, 'utf8')) } catch { /* first start */ }
    projects ??= (Array.isArray(saved) ? saved : []).flatMap((p: unknown): Project[] => {
      const dir = (p as Project | null)?.path
      return typeof dir === 'string' && path.isAbsolute(dir) ? [{ id: idOf(dir), name: path.basename(dir), path: dir }] : []
    })
    return projects
  }
  /** One change after the other, each on the newest list. */
  let saving: Promise<void> = Promise.resolve()
  function change(next: (list: Project[]) => Project[]): Promise<void> {
    const job = saving.then(async () => {
      const list = await load()
      const changed = next(list)
      if (changed.length === list.length) return
      await writeFile(`${file}.tmp`, JSON.stringify(changed.map(({ path: dir }) => ({ path: dir })), null, 2))
      await rename(`${file}.tmp`, file)
      projects = changed
    })
    saving = job.catch(() => undefined)
    return job
  }
  async function project(id: unknown): Promise<Project> {
    const found = (await load()).find((p) => p.id === id)
    if (!found) throw new UserError('Ez a projekt már nincs a listában.')
    return found
  }
  function worktree(id: unknown): Worktree {
    const found = worktrees.get(str(id))
    if (!found || !projects?.some((p) => p.id === found.projectId)) throw new UserError('Ez a worktree már nem létezik. Frissítsd a listát.')
    return found
  }

  async function listWorktrees(projectId: string): Promise<Worktree[]> {
    const p = await project(projectId)
    const [raw, refs] = await Promise.all([
      git(p.path, ['worktree', 'list', '--porcelain', '-z']),
      git(p.path, ['for-each-ref', '--format=%(refname)%00%(committerdate:iso-strict)', 'refs/heads'])
    ])
    const dates = new Map(refs.split('\n').filter(Boolean).map((l) => l.split('\0') as [string, string]))
    const list = parseWorktrees(raw).map((w, i): Worktree => ({
      id: idOf(w.path), projectId, path: w.path, branch: w.branch ?? w.head.slice(0, 8), isMain: i === 0, locked: w.locked,
      lastCommitAt: (w.branch && dates.get(`refs/heads/${w.branch}`)) || null, changes: null
    }))
    if (!projects?.includes(p)) return []
    for (const [id, w] of worktrees) if (w.projectId === projectId) worktrees.delete(id)
    for (const w of list) worktrees.set(w.id, w)
    return list
  }

  async function changes(w: Worktree): Promise<number> {
    const out = await git(w.path, ['status', '--porcelain=v1', '--no-renames', '-z'])
    return out.split('\0').filter(Boolean).length
  }

  async function resolveInside(worktreeId: string, rel: string): Promise<string> {
    const root = await realpath(worktree(worktreeId).path)
    const target = path.resolve(root, str(rel))
    const allowed = (file: string): boolean => inside(root, file) && !path.relative(root, file).split(path.sep).some((part) => part.toLowerCase() === '.git')
    if (!allowed(target)) throw new UserError('Ez a fájl a worktree-n kívül van.')
    let real: string
    try { real = await realpath(target) } catch { throw new UserError('Ez a fájl már nem létezik.') }
    if (!allowed(real)) throw new UserError('Ez a fájl a worktree-n kívül van.')
    return real
  }

  async function defaultBase(p: Project): Promise<string> {
    const remote = (await git(p.path, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], { ok: [1, 128] })).trim()
    if (remote) return remote
    for (const name of ['main', 'master']) {
      if ((await git(p.path, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`], { ok: [1] })).trim()) return name
    }
    return 'HEAD'
  }

  async function createWorktree(projectId: string, name: string): Promise<Worktree> {
    const p = await project(projectId)
    const branch = branchName(name)
    if (!branch) throw new UserError('Adj nevet az új worktree-nek.')
    if (await git(p.path, ['check-ref-format', '--branch', branch], { ok: [1, 128] }) === '') throw new UserError('Ez a név nem használható ágnévként.')
    if ((await git(p.path, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { ok: [1] })).trim()) throw new UserError(`Már van „${branch}” nevű ág.`)
    const main0 = parseWorktrees(await git(p.path, ['worktree', 'list', '--porcelain', '-z']))[0]?.path ?? p.path
    const dir = path.join(path.dirname(main0), `${path.basename(main0)}-worktrees`, branch.replaceAll('/', '-'))
    if (existsSync(dir)) throw new UserError('Ilyen nevű mappa már létezik.')
    await git(p.path, ['worktree', 'add', '--no-track', '-b', branch, dir, await defaultBase(p)], { timeout: 300_000 })
    const created = (await listWorktrees(p.id)).find((w) => w.branch === branch)
    if (!created) throw new UserError('A worktree létrejött, de nem található a listában.')
    return created
  }

  async function addFolders(dirs: string[]): Promise<void> {
    await change((list) => [...list, ...[...new Set(dirs)].filter((dir) => !list.some((p) => samePath(p.path, dir)))
      .map((dir): Project => ({ id: idOf(dir), name: path.basename(dir), path: dir }))])
  }

  main.handle('projects.list', load)
  main.handle('projects.add', async () => {
    const picked = await main.pickFolder()
    if (!picked) return null
    let dir: string
    try {
      // A folder inside a repository, or one of its worktrees, opens the repository itself.
      dir = parseWorktrees(await git(picked, ['worktree', 'list', '--porcelain', '-z']))[0]?.path ?? ''
    } catch { dir = '' }
    if (!dir) throw new UserError('Ez a mappa nem git projekt.')
    await addFolders([dir])
    return (await load()).find((p) => samePath(p.path, dir)) ?? null
  })
  main.handle('projects.remove', async (id) => {
    const p = await project(id)
    await change((list) => list.filter((x) => x.id !== p.id))
    for (const [id, w] of worktrees) if (w.projectId === p.id) worktrees.delete(id)
  })

  main.handle('worktrees.list', (id) => listWorktrees(str(id)))
  main.handle('worktrees.changes', (id) => changes(worktree(id)))
  main.handle('worktrees.create', (projectId, name) => createWorktree(str(projectId), str(name)))
  main.handle('worktrees.remove', async (id, force) => {
    const known = worktree(id)
    const w = (await listWorktrees(known.projectId)).find((x) => x.id === known.id)
    if (!w) return
    if (w.isMain) throw new UserError('A fő worktree nem törölhető.')
    if (w.locked) throw new UserError('Ez a worktree zárolva van, ezért nem törölhető.')
    if (deps.hasRunningTerminal(w.id)) throw new UserError('Ebben a worktree-ben fut egy terminál. Előbb zárd be.')
    if (force !== true && await changes(w) > 0) throw new UserError('Nem mentett (commitolatlan) módosítások vannak benne.')
    // Without --force git itself refuses a folder that got new changes since the check above.
    await git((await project(w.projectId)).path, ['worktree', 'remove', ...(force === true ? ['--force'] : []), w.path], { timeout: 120_000 })
    worktrees.delete(w.id)
  })

  main.handle('files.list', async (id, relArg): Promise<DirEntry[]> => {
    const root = worktree(id).path
    const rel = str(relArg)
    const dir = await resolveInside(str(id), rel)
    const entries = (await readdir(dir, { withFileTypes: true })).filter((e) => e.name.toLowerCase() !== '.git')
    const list = await Promise.all(entries.map(async (e): Promise<DirEntry> => ({
      name: e.name, rel: rel ? `${rel}/${e.name}` : e.name, ignored: false,
      dir: e.isDirectory() || (e.isSymbolicLink() && await stat(path.join(dir, e.name)).then((s) => s.isDirectory(), () => false))
    })))
    const ignored = new Set(list.length
      ? (await git(root, ['check-ignore', '-z', '--stdin'], { input: list.map((e) => e.rel).join('\0') + '\0', ok: [1, 128] })).split('\0') : [])
    return list.map((e) => ({ ...e, ignored: ignored.has(e.rel) }))
      .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, 'hu'))
  })
  main.handle('files.read', async (id, relArg): Promise<FileContent> => {
    const rel = str(relArg)
    const target = await resolveInside(str(id), rel)
    const info = await stat(target)
    if (!info.isFile()) throw new UserError('Ez nem fájl.')
    const handle = await open(target, 'r')
    try {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(Math.min(info.size, READ_MAX)), 0, Math.min(info.size, READ_MAX), 0)
      const data = buffer.subarray(0, bytesRead)
      return { rel, size: info.size, truncated: info.size > READ_MAX, text: data.includes(0) ? null : data.toString('utf8') }
    } finally {
      await handle.close()
    }
  })
  main.handle('files.find', async (id, query): Promise<string[]> => {
    const words = fold(str(query)).split(/\s+/).filter(Boolean)
    if (!words.length) return []
    const out = await git(worktree(id).path, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--deduplicate'])
    const base = (rel: string): string => fold(rel.slice(rel.lastIndexOf('/') + 1))
    return out.split('\0').filter((rel) => rel && words.every((w) => fold(rel).includes(w)))
      .sort((a, b) => Number(base(b).includes(words[0]!)) - Number(base(a).includes(words[0]!)) || a.length - b.length)
      .slice(0, FIND_MAX)
  })

  main.handle('files.searchContents', (id, query) => searchFileContents(worktree(id).path, str(query)))

  return { projects: { list: load, addFolders }, worktreePath: (id) => worktree(id).path, listWorktrees, resolveInside, worktree, createWorktree, baseRef: async (id) => defaultBase(await project(id)) }
}
