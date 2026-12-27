// What has to hold before the app merges the pull request of a „Javítás BLUE-val” without a card. All of it, or the owner is asked.
// Names, titles and patches are other people's words: they can only stop a merge, never bring one about.
import type { Checks } from './check'
import type { SafeGit } from './collide'
import { newPaths, placed, unfit, type Asked, type FixFile } from './fix-files'
import { blocker, RepoError, type Pull } from './repo'

export const FILES_MAX = 40, LINES_MAX = 200, COMMITS_MAX = 30
/** One check of the pull request, by its workflow and name. ok: it ran, and passed. Skipped, neutral and cancelled are none of it. */
export interface FixCheck { name: string; ok: boolean; /** A preview the host says it has really built. */ built?: true }
export interface Facts {
  /** Where the pull request is open, where its branch lives, and that repository's default branch. */
  repo: string; from: string; main: string
  /** The commit all this is about; null when it changed while it was read. */ head: string | null
  /** GitHub's own word on whether a rule of the repository holds it back. */ held: boolean
  /** Reviewers who were asked and have not answered. */ asked: number
  added: number; removed: number; commits: string[]; files: FixFile[]
  /** Of the paths the changed lines lead to, those the repository linked before the agent. */ linked: string[]
  /** False: there is more of it than what was read. */ whole: boolean
  checks: FixCheck[]
  /** What ran on the pull requests merged last, and on the newest commits of the default branch. */ usual: string[]
}

type Gh = (args: string[]) => Promise<string>
const str = (v: unknown): string => typeof v === 'string' ? v : ''
const num = (v: unknown): number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : Infinity
const at = (v: unknown, ...keys: string[]): unknown => keys.reduce<unknown>((o, k) => typeof o === 'object' && o !== null ? (o as Record<string, unknown>)[k] : undefined, v)
const rows = (v: unknown): unknown[] | null => Array.isArray(v) ? v : null

