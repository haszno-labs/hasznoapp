// Which step of an approved plan may start now. The yes covers exactly the shown steps, also those that start later, but
// only while it is fresh: after a phone message or shop data came in, or after twelve hours, the rest needs a new one. A step
// that waits for others starts only when the app's own check of each of them passed. While a card is before the owner nothing
// new starts. The yes is not kept over a restart, so a restart never starts a step: what plan-store.ts kept of the plan goes on
// only after a new one.
import { whyOf } from './sent'
import type { BluePlanStep, BlueRun } from '../../types'

export const YES_MS = 12 * 3_600_000
/** A step that found no room is tried again this often. */
export const ROOM_RETRY_MS = 30_000

type Plan = NonNullable<BlueRun['plan']>

/** The step cannot start on what is there now; the owner decides. The message is for the owner. */
export class Unsettled extends Error { constructor(message: string, /** What the yes lets through: only the uncommitted changes the message names. */ readonly anyway = false) { super(message) } }

export interface PlanDeps {
  plan(): Plan | null
  setPlan(plan: Plan): void
  /** Goes up when everything under way is dropped (stop, switch off). */
  era(): number
  now(): number
  /** Goes up when a phone message or shop data comes in. */
  strange(): number
  /** BLUE still leads this run. */
  leads(): boolean
  /** plan: only the plan of its account is used up, so a step on another one may still start. */
  room(step: BluePlanStep, pending: number): Promise<{ ok: boolean; plan?: true }>
  /** Opens the step's agent, or gives the task to the free one it names, and follows it; the task must not be given once alive() is false. Returns the agent's id.
   *  before: the steps it waited for. anyway: the owner's new yes covers the uncommitted changes there. */
  open(step: BluePlanStep, alive: () => boolean, on: { before: BluePlanStep[]; anyway: boolean }): Promise<string>
  /** Its agent is about to be opened, or (null) that is over. false: this could not be written down, so a crash now could open a second one later. */
  opening?(step: number | null): boolean
  /** A step could not be started. */
  failed(name: string, err: unknown): Promise<void>
  note(text: string): void
  told(text: string): Promise<void>
  /** Puts a card before the owner: a new yes for the steps that are left. */
  ask(title: string, why: string, steps: BluePlanStep[]): void
  /** Takes that card away. */
  unask(): void
}

export interface PlanRunner {
  /** The owner said yes; the plan is on the run already. Returns "name, id …" of those started at once. */
  start(title: string, steps: BluePlanStep[]): Promise<string[]>
  /** The app was started again: the steps that wait stand behind a card at once, whatever was allowed before. */
  resume(title: string, steps: BluePlanStep[], why: string): Promise<void>
  /** Starts what may start now. */
  advance(): Promise<void>
  /** The owner's new yes: also for what could not be checked so far. */
  renew(): Promise<void>
  /** The agent was given new work: no yes covers how that ends. */
  again(agent: string): void
  /** What has not started never will. */
  abandon(): void
  drop(): void
}

interface Flow {
  title: string; steps: BluePlanStep[]; era: number
  /** When the yes was given, and what had come in by then. */ at: number; strange: number
  /** Unchecked steps the owner's new yes let through, and those the card before the owner names. */ passed: Set<number>; named: Set<number>
  /** Given before the app was started again, so it covers nothing. */ old: string | null
  asked: boolean; started: string[]; timer: NodeJS.Timeout | null
  /** The owner said no, or the card ran out: not even a step that is being opened gets its task. */ dead: boolean
  /** Steps held up by uncommitted changes, and those the owner's new yes lets start all the same. */ unsettled: Set<number>; anyway: Set<number>
}

