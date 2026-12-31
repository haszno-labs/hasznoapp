// Who had which task: BLUE's webshop workers, the computer's agents it gave work, and the owner's other agents seen at work.
// finish_run waits for those of BLUE; the phone gets what has ended (what still works it sees in far.ts). Names, projects and
// accounts go by the same switches as the panels do; a path never goes.
import { randomUUID } from 'node:crypto'
import type { BlueRun, BlueTask } from '../../types'
import { KIND, LOOKS_MS } from './far'
import type { MachineAgent } from './machine'
import { accountName, outwardName } from './outward'

/** One that has ended, as the phone gets it. since: absent when it was at work already before anyone looked. */
export interface DoneTask { id: string; name: string; kind?: MachineAgent['kind']; account?: string; project?: string; state: 'done' | 'stopped' | 'failed'; since?: string; endedAt: string }
export const DONE_SENT = 20
const TASKS_KEPT = 60
/** At rest, gone or at work again counts only when two looks in a row say so: a screen in motion can look like either. */
const LOOKS = 2

export const isOver = (t: Pick<BlueTask, 'endedAt'>): boolean => t.endedAt !== null
/** The name of a folder, never the way to it. */
export const folderName = (folder: string | undefined): string | null => folder ? /([^/\\]+)[/\\]*$/.exec(folder)?.[1]?.replace(/^~$/, '') || null : null
/** So many at most, oldest first. One at work never gives way to one that has ended. */
export function pick<T extends Pick<BlueTask, 'startedAt' | 'endedAt'>>(list: readonly T[], max: number): T[] {
  const byStart = [...list].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))
  const open = byStart.filter((t) => !isOver(t)).slice(-max)
  const room = max - open.length
  const over = room > 0 ? byStart.filter(isOver).slice(-room) : []
  return byStart.filter((t) => open.includes(t) || over.includes(t))
}

const same = (t: Pick<BlueTask, 'agent' | 'pid'>, a: Pick<MachineAgent, 'id' | 'pid'>): boolean => t.agent === a.id && (t.pid === undefined || a.pid === undefined || t.pid === a.pid)
/** null: at rest. */
function stateOf(a: MachineAgent, asking: ReadonlySet<string>): BlueTask['state'] | null {
  if (asking.has(a.id) || a.state === 'question' || a.state === 'permission') return 'waiting'
  if (a.state === 'working' || a.state === 'running' || a.state === 'queued') return 'working'
  if (a.kind !== 'worker') return null
  return a.state === 'done' ? 'done' : a.state === 'stopped' ? 'stopped' : 'failed'
}
const live = (s: BlueTask['state'] | null): s is 'working' | 'waiting' => s === 'working' || s === 'waiting'

