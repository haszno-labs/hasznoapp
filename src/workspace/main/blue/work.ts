// The pieces of work that stand apart, each in a git work tree of its own: where a new agent belongs, what stands in every
// tree now, and the owner's own start, continue and remove. Git only reads here, with the protections of collide.ts; what
// it and GitHub say are strangers' words. No look at a tree may hold up or fail the list.
import { constants, existsSync } from 'node:fs'
import { lstat, open, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import * as path from 'node:path'
import type { BlueWork, BlueWorkPull, BlueWorkView } from '../../types'
import { UserError } from '../repos'
import { checksOn, githubRepo, plainChecks } from './check'
import { createSafeGit } from './collide'
import { projectId, workId } from './far'
import type { MayStart } from './limits'
import { line } from './line'
import { cleanName, cleanText, oneLine, visible } from './logic'
import { notSure, PanelLeft, type Machine, type MachineAgent } from './machine'
import { namesPlace } from './outward'
import { mainOf, oldStart, type createTrees, type MadeTree, type Removed } from './tree'

const AT_ONCE = 4
const TIMEOUT = 5000
/** What was read of a tree is good for this long while an agent is in it, … */
const KEEP = 20_000
/** … and this long in a closed one: hardly anything changes there. */
const KEEP_CLOSED = 10 * 60_000
/** … or this long when the owner has just opened the screen: no look for so long means that it was closed. */
const KEEP_OPENING = 60_000, LEFT_AFTER = 15_000
/** How long the list waits for git; what is not there by then is on it the next time. */
export const WAIT_MS = 2500
/** Untracked files whose lines are counted; what is more or larger counts as files only. */
const COUNTED_MAX = 200
const COUNTED_BYTES = 1_000_000
/** GitHub is asked for the newest trees only, one question each. */
const PULLS_MAX = 30
const PULLS_AT_ONCE = 2
const PULL_MS = 3 * 60_000
/** One that is merged or closed hardly changes any more. */
const PULL_OVER_MS = 30 * 60_000
export const PROJECTS_MAX = 50

/** The repository's own folder a tree was made from: its cue settings count for the tree too. */
const originOf = (t: MadeTree): string => { const at = path.join(t.root, t.below ?? ''); return existsSync(at) ? at : t.root }
/** Where in the tree an agent works: the folder it was made for. */
export const placeIn = (t: MadeTree): string => {
  const at = path.join(t.path, t.below ?? '')
  return inside(at, t.path) ? at : t.path
}

/** Names from git, GitHub and the screens: one clean, short line. */
const short = (v: unknown, max: number): string => oneLine(visible(cleanText(v, max)))
const inside = (folder: string, top: string): boolean => folder === top || folder.startsWith(top + path.sep)
const real = (folder: string): Promise<string> => realpath(folder).catch(() => path.resolve(folder))

/** Why no work tree can be made for a folder that would be like the folder itself. line is for BLUE, text for the owner. */
const NEVER = {
  submodule: { line: 'That folder is a submodule of another repository.', text: 'Ez a projekt egy másik repó almodulja (submodule), ezért nem készíthető hozzá munkafa.' },
  untracked: { line: 'That folder is not in the last commit of its repository, so a new work tree would not have it.', text: 'Ez a projekt egy nagyobb repó mappája, de nincs benne az utolsó commitjában, ezért egy új munkafából hiányozna.' },
  submodules: { line: 'That repository has submodules, which would be empty in a new work tree.', text: 'Ebben a projektben almodulok (submodule) vannak, és ezek egy új munkafában üresek lennének.' },
  unknown: { line: 'How that repository stands in git could not be read just now, so no work tree is made of it.', text: 'Most nem látszik, hogyan áll ez a projekt a gitben.' },
  filter: { line: 'That repository keeps some files through a git filter (such as LFS or git-crypt), and they would be wrong in a new work tree.', text: 'Ebben a projektben néhány fájlt szűrő kezel a gitben (például Git LFS vagy git-crypt), és ezek egy új munkafában hibásak lennének.' }
}
/** How a folder stands in git. */
export interface Stand {
  /** The repository's shared git folder: the same for all its work trees. */ common: string
  /** It is the repository's own folder, or a tracked one in it: a new agent gets a tree of its own instead. */ apart: boolean
  /** No right work tree can be made for it, not even when asked for. */ never?: keyof typeof NEVER
  /** Something in it is in no commit. */ dirty: boolean
}
export const noTree = (s: Stand | null | undefined): (typeof NEVER)[keyof typeof NEVER] | null => s?.never ? NEVER[s.never] : null
/** One piece of work, with what stays in the main process. */
export interface Work { work: BlueWork; tree: MadeTree; /** The one shown as its agent. */ agent: MachineAgent | null }

interface Facts { /** null: no branch is checked out. */ branch: string | null; repo: string | null; /** Nothing has been committed in it yet. */ still: boolean; added: number; removed: number; files: number; uncommitted: number }
interface Known { at: number; /** null: the folder is no work tree of that repository any more. undefined: git has not answered yet. */ facts: Facts | null | undefined; /** The last look: an agent was in it, or git failed. */ open: boolean; failed: boolean; job: Promise<void> | null }
interface Asked { at: number; pull: BlueWorkPull | null }

export interface WorkDeps {
  git: string
  env: NodeJS.ProcessEnv
  trees: ReturnType<typeof createTrees>
  /** Runs gh; null when this computer has none. */
  gh(): Promise<((args: string[]) => Promise<string>) | null>
  /** The owner's projects in the app: a new piece of work starts in one of these only. */
  projects(): Promise<{ name: string; path: string }[]>
  room(program: 'claude' | 'codex'): Promise<MayStart>
  /** An agent without a panel works in this tree: one of a workflow. */
  inUse?(tree: string): boolean
  /** The folders of the app's own terminals. */
  terminals(): string[]
  /** Something nobody waited for is known now, or stands differently. */
  changed(): void
  log(message: string, err?: unknown): void
  now?: () => number
}

/** The lines of a file nobody vouched for: no link is followed, and a binary or a large one has none. */
async function linesOf(file: string): Promise<number> {
  const info = await lstat(file).catch(() => null)
  if (!info?.isFile() || !info.size || info.size > COUNTED_BYTES) return 0
  const from = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)).catch(() => null)
  if (!from) return 0
  try {
    const { buffer, bytesRead } = await from.read(Buffer.alloc(info.size), 0, info.size, 0)
    const text = buffer.subarray(0, bytesRead)
    // As git tells a binary file.
    if (!bytesRead || text.subarray(0, 8000).includes(0)) return 0
    let lines = text[bytesRead - 1] === 10 ? 0 : 1
    for (const byte of text) if (byte === 10) lines++
    return lines
  } catch { return 0 } finally { await from.close().catch(() => undefined) }
}

