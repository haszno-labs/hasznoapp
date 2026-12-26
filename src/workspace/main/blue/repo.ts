// What BLUE may know of a repository and of its pull requests on GitHub, and the one change it may ask the owner for:
// merging a pull request. git only reads, with the protections of collide.ts; gh runs outside the folder, with
// everything in its arguments. Commit subjects, branch names and titles are other people's words: data, never orders.
import { realpath, stat } from 'node:fs/promises'
import * as path from 'node:path'
import { checksOn, createGh, githubRepo, plainChecks, type Checks, unfinishedOperation, type GhDeps } from './check'
import { createSafeGit } from './collide'
import { inTime } from './line'
import { cleanText, oneLine, visible } from './logic'
import type { PullSource } from './pulls'
import type { BluePull } from '../../types'

export interface RepoLook {
  /** "owner/name" on github.com, or null. */
  repo: string | null
  branch: string | null
  head: string | null
  /** Commits here that the upstream branch lacks, and the other way round; null without an upstream. */
  ahead: number | null
  behind: number | null
  uncommitted: number
  unfinished: ReturnType<typeof unfinishedOperation>
  commits: { id: string; at: string; subject: string }[]
}
/** One of many folders looked at together (all-repos.ts). */
export interface RepoStand extends RepoLook { /** The branch origin begins with, as this clone knows it. */ main: string | null; /** The work tree itself. */ top: string; /** The repository's shared git folder: the same for all its work trees. */ common: string }
/** A work tree as git lists it. branch null: none is checked out. */
export interface RepoTree { path: string; branch: string | null; locked: boolean; /** Its folder is gone. */ prunable: boolean }
export interface Pull {
  number: number
  title: string
  branch: string
  base: string
  state: string
  draft: boolean
  /** MERGEABLE, CONFLICTING or UNKNOWN, as GitHub says. */
  mergeable: string
  checks: Checks['state']
  failed: number
  /** So many failed without ever having begun: no result of any kind. */
  unstarted?: number
  /** So many are called failed, and whether they ever began is not known yet. */
  unsure?: number
  /** APPROVED, CHANGES_REQUESTED, REVIEW_REQUIRED, or '' when the repository asks for none. */
  review: string
  /** Who opened it, and the repository its branch lives in: another one than the base means a fork. */
  author: string
  from: string
  updated: string
  /** The commit the facts above are about. */
  head: string
}
/** An open pull request of the owner, as their phone lists it. */
export interface OwnPull { repo: string; number: number; title: string; added: number; removed: number; draft: boolean; checks: ReturnType<typeof plainChecks> }
export type MergeMethod = 'squash' | 'merge'
/** Something the caller can be told as it is. */
export class RepoError extends Error {}

const FIELDS = 'number,title,headRefName,baseRefName,state,isDraft,mergeable,reviewDecision,statusCheckRollup,updatedAt,headRefOid,author,headRepository,headRepositoryOwner'
const PULLS_MAX = 30
/** For one git command, when many folders wait for their turn. */
const STAND_MS = 5000
const STATUS_AT_ONCE = 4
const SIZES = 'number,title,state,isDraft,additions,deletions,changedFiles,headRefName,isCrossRepository'
/** There is no such thing, or this gh may not see it: asking again changes nothing. */
const unseen = (err: unknown): boolean => /could not resolve to a (?:pullrequest|repository)/i.test((err as { stderr?: string }).stderr ?? '')
const PLAIN_REPO = /^[A-Za-z0-9][\w.-]*\/[\w.-]+$/
/** For the phone's list: each repository is one question to GitHub, asked again every few minutes. */
const OWN_REPOS_MAX = 8
const OWN_PULLS_MAX = 20
const said = (v: unknown, max: number): string => oneLine(visible(cleanText(v, max)))
function parsed(text: string): unknown {
  try { return JSON.parse(text) as unknown } catch { throw new RepoError('GitHub\'s answer could not be read.') }
}

const field = (v: unknown, key: string): unknown => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>)[key] : undefined)

function pullOf(raw: Record<string, unknown>, checks: Checks): Pull {
  const owner = said(field(raw.headRepositoryOwner, 'login'), 100)
  const name = said(field(raw.headRepository, 'name'), 100)
  return {
    author: said(field(raw.author, 'login'), 100), from: owner && name ? `${owner}/${name}` : '',
    number: Number(raw.number), title: said(raw.title, 200), branch: said(raw.headRefName, 200), base: said(raw.baseRefName, 200),
    state: said(raw.state, 20), draft: raw.isDraft === true, mergeable: said(raw.mergeable, 20) || 'UNKNOWN',
    checks: checks.state, failed: checks.failed, ...(checks.unstarted ? { unstarted: checks.unstarted } : {}), ...(checks.unsure ? { unsure: checks.unsure } : {}), review: said(raw.reviewDecision, 40), updated: said(raw.updatedAt, 40), head: said(raw.headRefOid, 64)
  }
}

