// The pull requests of a run, for the owner's phone. Three things make one the run's own: the owner let BLUE merge it; it
// stands on the branch of a folder BLUE gave work in and has changed since; or BLUE or an agent of its team wrote down its
// full address, and it is from such a branch or was opened since the run began. A mere mention is not enough. Names come from agents, so only a repository that a folder of this computer has as its origin is asked
// about. All of it runs beside the sync: what GitHub does not tell stays as it was, or is not there.
import type { BluePull, BlueRun } from '../../types'

/** The phone gets so many, the newest last. */
export const PULLS_SENT = 10
const PULLS_KEPT = 40
/** Of the addresses written down, so many of the newest are asked about. */
const NAMED_MAX = 30
/** The folders worked in last; the older ones have stopped changing. */
const FOLDERS_MAX = 12
/** How often the open ones are asked about while the run goes on. */
export const PULLS_MS = 60_000
/** Asked so lately, one is not asked about again because of a mere message. */
const FRESH_MS = 30_000
/** After the end of the run the open ones are asked about this seldom, for this long: the owner may merge one later. */
const SLOW_MS = 10 * 60_000
const SLOW_FOR_MS = 24 * 3_600_000
/** So often a look that failed is tried again after the end of the run. */
const RETRIES_MAX = 10
/** Branches everybody's work goes into: a pull request from one is not the work of one agent. */
const SHARED = /^(?:main|master|trunk|develop|development|dev|staging)$/i
const ORIGINS_MS = 10 * 60_000
const LINES_MAX = 10_000_000
const FILES_MAX = 100_000
/** What the server takes as a repository. */
const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/
const ADDRESS = /https:\/\/github\.com\/([A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100})\/pull\/([1-9]\d{0,7})(?![A-Za-z0-9])/g
const STATES = new Set(['open', 'draft', 'merged', 'closed'])

const count = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max
export function isPull(v: unknown): v is BluePull {
  const p = v as BluePull | null
  return typeof p === 'object' && p !== null && typeof p.repo === 'string' && REPO.test(p.repo) && count(p.number, 99_999_999) && p.number > 0 && typeof p.title === 'string' && p.title.length <= 200
    && STATES.has(p.state) && count(p.additions, LINES_MAX) && count(p.deletions, LINES_MAX) && count(p.files, FILES_MAX)
}
/** What was saved, field by field. */
export const parsePulls = (v: unknown): BluePull[] => (Array.isArray(v) ? v : []).filter(isPull).slice(-PULLS_KEPT)
  .map(({ repo, number, title, state, additions, deletions, files }) => ({ repo, number, title, state, additions, deletions, files }))

const keyOf = (repo: string, number: number): string => `${repo.toLowerCase()}#${number}`
/** The last thing written into it; there is no time of its end. */
const endOf = (run: BlueRun): number => Math.max(Date.parse(run.createdAt), Date.parse(run.messages.at(-1)?.at ?? run.createdAt))
const isOpen = (p: BluePull): boolean => p.state === 'open' || p.state === 'draft'

/** Those whose full address BLUE or one of its workers wrote down, the last named last. Never the owner's or the app's words. */
export function namedPulls(run: Pick<BlueRun, 'agents' | 'messages'>): { repo: string; number: number }[] {
  const team = new Set(run.agents.map((a) => a.id))
  const named = new Map<string, { repo: string; number: number }>()
  for (const m of run.messages) {
    if (!team.has(m.from)) continue
    for (const { 0: whole, 1: repo, 2: n, index } of m.text.matchAll(ADDRESS)) {
      // Texts are cut at whole thousands, and half a number is another pull request.
      if (index + whole.length === m.text.length && m.text.length % 1000 === 0) continue
      const key = keyOf(repo!, Number(n))
      named.delete(key)
      named.set(key, { repo: repo!, number: Number(n) })
    }
  }
  return [...named.values()].slice(-NAMED_MAX)
}

