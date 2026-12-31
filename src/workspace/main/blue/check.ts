// Before BLUE believes "kész": what the work tree really holds since the step began. Nothing of the folder is run,
// no test and no script; git only reads, with the same protections as in collide.ts.
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, readFile, readlink, realpath } from 'node:fs/promises'
import * as path from 'node:path'
import type { BlueCheck } from '../../types'
import { createSafeGit } from './collide'
import { inTime, line } from './line'
import { createGh, githubRepo } from '../../../blue-code/shared/github'

export * from '../../../blue-code/shared/github'

/** Advice only. Delivery still goes through message_machine with its normal approvals. */
export const REPAIR_TEXT = 'Csak az engedélyezett módosítás hibás ellenőrzéseit javítsd, egyszer. Ha már javítják, ne duplázd. Futtasd újra távolról, a projekt szabályai szerint. Ne gyengíts tesztet, ne egyesíts.'
export function repairHints() {
  const status = new Map<string, 'offered' | 'followed'>()
  return {
    clear: () => status.clear(),
    delivered(taskId: string) {
      if (status.has(taskId)) status.set(taskId, 'followed')
    },
    after(taskId: string, result: Checked): string {
      if (!result.failedChecks) return ''
      if (!status.has(taskId)) status.set(taskId, 'offered')
      return status.get(taskId) === 'followed'
        ? ' A follow-up was already sent. Report the outstanding failure; do not retry.'
        : ` Only for an authorized code change, use message_machine once with this exact text for the same agent: "${REPAIR_TEXT}" Then verify again with check_machine.`
    }
  }
}

/** A merge, rebase or the like that was begun and not finished, in this work tree's own git folder. */
export function unfinishedOperation(gitDir: string): 'merge' | 'rebase' | 'cherry-pick' | 'revert' | null {
  const has = (name: string): boolean => existsSync(path.join(gitDir, name))
  return has('MERGE_HEAD') ? 'merge' : has('rebase-merge') || has('rebase-apply') ? 'rebase' : has('CHERRY_PICK_HEAD') ? 'cherry-pick' : has('REVERT_HEAD') ? 'revert' : null
}

/** How the work tree stood when a step began. Plain data, so it can be kept in a file. */
export interface CheckMark { top: string; head: string | null; dirty: Record<string, string> }
export interface Checked { check: BlueCheck; /** Failed checks on this head, not missing or unstarted checks. */ failedChecks?: true; /** For BLUE: facts and numbers only, no name or text out of the folder. */ line: string; /** The step's own changes no commit holds. */ uncommitted?: number }
/** What stands here unless the owner has set a test for the project (proof.ts). */
export const TESTS_NOT_RUN = 'A projekt tesztjeit az app nem futtatta.'
export const TESTS_NOT_RUN_LINE = 'The project\'s tests and code were not run by the app.'