export interface TasksDeps { run(): BlueRun | null; save(tasks: BlueTask[]): void; now(): number }
type Work = Pick<BlueTask, 'standalone' | 'agent' | 'kind' | 'name' | 'program' | 'account' | 'project' | 'own'> & { pid?: number }
export interface Tasks {
  /** New work. */
  start(work: Work): void
  /** More work for the same one: its task goes on, or is a new one when it had none. */
  again(work: Work): void
  over(agent: string, state: 'done' | 'stopped' | 'failed'): void
  /** What a worker of the webshop does now. */
  worker(agent: string, state: string): void
  /** Whether the agent of the computer has work of BLUE that is not over. */
  works(agent: string): boolean
  /** The computer's agents as they stand now; looks must be seconds apart. followed: their end is told by over(). */
  seen(agents: readonly MachineAgent[], asking: ReadonlySet<string>, followed: (agent: string) => boolean): void
  /** The owner stopped it: however it ends now, that is not "done". */
  halted(agent: string): void
  /** What has ended, the newest first. run: BLUE's own too. panels: the phone may see the computer's agents. words: …and their names. kept: BLUE's own names stay here too. */
  done(o: { run: boolean; panels: boolean; words: boolean; kept: boolean }): DoneTask[]
}
export const workOf = (a: MachineAgent, more: { name?: string; folder?: string; account?: string } = {}): Work => ({
  agent: a.id, ...(a.pid !== undefined ? { pid: a.pid } : {}), kind: 'computer', name: more.name ?? (a.title.replace(/^[^\p{L}\p{N}[~/\\.]+/u, '') || KIND[a.kind]), program: KIND[a.kind],
  account: a.account ?? more.account ?? null, project: folderName(more.folder ?? a.folder), own: a.own === true
})

export function createTasks(deps: TasksDeps): Tasks {
  /** The owner's other agents, only while the app runs. */
  let others: BlueTask[] = []
  let of: string | undefined
  /** Those of them whose beginning nobody saw. */
  let unseen = new Set<string>(), looked = -Infinity
  const stopped = new Set<string>()
  /** How many looks in a row said that a task stands otherwise than it is written. */
  const looks = new Map<string, { what: string; n: number }>()

  const iso = (): string => new Date(deps.now()).toISOString()
  const mine = (): BlueTask[] => deps.run()?.tasks ?? []
  const last = (list: readonly BlueTask[], agent: string): BlueTask | undefined => list.filter((t) => t.agent === agent).at(-1)
  const made = (w: Work): BlueTask => ({ ...w, id: randomUUID(), state: 'working', startedAt: iso(), endedAt: null })
  const save = (list: BlueTask[]): void => { if (deps.run()) deps.save(pick(list, TASKS_KEPT)) }
  const change = (id: string, to: Partial<BlueTask>): void => save(mine().map((t) => t.id === id ? { ...t, ...to } : t))
  const ended = (state: BlueTask['state'], agent: string): Partial<BlueTask> => ({ state: stopped.delete(agent) && state === 'done' ? 'stopped' : state, endedAt: iso() })
  const twice = (id: string, what: string): boolean => {
    const before = looks.get(id), n = before?.what === what ? before.n + 1 : 1
    if (n >= LOOKS) { looks.delete(id); return true }
    looks.set(id, { what, n })
    return false
  }
  function start(w: Work): void {
    stopped.delete(w.agent)
    const t = last(mine(), w.agent)
    others = others.filter((o) => isOver(o) || !same(o, { id: w.agent, pid: w.pid }))
    if (t && !isOver(t) && same(t, { id: w.agent, pid: w.pid })) return change(t.id, { ...w, state: 'working' })
    // Its panel's number belongs to somebody else by now.
    save([...mine().map((x) => x.agent === w.agent && !isOver(x) ? { ...x, ...ended('stopped', w.agent) } : x), made(w)])
  }
  /** What the task becomes after this look, or null for no change. a: undefined when the agent is not there. */
  function next(t: BlueTask, a: MachineAgent | undefined, asking: ReadonlySet<string>, followed: boolean): Partial<BlueTask> | null {
    const s = a ? stateOf(a, asking) : null
    if (isOver(t)) return null
    const known = a?.account && a.account !== t.account ? { account: a.account } : {}
    if (live(s)) {
      looks.delete(t.id)
      return s !== t.state || known.account ? { ...known, state: s } : null
    }
    if (!followed && (s !== null || twice(t.id, a ? 'rest' : 'gone'))) return { ...known, ...ended(s ?? (a ? 'done' : 'stopped'), t.agent) }
    return known.account ? known : null
  }

  return {
    start,
    again(w) {
      stopped.delete(w.agent)
      const t = last(mine(), w.agent)
      if (!t || !same(t, { id: w.agent, pid: w.pid })) return start(w)
      others = others.filter((o) => isOver(o) || !same(o, { id: w.agent, pid: w.pid }))
      if (isOver(t)) change(t.id, { state: 'working', startedAt: iso(), endedAt: null })
    },
    over(agent, state) {
      const t = last(mine(), agent)
      if (t && !isOver(t)) change(t.id, ended(state, agent))
    },
    worker(agent, state) {
      const t = last(mine(), agent)
      if (!t) return
      const to = state === 'working' ? 'working' : state === 'waiting' || state === 'idle' ? 'waiting' : state === 'done' ? 'done' : state === 'blocked' ? 'failed' : 'stopped'
      if (live(to) ? to === t.state : isOver(t)) return
      // It has reported, and got new work.
      change(t.id, live(to) ? { state: to, ...(isOver(t) ? { startedAt: iso(), endedAt: null } : {}) } : ended(to, agent))
    },
    works: (agent) => { const t = last(mine(), agent); return !!t && t.kind === 'computer' && !isOver(t) },
    seen(agents, asking, followed) {
      const list = mine(), blind = deps.now() - looked > LOOKS_MS
      looked = deps.now()
      const newest = (t: BlueTask): boolean => last(list, t.agent) === t
      const after = list.map((t) => {
        if (t.kind !== 'computer' || !newest(t)) return t
        const to = next(t, agents.find((a) => same(t, a)), asking, followed(t.agent))
        return to ? { ...t, ...to } : t
      })
      if (after.some((t, i) => t !== list[i])) save(after)
      if (of !== deps.run()?.id) others = others.filter((t) => !isOver(t))
      of = deps.run()?.id
      /** At BLUE's work, or so lately that this look may be from before its end: then only the second one counts. After that it is at work of the owner's own. */
      const ours = (a: MachineAgent): boolean => {
        const its = list.filter((t) => t.kind === 'computer' && same(t, a))
        return its.some((t) => !isOver(t)) || (its.length > 0 && !twice(`later ${a.id}`, 'busy'))
      }
      others = others.map((t) => {
        if (isOver(t)) return t
        const a = agents.find((x) => same(t, x))
        const to = next(t, a, asking, false)
        // Its title says what it is doing now.
        return { ...t, ...(a && live(stateOf(a, asking)) ? { name: workOf(a).name } : {}), ...to }
      })
      for (const a of agents) {
        const s = stateOf(a, asking)
        if (!live(s)) looks.delete(`later ${a.id}`)
        // One that only stands there is no task.
        if (live(s) && !others.some((t) => !isOver(t) && same(t, a)) && !ours(a)) {
          const t = { ...made(workOf(a)), state: s }
          if (blind) unseen.add(t.id)
          others.push(t)
        }
      }
      others = pick(others, TASKS_KEPT)
      unseen = new Set(others.filter((t) => unseen.has(t.id)).map((t) => t.id))
    },
    halted: (agent) => { stopped.add(agent) },
    done({ run, panels, words, kept }) {
      return [...run ? mine() : [], ...others].filter((t) => isOver(t) && (panels || t.kind === 'webshop'))
        .sort((a, b) => Date.parse(b.endedAt!) - Date.parse(a.endedAt!)).slice(0, DONE_SENT).map((t): DoneTask => {
          const its = t.kind === 'webshop' ? !kept : words
          const kind = (Object.keys(KIND) as MachineAgent['kind'][]).find((k) => KIND[k] === t.program)
          const account = words ? accountName(t.account) : null, project = its ? outwardName(t.project, 80) : null
          return {
            id: t.id, name: (its && outwardName(t.name, 80)) || (t.kind === 'webshop' ? 'Ügynök' : t.program ?? 'Ügynök'), ...(kind ? { kind } : {}), ...(account ? { account } : {}), ...(project ? { project } : {}),
            state: t.state as DoneTask['state'], ...(unseen.has(t.id) ? {} : { since: t.startedAt }), endedAt: t.endedAt!
          }
        })
    }
  }
}
