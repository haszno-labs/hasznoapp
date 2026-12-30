import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { lstat, readFile, realpath, stat } from 'node:fs/promises'
import * as path from 'node:path'
import { promisify } from 'node:util'
import { createSafeGit } from './collide'
import { needsOwner } from './needs-owner'

const run = promisify(execFile)
const missing = 'A megadott mappa nem található a gépen.'
const outside = 'Ez a mappa nincs az alkalmazásban engedélyezett projektek között.'
const notGit = 'A megadott mappa nem Git-tároló.'
const wrong = 'A mappa távoli tárolója nem egyezik a feladatban megadottal.'
const unknown = 'A távoli tároló elérését és a feltöltési jogot nem tudtam ellenőrizni.'
const unmatched = 'A távoli tároló címét nem tudtam azonosítani, ezért a feladattal való egyezését és a feltöltési jogot nem tudtam ellenőrizni.'
const local = 'Nincs távoli tároló beállítva, ezért csak helyben lehet dolgozni.'
export const dirtyFolder = 'A mappában nem mentett módosítások vannak, ezért csak külön munkafában indulhat ügynök.'

export type FolderCheck = { error: string } | { folder: string; identity: string; warning: string; uncertain: boolean }
export type FolderRequest = { folder: string; task: string; repo?: unknown; push?: unknown }
type Access = 'allowed' | 'denied' | 'unknown'
type Projects = () => Promise<{ path: string }[]>
type Remote = { host: string; repo: string; ssh: boolean }

function remote(raw: string): Remote | null {
  // Never send userinfo, a query, an arbitrary port, a helper name or a git option to a subprocess.
  const match = /^(?:(https):\/\/(?:[^/\s]*@)?|(?:ssh:\/\/)?git@)([a-z0-9][a-z0-9.-]*)([:/])([\w.-]+(?:\/[\w.-]+)+)$/i.exec(raw)
  if (!match || match[3] !== (raw.includes('://') ? '/' : ':')) return null
  const repo = match[4].replace(/\.git$/i, '')
  if (repo.split('/').some(s => !s || s === '.' || s === '..')) return null
  return { host: match[2].toLowerCase(), repo, ssh: !match[1] }
}

export function probeFailure(message: string): Access {
  return /repository marked as read only/i.test(message) ? 'denied' : 'unknown'
}

const ambiguous = 'A feladatból nem egyértelmű, melyik tárolóra gondolsz. Ellenőrizd a kiválasztott mappát.'

function repoHint(task: string): { expected?: string; ambiguous?: boolean } {
  // A standalone repository directive is explicit. In prose the same token can be a path.
  const labelled = task.match(/\b(?:repo|repository|repó|tároló)(?::\s*|[:\s]+(?:https?:\/\/|ssh:\/\/git@)github\.com\/)([\w-]+\/[\w.-]*[\w-])\/?(?=\.?($|\s)|[,!])/i)
    ?? task.trim().match(/^(?:repo|repository|repó|tároló) +([\w-]+\/[\w-]+)$/i)
    ?? task.match(/(?:https?:\/\/|ssh:\/\/git@)github\.com\/([\w.-]+\/[\w.-]+?)\/?\s+(?:repo(?:sitory)?|repó|tároló)\w*/i)
  if (labelled) return { expected: labelled[1] }
  return { ambiguous: /\b(?:repo|repository|repó|tároló) +[\w-]+\/[\w-]+(?=\.?($|\s)|[,!])|(?:^|\s)[\w-]+\/[\w-]+\s+(?:repo(?:sitory)?|repó|tároló)\w*/i.test(task) }
}

async function probe({ host, repo, ssh }: Remote, env: NodeJS.ProcessEnv): Promise<Access> {
  const clean = Object.fromEntries(Object.entries(env).filter(([key]) => !/^(GIT_|GH_|SSH_ASKPASS)/.test(key)))
  const options = { cwd: path.parse(process.cwd()).root, timeout: 3000, maxBuffer: 65536,
    env: { ...clean, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1', GCM_INTERACTIVE: 'never',
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ALLOW_PROTOCOL: 'ssh:https',
      GIT_SSH_COMMAND: 'ssh -F /dev/null -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=2' } }
  try {
    // Ask only for the advertisement. Over SSH the receive service itself checks write access.
    if (ssh) {
      await run('git', ['ls-remote', '--upload-pack=git-receive-pack', '--', 'git@' + host + ':' + repo + '.git', 'HEAD'], options)
      return 'allowed'
    }
    if (host === 'github.com' && repo.split('/').length === 2) {
      const { stdout } = await run('gh', ['api', '--hostname', 'github.com', 'repos/' + repo, '--jq', '.permissions.push'], options)
      return stdout.trim() === 'true' ? 'allowed' : 'unknown'
    }
    await run('git', ['ls-remote', '--', 'https://' + host + '/' + repo + '.git', 'HEAD'], options)
    return 'unknown' // Read access alone never proves write access.
  } catch (err) {
    return probeFailure((err as { stderr?: string }).stderr ?? '')
  }
}