/** The first words of the task, without paths and addresses: the name goes to the phone, and the branch is made of it. */
export function workName(task: string): string {
  let name = ''
  for (const word of task.normalize('NFC').slice(0, 300).split(/\s+/).filter((w) => !namesPlace(w)).join(' ').replace(/[^\p{L}\p{N} _-]/gu, ' ').split(/\s+/).filter(Boolean)) {
    if (name && name.length + 1 + word.length > 30) break
    name = name ? `${name} ${word}` : word
  }
  return cleanName(name) || 'Munka'
}
/** A tree of an older app has the name in its branch only. */
const nameOf = (t: MadeTree): string => short(t.name, 80) || short(t.branch.replace(/^blue\//, '').replace(/-[0-9a-f]{6}$/, ''), 80) || 'Munka'
const stateOf = (a: MachineAgent): BlueWork['state'] => a.state === 'question' || a.state === 'permission' ? 'waiting' : a.state === 'working' || a.state === 'running' ? 'working' : 'idle'
const FIRST = ['waiting', 'working', 'idle']

/** What BLUE hears of a piece of work. A folder whose name would have to be cleaned is left out. */
export const forBlue = ({ work: { path: top, agent, ...w }, tree }: Work): Record<string, unknown> => {
  const folder = placeIn(tree)
  return { ...w, ...(agent ? { agent } : {}), ...(tree.owners ? { startedBy: 'owner' } : {}), ...(short(folder, 500) === folder && folder.startsWith(top) ? { folder } : {}) }
}

export function createWork(deps: WorkDeps): {
  /** Null outside git and before the first commit. never 'unknown': it is in git, but git does not say more. */
  stand(folder: string): Promise<Stand | null>
  /** machine.open: while an agent is being opened in one of the trees, nobody removes that tree. */
  open(m: Machine, ...o: Parameters<Machine['open']>): Promise<MachineAgent>
  /** The newest first. A tree whose folder is gone is not on it. wait 0: what is known now, and changed() when git has said more.
   *  look false: neither git nor GitHub is asked anything. */
  list(agents: readonly MachineAgent[], wait?: number, look?: boolean): Promise<Work[]>
  /** In how many an agent is at work. It asks git nothing. */
  working(agents: readonly MachineAgent[]): Promise<number>
  /** The tree of the app a folder is in. */
  treeAt(folder: string): Promise<MadeTree | undefined>
  view(agents: readonly MachineAgent[]): Promise<BlueWorkView>
  /** The owner's own start, on their click. No task any more once `alive` says no. */
  start(o: { project?: unknown; task?: unknown; kind?: unknown }, m: Machine, alive: () => boolean): Promise<void>
  resume(id: unknown, task: unknown, m: Machine, alive: () => boolean): Promise<void>
  /** By the id on the list. busy: an agent is open in it, or is being opened. */
  find(id: unknown, m: Machine): Promise<{ name: string; branch: string; madeAt: string | null; busy: boolean; /** The owner started it, or it is not known who did. */ owners: boolean } | null>
  /** Only while certainly nobody works in it, and only when nothing would be lost. still: asked right before it. blue: not the owner
   *  asks, so only one BLUE itself started goes. lost: what the owner has read would go with it, and wants gone (Removed.lost). */
  remove(id: unknown, m: Machine, still?: () => boolean, o?: { blue?: true; lost?: string }): Promise<Removed | null>
  /** The tree of an agent that has gone or never came, by its folder: only when nothing was done in it. */
  clear(tree: string, m: Machine): Promise<Removed>
} {
  const git = createSafeGit(deps)
  const now = deps.now ?? Date.now
  const gitLine = line(AT_ONCE), pullLine = line(PULLS_AT_ONCE)
  const run = (cwd: string, args: string[], ok: number[] = []): Promise<string> => gitLine(() => git.run(cwd, args, { ok, timeout: TIMEOUT }))
  const statusOf = async (top: string, off: string[], untracked: 'all' | 'normal'): Promise<string[]> =>
    (await run(top, [...off, 'status', '--porcelain=v1', '-z', '--no-renames', `--untracked-files=${untracked}`, '--ignore-submodules=all'])).split('\0').filter(Boolean)

  // ── Where a new agent belongs ───────────────────────────────────────────

  async function stand(folder: string): Promise<Stand | null> {
    const at = await realpath(folder).catch(() => null)
    if (!at) return null
    try {
      const [top, own, shared] = await Promise.all((await run(at, ['rev-parse', '--show-toplevel', '--absolute-git-dir', '--git-common-dir'])).split('\n').slice(0, 3).map((p) => realpath(path.resolve(at, p)))) as [string, string, string]
      if (!(await run(top, ['rev-parse', '--verify', '--quiet', 'HEAD'], [1])).trim()) return null
      const below = path.relative(top, at).split(path.sep).join('/')
      const off = await git.off(top)
      const dirty = await statusOf(top, off, 'normal').then((s) => s.length > 0, () => true)
      const never: Stand['never'] = (await run(at, ['rev-parse', '--show-superproject-working-tree'])).trim() ? 'submodule'
        // The whole home folder in git is such a case too.
        : below && !(await run(top, ['rev-parse', '--verify', '--quiet', `HEAD:${below}`], [1, 128])).trim() ? 'untracked'
          : (await run(top, ['config', '--blob', 'HEAD:.gitmodules', '--get-regexp', '\\.path$'], [1])).trim() ? 'submodules'
            // The files whose attributes name a filter: our git writes them without it.
            : (await run(top, ['ls-files', '-z', '--', ':(top)', ':(top,exclude,attr:!filter)', ':(top,exclude,attr:-filter)'])) ? 'filter' : undefined
      const root = path.basename(shared) === '.git' ? path.dirname(shared) : top
      const beside = path.relative(await realpath(deps.env.HOME || homedir()), path.dirname(root))
      const apart = !never && own === shared
        // An agent may not be opened through a link, outside the owner's home or in a hidden folder: that no stays the machine's.
        && at === path.normalize(folder).replace(/(.)\/+$/, '$1')
        && !beside.split(path.sep).some((part) => part.startsWith('.')) && !path.isAbsolute(beside) && !path.basename(root).startsWith('.')
      return { common: shared, apart, ...(never ? { never } : {}), dirty }
    } catch (err) {
      if (/not a git repository/.test((err as { stderr?: string }).stderr ?? '')) return null
      deps.log('blue: how a folder stands in git', err)
      // Without git on this computer nothing is known to be a repository.
      return (err as NodeJS.ErrnoException).code === 'ENOENT' ? null : { common: '', apart: false, never: 'unknown', dirty: false }
    }
  }

  // ── What stands in each tree ────────────────────────────────────────────

  const known = new Map<string, Known>()
  /** When the owner's screen last had the list. */
  let viewedAt = -Infinity
  const keyOf = (t: MadeTree): string => `${t.path}\n${t.branch}`

  /** The newest commit of the remote's default branch that is in this one: what came from there is nobody's work here.
   *  Along its own line only, so work that was merged into it still counts as the work it was. */
  async function mainIn(t: MadeTree): Promise<string> {
    const main = await mainOf(git, t.path)
    if (!main) return ''
    const since = (await run(t.path, ['rev-list', '--first-parent', '--parents', main.ref, '^HEAD'])).trim()
    return since ? since.slice(since.lastIndexOf('\n') + 1).split(' ')[1] ?? '' : (await run(t.path, ['rev-parse', '--verify', '--quiet', main.ref], [1])).trim()
  }

  async function look(t: MadeTree): Promise<Facts | null> {
    const [top, shared] = (await run(t.path, ['rev-parse', '--show-toplevel', '--git-common-dir'])).split('\n')
    if (await realpath(top!) !== t.path || await realpath(path.resolve(t.path, shared!)) !== t.common) return null
    const off = await git.off(t.path)
    const head = (await run(t.path, ['rev-parse', '--verify', '--quiet', 'HEAD'], [1])).trim()
    // An older app did not write down where the tree began: then it is where its branch left the repository's own.
    const began = /^[0-9a-f]{40,64}$/.test(t.base ?? '') ? t.base!
      : (await run(t.root, ['rev-parse', '--verify', '--quiet', 'HEAD'], [1]).then((h) => run(t.path, ['merge-base', h.trim(), 'HEAD'], [1, 128])).catch(() => '')).trim() || head
    if (!began) return null
    // Once main has been brought in, only what differs from it counts. Until then an earlier step's commits are not this one's either.
    const main = await mainIn(t).catch(() => '')
    const base = main && (await run(t.path, ['merge-base', main, began], [1])).trim() !== main ? main : began
    const [diff, status, branch, url] = await Promise.all([
      run(t.path, [...off, 'diff', '--numstat', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all', base, '--']),
      statusOf(t.path, off, 'all'),
      run(t.path, ['symbolic-ref', '--quiet', '--short', 'HEAD'], [1]),
      run(t.path, ['config', '--get', 'remote.origin.url'], [1])
    ])
    const files = new Set<string>()
    let added = 0, removed = 0
    for (const row of diff.split('\0')) {
      const [, plus, minus, file] = /^(\d+|-)\t(\d+|-)\t([^]+)$/.exec(row) ?? []
      if (!file) continue
      files.add(file)
      // A binary file has "-" for both.
      added += Number(plus) || 0
      removed += Number(minus) || 0
    }
    const fresh = status.filter((l) => l.startsWith('?? ')).map((l) => l.slice(3))
    for (const [i, file] of fresh.entries()) {
      files.add(file)
      if (i < COUNTED_MAX) added += await linesOf(path.join(t.path, file))
    }
    return { branch: branch.trim() || null, repo: githubRepo(url), still: head === base, added, removed, files: files.size, uncommitted: status.length }
  }

  /** The look that is under way, or null when what is known is still good. A failure keeps what was known, and is not asked again at once.
   *  open: an agent is in it. After it has gone there is one more look, for how it left things.
   *  tell: nobody waits for it, so whoever listens is told when there is something new. closed: how long a closed one is good for. */
  function refresh(t: MadeTree, open: boolean, tell: boolean, closed: number): Promise<void> | null {
    const k: Known = known.get(keyOf(t)) ?? { at: -Infinity, facts: undefined, open: false, failed: false, job: null }
    known.set(keyOf(t), k)
    if (k.job || now() - k.at < (open || k.failed ? KEEP : k.open ? 0 : closed)) return k.job
    k.open = open
    return k.job = look(t).then((facts) => {
      const news = JSON.stringify(facts) !== JSON.stringify(k.facts)
      k.facts = facts
      k.failed = false
      if (tell && news) deps.changed()
    }, (err) => { k.failed = true; deps.log('blue: work tree', err) }).finally(() => { k.at = now(); k.job = null })
  }

  // ── Its pull request ────────────────────────────────────────────────────

  const asked = new Map<string, Asked>()
  async function ask(gh: (args: string[]) => Promise<string>, repo: string, branch: string): Promise<BlueWorkPull | null> {
    const all: unknown = JSON.parse(await gh(['pr', 'list', `--repo=${repo}`, `--head=${branch}`, '--state=all', '--limit=10', '--json', 'number,state,isDraft,isCrossRepository,statusCheckRollup']))
    // The same branch name in somebody's fork is not this work.
    const own = (Array.isArray(all) ? all as Record<string, unknown>[] : []).filter((p) => p?.isCrossRepository === false && Number.isInteger(p.number) && (p.number as number) > 0)
      .sort((a, b) => Number(b.state === 'OPEN') - Number(a.state === 'OPEN') || (b.number as number) - (a.number as number))[0]
    if (!own) return null
    return { repo, number: own.number as number, state: own.state === 'MERGED' ? 'merged' : own.state !== 'OPEN' ? 'closed' : own.isDraft === true ? 'draft' : 'open', checks: plainChecks((await checksOn(gh, repo, [own.statusCheckRollup]))[0]!) }
  }
  /** What is known now; GitHub is asked beside it, and the last answer stays when it gives none. */
  function pullOf(repo: string, branch: string, look: boolean): BlueWorkPull | null {
    const key = `${repo}\n${branch}`
    const old = asked.get(key)
    const over = old?.pull?.state === 'merged' || old?.pull?.state === 'closed'
    if (!look) return old?.pull ?? null
    if (old && now() - old.at < (over ? PULL_OVER_MS : PULL_MS)) return old.pull
    const a: Asked = { at: now(), pull: old?.pull ?? null }
    asked.set(key, a)
    void pullLine(async () => {
      const gh = await deps.gh()
      if (!gh) return
      const pull = await ask(gh, repo, branch)
      if (JSON.stringify(pull) === JSON.stringify(a.pull)) return
      a.pull = pull
      deps.changed()
    }).catch((err) => deps.log('blue: pull request of a work tree', err))
    return a.pull
  }

  /** Who works in a tree. Of several the one that waits for the owner is the one to show. */
  async function whoIn(agents: readonly MachineAgent[]): Promise<(t: MadeTree) => MachineAgent | null> {
    const places = await Promise.all(agents.map(async (a) => ({ a, at: a.folder && a.kind !== 'worker' ? await real(a.folder) : '' })))
    return (t) => places.filter((p) => p.at && inside(p.at, t.path)).map((p) => p.a).sort((a, b) => FIRST.indexOf(stateOf(a)) - FIRST.indexOf(stateOf(b)))[0] ?? null
  }

  async function list(agents: readonly MachineAgent[], wait = WAIT_MS, look = true, closed = KEEP_CLOSED): Promise<Work[]> {
    const made = (await deps.trees.list()).reverse()
    const there = (await Promise.all(made.map(async (t) => await stat(t.path).then((s) => s.isDirectory(), () => false) ? [t] : []))).flat()
    const keys = new Set(there.map(keyOf))
    for (const key of known.keys()) if (!keys.has(key)) known.delete(key)
    const agentIn = await whoIn(agents)
    const jobs = look ? there.map((t) => refresh(t, !!agentIn(t), !wait, closed)).filter((j) => j !== null) : []
    let timer: NodeJS.Timeout | undefined
    if (jobs.length && wait) await Promise.race([Promise.all(jobs), new Promise((done) => { timer = setTimeout(done, wait) })]).finally(() => clearTimeout(timer))
    let pulls = 0
    return there.flatMap((tree): Work[] => {
      const facts = known.get(keyOf(tree))?.facts
      if (facts === null) return []
      const agent = agentIn(tree)
      const at = Date.parse(tree.at ?? '')
      const branch = facts?.branch ?? tree.branch
      // A branch without a commit of its own has no pull request.
      const pull = facts?.repo && !facts.still && pulls++ < PULLS_MAX ? pullOf(facts.repo, branch, look) : null
      return [{ tree, agent, work: {
        id: workId(tree), name: nameOf(tree), repo: short(path.basename(tree.root), 80), branch: short(branch, 200), path: tree.path, madeAt: Number.isNaN(at) ? null : new Date(at).toISOString(),
        state: agent ? stateOf(agent) : 'closed', agent: agent?.id ?? null,
        ...(tree.old ? { oldStart: oldStart(tree).trim() } : {}),
        looked: !!facts, added: facts?.added ?? 0, removed: facts?.removed ?? 0, files: facts?.files ?? 0, uncommitted: facts?.uncommitted ?? 0, pull
      } }]
    })
  }

  /** A folder whose name would have to be cleaned is left out: a changed path leads nowhere. */
  const projects = async (): Promise<{ id: string; name: string; path: string }[]> => (await deps.projects()).filter((p) => short(p.path, 500) === p.path).slice(0, PROJECTS_MAX)
    .map((p) => ({ id: projectId(p.path), name: short(p.name, 80) || short(path.basename(p.path), 80), path: p.path }))

  // ── Starting and removing ───────────────────────────────────────────────

  /** Trees in which an agent is being opened, and those being removed. */
  const held = new Map<string, number>(), leaving = new Set<string>()
  async function hold<T>(tree: string, job: () => Promise<T>): Promise<T> {
    if (leaving.has(tree)) throw new Error('This work tree is being removed.')
    held.set(tree, (held.get(tree) ?? 0) + 1)
    try { return await job() } finally {
      const left = held.get(tree)! - 1
      if (left) held.set(tree, left)
      else held.delete(tree)
      // An agent has been let into it: what was read before, or is being read now, says nothing of what it does.
      for (const [key, k] of known) if (key.startsWith(`${tree}\n`)) known.set(key, { ...k, at: -Infinity, job: null })
    }
  }
  const anyIn = async (folders: readonly (string | undefined)[], t: MadeTree): Promise<boolean> =>
    (await Promise.all(folders.map(async (f) => !!f && inside(await real(f), t.path)))).some(Boolean)
  const openIn = async (t: MadeTree, m: Machine): Promise<boolean> => anyIn((await m.list()).map((a) => a.folder), t)

  const stays = (text: string, line: string): Removed => ({ removed: false, text: `A munkafa megmarad: ${text}`, line: `The work tree stays: ${line}.` })
  const BUSY = stays('nyitva van benne egy ügynök. Előbb zárd be.', 'an agent is open in it')
  /** Every removal goes this way: nobody is on their way into it, and certainly nobody works in it. Not knowing is a no. */
  async function take(t: MadeTree, m: Machine, still: () => boolean, job: () => Promise<Removed>): Promise<Removed> {
    if (taken(t)) return BUSY
    leaving.add(t.path)
    try {
      if (await openIn(t, m)) return BUSY
      const there = await m.folders().then((all) => anyIn([...all, ...deps.terminals()], t)).catch((err: unknown) => { deps.log('blue: who works in a work tree', err) })
      if (there === undefined) return stays('most nem látszik biztosan, hogy senki nem dolgozik benne. Próbáld újra később.', 'it cannot be told now whether anyone works in it')
      if (there) return stays('nyitva van benne egy terminál. Előbb zárd be.', 'a terminal is open in it')
      return still() ? await job() : { removed: false, text: 'A munkafa megmarad.', line: 'The work tree stays: stopped.' }
    } finally {
      leaving.delete(t.path)
      known.delete(keyOf(t))
    }
  }
  async function clear(dir: string, m: Machine): Promise<Removed> {
    const tree = (await deps.trees.list()).find((t) => t.path === dir), job = (): Promise<Removed> => deps.trees.removeUntouched(dir)
    return tree ? take(tree, m, () => true, job) : job()
  }

  async function treeAt(folder: string): Promise<MadeTree | undefined> {
    const at = await real(folder.startsWith('~/') ? path.join(deps.env.HOME || homedir(), folder.slice(2)) : folder)
    return (await deps.trees.list()).find((t) => inside(at, t.path))
  }
  async function openAgent(m: Machine, o: Parameters<Machine['open']>[0], alive?: () => boolean, asks?: () => void): Promise<MachineAgent> {
    const tree = await treeAt(o.folder)
    return tree ? hold(tree.path, () => m.open({ ...o, from: o.from ?? originOf(tree) }, alive, asks)) : m.open(o, alive, asks)
  }

  /** Two quick clicks are one: the second gets the end of the first. */
  const going = new Map<string, Promise<void>>()
  function once(what: unknown[], job: () => Promise<void>): Promise<void> {
    const key = JSON.stringify(what)
    const under = going.get(key) ?? job().finally(() => going.delete(key))
    going.set(key, under)
    return under
  }
  const GONE = 'Ez a munkamenet már nincs meg.'
  const STOPPED = 'Közben kikapcsoltad a gép elérését, ezért nem indult el.'
  function taskOf(raw: unknown): string {
    const task = visible(cleanText(raw, 4000))
    if (!task) throw new UserError('Írd le, mi legyen a feladat.')
    return task
  }
  /** The machine speaks to BLUE; this is for the owner. */
  function notOpened(err: unknown): UserError {
    deps.log('blue: work', err)
    if (err instanceof UserError) return err
    const why = err instanceof Error ? err.message : ''
    if (err instanceof PanelLeft && why.includes('asks a question')) return new UserError('A panel megnyílt, de az ügynök előbb kérdez valamit, például hogy megbízol-e a mappában. Válaszolj neki a paneljében, aztán küldd el neki a feladatot.')
    if (notSure(err)) return new UserError('A panel megnyílt, de nem látom, hogy az ügynök megkapta-e a feladatot. Nézd meg a panelt a terminálodban, mielőtt újra elküldöd.')
    if (err instanceof PanelLeft) return new UserError('A panel megnyílt, de a feladat nem jutott el az ügynökhöz. Nézd meg a panelt a terminálodban.')
    if (why.startsWith('No tmux')) return new UserError('Nem fut tmux a gépeden. Indítsd el, és próbáld újra.')
    if (why.includes('memory')) return new UserError('Kevés a szabad memória a gépeden, ezért most nem indul új ügynök.')
    if (why.includes('open already')) return new UserError('Túl sok panel van már nyitva. Zárj be egyet, és próbáld újra.')
    return new UserError('Az ügynök nem indult el. Próbáld újra egy perc múlva.')
  }

  async function begin(project: { path: string }, task: string, kind: 'claude' | 'codex', m: Machine, alive: () => boolean): Promise<void> {
    const room = await deps.room(kind)
    if (!room.ok) throw new UserError(room.reason)
    const name = workName(task)
    const at = await stand(project.path)
    if (!at) throw new UserError('Ebben a projektben nem készíthető munkafa: nincs gitben, vagy még nincs benne commit.')
    const never = noTree(at)
    if (never) throw new UserError(`${never.text} Itt ezért nem indítható munkamenet.`)
    if (!alive()) throw new UserError(STOPPED)
    const tree = await deps.trees.create(project.path, name, undefined, kind, true).catch((err: unknown) => {
      deps.log('blue: tree', err)
      throw new UserError('Nem sikerült munkafát készíteni ehhez a projekthez.')
    })
    await openAgent(m, { kind, folder: placeIn(tree), name, task, from: project.path, owners: true }, alive).catch(async (err: unknown) => {
      // A panel that stays open needs its folder. Without one nobody was in the tree.
      if (!(err instanceof PanelLeft)) await clear(tree.path, m).catch((e: unknown) => deps.log('blue: tree', e))
      throw alive() ? notOpened(err) : new UserError(STOPPED)
    })
  }

  const treeOf = async (id: unknown): Promise<MadeTree | undefined> => (await deps.trees.list()).find((t) => workId(t) === id)
  /** An agent is on its way into it, or the tree is on its way out. */
  const taken = (t: MadeTree): boolean => held.has(t.path) || leaving.has(t.path) || !!deps.inUse?.(t.path)

  return {
    stand,
    open: openAgent,
    list,
    async working(agents) {
      const agentIn = await whoIn(agents)
      return (await deps.trees.list()).map(agentIn).filter((a) => a && stateOf(a) === 'working').length
    },
    treeAt,
    async find(id, m) {
      const tree = await treeOf(id)
      return tree ? { name: nameOf(tree), branch: short(tree.branch, 200), madeAt: tree.at ?? null, busy: taken(tree) || await openIn(tree, m), owners: tree.owners !== false } : null
    },
    async view(agents) {
      const opened = now() - viewedAt > LEFT_AFTER
      const [works, all] = await Promise.all([list(agents, WAIT_MS, true, opened ? KEEP_OPENING : KEEP_CLOSED), projects()])
      viewedAt = now()
      return { at: new Date().toISOString(), works: works.map((w) => w.work), projects: all.map(({ id, name }) => ({ id, name })) }
    },
    async start(o, m, alive) {
      const task = taskOf(o.task)
      const { kind } = o
      if (kind !== 'claude' && kind !== 'codex') throw new UserError('Claude Code vagy Codex indítható.')
      return once(['start', o.project, task, kind], async () => {
        const project = (await projects()).find((p) => p.id === o.project)
        if (!project) throw new UserError('Ez a projekt már nincs az appban.')
        await begin(project, task, kind, m, alive)
      })
    },
    async resume(id, raw, m, alive) {
      const task = taskOf(raw)
      return once(['resume', id, task], async () => {
        const tree = await treeOf(id)
        if (!tree || !existsSync(tree.path)) throw new UserError(GONE)
        if (taken(tree)) throw new UserError('Ebben a munkamenetben épp indul egy ügynök, vagy épp törlöd.')
        await hold(tree.path, async () => {
          if (await openIn(tree, m)) throw new UserError('Ebben a munkamenetben már nyitva van egy ügynök. Neki írj.')
          const kind = tree.kind === 'codex' ? 'codex' : 'claude'
          const room = await deps.room(kind)
          if (!room.ok) throw new UserError(room.reason)
          const at = placeIn(tree)
          await m.open({ kind, folder: existsSync(at) ? at : tree.path, name: cleanName(nameOf(tree)) || 'Munka', task, from: originOf(tree), owners: true }, alive)
        }).catch((err: unknown) => { throw alive() ? notOpened(err) : new UserError(STOPPED) })
      })
    },
    async remove(id, m, still = () => true, o = {}) {
      const tree = await treeOf(id)
      if (!tree) return null
      if (o.blue && tree.owners !== false) return stays('nem BLUE indította, ezért csak te törölheted.', 'BLUE did not start it, so only the owner removes it')
      return take(tree, m, still, () => deps.trees.remove(tree.path, o.lost))
    },
    clear
  }
}