const HASHED = 2 * 1024 * 1024
const LOOKED = 1000
const FAILED = new Set(['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'STALE'])
const OPERATION = { merge: 'egyesítés (merge)', rebase: 'rebase', 'cherry-pick': 'cherry-pick', revert: 'visszavonás (revert)' }

type Ci = 'passed' | 'failed' | 'pending' | 'stale' | 'no-pr' | 'no-checks' | 'unsure' | 'unknown'

/** unstarted: so many never began (checksOn), which is no result. unsure: GitHub calls so many failed, but gave no answer in time on
 *  whether they ever began. Neither is in `failed`; the state is 'unsure' when nothing else decides it. */
export interface Checks { state: 'passed' | 'failed' | 'pending' | 'no-checks' | 'unsure'; failed: number; unstarted?: number; unsure?: number }
/** For the phone, in the words its server knows: green only when nothing was left out, and what is not known yet is still open. */
export const plainChecks = (c: Checks): Exclude<Checks['state'], 'unsure'> => c.state === 'unsure' ? 'pending' : c.state === 'passed' && c.unstarted ? 'no-checks' : c.state
/** What the checks of a pull request say together, from gh's statusCheckRollup. checksOn is the one to use: it knows more. */
export function checksOf(rollup: unknown): Checks {
  const all = (Array.isArray(rollup) ? rollup : []) as { status?: string; conclusion?: string; state?: string }[]
  if (!all.length) return { state: 'no-checks', failed: 0 }
  const failed = all.filter((c) => FAILED.has(c.conclusion || c.state || '')).length
  if (failed) return { state: 'failed', failed }
  return { state: all.some((c) => (c.status ? c.status !== 'COMPLETED' : c.state !== 'SUCCESS')) ? 'pending' : 'passed', failed: 0 }
}

type Gh = (args: string[]) => Promise<string>
/** Questions about failed checks in one call, and for how long; the rest is told as unsure, and the next call goes on from there. */
const ASKED_MAX = 100
const ASKED_MS = 8000
const askLine = line(8)
/** By repository and job: true when it never began, and when GitHub's own note says it refused to start it. A finished job does not
 *  change, a new try of it is another job, so these are good for ever. */
const began = new Map<string, boolean>(), noted = new Map<string, boolean>()
const failedTests = new Map<string, boolean>()
const KEPT_MAX = 20_000
function keep(map: Map<string, boolean>, key: string, is: boolean): void {
  map.set(key, is)
  if (map.size > KEPT_MAX) map.delete(map.keys().next().value!)
}
/** The questions on their way, each with those who still wait for it. */
const asking = new Map<string, { waiting: (() => boolean)[]; answer: Promise<boolean> }>()
const jobKey = (repo: string, id: string): string => `${repo.toLowerCase()}#${id}`
/** The run and the job of a failed check of GitHub Actions in this repository, or null: no other kind is ever left out. */
function failedJob(repo: string, check: unknown): { run: string; id: string; key: string } | null {
  const { __typename: kind, status, conclusion, detailsUrl } = (check ?? {}) as Record<string, unknown>
  const m = kind === 'CheckRun' && status === 'COMPLETED' && conclusion === 'FAILURE' && typeof detailsUrl === 'string' ? /^https:\/\/github\.com\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)\/job\/(\d+)$/.exec(detailsUrl) : null
  return m && m[1]!.toLowerCase() === repo.toLowerCase() ? { run: m[2]!, id: m[3]!, key: jobKey(repo, m[3]!) } : null
}
/** One GET, the same one only once at a time. false: no answer. What this gh may not see is an answer too, and settles nothing. */
function askOnce(gh: Gh, url: string, wanted: () => boolean, read: (answer: unknown) => void): Promise<boolean> {
  const key = url.toLowerCase(), going = asking.get(key)
  if (going) { going.waiting.push(wanted); return going.answer }
  const waiting = [wanted]
  const answer = askLine(async () => {
    // Its turn came too late: it must not hold up who asks now.
    if (!waiting.some((w) => w())) return false
    read(JSON.parse(await gh(['api', url])))
    return true
  }).catch((err: unknown) => { const why = String((err as { stderr?: unknown } | null)?.stderr); return /HTTP 40[34]\b/.test(why) && !/rate limit/i.test(why) }).finally(() => asking.delete(key))
  asking.set(key, { waiting, answer })
  return answer
}
/** All jobs of a run at once. A job that never began failed without a step and without a runner, and has no say in these. One the
 *  answer says too little about is not kept, and stays failed. */
const askRun = (gh: Gh, repo: string, run: string, wanted: () => boolean): Promise<boolean> => askOnce(gh, `repos/${repo}/actions/runs/${run}/jobs?filter=all&per_page=100`, wanted, (answer) => {
  const { jobs } = answer as { jobs?: unknown }
  for (const j of (Array.isArray(jobs) ? jobs : []) as (Record<string, unknown> | null)[]) {
    if (j?.status !== 'completed' || j.conclusion !== 'failure' || !Array.isArray(j.steps) || typeof j.runner_id !== 'number' || typeof j.runner_name !== 'string') continue
    keep(began, jobKey(repo, String(j.id)), !j.steps.length && j.runner_id === 0 && j.runner_name === '')
    // A deployment refusal, cancelled run or missing runner is not a failing test.
    keep(failedTests, jobKey(repo, String(j.id)), j.runner_id > 0 && j.steps.some((step) =>
      step?.conclusion === 'failure' && typeof step.name === 'string' &&
      /^(?:run )?(?:(?:npm|pnpm|yarn|npx) (?:run )?)?(?:(?:unit|integration|e2e) )?(?:tests?(?::ci)?|vitest(?: run)?|jest|pytest|typecheck|lint)(?: -{1,2}[\w-]+)*$/i.test(step.name.trim())))
  }
})
/** Why a job never began: an unpaid bill or a limit leaves this one note. A deployment rule that said no is another matter. Only for a
 *  job without a runner: one that ran can write the same note. */
const askNote = (gh: Gh, repo: string, id: string, wanted: () => boolean): Promise<boolean> => askOnce(gh, `repos/${repo}/check-runs/${id}/annotations`, wanted, (answer) => {
  if (!Array.isArray(answer) || !answer.length) return
  const { message } = (answer[0] ?? {}) as { message?: unknown }
  keep(noted, jobKey(repo, id), answer.length === 1 && typeof message === 'string' && message.startsWith('The job was not started because'))
})
/** Asks about each, within the time; which ones got an answer. */
async function askAll(list: readonly string[], ask: (x: string, wanted: () => boolean) => Promise<boolean>): Promise<Set<string>> {
  const answered = new Set<string>()
  let over = false
  await inTime([...new Set(list)].slice(0, ASKED_MAX), Infinity, ASKED_MS, async (x) => { if (await ask(x, () => !over) && !over) answered.add(x) })
  over = true
  return answered
}
/** checksOf for pull requests of one repository, without the checks that never began: those say nothing about the work. What was
 *  skipped beside them (mostly because it waited for one of them) is no result either. strict: where something is decided by it, one
 *  more question for each such check, and only what GitHub itself refused to start is left out. */
export async function checksOn(gh: Gh | null, repo: string, rollups: readonly unknown[], strict = false): Promise<Checks[]> {
  const jobs = rollups.map((rollup) => (Array.isArray(rollup) ? rollup as unknown[] : []).flatMap((check) => { const j = failedJob(repo, check); return j ? [{ check, ...j }] : [] })), all = jobs.flat()
  const runs = gh ? await askAll(all.flatMap((j) => began.has(j.key) ? [] : j.run), (run, wanted) => askRun(gh, repo, run, wanted)) : new Set<string>()
  const notes = gh && strict ? await askAll(all.flatMap((j) => began.get(j.key) && !noted.has(j.key) ? j.id : []), (id, wanted) => askNote(gh, repo, id, wanted)) : new Set<string>()
  return rollups.map((rollup, i) => {
    const never = jobs[i]!.filter((j) => began.get(j.key) && (!strict || noted.get(j.key)))
    const unsure = jobs[i]!.filter((j) => !began.has(j.key) ? !runs.has(j.run) : strict && began.get(j.key) && !noted.has(j.key) && !notes.has(j.id))
    if (!never.length && !unsure.length) return checksOf(rollup)
    const out = new Set([...never, ...unsure].map((j) => j.check))
    const rest = checksOf((rollup as { conclusion?: string }[]).filter((c) => !out.has(c) && !(never.length && (c.conclusion === 'SKIPPED' || c.conclusion === 'NEUTRAL'))))
    return { state: unsure.length && rest.state !== 'failed' ? 'unsure' : rest.state, failed: rest.failed, ...(never.length ? { unstarted: never.length } : {}), ...(unsure.length ? { unsure: unsure.length } : {}) }
  })
}

async function fingerprint(file: string): Promise<string> {
  try {
    const info = await lstat(file)
    if (info.isSymbolicLink()) return `l:${await readlink(file)}`
    if (!info.isFile()) return 'd'
    return info.size <= HASHED ? createHash('sha1').update(await readFile(file)).digest('hex') : `s:${info.size}:${info.mtimeMs}`
  } catch { return 'gone' }
}

async function conflicted(file: string): Promise<boolean> {
  const info = await lstat(file).catch(() => null)
  if (!info?.isFile() || info.size > HASHED) return false
  const text = await readFile(file, 'utf8').catch(() => '')
  return /^<{7}(?: |\r?$)/m.test(text) && /^>{7}(?: |\r?$)/m.test(text)
}

export function createCheck(deps: { git: string; env: NodeJS.ProcessEnv; /** null: no gh on this computer. */ gh: string | null; /** Instead of running gh; for tests. */ runGh?: (args: string[]) => Promise<string> }): {
  mark(folder: string): Promise<CheckMark | null>
  check(mark: CheckMark | null): Promise<Checked>
  /** The commit and everything uncommitted, as one word: two equal ones are the same work. Null: not to be told. */
  stamp(top: string): Promise<string | null>
  /** The work tree a folder is in, and the git folder all work trees of its project share. Null: not in git. */
  project(folder: string): Promise<{ top: string; project: string } | null>
} {
  const git = createSafeGit(deps)

  const runGh = createGh(deps)

  const headOf = async (top: string): Promise<string | null> => (await git.run(top, ['rev-parse', '--verify', '--quiet', 'HEAD'], { ok: [1] })).trim() || null

  async function status(top: string): Promise<{ file: string; unmerged: boolean }[]> {
    const off = await git.off(top)
    const out = await git.run(top, [...off, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--ignore-submodules=all'])
    return out.split('\0').filter(Boolean).map((l) => ({ file: l.slice(3), unmerged: /^(DD|AU|UD|UA|DU|AA|UU) /.test(l) }))
  }

  async function ci(top: string, head: string | null): Promise<{ state: Ci; failed: number; unstarted?: number; unsure?: number; repairable?: boolean }> {
    const none = (state: Ci): { state: Ci; failed: number } => ({ state, failed: 0 })
    const branch = (await git.run(top, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { ok: [1] })).trim()
    const repo = githubRepo(await git.run(top, ['config', '--get', 'remote.origin.url'], { ok: [1] }))
    if (!runGh || !branch || !repo || !head) return none('unknown')
    let pr: { headRefOid?: unknown; state?: unknown; statusCheckRollup?: unknown }
    try {
      pr = JSON.parse(await runGh(['pr', 'view', `--repo=${repo}`, '--json', 'headRefOid,state,statusCheckRollup', '--', branch])) as typeof pr
    } catch (err) {
      return none(/no pull requests found/i.test((err as { stderr?: string }).stderr ?? '') ? 'no-pr' : 'unknown')
    }
    if (pr?.state === 'CLOSED') return none('no-pr')
    // Checks of another commit say nothing about this work.
    if (pr?.headRefOid !== head) return none('stale')
    const result = (await checksOn(runGh, repo, [pr.statusCheckRollup], true))[0]!
    const repairable = pr.state === 'OPEN' && Array.isArray(pr.statusCheckRollup) && pr.statusCheckRollup.some((check) => {
      const job = failedJob(repo, check)
      return job && failedTests.get(job.key)
    })
    return { ...result, repairable }
  }

  const unchecked = (why: string, line: string): Checked => ({ check: { ok: null, files: 0, text: `${why} A munkát nem tudtam ellenőrizni.` }, line: `Check not possible: ${line}. Nothing is verified; do not call it done on the agent's word alone.` })

  return {
    async mark(folder) {
      try {
        const top = await realpath((await git.run(await realpath(folder), ['rev-parse', '--show-toplevel'])).trim())
        const open = await status(top)
        // A file that is not written down here would later pass as the step's own work.
        if (open.length > LOOKED) return null
        const dirty: Record<string, string> = {}
        for (const { file } of open) dirty[file] = await fingerprint(path.join(top, file))
        return { top, head: await headOf(top), dirty }
      } catch { return null }
    },
    async stamp(top) {
      try {
        const open = await status(top)
        if (open.length > LOOKED) return null
        const all = createHash('sha1').update(await headOf(top) ?? 'none')
        for (const { file } of open) all.update(`\0${file}\0${await fingerprint(path.join(top, file))}`)
        return all.digest('hex')
      } catch { return null }
    },
    async project(folder) {
      try {
        const top = await realpath((await git.run(await realpath(folder), ['rev-parse', '--show-toplevel'])).trim())
        return { top, project: await realpath(path.resolve(top, (await git.run(top, ['rev-parse', '--git-common-dir'])).trim())) }
      } catch { return null }
    },
    async check(mark) {
      if (!mark) return unchecked('A lépés elején a mappa nem volt olvasható git-munkafa, vagy túl sok benne a nem commitolt fájl.', 'no readable git work tree was recorded at the start')
      try {
        const { top } = mark
        const open = await status(top)
        const head = await headOf(top)
        const changed = new Set<string>()
        let commits = 0
        let rewritten = false
        if (head && head !== mark.head) {
          const names = mark.head
            ? await git.run(top, ['diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all', mark.head, head, '--'])
            : await git.run(top, ['ls-tree', '-r', '--name-only', '-z', head])
          for (const file of names.split('\0')) if (file) changed.add(file)
          commits = Number((await git.run(top, ['rev-list', '--count', mark.head ? `${mark.head}..${head}` : head, '--'])).trim())
          rewritten = !!mark.head && (await git.run(top, ['merge-base', mark.head, head], { ok: [1] })).trim() !== mark.head
        }
        // What lay there uncommitted before the step is not its work, unless it was touched since.
        const now = new Set(open.map((o) => o.file))
        let uncommitted = 0
        for (const { file } of open) {
          const before = Object.hasOwn(mark.dirty, file) ? mark.dirty[file] : undefined
          if (before === undefined || before !== await fingerprint(path.join(top, file))) { changed.add(file); uncommitted++ }
        }
        for (const file of Object.keys(mark.dirty)) if (!now.has(file) && await fingerprint(path.join(top, file)) !== mark.dirty[file]) changed.add(file)

        let marked = 0
        for (const file of [...new Set([...changed, ...open.filter((o) => o.unmerged).map((o) => o.file)])].slice(0, LOOKED)) if (await conflicted(path.join(top, file))) marked++
        const unmerged = open.filter((o) => o.unmerged).length
        const operation = unfinishedOperation((await git.run(top, ['rev-parse', '--absolute-git-dir'])).trim())
        const checks = await ci(top, head)

        const files = changed.size
        const bad = !files || marked > 0 || unmerged > 0 || operation !== null || checks.state === 'failed'
        const ok = bad ? false : checks.state === 'pending' || checks.state === 'unsure' ? null : true
        const hu = [
          files ? `${files} fájl változott, ${commits} új commit.` : 'A lépés eleje óta nem változott semmi.',
          rewritten ? 'Az előzmény átíródott, vagy másik ágra váltott.' : '',
          uncommitted ? `${uncommitted} módosítás nincs commitolva.` : '',
          marked ? `Ütközésjelölő maradt ${marked} fájlban.` : '',
          unmerged ? `${unmerged} fájlban feloldatlan ütközés van.` : '',
          operation ? `Befejezetlen ${OPERATION[operation]} van a mappában.` : '',
          { passed: 'A pull request GitHub-ellenőrzései zöldek.', failed: `A pull request ${checks.failed} GitHub-ellenőrzése hibás.`, pending: 'A pull request GitHub-ellenőrzései még futnak.',
            stale: 'A pull request nem ezen a commiton áll, az ellenőrzései nem erre a munkára vonatkoznak.', 'no-pr': 'Nincs pull request.', 'no-checks': 'A pull requesthez nincs GitHub-ellenőrzés.', unsure: '', unknown: 'A GitHub-ellenőrzéseket nem tudtam megnézni.' }[checks.state],
          checks.unstarted ? `${checks.unstarted} GitHub-ellenőrzést a GitHub el sem indított, ezek nem számítanak.` : '',
          checks.unsure ? `${checks.unsure} hibásnak jelzett GitHub-ellenőrzésről nem derült ki időben, hogy egyáltalán elindult-e.` : '',
          TESTS_NOT_RUN
        ].filter(Boolean).join(' ')
        const line = `App check: ${ok === false ? 'PROBLEM' : ok === null ? 'not settled yet' : 'no problem seen'}. changed_files=${files} new_commits=${commits} uncommitted=${uncommitted} conflict_marker_files=${marked} unmerged=${unmerged} unfinished=${operation ?? 'none'} history_rewritten=${rewritten} pr_checks=${checks.state}${checks.failed ? `(${checks.failed})` : ''}${checks.unstarted ? ` pr_checks_github_never_started=${checks.unstarted}` : ''}${checks.unsure ? ` pr_checks_failed_or_never_started=${checks.unsure}` : ''}. ${TESTS_NOT_RUN_LINE}`
        return { check: { ok, files, text: hu }, line, uncommitted, ...(checks.state === 'failed' && checks.repairable && files && !marked && !unmerged && !operation && !rewritten && !uncommitted ? { failedChecks: true as const } : {}) }
      } catch {
        return unchecked('A git nem adott választ, vagy a mappa beállításai nem biztonságosak.', 'git failed or the folder\'s git config is unsafe')
      }
    }
  }
}