/** main: the repository's default branch, when git knows it here. */
export interface Place { repo: string | null; branch: string | null; main?: string | null }
/** branch: null for one from a fork. created: in milliseconds. */
export interface Counted { pull: BluePull; branch: string | null; created: number }
/** What repo.ts knows of folders and of GitHub. */
export interface PullSource {
  place(folder: string): Promise<Place | null>
  /** Null: there is no such pull request, or it cannot be seen. Throws when GitHub gave no answer. */
  counted(repo: string, number: number): Promise<Counted | null>
  onBranch(repo: string, branch: string, since: number): Promise<BluePull[]>
}
export interface PullsDeps {
  run(): BlueRun | null
  /** The phone is switched on and may see the pull requests; without that nobody is asked. */
  on(): boolean
  /** The phone is linked right now. */
  linked(): boolean
  source(): Promise<PullSource>
  /** Folders of the computer whose origins count as the owner's. */
  folders(): Promise<string[]>
  save(pulls: BluePull[]): void
  now(): number
  log(message: string, err?: unknown): void
}
export interface Pulls {
  /** BLUE gave this agent work in this folder. */
  works(folder: string, agent?: string): void
  /** The agent has stopped: its folder is looked at even when that was done just now. */
  stopped(agent: string): void
  /** The owner let BLUE merge it, and it was merged. */
  merged(repo: string, number: number): void
  /** Looks for new ones and at the open ones. force: the run ended, so also at those asked about just now. */
  look(force?: boolean): void
  /** The regular look: at the open ones only; seldom once the run is over. It also tries again what failed. */
  tick(): void
}

/** branches: those the folder has been on. due: looked at next time in any case. */
interface Work { since: number; at: Place | null; branches: Set<string>; agents: Set<string>; due: boolean }
interface Memory {
  run: string
  folders: Map<string, Work>
  merged: Map<string, { repo: string; number: number }>
  asked: Map<string, number>
  none: Set<string>
  /** Mentioned, but not the run's own as far as is known: its branch may still become one of a folder worked in. */
  strangers: Map<string, Counted>
  /** To be asked about whenever that was last. */
  urgent: Set<string>
  /** GitHub gave no answer the last time, how often it was tried again since, and when it is next. */
  failed: boolean
  retries: number
  retryAt: number
  /** The last regular look at the open ones. */
  lookedAt: number
}

