// The owner's webshop repositories, as linked in Haszno (Kód-repók): the ones that are already on this computer are added
// to the projects by themselves, the others can be downloaded with one click.
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import * as path from 'node:path'
import { findProgram } from '../../features/agent/detect'
import type { HasznoRepo, HasznoRepos, Project, WorkspaceMainContext } from '../types'
import { UserError, git } from './repos'

const FULL_NAME = /^[A-Za-z0-9][A-Za-z0-9-]{0,99}\/(?!\.{1,2}$)[A-Za-z0-9_.][A-Za-z0-9_.-]{0,99}$/
const REPOS_MAX = 50
const DEPTH = 4
const FOLDERS_MAX = 20_000
/** A search that found nothing new is not repeated sooner. */
const SEARCH_MS = 5 * 60_000
const SKIP = new Set(['node_modules', 'dist', 'build', 'target', 'vendor', 'AppData', 'Library'])
/** macOS asks the user for permission when an app looks into these, so the search leaves them alone there. */
const MAC_ASKS = new Set(['Desktop', 'Documents', 'Downloads', 'Movies', 'Music', 'Pictures'])

/** The linked repositories in an answer of GET /api/shop/code-repos/my, or null when it has another shape. */
export function parseRepos(body: unknown): string[] | null {
  const repos = (body as { repos?: unknown } | null)?.repos
  if (!Array.isArray(repos)) return null
  const names = repos.map((r: unknown) => (r as { fullName?: unknown } | null)?.fullName)
    .filter((n): n is string => typeof n === 'string' && FULL_NAME.test(n))
  return [...new Set(names)].slice(0, REPOS_MAX)
}

