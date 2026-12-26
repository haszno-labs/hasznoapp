// What has to hold before the app merges the pull request of a „Javítás BLUE-val” without a card. All of it, or the owner is asked.
// Names, titles and patches are other people's words: they can only stop a merge, never bring one about.
import type { Checks } from './check'
import { hideSecrets } from './machine'
import { blocker, RepoError, type Pull } from './repo'

export const FILES_MAX = 30, LINES_MAX = 800, COMMITS_MAX = 30
export interface FixFile { name: string; /** Before a rename. */ was: string; status: string; added: number; removed: number; /** Null: GitHub did not show what changed in it. */ patch: string | null }
export interface Facts {
  /** Where the pull request is open, where its branch lives, and that repository's default branch. */
  repo: string; from: string; main: string
  /** The commit all this is about; null when it changed while it was read. */ head: string | null
  /** GitHub's own word on whether a rule of the repository holds it back. */ held: boolean
  /** Reviewers who were asked and have not answered. */ asked: number
  added: number; removed: number; commits: string[]; files: FixFile[]
  /** False: there is more of it than what was read. */ whole: boolean
  /** So many checks have really run, and passed. */ ran: number
}

type Gh = (args: string[]) => Promise<string>
const str = (v: unknown): string => typeof v === 'string' ? v : ''
const num = (v: unknown): number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : Infinity
const at = (v: unknown, ...keys: string[]): unknown => keys.reduce<unknown>((o, k) => typeof o === 'object' && o !== null ? (o as Record<string, unknown>)[k] : undefined, v)
const rows = (v: unknown): unknown[] | null => Array.isArray(v) ? v : null

/** Reads only. */
export async function readFacts(gh: Gh | null, repo: string, number: number): Promise<Facts> {
  if (!gh) throw new RepoError('The gh program is not on this computer.')
  if (!/^[A-Za-z0-9][\w.-]*\/[\w.-]+$/.test(repo) || !Number.isInteger(number) || number < 1) throw new RepoError('Not a pull request that can be looked at.')
  const get = async (what = ''): Promise<unknown> => JSON.parse(await gh(['api', `repos/${repo}/pulls/${number}${what}`])) as unknown
  const pr = await get()
  const files = num(at(pr, 'changed_files')), added = num(at(pr, 'additions')), removed = num(at(pr, 'deletions')), commits = num(at(pr, 'commits'))
  const facts: Facts = {
    repo: str(at(pr, 'base', 'repo', 'full_name')), from: str(at(pr, 'head', 'repo', 'full_name')), main: str(at(pr, 'base', 'repo', 'default_branch')),
    head: str(at(pr, 'head', 'sha')) || null, held: at(pr, 'mergeable_state') === 'blocked',
    asked: (rows(at(pr, 'requested_reviewers'))?.length ?? 1) + (rows(at(pr, 'requested_teams'))?.length ?? 1),
    added, removed, commits: [], files: [], whole: false, ran: 0
  }
  // A big one is the owner's in any case, and its files are not fetched.
  if (files > FILES_MAX || added + removed > LINES_MAX || commits > COMMITS_MAX) return facts
  facts.files = (rows(await get('/files?per_page=100')) ?? []).map((f) => ({ name: str(at(f, 'filename')), was: str(at(f, 'previous_filename')), status: str(at(f, 'status')), added: num(at(f, 'additions')), removed: num(at(f, 'deletions')), patch: typeof at(f, 'patch') === 'string' ? str(at(f, 'patch')) : null }))
  facts.commits = (rows(await get('/commits?per_page=100')) ?? []).map((c) => str(at(c, 'sha')))
  facts.whole = facts.files.length === files && facts.commits.length === commits && facts.files.every((f) => f.name !== '')
  const checks = JSON.parse(await gh(['pr', 'view', `--repo=${repo}`, '--json', 'headRefOid,statusCheckRollup', '--', String(number)])) as unknown
  facts.ran = (rows(at(checks, 'statusCheckRollup')) ?? []).filter((c) => (str(at(c, 'conclusion')) || str(at(c, 'state'))) === 'SUCCESS').length
  if (facts.commits.at(-1) !== facts.head || at(checks, 'headRefOid') !== facts.head) facts.head = null
  return facts
}

// ── The files ───────────────────────────────────────────────────────────────