export function createPulls(deps: PullsDeps): Pulls {
  let memory: Memory | null = null
  const origins = new Map<string, { at: number; repo: string | null }>()
  let busy = false
  let next: { all: boolean; force: boolean } | null = null

  function mine(): Memory | null {
    const id = deps.run()?.id
    if (id === undefined) return null
    return memory?.run === id ? memory : memory = { run: id, folders: new Map(), merged: new Map(), asked: new Map(), none: new Set(), strangers: new Map(), urgent: new Set(), failed: false, retries: 0, retryAt: 0, lookedAt: -Infinity }
  }

  /** The name as the origin of one of these folders has it, or null. */
  async function known(source: PullSource, name: string, folders: readonly string[]): Promise<string | null> {
    for (const folder of folders) {
      let o = origins.get(folder)
      if (!o || deps.now() - o.at > ORIGINS_MS) origins.set(folder, o = { at: deps.now(), repo: (await source.place(folder).catch(() => null))?.repo ?? null })
      if (o.repo?.toLowerCase() === name.toLowerCase()) return o.repo
    }
    return null
  }

  async function round(m: Memory, all: boolean, force: boolean): Promise<void> {
    const alive = (): boolean => deps.on() && deps.run()?.id === m.run
    const source = await deps.source()
    const found = new Map<string, BluePull>()
    /** The repositories GitHub gave no answer about: the rest of theirs would only wait for the same. The others are asked. */
    const down = new Set<string>()
    const due = (repo: string, key: string, now = false): boolean => {
      if (down.has(repo.toLowerCase()) || !alive() || (!force && !now && deps.now() - (m.asked.get(key) ?? -Infinity) < FRESH_MS)) return false
      m.asked.set(key, deps.now())
      return true
    }
    const fail = (repo: string, err: unknown): void => { down.add(repo.toLowerCase()); deps.log('blue: pulls', err) }
    const take = (p: BluePull): void => { if (isPull(p)) found.set(keyOf(p.repo, p.number), p) }
    const branchOf = (p: Place | null): string => p?.repo && p.branch ? `${p.repo.toLowerCase()}@${p.branch}` : ''
    const shared = (p: Place): boolean => !p.branch || SHARED.test(p.branch) || p.branch === p.main
    const began = Date.parse(deps.run()?.createdAt ?? '')
    const ours = (c: Counted): boolean => c.created >= began || (c.branch !== null && [...m.folders.values()].some((w) => w.branches.has(branchOf({ repo: c.pull.repo, branch: c.branch }))))
    /** certain: it is the run's own already. */
    async function ask(repo: string, number: number, certain: boolean): Promise<void> {
      const key = keyOf(repo, number)
      if (found.has(key) || m.none.has(key) || !due(repo, key, m.urgent.has(key))) return
      try {
        const c = await source.counted(repo, number)
        m.urgent.delete(key)
        if (!c) m.none.add(key)
        else if (certain || ours(c)) take(c.pull)
        else m.strangers.set(key, c)
      } catch (err) { fail(repo, err) }
    }

    /** Several folders may stand on one branch: it is asked about once, from the earliest start. */
    const branches = new Map<string, { repo: string; branch: string; since: number; now: boolean; works: Work[] }>()
    if (all) for (const [folder, work] of m.folders) {
      // A work tree that is gone by now: its last known branch still tells.
      const at = await source.place(folder).catch(() => null)
      if (at?.branch) work.at = at
      if (!work.at?.repo || !REPO.test(work.at.repo) || !work.at.branch || shared(work.at)) { work.due = false; continue }
      const { repo, branch } = work.at, key = branchOf(work.at), same = branches.get(key)
      work.branches.add(key)
      branches.set(key, { repo, branch, since: Math.min(work.since, same?.since ?? Infinity), now: work.due || same?.now === true, works: [...same?.works ?? [], work] })
    }
    for (const [key, b] of branches) {
      if (!due(b.repo, key, b.now)) continue
      // An agent that stops during the question makes its folder due again.
      for (const w of b.works) w.due = false
      try { for (const p of await source.onBranch(b.repo, b.branch, b.since)) take(p) } catch (err) { fail(b.repo, err); for (const w of b.works) w.due = true }
    }
    const have = deps.run()?.pulls ?? []
    for (const p of have.slice(-PULLS_SENT)) if (isOpen(p)) await ask(p.repo, p.number, true)
    if (all && alive()) {
      const keys = new Set(have.map((p) => keyOf(p.repo, p.number)))
      for (const [key, c] of m.strangers) if (ours(c)) { m.strangers.delete(key); m.urgent.add(key) }
      const fresh = namedPulls(deps.run()!).filter((p) => !keys.has(keyOf(p.repo, p.number)) && !m.strangers.has(keyOf(p.repo, p.number)))
      const folders = fresh.length ? [...new Set([...m.folders.keys(), ...await deps.folders()])] : []
      for (const p of fresh) {
        const repo = await known(source, p.repo, folders)
        if (repo && REPO.test(repo)) await ask(repo, p.number, false)
      }
      for (const [key, p] of m.merged) if (!keys.has(key)) await ask(p.repo, p.number, true)
    }
    if (down.size) m.failed = true
    else if (all) Object.assign(m, { failed: false, retries: 0, retryAt: 0 })
    if (!found.size || !alive()) return
    const old = deps.run()?.pulls ?? []
    const list = [...old.map((p) => {
      const key = keyOf(p.repo, p.number), now = found.get(key)
      found.delete(key)
      return now ?? p
    }), ...found.values()].slice(-PULLS_KEPT)
    if (JSON.stringify(list) !== JSON.stringify(old)) deps.save(list)
  }

  function go(all: boolean, force: boolean): void {
    const m = mine()
    if (!m || !deps.on()) return
    if (busy) { next = { all: all || next?.all === true, force: force || next?.force === true }; return }
    busy = true
    void round(m, all, force).catch((err) => deps.log('blue: pulls', err)).finally(() => {
      busy = false
      const then = next
      next = null
      if (then) go(then.all, then.force)
    })
  }

  return {
    works(folder, agent) {
      const m = mine()
      if (!m) return
      const work: Work = m.folders.get(folder) ?? { since: deps.now(), at: null, branches: new Set(), agents: new Set(), due: true }
      if (agent !== undefined) work.agents.add(agent)
      // The one worked in last stands last.
      m.folders.delete(folder)
      m.folders.set(folder, work)
      while (m.folders.size > FOLDERS_MAX) m.folders.delete(m.folders.keys().next().value!)
    },
    stopped(agent) {
      const m = mine()
      if (m) for (const w of m.folders.values()) if (w.agents.has(agent)) w.due = true
      go(true, false)
    },
    merged(repo, number) {
      const m = mine(), key = keyOf(repo, number)
      if (!m) return
      m.merged.set(key, { repo, number })
      m.urgent.add(key)
      m.strangers.delete(key)
      go(true, false)
    },
    look: (force = false) => go(true, force),
    tick() {
      const run = deps.run(), m = mine()
      if (!run || !m || run.state === 'stopped') return
      const open = run.pulls?.slice(-PULLS_SENT).some(isOpen) === true
      const now = deps.now(), over = run.state !== 'running'
      if (over && (!deps.linked() || now - endOf(run) > SLOW_FOR_MS)) return
      // A minute later, then ever less often: a repository gh may not see fails every time.
      if (m.failed && now >= m.retryAt && (!over || m.retries < RETRIES_MAX)) {
        m.retryAt = now + Math.min(SLOW_MS, PULLS_MS * 2 ** m.retries++)
        return go(true, true)
      }
      if (open && (!over || now - m.lookedAt >= SLOW_MS)) { m.lookedAt = now; go(false, true) }
    }
  }
}
