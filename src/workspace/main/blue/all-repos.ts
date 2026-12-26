// All of the owner's projects together: how each one stands in git and on GitHub, for BLUE in one answer, and the few numbers
// of it the phone may have. Everything comes from repo.ts, so it only reads and nothing is fetched. One project that is slow
// or fails never holds up or fails the others; subjects, titles and branches are strangers' words.
import * as path from 'node:path'
import type { BlueRepo } from '../../types'
import { outwardBranch } from './far'
import { inTime, line } from './line'
import { cleanText, oneLine, visible } from './logic'
import { outwardName } from './outward'
import { RepoError, type createRepo, type Pull, type RepoStand, type RepoTree } from './repo'
import type { Work } from './work'

/** As many as list_machine names. */
const PROJECTS_MAX = 50
const GIT_AT_ONCE = 4
/** Each repository is one question to GitHub. */
const ASKED_MAX = 20
const ASKED_AT_ONCE = 10
/** For all of them together; Claude Code waits a minute for a tool. */
const GIT_MS = 15_000, GITHUB_MS = 25_000
/** Of that, for the uncommitted files in the work trees of one project. */
const TREES_MS = 10_000
/** Rows of one project, among all of them and when only that one is asked for. */
const ROWS = 8, ROWS_ALONE = 30
/** Characters of the whole answer. Too long, it gets fewer rows of each project first, then fewer projects. */
const ANSWER_MAX = 60_000

/** What the server takes (api/src/blue/state.ts in haszno). */
const PHONE_MAX = 20
const PHONE_REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/
const PHONE_COUNT = 1_000_000
const PHONE_AT_ONCE = 2
/** How often they are looked at while the owner has the phone page open, and else; and how old the last look may be when it is opened. */
const WATCHED_MS = 4 * 60_000, OPENED_MS = 60_000, REST_MS = 15 * 60_000
/** So long the last look counts for a project whose git gives no answer. */
const GOOD_MS = 30 * 60_000

interface Project { name: string; path: string }
export interface AllReposDeps {
  repo(): Promise<Pick<ReturnType<typeof createRepo>, 'stand' | 'open' | 'trees' | 'uncommitted'>>
  /** The owner's projects in the app. */
  projects(): Promise<Project[]>
  /** The pieces of work in work trees of their own (work.ts). */
  works(): Promise<Work[]>
  /** The phone page is open. */
  watched(): boolean
  /** The phone's list says something else now. */
  changed(): void
  now(): number
  log(message: string, err?: unknown): void
}

const short = (v: unknown, max: number): string => oneLine(visible(cleanText(v, max)))
/** A folder whose name would have to be cleaned is left out: a changed path leads nowhere. */
const usable = (all: readonly Project[]): Project[] => all.filter((p) => short(p.path, 500) === p.path).slice(0, PROJECTS_MAX)

const pullRow = (p: Pull, repo: string): Record<string, unknown> => ({
  number: p.number, title: p.title, branch: p.branch, base: p.base, author: p.author, updated: p.updated,
  ...(p.draft ? { draft: true } : {}), checks: p.checks, ...(p.failed ? { failed: p.failed } : {}), ...(p.unstarted ? { unstarted: p.unstarted } : {}), ...(p.unsure ? { unsure: p.unsure } : {}),
  /** null: GitHub has not worked it out yet. */
  conflict: p.mergeable === 'CONFLICTING' ? true : p.mergeable === 'MERGEABLE' ? false : null, ...(p.review ? { review: p.review } : {}),
  ...(p.from.toLowerCase() === repo.toLowerCase() ? {} : { fork: p.from || 'unknown' })
})
const workRow = ({ work: w }: Work): Record<string, unknown> => ({ id: w.id, branch: w.branch, state: w.state, uncommitted: w.looked ? w.uncommitted : null, ...(w.pull ? { pull: `#${w.pull.number} ${w.pull.state}` } : {}) })