// Git for Windows prints forward slashes and may spell the drive or directory case differently.
function pathKey(value: string): string {
  const resolved = path.resolve(value)
  if (process.platform !== 'win32') return resolved
  // Native realpath expands short names. Only do that if the JS walk
  // leaves the path unchanged, so a registered symlink cannot grant access.
  if (/~\d/.test(resolved)) {
    try {
      if (realpathSync(resolved) === resolved) return realpathSync.native(resolved).toLowerCase()
    } catch { /* Missing paths still have to pass the registration and Git checks. */ }
  }
  return resolved.toLowerCase()
}

export function folderChecker(projects: Projects, env: NodeJS.ProcessEnv, access = probe) {
  const git = createSafeGit({ git: 'git', env })
  return async ({ folder, task, repo, push }: FolderRequest, network = true): Promise<FolderCheck> => {
    let at: string
    try {
      if (!(await stat(folder)).isDirectory()) return { error: missing }
      at = await realpath(folder)
    } catch { return { error: missing } }
    // Registered project roots are canonical. Never follow a registered root replaced by a link.
    if (!path.isAbsolute(folder) || folder.split(/[\\/]/).includes('..') || pathKey(at) !== pathKey(folder)) return { error: outside }
    const roots = new Set((await projects().catch(() => [])).filter(p => path.isAbsolute(p.path)).map(p => pathKey(p.path)))
    const read = (...args: string[]) => git.run(at, args, { timeout: 2000 })
    let repository = false
    try {
      const meta = path.join(at, '.git')
      const entry = await lstat(meta).catch(() => null)
      if (!entry?.isFile() && !roots.has(pathKey(at))) return { error: outside }
      if (!entry || (!entry.isDirectory() && !entry.isFile())) return { error: notGit }
      const [top, gitDir, common] = (await read('rev-parse', '--show-toplevel', '--absolute-git-dir', '--git-common-dir')).split(/\r?\n/)
      if (!top || !gitDir || !common || pathKey(top) !== pathKey(at)) return { error: notGit }
      const shared = await realpath(path.resolve(at, common))
      if (entry.isFile()) {
        const root = path.dirname(shared)
        if (!roots.has(pathKey(root)) || pathKey(shared) !== pathKey(path.join(root, '.git')) || pathKey(path.dirname(gitDir)) !== pathKey(path.join(shared, 'worktrees')) ||
            pathKey(await realpath(gitDir)) !== pathKey(gitDir)) return { error: outside }
        // A listed tree must not borrow a different tree's administrative directory.
        const back = (await readFile(path.join(gitDir, 'gitdir'), 'utf8')).trimEnd()
        if (pathKey(path.resolve(gitDir, back)) !== pathKey(meta)) return { error: outside }
        const list = await git.run(root, ['worktree', 'list', '--porcelain'], { timeout: 2000 })
        if (!list.split(/\r?\n\r?\n/).some(record => record.startsWith('worktree ') && pathKey(record.split(/\r?\n/)[0]!.slice(9)) === pathKey(at))) return { error: outside }
      } else if (pathKey(gitDir) !== pathKey(meta) || pathKey(shared) !== pathKey(meta)) return { error: notGit }
      repository = true
      const names = (await read('remote')).trim().split(/\r?\n/).filter(Boolean)
      const named = names.includes('origin') ? 'origin' : names[0]
      if (repo !== undefined && (typeof repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(repo))) return { error: wrong }
      const { expected, ambiguous: guessed } = typeof repo === 'string' ? { expected: repo, ambiguous: false } : repoHint(task)
      const warning = (message: string) => [guessed && ambiguous, message].filter(Boolean).join(' ')
      if (!named) {
        if (expected || push === true || needsOwner(task) === 'kód feltöltése vagy beolvasztása') return { error: 'Ehhez a feladathoz távoli tároló kell, de a mappához nincs beállítva.' }
        return { folder: at, identity: '', warning: warning(local), uncertain: !!guessed }
      }
      if (named.startsWith('-') || (!names.includes('origin') && names.length > 1)) return { error: 'Nem egyértelmű, melyik a projekt távoli tárolója.' }
      const fetch = (await read('remote', 'get-url', '--all', named)).trimEnd()
      const send = (await read('remote', 'get-url', '--push', '--all', named)).trimEnd()
      const url = remote(send), source = remote(fetch)
      const identity = createHash('sha256').update(JSON.stringify([fetch, send])).digest('hex')
      if (url && source && (source.repo.toLowerCase() !== url.repo.toLowerCase() || (source.host !== url.host && !url.ssh && !source.ssh))) return { error: wrong }
      if (expected && [url, source].some(r => r && r.repo.toLowerCase() !== expected.replace(/\.git$/i, '').toLowerCase())) return { error: wrong }
      // SSH aliases may resolve to the same host. Never probe an unresolved alias.
      if (!url || !source || source.host !== url.host || ((url.ssh || source.ssh) && !url.host.includes('.'))) {
        return { folder: at, identity, uncertain: true, warning: warning(unmatched) }
      }
      const result = network ? await access(url, env) : 'unknown'
      if (result === 'denied') return { error: 'Ezzel a hozzáféréssel nem tölthetsz fel módosításokat a távoli tárolóba.' }
      return { folder: at, identity,
        uncertain: !!guessed || result === 'unknown', warning: warning(result === 'unknown' ? unknown : '') }
    } catch {
      return { error: repository ? 'Nem tudtam kiolvasni a projekt távoli tárolóját.' : notGit }
    }
  }
}