const nameOf = (c: unknown): string => `${str(at(c, 'workflowName')) || str(at(c, 'checkSuite', 'workflowRun', 'workflow', 'name'))}/${str(at(c, 'name')) || str(at(c, 'context'))}`
/** What only goes out from the default branch is no check a pull request lacks. One that also builds or tests is. */
const GOES_OUT = (name: string): boolean => { const job = jobOf(name); return /^pages build and deployment\//i.test(name) || (/deploy|release|publish/i.test(job) && !/build|test|check|lint|type|e2e|verify|\bci\b/i.test(job)) }
const jobOf = (name: string): string => name.slice(name.indexOf('/') + 1)
/** A preview of the site: its green may only mean that there was nothing to build. */
const PREVIEW = (name: string): boolean => /vercel|netlify|cloudflare|preview/i.test(name) && !/comment/i.test(name)
/** By its name it builds or tests the work, not its label or its title. */
const PROVES = (name: string): boolean => /test|teszt|build|check|verify|e2e|\bci\b/i.test(name) && !/label|title|assign|stale|greet|welcome|size|changelog|comment|\bcla\b/i.test(jobOf(name))
/** Those that ran in at least half of these, or in the newest one. */
function mostly(lists: string[][]): string[] {
  const ran = lists.filter((l) => l.length).map((l) => [...new Set(l)]), all = [...new Set(ran.flat())]
  return all.filter((name) => ran[0]!.includes(name) || ran.filter((l) => l.includes(name)).length * 2 >= ran.length)
}
const HISTORY = `query($owner: String!, $name: String!, $ref: String!) { repository(owner: $owner, name: $name) { ref(qualifiedName: $ref) { target { ... on Commit { history(first: 5) { nodes { statusCheckRollup { contexts(first: 100) { nodes {
  ... on CheckRun { name checkSuite { workflowRun { workflow { name } } } } ... on StatusContext { context } } } } } } } } } } }`
/** The names of the checks that usually run in this repository. */
export async function usualChecks(gh: Gh, repo: string, main: string): Promise<string[]> {
  const [owner, name] = repo.split('/') as [string, string]
  const merged = JSON.parse(await gh(['pr', 'list', `--repo=${repo}`, '--state=merged', `--base=${main}`, '--limit=10', '--json', 'number,statusCheckRollup'])) as unknown
  const pulls = mostly((rows(merged) ?? []).map((p) => (rows(at(p, 'statusCheckRollup')) ?? []).map(nameOf)))
  const answer = JSON.parse(await gh(['api', 'graphql', '-f', `query=${HISTORY}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-f', `ref=refs/heads/${main}`])) as unknown
  const commits = rows(at(answer, 'data', 'repository', 'ref', 'target', 'history', 'nodes'))
  if (!commits) throw new RepoError('GitHub did not tell which checks usually run.')
  const pushed = mostly(commits.map((c) => (rows(at(c, 'statusCheckRollup', 'contexts', 'nodes')) ?? []).map(nameOf)))
  return [...new Set([...pulls, ...pushed.filter((n) => !GOES_OUT(n))])]
}

/** The modes of these files in a commit of this clone; '' where there is none. */
export async function modesIn(git: SafeGit, folder: string, commit: string, names: readonly string[]): Promise<Map<string, string>> {
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new RepoError('Not a commit.')
  const out = await git.run(folder, ['ls-tree', '-z', '--full-tree', commit, '--', ...names]), modes = new Map(names.map((n) => [n, '']))
  for (const l of out.split('\0')) { const m = /^(\d{6}) \S+ [0-9a-f]+\t([^]+)$/.exec(l); if (m) modes.set(m[2]!, m[1]!) }
  return modes
}

/** Which of these paths a link in the site's files led to in that commit: the agent has not written them. */
export async function linkedIn(git: SafeGit, folder: string, commit: string, paths: readonly string[]): Promise<string[]> {
  if (!/^[0-9a-f]{40}$/.test(commit) || !paths.every((p) => /^\/[\w./-]+$/.test(p))) throw new RepoError('Not a commit, or not a path.')
  if (!paths.length) return []
  const any = `(${paths.map((p) => p.replace(/\./g, '\\.')).join('|')})/?`
  const out = await git.run(folder, ['grep', '-h', '-I', '-o', '-E', '-e', `(href|to|link|url)["']?[[:space:]]*[=:][[:space:]]*["']${any}["'#?]`, '-e', `\\]\\(${any}[)#?[:space:]]`, commit, '--',
    ...['tsx', 'jsx', 'ts', 'js', 'vue', 'svelte', 'astro', 'html', 'htm', 'liquid', 'twig', 'njk', 'hbs', 'md', 'mdx', 'json'].map((x) => `:(top)*.${x}`)], { ok: [1] })
  const seen = new Set(out.split('\n').map((l) => /(\/[\w./-]*?)\/?["'#?)\s]?$/.exec(l)?.[1]))
  return paths.filter((p) => seen.has(p))
}

/** Reads only. base: the commit the agent's work tree began at. modes: of the files in a commit, from git's own tree. */
export async function readFacts(gh: Gh | null, repo: string, number: number, base: string, modes: (commit: string, names: string[]) => Promise<Map<string, string>>, linked: (commit: string, paths: string[]) => Promise<string[]>): Promise<Facts> {
  if (!gh) throw new RepoError('The gh program is not on this computer.')
  if (!/^[A-Za-z0-9][\w.-]*\/[\w.-]+$/.test(repo) || !Number.isInteger(number) || number < 1) throw new RepoError('Not a pull request that can be looked at.')
  const get = async (what = ''): Promise<unknown> => JSON.parse(await gh(['api', `repos/${repo}/pulls/${number}${what}`])) as unknown
  const pr = await get()
  const files = num(at(pr, 'changed_files')), added = num(at(pr, 'additions')), removed = num(at(pr, 'deletions')), commits = num(at(pr, 'commits'))
  const facts: Facts = {
    repo: str(at(pr, 'base', 'repo', 'full_name')), from: str(at(pr, 'head', 'repo', 'full_name')), main: str(at(pr, 'base', 'repo', 'default_branch')),
    head: str(at(pr, 'head', 'sha')) || null, held: at(pr, 'mergeable_state') === 'blocked',
    asked: (rows(at(pr, 'requested_reviewers'))?.length ?? 1) + (rows(at(pr, 'requested_teams'))?.length ?? 1),
    added, removed, commits: [], files: [], linked: [], whole: false, checks: [], usual: []
  }
  const checks = JSON.parse(await gh(['pr', 'view', `--repo=${repo}`, '--json', 'headRefOid,statusCheckRollup', '--', String(number)])) as unknown
  facts.checks = (rows(at(checks, 'statusCheckRollup')) ?? []).map((c) => ({ name: nameOf(c), ok: (str(at(c, 'conclusion')) || str(at(c, 'state'))) === 'SUCCESS' }))
  // A big one is the owner's in any case, and its files are not fetched.
  if (files > FILES_MAX || added + removed > LINES_MAX || commits > COMMITS_MAX) return facts
  facts.files = (rows(await get('/files?per_page=100')) ?? []).map((f) => ({ name: str(at(f, 'filename')), was: str(at(f, 'previous_filename')), status: str(at(f, 'status')), added: num(at(f, 'additions')), removed: num(at(f, 'deletions')), patch: typeof at(f, 'patch') === 'string' ? str(at(f, 'patch')) : null, mode: null }))
  facts.commits = (rows(await get('/commits?per_page=100')) ?? []).map((c) => str(at(c, 'sha')))
  facts.whole = facts.files.length === files && facts.commits.length === commits && facts.files.every((f) => f.name !== '')
  if (facts.commits.at(-1) !== facts.head || at(checks, 'headRefOid') !== facts.head) facts.head = null
  // Only of files that may go at all: the names are plain then. What cannot be read stays null.
  if (facts.head && facts.whole && facts.files.every((f) => !placed(f))) {
    const head = facts.head
    const read = await Promise.all([modes(base, facts.files.map((f) => f.was || f.name)), modes(head, facts.files.map((f) => f.name))]).catch(() => null)
    if (read) facts.files = facts.files.map((f) => ({ ...f, mode: [read[0].get(f.was || f.name) ?? '', read[1].get(f.name) ?? ''] }))
    facts.linked = await linked(base, newPaths(facts.files)).catch(() => [])
    if (facts.main) facts.usual = await usualChecks(gh, repo, facts.main)
    if (facts.checks.some((c) => PREVIEW(c.name))) {
      const own = rows(at(JSON.parse(await gh(['api', `repos/${repo}/commits/${head}/status?per_page=100`])) as unknown, 'statuses')) ?? []
      const built = new Set(own.filter((x) => at(x, 'state') === 'success' && /complete|ready|success|built/i.test(str(at(x, 'description'))) && !/ignor|cancel|skip/i.test(str(at(x, 'description')))).map((x) => str(at(x, 'context'))))
      facts.checks = facts.checks.map((c) => c.ok && PREVIEW(c.name) && built.has(jobOf(c.name)) ? { ...c, built: true as const } : c)
    }
  }
  return facts
}

// ── The verdict ─────────────────────────────────────────────────────────────

/** So long after a new commit a check may still be on its way: the earliest merge… */
export const AGE_MS = 10 * 60_000
/** …and so long one that usually runs is waited for. */
export const MISSING_MS = 60 * 60_000
/** merge: everything holds. wait: not known yet; with why it is a card once the commit has been there for ms. red: checks failed. ask: the usual card, with why. tell: nobody can merge it now. */
export type Verdict = { is: 'merge' | 'red' } | { is: 'wait'; why?: string; ms?: number } | { is: 'ask' | 'tell'; why: string }
export interface Bound { asked: Asked; repo: string; branch: string; base: string; number: number }
const SETTLES: ReadonlySet<Checks['state']> = new Set(['pending', 'unsure'])
const same = (a: string, b: string): boolean => a !== '' && a.toLowerCase() === b.toLowerCase()

/** The commit with its checks: two looks count as the same only with the same ones. */
export const stand = (facts: Facts): string => JSON.stringify([facts.head, ...facts.checks.map((c) => `${c.ok} ${c.name}`).sort()])

export function judge(of: Bound, { repo, pull }: { repo: string; pull: Pull }, facts: Facts): Verdict {
  const ask = (why: string): Verdict => ({ is: 'ask', why }), tell = (why: string): Verdict => ({ is: 'tell', why })
  if (pull.state === 'MERGED') return tell('Ezt a pull requestet közben már beolvasztották.')
  if (pull.state !== 'OPEN') return tell('Ezt a pull requestet lezárták, ezért nincs mit beolvasztani.')
  if (pull.draft) return tell('A pull request vázlat (draft) maradt, ezért nem olvasztom be.')
  if (pull.mergeable === 'CONFLICTING') return tell('A pull request ütközik az alapértelmezett ággal, ezért nem olvasztható be.')
  if (pull.review === 'CHANGES_REQUESTED') return tell('Az átnéző változtatást kért, ezért nem olvasztom be.')
  // Whose it is comes before what its checks say: a stranger's is nothing to repair either.
  const theirs = pull.number !== of.number || !same(repo, of.repo) || !same(facts.repo, of.repo) ? 'másik tároló vagy másik pull request áll a helyén.'
    : !same(pull.from, of.repo) || !same(facts.from, of.repo) ? 'másik tárolóból (forkból) jön.'
      : pull.branch !== of.branch ? 'nem azon az ágon áll, amelyet az ügynök kapott.' : null
  if (pull.checks === 'failed') return theirs ? tell(`Nem olvasztom be: ${theirs}`) : { is: 'red' }
  if (SETTLES.has(pull.checks) || blocker(pull)) return { is: 'wait' }
  if (theirs) return ask(theirs)
  if (!facts.main || pull.base !== facts.main) return ask('nem az alapértelmezett ágra készült.')
  // The facts and the checks have to be about one commit; the merge names it to GitHub too.
  if (!facts.head || facts.head !== pull.head) return { is: 'wait' }
  if (pull.unstarted || pull.unsure) return ask('nem futott le rajta minden ellenőrzés.')
  if (pull.checks !== 'passed' || !facts.checks.length) return { is: 'wait', why: 'egyetlen ellenőrzés sem futott le rajta.', ms: AGE_MS }
  if (facts.checks.some((c) => !c.ok)) return ask('kihagyott vagy megszakított ellenőrzés is van rajta.')
  if ((pull.review !== '' && pull.review !== 'APPROVED') || facts.asked > 0) return ask('átnézést kértek hozzá, és az még hiányzik.')
  if (facts.held) return ask('a tároló egyik szabálya még visszatartja.')
  if (facts.files.length > FILES_MAX || facts.added + facts.removed > LINES_MAX || facts.commits.length > COMMITS_MAX || !facts.whole || !facts.files.length) return ask('túl nagy, vagy nem látom az egészet.')
  if (!of.base || facts.commits.includes(of.base)) return ask('olyan commit is van benne, amely már az ügynök előtt megvolt.')
  const files = unfit(facts.files, of.asked, new Set(facts.linked))
  if (files) return ask(files)
  if (!facts.usual.length) return ask('nem tudom, milyen ellenőrzések szoktak lefutni ebben a tárolóban.')
  if (!facts.usual.every((n) => facts.checks.some((c) => c.name === n))) return { is: 'wait', why: 'hiányzik róla olyan ellenőrzés, amely máskor le szokott futni.', ms: MISSING_MS }
  return facts.checks.some((c) => facts.usual.includes(c.name) && (PREVIEW(c.name) ? c.built : PROVES(c.name))) ? { is: 'merge' } : ask('a szokásos ellenőrzések közül egyik sem látszik tesztnek vagy buildnek.')
}