/** "owner/name" in lower case of the `origin` in a git config, when it is on GitHub. */
export function originOf(config: string): string | null {
  const section = /^\[remote "origin"\]([^[]*)/m.exec(config)?.[1]
  const url = section && /^\s*url\s*=\s*(\S+)\s*$/m.exec(section)?.[1]
  const name = url && /^(?:https:\/\/(?:[^/@]+@)?|ssh:\/\/git@|git@)github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?\/?$/i.exec(url)?.[1]
  return name ? name.toLowerCase() : null
}
const originIn = async (dir: string): Promise<string | null> => {
  // `.git` is a file in a linked worktree: that is not the project itself.
  try { return originOf(await readFile(path.join(dir, '.git', 'config'), 'utf8')) } catch { return null }
}

/** A git config that names programs of its own to run. Such a folder is offered, but not opened by itself. */
export const runsPrograms = (config: string): boolean => /\[\s*(?:filter|include|includeIf|diff|merge|extensions)\b/i.test(config)
const opensAlone = async (dir: string): Promise<boolean> => {
  const git = path.join(dir, '.git')
  // Settings kept elsewhere, and submodules with settings of their own.
  if (existsSync(path.join(git, 'commondir')) || existsSync(path.join(git, 'modules'))) return false
  try { return !runsPrograms(await readFile(path.join(git, 'config'), 'utf8')) } catch { return false }
}

/** Where the wanted repositories are below `home`: the folder nearest to it wins. Nothing in Downloads is trusted by itself. */
export async function findRepos(home: string, wanted: ReadonlySet<string>, mac = process.platform === 'darwin'): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  let level = [home]
  let seen = 0
  for (let depth = 0; depth <= DEPTH && level.length && found.size < wanted.size; depth++) {
    const next: string[] = []
    for (const dir of level) {
      if (++seen > FOLDERS_MAX || found.size === wanted.size) return found
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
      if (entries.some((e) => e.name === '.git' && e.isDirectory())) {
        const name = await originIn(dir)
        if (name && wanted.has(name) && !found.has(name)) found.set(name, dir)
      }
      for (const e of entries) {
        if (!e.isDirectory() || e.name.startsWith('.') || SKIP.has(e.name) || (depth === 0 && (e.name === 'Downloads' || (mac && MAC_ASKS.has(e.name))))) continue
        next.push(path.join(dir, e.name))
      }
    }
    level = next
  }
  return found
}

export interface HasznoProjectsDeps {
  /** The home folder: searched for the repositories, and new ones go to `Haszno` in it. */
  home: string
  /** GET on haszno.com with the main window's sign-in. */
  get(path: string): Promise<Response>
  /** Opens the page where a repository is linked. */
  openLinking(): void
  projects: { list(): Promise<Project[]>; addFolders(dirs: string[]): Promise<void> }
  clone?(url: string, dir: string): Promise<void>
}

async function cloneWithGit(url: string, dir: string): Promise<void> {
  // By its full path: an app started from the Dock or a menu has a short PATH.
  const gh = await findProgram(process.platform === 'win32' ? 'gh.exe' : 'gh').catch(() => null)
  await git(path.dirname(dir), [
    // The user's own sign-in: whatever git has, and that of the gh program if there is one. ssh must not wait for an answer.
    ...(gh ? ['-c', `credential.https://github.com.helper=!'${gh.replaceAll('\\', '/').replaceAll("'", "'\\''")}' auth git-credential`] : []), '-c', 'core.sshCommand=ssh -o BatchMode=yes',
    'clone', '--quiet', '--', url, dir
  ], { timeout: 15 * 60_000 })
}

export function installHasznoProjects(main: WorkspaceMainContext, deps: HasznoProjectsDeps): void {
  const file = path.join(main.userDataDir, 'workspace-haszno.json')
  const clone = deps.clone ?? cloneWithGit
  /** From the last answer: only these can be downloaded, so the page cannot name a repository of its own. */
  let linked: string[] = []
  let places = new Map<string, string>()
  let searched = { names: '', at: 0 }
  let running: Promise<HasznoRepos> | null = null
  let writing: Promise<void> = Promise.resolve()
  const downloads = new Map<string, Promise<void>>()

  /** Repositories that were on the list once. A project the owner took off does not come back by itself. */
  async function known(): Promise<string[]> {
    try {
      const saved: unknown = JSON.parse(await readFile(file, 'utf8'))
      return Array.isArray(saved) ? saved.filter((n): n is string => typeof n === 'string') : []
    } catch { return [] }
  }

  function remember(names: readonly string[]): Promise<void> {
    const job = writing.then(async () => {
      const before = await known()
      const fresh = names.filter((n) => !before.includes(n))
      if (!fresh.length) return
      await writeFile(`${file}.tmp`, JSON.stringify([...before, ...fresh]))
      await rename(`${file}.tmp`, file)
    })
    writing = job.catch(() => undefined)
    return job
  }

  async function onList(): Promise<Set<string>> {
    return new Set((await Promise.all((await deps.projects.list()).map((p) => originIn(p.path)))).filter((n) => n !== null))
  }

  async function look(): Promise<HasznoRepos> {
    const answer = await ask()
    // Signed out or another account: what the last answer named is not theirs.
    if (answer.state !== 'ok') { linked = []; places = new Map(); searched = { names: '', at: 0 } }
    return answer
  }

  async function ask(): Promise<HasznoRepos> {
    let res: Response
    try { res = await deps.get('/api/shop/code-repos/my') } catch { return { state: 'failed', repos: [] } }
    if (res.status === 401) return { state: 'signed-out', repos: [] }
    if (res.status === 403) return { state: 'not-owner', repos: [] }
    const names = res.ok ? parseRepos(await res.json().catch(() => null)) : null
    if (!names) return { state: 'failed', repos: [] }
    linked = names

    let listed = await onList()
    // Before the search: one that is taken off meanwhile was on the list too.
    await remember(names.map((n) => n.toLowerCase()).filter((n) => listed.has(n)))
    const missing = names.filter((n) => !listed.has(n.toLowerCase()))
    if (missing.length) {
      const wanted = missing.map((n) => n.toLowerCase())
      if (searched.names !== wanted.join() || Date.now() - searched.at > SEARCH_MS) {
        places = await findRepos(deps.home, new Set(wanted))
        searched = { names: wanted.join(), at: Date.now() }
      }
      const before = await known()
      const fresh = [...places].filter(([name]) => wanted.includes(name) && !before.includes(name)).map(([, dir]) => dir)
      const alone = await Promise.all(fresh.map(opensAlone))
      await deps.projects.addFolders(fresh.filter((_, i) => alone[i]))
      // Also what a download added while the search was running.
      listed = await onList()
    }
    await remember(names.map((n) => n.toLowerCase()).filter((n) => listed.has(n)))
    return {
      state: 'ok', linked: names.length,
      repos: names.filter((n) => !listed.has(n.toLowerCase())).map((fullName): HasznoRepo => ({ fullName, here: places.has(fullName.toLowerCase()) }))
    }
  }

  async function download(fullName: string): Promise<void> {
    const base = path.join(deps.home, 'Haszno')
    await mkdir(base, { recursive: true })
    const dir = [fullName.split('/')[1]!, fullName.replace('/', '-')].map((n) => path.join(base, n)).find((d) => !existsSync(d))
    if (!dir) throw new UserError('Ilyen nevű mappa már van a Haszno mappában. Add hozzá kézzel a mappát.')
    // Into a hidden folder first, which the search skips: a download that stops halfway never looks like a project.
    const part = await mkdtemp(path.join(base, '.letoltes-'))
    try {
      await fetchInto(fullName, part)
      await rename(part, dir)
      places.set(fullName.toLowerCase(), dir)
    } finally {
      await rm(part, { recursive: true, force: true }).catch((err: unknown) => main.log('workspace clone cleanup', err))
    }
    await deps.projects.addFolders([dir])
    await remember([fullName.toLowerCase()])
  }

  async function fetchInto(fullName: string, dir: string): Promise<void> {
    try {
      await clone(`https://github.com/${fullName}.git`, dir)
    } catch (first) {
      if (first instanceof UserError) throw first
      main.log('workspace clone over https', first)
      try { await clone(`git@github.com:${fullName}.git`, dir) } catch (second) {
        main.log('workspace clone over ssh', second)
        throw new UserError(`A(z) ${fullName} letöltése nem sikerült. Ellenőrizd, hogy ezen a gépen be vagy-e jelentkezve a GitHubra (gh auth login), és hozzáférsz-e a tárolóhoz.`)
      }
    }
  }

  main.handle('projects.haszno', () => (running ??= look().finally(() => { running = null })))
  main.handle('projects.addHaszno', async (name) => {
    const fullName = linked.find((n) => n === name)
    if (!fullName) throw new UserError('Ez a tároló nincs a Hasznóhoz kötve. Frissítsd a listát.')
    if ((await onList()).has(fullName.toLowerCase())) return
    const wanted = fullName.toLowerCase()
    let here = places.get(wanted)
    // Looked for once more before a download: the last search may be older than the folder.
    if (!here || await originIn(here) !== wanted) here = (await findRepos(deps.home, new Set([wanted]))).get(wanted)
    if (here) return deps.projects.addFolders([here])
    const job = downloads.get(fullName) ?? download(fullName).finally(() => downloads.delete(fullName))
    downloads.set(fullName, job)
    await job
  })
  main.handle('projects.linkHaszno', () => deps.openLinking())
}