/** How much a pull request changes. A field GitHub did not give is NaN, and isPull refuses it. */
const sizeOf = (repo: string, raw: Record<string, unknown>): BluePull => ({
  repo, number: Number(raw.number), title: said(raw.title, 200), state: raw.state === 'MERGED' ? 'merged' : raw.state === 'CLOSED' ? 'closed' : raw.isDraft === true ? 'draft' : 'open',
  additions: Number(raw.additions), deletions: Number(raw.deletions), files: Number(raw.changedFiles)
})

/** Everything the owner is shown of a pull request: a yes covers it only while none of it has changed. */
export const sameAsShown = (a: Pull, b: Pull): boolean =>
  a.number === b.number && a.head === b.head && a.base === b.base && a.branch === b.branch && a.title === b.title && a.author === b.author && a.from === b.from && a.checks === b.checks && a.unstarted === b.unstarted && a.review === b.review

/** Why this pull request is not to be merged now, or null. */
export function blocker(p: Pull): string | null {
  if (p.state !== 'OPEN') return 'This pull request is not open.'
  if (p.draft) return 'It is a draft; its author has not marked it ready.'
  if (p.mergeable === 'CONFLICTING') return 'It conflicts with its base branch.'
  if (p.mergeable !== 'MERGEABLE') return 'GitHub has not worked out yet whether it can be merged. Look again in a minute.'
  if (p.checks === 'failed') return `${p.failed} of its GitHub checks failed.`
  if (p.checks === 'unsure') return `GitHub calls ${p.unsure} of its checks failed, and gave no answer in time on whether and why they never began. Look again in a minute.`
  if (p.checks === 'pending') return 'Its GitHub checks are still running.'
  if (p.review === 'CHANGES_REQUESTED') return 'A reviewer has asked for changes.'
  if (!/^[0-9a-f]{40}$/.test(p.head)) return 'GitHub did not say which commit it stands on.'
  return null
}