const CI = /^\.github\/|(?:^|\/)(?:\.gitlab-ci[^/]*|\.gitlab|\.circleci|\.buildkite|\.drone[^/]*|\.travis\.yml|\.woodpecker[^/]*|jenkinsfile[^/]*|azure-pipelines[^/]*|bitbucket-pipelines[^/]*|appveyor\.yml|\.husky|\.?lefthook[^/]*|\.pre-commit-config[^/]*|codeowners|\.gitattributes|\.gitmodules)(?:\/|$)/
const RELEASE = /(?:^|\/)(?:vercel\.json|netlify\.toml|wrangler\.[^/]+|fly\.toml|render\.yaml|dockerfile[^/]*|docker-compose[^/]*|compose\.ya?ml|[^/]*deploy[^/]*\.(?:sh|ya?ml|mjs|js|ts))$/
const SECRET = /(?:^|\/)(?:\.env[^/]*|[^/]*\.env|\.npmrc|\.netrc|\.pgpass|\.git-credentials|\.aws|\.ssh|id_(?:rsa|dsa|ecdsa|ed25519)[^/]*|[^/]*(?:secret|credential|password)[^/]*\.(?:json|ya?ml|toml|txt|ini|env|properties)|[^/]*\.(?:pem|key|p12|pfx|jks|keystore|kdbx|asc|gpg))(?:\/|$)/
const MIGRATION = /\.sql$|migrat|(?:^|\/)(?:drizzle|alembic|liquibase|flyway)(?:\/|$)/
const TEST = /(?:^|\/)(?:__tests__|tests?|spec|e2e|cypress)\/|\.(?:test|spec)\.[^/]+$|_test\.[^/]+$/
/** How the checks are run: their own settings. */
const CHECKING = /(?:^|\/)(?:\.eslintrc[^/]*|\.eslintignore|eslint\.config\.[^/]+|tsconfig[^/]*\.json|(?:vitest|jest|playwright|cypress|biome)(?:\.config)?\.[^/]+|\.?codecov\.yml|phpunit\.xml[^/]*|phpstan[^/]*|pytest\.ini|tox\.ini|makefile)$/
const SKIPPED = /\b(?:describe|it|test|suite)\.(?:skip|only|todo|fixme|skipIf|runIf|failing)\b|\b(?:xit|xdescribe|xtest|fit|fdescribe)\s*\(|@(?:pytest\.mark\.)?(?:skip|Disabled|Ignore)\b|markTestSkipped|@ts-(?:ignore|nocheck|expect-error)|eslint-disable|phpstan-ignore|istanbul ignore|c8 ignore/
/** Nobody can read a picture as lines, and nothing runs in one. */
const PICTURE = /\.(?:png|jpe?g|webp|gif|avif|ico)$/

/** Why these files are the owner's to look at, or null. */
export function unfit(files: readonly FixFile[]): string | null {
  for (const f of files) {
    const names = [f.name, f.was].filter(Boolean).map((n) => n.toLowerCase()), any = (r: RegExp): boolean => names.some((n) => r.test(n))
    if (any(CI)) return 'az ellenőrzések vagy a tároló szabályainak fájljához is hozzányúl.'
    if (any(RELEASE)) return 'a kiadás beállításához is hozzányúl.'
    if (any(SECRET)) return 'titkos beállítás (.env, kulcs) fájljához is hozzányúl.'
    if (any(MIGRATION)) return 'adatbázis-migráció is van benne.'
    if (any(CHECKING)) return 'átírja, hogyan futnak az ellenőrzések.'
    if (any(TEST) && (f.status === 'removed' || f.removed > f.added || (f.was && !TEST.test(f.name.toLowerCase())))) return 'tesztet töröl vagy rövidít.'
    if (f.patch === null) {
      if (f.added + f.removed > 0 || (f.status !== 'renamed' && !names.every((n) => PICTURE.test(n)))) return 'olyan fájl is van benne, amelynek a változását a GitHub nem mutatja meg.'
      continue
    }
    const lines = f.patch.split('\n'), added = lines.filter((l) => l.startsWith('+')).map((l) => l.slice(1))
    if (added.some((l) => SKIPPED.test(l))) return 'tesztet vagy ellenőrzést kapcsol ki.'
    if (added.some((l) => /^Subproject commit /.test(l))) return 'egy beágyazott tárolót is átállít.'
    if (/(?:^|\/)package\.json$/.test(names[0]!) && lines.some((l) => /^[+-]/.test(l) && /"(?:pre|post)?(?:test|lint|type-?check|build|check|gate|ci|verify|install|prepare|format)[\w:.-]*"\s*:/.test(l))) return 'átírja, hogyan futnak az ellenőrzések.'
    if (hideSecrets(added.join('\n')) !== added.join('\n')) return 'kulcsnak vagy jelszónak látszó szöveg is van benne.'
  }
  return null
}

// ── The verdict ─────────────────────────────────────────────────────────────

/** merge: everything holds. wait: not known yet. red: checks failed. ask: the usual card, with why. tell: nobody can merge it now. */
export type Verdict = { is: 'merge' | 'wait' | 'red' } | { is: 'ask' | 'tell'; why: string }
export interface Bound { repo: string; branch: string; base: string; number: number }
const SETTLES: ReadonlySet<Checks['state']> = new Set(['pending', 'unsure'])
const same = (a: string, b: string): boolean => a !== '' && a.toLowerCase() === b.toLowerCase()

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
  if (pull.checks !== 'passed' || facts.ran < 1) return ask('egyetlen ellenőrzés sem futott le rajta.')
  if (pull.unstarted || pull.unsure) return ask('nem futott le rajta minden ellenőrzés.')
  if ((pull.review !== '' && pull.review !== 'APPROVED') || facts.asked > 0) return ask('átnézést kértek hozzá, és az még hiányzik.')
  if (facts.held) return ask('a tároló egyik szabálya még visszatartja.')
  if (facts.files.length > FILES_MAX || facts.added + facts.removed > LINES_MAX || facts.commits.length > COMMITS_MAX || !facts.whole || !facts.files.length) return ask('túl nagy, vagy nem látom az egészet.')
  if (!of.base || facts.commits.includes(of.base)) return ask('olyan commit is van benne, amely már az ügynök előtt megvolt.')
  const files = unfit(facts.files)
  return files ? ask(files) : { is: 'merge' }
}