export function createPlan(deps: PlanDeps): PlanRunner {
  let flow: Flow | null = null
  /** One at a time: two looks must not start the same step. */
  let job: Promise<void> = Promise.resolve()

  const current = (f: Flow): boolean => flow === f && !f.dead && f.era === deps.era()
  const stale = (f: Flow): string | null => f.old ? f.old : deps.now() - f.at > YES_MS ? 'A jóváhagyásod 12 óránál régebbi.'
    : deps.strange() !== f.strange ? 'A jóváhagyásod óta telefonos üzenet vagy bolti adat érkezett.' : null
  function setStep(i: number, to: Partial<Plan['steps'][number]>): void {
    const plan = deps.plan()
    if (plan) deps.setPlan({ ...plan, steps: plan.steps.map((s, at) => at === i ? { ...s, ...to } : s) })
  }
  const stopTimer = (f: Flow): void => { if (f.timer) clearTimeout(f.timer); f.timer = null }

  const retryRoom = (f: Flow): void => {
    stopTimer(f)
    f.timer = setTimeout(() => { void advance().catch(() => undefined) }, ROOM_RETRY_MS)
    f.timer.unref()
  }

  /** What stands behind a step that failed, or whose check found a problem, never starts. */
  async function stopBehind(f: Flow): Promise<void> {
    const plan = deps.plan()
    if (!plan) return
    const lost: string[] = []
    const steps = [...plan.steps]
    // A step waits only for earlier ones, so one pass is enough.
    steps.forEach((s, i) => {
      if (s.state !== 'waiting' || !(f.steps[i]?.after ?? []).some((n) => steps[n]?.state === 'failed' || (steps[n]?.state === 'done' && steps[n].check?.ok === false))) return
      steps[i] = { ...s, state: 'failed' }
      lost.push(s.name)
    })
    if (!lost.length) return
    deps.setPlan({ ...plan, steps })
    for (const name of lost) deps.note(`Nem indul el: ${name}`)
    await deps.told(`A terv ezen lépései nem indulnak el, mert az előttük lévő lépés nem sikerült vagy nem ment át az ellenőrzésen: ${lost.join(', ')}.`)
  }

  async function hold(f: Flow, why: string): Promise<void> {
    const plan = deps.plan()
    if (f.asked || !plan) return
    const left = f.steps.filter((_s, i) => plan.steps[i]?.state === 'waiting')
    if (!left.length) return
    // The yes lets through only what the card names; a step that ends unchecked later gets a card of its own.
    f.named = new Set(f.steps.flatMap((s, i) => plan.steps[i]?.state === 'waiting' ? s.after ?? [] : [])
      .filter((n) => plan.steps[n]?.state === 'done' && typeof plan.steps[n].check?.ok !== 'boolean' && !f.passed.has(n)))
    if (f.named.size) why += ` Nincs ellenőrizve: ${[...f.named].map((n) => f.steps[n].name).join(', ')}. Ha igent mondasz, az erre épülő lépések így is elindulnak.`
    f.asked = true
    deps.ask(f.title, why, left.map(({ after: _after, ...s }) => s))
    await deps.told(`A terv ezen lépései várnak: ${left.map((s) => s.name).join(', ')}. ${why} A tulajdonos új igene kell: kérdezd meg szavakkal (tell_owner); a kártya már előtte van. Ne indítsd el őket magad.`)
  }

  async function pass(): Promise<void> {
    const f = flow
    if (!f || !current(f)) return
    stopTimer(f)
    if (!deps.leads()) return abandon()
    let opened = 0
    /** Steps whose account has nothing left; the others need not wait for them. */
    const spent = new Set<number>()
    while (current(f)) {
      await stopBehind(f)
      const plan = deps.plan()
      if (!plan || !current(f)) return
      if (f.asked) break
      const done = (n: number): boolean => plan.steps[n]?.state === 'done'
      const through = (n: number): boolean => done(n) && (plan.steps[n].check?.ok === true || (plan.steps[n].check?.ok !== false && f.passed.has(n)))
      const waits = (i: number): number[] => f.steps[i]?.after ?? []
      const i = plan.steps.findIndex((s, at) => s.state === 'waiting' && !spent.has(at) && waits(at).every(through))
      if (i < 0) {
        if (plan.steps.some((s, at) => s.state === 'waiting' && !spent.has(at) && waits(at).every(done))) await hold(f, 'Az előző lépés munkáját az app nem tudta ellenőrizni.')
        break
      }
      const old = stale(f)
      if (old) { await hold(f, old); break }
      const step = f.steps[i]
      const room = await deps.room(step, opened)
      if (!current(f)) return
      if (stale(f)) continue
      if (!room.ok) {
        retryRoom(f)
        if (room.plan) { spent.add(i); continue }
        break
      }
      try {
        if (deps.opening?.(i) === false) throw new Unsettled(`Nem tudom elmenteni, hol tart a terv, ezért a(z) ${step.name} most nem indul el. Nézd meg, van-e szabad hely a gépen.`)
        const id = await deps.open(step, () => current(f) && !stale(f), { before: waits(i).map((n) => f.steps[n]), anyway: f.anyway.has(i) })
        if (!current(f)) return
        setStep(i, { agent: id, state: 'working' })
        // Only now: a crash in between must not leave a step that looks as if it had never begun.
        deps.opening?.(null)
        f.started.push(`${step.name}, id ${id}`)
        if (!step.agent) opened++
      } catch (err) {
        if (!current(f)) return
        // Stopped because the yes no longer holds: it waits for a new one.
        if (stale(f)) { deps.opening?.(null); continue }
        // Memory can fall between the initial check and the serialized tmux opening.
        if (whyOf(err) === 'room') {
          // Nothing was opened.
          deps.opening?.(null)
          retryRoom(f)
          break
        }
        if (err instanceof Unsettled) {
          deps.opening?.(null)
          // A yes about anything else says nothing of changes the owner has not read of.
          if (err.anyway) f.unsettled.add(i)
          await hold(f, err.message)
          break
        }
        setStep(i, { state: 'failed' })
        deps.opening?.(null)
        await deps.failed(step.name, err)
      }
    }
    if (current(f) && f.asked && !deps.plan()?.steps.some((s) => s.state === 'waiting')) {
      f.asked = false
      deps.unask()
    }
  }

  function advance(): Promise<void> {
    const next = job.then(pass)
    job = next.catch(() => undefined)
    return next
  }
  function abandon(): void {
    const f = flow
    if (!f) return
    f.dead = true
    stopTimer(f)
    const plan = deps.plan()
    if (plan?.steps.some((s) => s.state === 'waiting')) deps.setPlan({ ...plan, steps: plan.steps.map((s) => s.state === 'waiting' ? { ...s, state: 'failed' as const } : s) })
    if (f.asked) { f.asked = false; deps.unask() }
  }
  function drop(): void {
    if (flow) stopTimer(flow)
    flow = null
    job = Promise.resolve()
  }

  const begin = (title: string, steps: BluePlanStep[], old: string | null): Flow =>
    flow = { title, steps, era: deps.era(), at: deps.now(), strange: deps.strange(), passed: new Set(), named: new Set(), old, asked: false, started: [], timer: null, dead: false, unsettled: new Set(), anyway: new Set() }

  return {
    async start(title, steps) {
      drop()
      const f = begin(title, steps, null)
      await advance()
      return f.started
    },
    resume(title, steps, why) {
      drop()
      const f = begin(title, steps, why)
      const next = job.then(async () => {
        if (!current(f)) return
        if (!deps.leads()) return abandon()
        await stopBehind(f)
        if (current(f)) await hold(f, why)
      })
      job = next.catch(() => undefined)
      return next
    },
    advance,
    renew() {
      const f = flow
      if (!f) return Promise.resolve()
      Object.assign(f, { at: deps.now(), strange: deps.strange(), old: null, asked: false })
      for (const i of f.unsettled) f.anyway.add(i)
      f.unsettled.clear()
      for (const i of f.named) f.passed.add(i)
      f.named.clear()
      return advance()
    },
    again(agent) {
      const i = deps.plan()?.steps.findIndex((s) => s.agent === agent) ?? -1
      flow?.passed.delete(i)
      flow?.named.delete(i)
    },
    abandon,
    drop
  }
}