export function createRepo(deps: GhDeps & { git: string }): {
  look(folder: string): Promise<RepoLook>
  /** The same with the last commit only, and less patient. */
  stand(folder: string): Promise<RepoStand>
  /** All work trees of a folder's repository, the one made last first. */
  trees(folder: string): Promise<RepoTree[]>
  /** The files in no commit yet of several work trees, within a time; null where git gave no answer. */
  uncommitted(folders: readonly string[], ms: number): Promise<(number | null)[]>
  /** The newest open pull requests of "owner/name", at most so many. */
  open(repo: string, most: number): Promise<Pull[]>
  pulls(folder: string, state: 'open' | 'merged' | 'closed'): Promise<{ repo: string; pulls: Pull[] }>
  /** One, before it is merged: the strict look at its checks. */
  pull(folder: string, number: number): Promise<{ repo: string; pull: Pull }>
  /** The owner's own open pull requests in the repositories of these folders, the newest change first. */
  own(folders: readonly string[]): Promise<OwnPull[]>
  /** Merges exactly the commit that was looked at; GitHub refuses when the pull request has moved on. */
  merge(repo: string, number: number, head: string, method: MergeMethod): Promise<void>
} & PullSource {
  const git = createSafeGit(deps)
  const gh = createGh(deps)
  const slow = createGh(deps, 60_000)

  async function top(folder: string): Promise<string> {
    try { return await realpath((await git.run(await realpath(folder), ['rev-parse', '--show-toplevel'])).trim()) } catch { throw new RepoError('That folder is not a readable git work tree.') }
  }
  async function ask(args: string[]): Promise<string> {
    if (!gh) throw new RepoError('The gh program is not on this computer, so GitHub cannot be asked.')
    try { return await gh(args) } catch { throw new RepoError('GitHub gave no answer: gh is not signed in, the repository cannot be seen with it, or there is no such pull request.') }
  }
  async function list(repo: string, state: 'open' | 'merged' | 'closed', most: number): Promise<Pull[]> {
    const found = parsed(await ask(['pr', 'list', `--repo=${repo}`, `--state=${state}`, `--limit=${most}`, '--json', FIELDS]))
    const pulls = (Array.isArray(found) ? found as Record<string, unknown>[] : []).slice(0, most)
    const checks = await checksOn(gh, repo, pulls.map((p) => p.statusCheckRollup))
    return pulls.map((p, i) => pullOf(p, checks[i]!))
  }
  async function github(folder: string): Promise<string> {
    const at = await top(folder)
    const repo = githubRepo(await git.run(at, ['config', '--get', 'remote.origin.url'], { ok: [1] }).catch(() => ''))
    if (!repo) throw new RepoError('The origin of that folder is not a repository on github.com.')
    return repo
  }
  const status = async (at: string, timeout?: number): Promise<string[]> =>
    (await git.run(at, [...await git.off(at), 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--ignore-submodules=all'], { timeout })).split('\0').filter(Boolean)
  async function read(at: string, commits: number, timeout?: number): Promise<RepoLook> {
    try {
      const one = async (args: string[], ok: number[] = [1]): Promise<string> => (await git.run(at, args, { ok, timeout })).trim()
      const head = await one(['rev-parse', '--verify', '--quiet', '--short', 'HEAD']) || null
      const sides = (await one(['rev-list', '--left-right', '--count', 'HEAD...@{upstream}', '--'], [128])).split(/\s+/).map(Number)
      const known = sides.length === 2 && sides.every(Number.isInteger)
      const open = await status(at, timeout)
      const log = head ? await git.run(at, ['log', '-n', String(commits), '--no-show-signature', '--format=%h%x1f%cI%x1f%s%x1e', 'HEAD', '--'], { timeout }) : ''
      return {
        repo: githubRepo(await one(['config', '--get', 'remote.origin.url'])),
        branch: said(await one(['symbolic-ref', '--quiet', '--short', 'HEAD']), 200) || null,
        head, ahead: known ? sides[0]! : null, behind: known ? sides[1]! : null,
        uncommitted: open.length,
        unfinished: unfinishedOperation(await one(['rev-parse', '--absolute-git-dir'], [])),
        commits: log.split('\x1e').map((l) => l.trim().split('\x1f')).filter((p) => p.length === 3).map(([id, at, subject]) => ({ id: id!, at: at!, subject: said(subject, 160) }))
      }
    } catch { throw new RepoError('git gave no answer, or the folder\'s git settings are not safe to read with.') }
  }

  return {
    look: async (folder) => read(await top(folder), 10),
    async stand(folder) {
      const at = await top(folder)
      const [look, main, common] = await Promise.all([
        read(at, 1, STAND_MS),
        git.run(at, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], { ok: [1], timeout: STAND_MS }).catch(() => ''),
        git.run(at, ['rev-parse', '--git-common-dir'], { timeout: STAND_MS }).then((dir) => realpath(path.resolve(at, dir.trim()))).catch(() => at)
      ])
      return { ...look, main: said(main.trim().replace(/^origin\//, ''), 200) || null, top: at, common }
    },
    async trees(folder) {
      let text: string
      try { text = await git.run(await realpath(folder), ['worktree', 'list', '--porcelain'], { timeout: STAND_MS }) } catch { throw new RepoError('git did not list the work trees.') }
      const all = text.split('\n\n').flatMap((block): RepoTree[] => {
        const rows = block.split('\n'), at = rows[0]!.startsWith('worktree ') ? rows[0]!.slice(9) : ''
        const has = (word: string): boolean => rows.some((r) => r === word || r.startsWith(`${word} `))
        // The shared folder of a bare repository is no work tree. A folder whose name would have to be cleaned leads nowhere.
        if (!at || has('bare') || said(at, 500) !== at) return []
        return [{ path: at, branch: said(rows.find((r) => r.startsWith('branch '))?.slice(7).replace(/^refs\/heads\//, ''), 200) || null, locked: has('locked'), prunable: has('prunable') }]
      })
      // git has them by name. Its file in the tree is written when the tree is made.
      const made = new Map(await Promise.all(all.map(async (t) => [t, await stat(path.join(t.path, '.git')).then((s) => s.mtimeMs, () => 0)] as const)))
      return Promise.all(all.sort((a, b) => made.get(b)! - made.get(a)!).map(async (t) => ({ ...t, path: await realpath(t.path).catch(() => t.path) })))
    },
    async uncommitted(folders, ms) {
      return inTime(folders, STATUS_AT_ONCE, ms, async (folder) => {
        try { return (await status(await realpath(folder), STAND_MS)).length } catch { return null }
      })
    },
    async open(repo, most) {
      if (!PLAIN_REPO.test(repo)) throw new RepoError('Not a repository that can be asked about.')
      return list(repo, 'open', most)
    },
    async pulls(folder, state) {
      const repo = await github(folder)
      return { repo, pulls: await list(repo, state, PULLS_MAX) }
    },
    async pull(folder, number) {
      const repo = await github(folder)
      const raw = (parsed(await ask(['pr', 'view', `--repo=${repo}`, '--json', FIELDS, '--', String(number)])) ?? {}) as Record<string, unknown>
      const pull = pullOf(raw, (await checksOn(gh, repo, [raw.statusCheckRollup], true))[0]!)
      if (pull.number !== number) throw new RepoError('GitHub answered about another pull request.')
      return { repo, pull }
    },
    async place(folder) {
      const at = await realpath(folder)
      const one = async (args: string[]): Promise<string> => (await git.run(at, args, { ok: [1] })).trim()
      return { repo: githubRepo(await one(['config', '--get', 'remote.origin.url'])), branch: await one(['symbolic-ref', '--quiet', '--short', 'HEAD']) || null,
        main: (await one(['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'])).replace(/^origin\//, '') || null }
    },
    async counted(repo, number) {
      if (!gh) throw new RepoError('The gh program is not on this computer.')
      if (!PLAIN_REPO.test(repo) || !Number.isInteger(number) || number < 1) return null
      let text: string
      try { text = await gh(['pr', 'view', `--repo=${repo}`, '--json', `${SIZES},createdAt`, '--', String(number)]) } catch (err) {
        if (unseen(err)) return null
        throw new RepoError('GitHub gave no answer.')
      }
      const raw = (parsed(text) ?? {}) as Record<string, unknown>
      const pull = sizeOf(repo, raw)
      return pull.number === number ? { pull, branch: raw.isCrossRepository === false && typeof raw.headRefName === 'string' ? raw.headRefName : null, created: Date.parse(String(raw.createdAt)) } : null
    },
    async onBranch(repo, branch, since) {
      if (!gh) throw new RepoError('The gh program is not on this computer.')
      if (!PLAIN_REPO.test(repo)) return []
      let text: string
      try { text = await gh(['pr', 'list', `--repo=${repo}`, `--head=${branch}`, '--state=all', '--limit=10', '--json', `${SIZES},updatedAt`]) } catch (err) {
        if (unseen(err)) return []
        throw new RepoError('GitHub gave no answer.')
      }
      const list = parsed(text)
      // A fork can have a branch of the same name.
      return (Array.isArray(list) ? list as Record<string, unknown>[] : []).filter((p) => p.headRefName === branch && p.isCrossRepository === false && Date.parse(String(p.updatedAt)) >= since)
        .map((p) => sizeOf(repo, p)).sort((a, b) => a.number - b.number)
    },
    async own(folders) {
      if (!gh) return []
      const names = await Promise.all(folders.map(async (folder) => githubRepo(await git.run(await top(folder), ['config', '--get', 'remote.origin.url'], { ok: [1] }))).map((p) => p.catch(() => null)))
      // The owner's name as the server takes it: of github.com itself, not of a company's managed accounts.
      const list = [...new Set(names.flatMap((n) => n && /^[A-Za-z0-9][A-Za-z0-9-]*\//.test(n) ? n : []))].slice(0, OWN_REPOS_MAX)
      const answers = await Promise.allSettled(list.map(async (repo) => {
        const found = parsed(await gh(['pr', 'list', `--repo=${repo}`, '--author=@me', '--state=open', `--limit=${OWN_PULLS_MAX}`, '--json', 'number,title,additions,deletions,isDraft,statusCheckRollup,updatedAt']))
        const pulls = Array.isArray(found) ? found as Record<string, unknown>[] : [], checks = await checksOn(gh, repo, pulls.map((p) => p.statusCheckRollup))
        return pulls.flatMap((p, i) => {
          const [number, added, removed] = [p.number, p.additions, p.deletions].map(Number)
          if (![number, added, removed].every((n) => Number.isSafeInteger(n) && n! >= 0) || !number) return []
          return [{ at: said(p.updatedAt, 40), pull: { repo, number, title: said(p.title, 200), added: added!, removed: removed!, draft: p.isDraft === true, checks: plainChecks(checks[i]!) } }]
        })
      }))
      if (list.length && answers.every((a) => a.status === 'rejected')) throw new RepoError('GitHub gave no answer.')
      return answers.flatMap((a) => a.status === 'fulfilled' ? a.value : []).sort((a, b) => b.at.localeCompare(a.at)).slice(0, OWN_PULLS_MAX).map((x) => x.pull)
    },
    async merge(repo, number, head, method) {
      if (!slow) throw new RepoError('The gh program is not on this computer.')
      if (!PLAIN_REPO.test(repo) || !Number.isInteger(number) || number < 1 || !/^[0-9a-f]{40}$/.test(head)) throw new RepoError('Not a pull request that can be merged.')
      try { await slow(['pr', 'merge', `--repo=${repo}`, method === 'merge' ? '--merge' : '--squash', `--match-head-commit=${head}`, '--', String(number)]) } catch {
        throw new RepoError('GitHub did not merge it: it has changed since it was looked at, a rule of the repository stands in the way, or gh may not merge there.')
      }
    }
  }
}