export function createAllRepos(deps: AllReposDeps): {
  /** For BLUE. wanted: only the projects of this name. Throws a RepoError when there are none. */
  list(wanted?: string): Promise<Record<string, unknown>>
  /** For the phone: what is known now. Looking goes on beside it, and nobody waits for it. */
  forPhone(): BlueRepo[]
} {
  function named(all: Project[], wanted: string): Project[] {
    // A folder or "owner/name" goes too: its last part counts.
    const plain = (t: string): string => t.toLocaleLowerCase('hu'), key = plain(wanted.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1)!)
    const names = (p: Project): string[] => [plain(short(p.name, 100)), plain(path.basename(p.path))]
    const exact = all.filter((p) => names(p).includes(key))
    const found = !key ? [] : exact.length ? exact : all.filter((p) => names(p).some((n) => n.includes(key)))
    if (!found.length) throw new RepoError(`There is no such project in the app. The projects: ${all.map((p) => short(p.name, 100)).join(', ')}.`)
    return found
  }

  async function list(wanted?: string): Promise<Record<string, unknown>> {
    const known = usable(await deps.projects())
    if (!known.length) throw new RepoError('The owner has no project in the app. git_folder looks at one folder.')
    const all = wanted === undefined ? known : named(known, wanted), rows = all.length === 1 ? ROWS_ALONE : ROWS
    const repo = await deps.repo()
    const why = (err: unknown): string => err instanceof RepoError ? err.message : 'It could not be read.'
    const [stands, works] = await Promise.all([
      inTime(all, GIT_AT_ONCE, GIT_MS, (p) => repo.stand(p.path).catch(why)),
      deps.works().catch((err: unknown) => { deps.log('blue: work trees of the repositories', err); return null })
    ])
    // Two projects can be folders of one repository: GitHub is asked once.
    const names = [...new Map(stands.flatMap((s) => s && typeof s === 'object' && s.repo ? [[s.repo.toLowerCase(), s.repo] as const] : []))]
    // One more than is shown tells that there are more.
    // The owner's agents work in trees made by other tools too. The projects' own folders and the app's trees are told of already.
    const shared = [...new Map(stands.flatMap((s) => s && typeof s === 'object' ? [[s.common, s.top] as const] : []))]
    const told = new Set([...stands.flatMap((s) => s && typeof s === 'object' ? s.top : []), ...(works ?? []).map((w) => w.tree.path)])
    const [answers, others] = await Promise.all([
      inTime(names.slice(0, ASKED_MAX), ASKED_AT_ONCE, GITHUB_MS, ([, name]) => repo.open(name, rows + 1).catch(why)),
      inTime(shared, GIT_AT_ONCE, GIT_MS, async ([, top]) => {
        const trees = await repo.trees(top).then((all) => all.filter((t) => !told.has(t.path)), () => null)
        // Counting is one git status in each: only for a project asked for alone.
        const look = all.length === 1 ? trees?.slice(0, rows).filter((t) => !t.prunable) ?? [] : []
        const counts = look.length ? await repo.uncommitted(look.map((t) => t.path), TREES_MS) : []
        return trees && { trees, counts: new Map(look.map((t, i) => [t, counts[i] ?? null])) }
      })
    ])
    const otherTrees = new Map(shared.map(([common], i) => [common, others[i]]))
    const otherRow = (t: RepoTree, counts: Map<RepoTree, number | null>): Record<string, unknown> =>
      ({ folder: t.path, branch: t.branch, ...(t.branch ? {} : { detached: true }), ...(t.locked ? { locked: true } : {}), ...(t.prunable ? { prunable: true } : {}), ...(counts.has(t) ? { uncommitted: counts.get(t) } : {}) })
    const asked = new Map(names.map(([key], i) => [key, i < ASKED_MAX ? answers[i] ?? 'GitHub gave no answer in time.' : 'Not asked, there are too many repositories: name the project.']))
    const first = new Map<string, string>()
    let shown = rows
    const pullsOf = (name: string, project: string): Record<string, unknown> => {
      const key = name.toLowerCase(), found = asked.get(key)!, before = first.get(key)
      if (before !== undefined) return { pulls: `As at the project ${before}.` }
      first.set(key, project)
      return typeof found === 'string' ? { pulls: found } : { pulls: found.slice(0, shown).map((p) => pullRow(p, name)), ...(found.length > shown ? { morePulls: true } : {}) }
    }
    const treesOf = (common: string): Record<string, unknown> => {
      if (first.has(common)) return {}
      first.set(common, '')
      const own = works?.filter((w) => w.tree.common === common) ?? [], other = otherTrees.get(common)
      return {
        ...(own.length ? { workTrees: own.slice(0, shown).map(workRow), ...(own.length > shown ? { moreWorkTrees: own.length - shown } : {}) } : {}),
        ...(!other ? { otherWorkTrees: 'git did not list them.' } : other.trees.length ? { otherWorkTrees: other.trees.slice(0, shown).map((t) => otherRow(t, other.counts)), ...(other.trees.length > shown ? { moreOtherWorkTrees: other.trees.length - shown } : {}) } : {})
      }
    }
    const answer = (many: number, most: number): Record<string, unknown> => {
      first.clear()
      shown = most
      const notes = [works ? '' : 'The work trees could not be read; list_work may tell.', most < rows ? `The whole would be too long, so every list has at most ${most} rows: ask for one project by its name for more.` : ''].filter(Boolean)
      return {
        projects: all.slice(0, many).map((p, i) => {
          const s = stands[i], name = short(p.name, 100), at = { name, folder: p.path }
          if (!s || typeof s === 'string') return { ...at, unknown: s ?? 'git gave no answer in time.' }
          return { ...at, repo: s.repo, branch: s.branch, defaultBranch: s.main, onDefaultBranch: s.main && s.branch === s.main, uncommitted: s.uncommitted, ahead: s.ahead, behind: s.behind,
            ...(s.unfinished ? { unfinished: s.unfinished } : {}), lastCommit: s.commits[0] ?? null, ...treesOf(s.common), ...(s.repo ? pullsOf(s.repo, name) : {}) }
        }),
        ...(many < all.length ? { leftOut: all.slice(many).map((p) => short(p.name, 100)) } : {}), ...(notes.length ? { note: notes.join(' ') } : {})
      }
    }
    let many = all.length, most = rows, found = answer(many, most)
    while (JSON.stringify(found).length > ANSWER_MAX && (most > 1 || many > 1)) found = most > 1 ? answer(many, most = Math.ceil(most / 2)) : answer(--many, most)
    return found
  }

  const count = (n: number | null): number | null => n === null ? null : Math.min(n, PHONE_COUNT)
  const outward = (name: string, s: RepoStand): BlueRepo => ({
    name, ...(s.repo && PHONE_REPO.test(s.repo) ? { repo: s.repo } : {}), branch: s.branch === null ? null : outwardBranch(s.branch),
    uncommitted: count(s.uncommitted)!, ahead: count(s.ahead), behind: count(s.behind), ...(s.unfinished ? { unfinished: s.unfinished } : {})
  })
  /** By folder: what the last look that went well said. */
  let kept = new Map<string, { at: number; repo: BlueRepo }>()
  let lookedAt = -Infinity, looking = false, open = false
  async function look(): Promise<void> {
    const before = JSON.stringify([...kept.values()].map((k) => k.repo))
    const all = usable(await deps.projects()).flatMap((p) => { const name = outwardName(p.name, 80); return name ? [{ ...p, name }] : [] })
    const repo = await deps.repo(), next = line(PHONE_AT_ONCE)
    let found = 0
    const seen = await Promise.all(all.map((p) => next(async () => {
      if (found >= PHONE_MAX) return []
      const s = await repo.stand(p.path).catch(() => null), old = kept.get(p.path)
      const k = s ? { at: deps.now(), repo: outward(p.name, s) } : old && deps.now() - old.at < GOOD_MS ? old : null
      if (k) found++
      return k ? [[p.path, k] as const] : []
    })))
    kept = new Map(seen.flat().slice(0, PHONE_MAX))
    if (JSON.stringify([...kept.values()].map((k) => k.repo)) !== before) deps.changed()
  }
  return {
    list,
    forPhone() {
      const before = open
      open = deps.watched()
      if (!looking && deps.now() - lookedAt >= (!open ? REST_MS : before ? WATCHED_MS : OPENED_MS)) {
        looking = true
        lookedAt = deps.now()
        void look().catch((err: unknown) => deps.log('blue: repositories for the phone', err)).finally(() => { looking = false })
      }
      return [...kept.values()].map((k) => k.repo)
    }
  }
}
