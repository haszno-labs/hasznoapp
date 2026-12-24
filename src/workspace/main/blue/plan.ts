// Which step of an approved plan may start now. The yes covers exactly the shown steps, also those that start later, but
// only while it is fresh: after a phone message or shop data came in, or after twelve hours, the rest needs a new one. A step
// that waits for others starts only when the app's own check of each of them passed. Nothing of this is kept over a restart,
// so a restart never starts a step.
import type { BluePlanStep, BlueRun } from '../../types'

export const YES_MS = 12 * 3_600_000
/** A step that found no room is tried again this often. */
export const ROOM_RETRY_MS = 30_000

type Plan = NonNullable<BlueRun['plan']>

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
  room(program: BluePlanStep['program'], pending: number): Promise<{ ok: boolean }>
  /** Opens the step's agent and follows it; the task must not be given once alive() is false. Returns the agent's id. */
  open(step: BluePlanStep, alive: () => boolean): Promise<string>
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
  /** Starts what may start now. */
  advance(): Promise<void>
  /** The owner's new yes: also for what could not be checked so far. */
  renew(): Promise<void>
  /** What has not started never will. */
  abandon(): void
  drop(): void
}

interface Flow {
  title: string; steps: BluePlanStep[]; era: number
  /** When the yes was given, and what had come in by then. */ at: number; strange: number
  /** Unchecked steps the owner's new yes let through. */ passed: Set<number>
  asked: boolean; started: string[]; timer: NodeJS.Timeout | null
}

export function createPlan(deps: PlanDeps): PlanRunner {
  let flow: Flow | null = null
  /** One at a time: two looks must not start the same step. */
  let job: Promise<void> = Promise.resolve()

  const current = (f: Flow): boolean => flow === f && f.era === deps.era()
  const stale = (f: Flow): string | null => deps.now() - f.at > YES_MS ? 'A jóváhagyásod 12 óránál régebbi.'
    : deps.strange() !== f.strange ? 'A jóváhagyásod óta telefonos üzenet vagy bolti adat érkezett.' : null
  function setStep(i: number, to: Partial<Plan['steps'][number]>): void {
    const plan = deps.plan()
    if (plan) deps.setPlan({ ...plan, steps: plan.steps.map((s, at) => at === i ? { ...s, ...to } : s) })
  }
  const stopTimer = (f: Flow): void => { if (f.timer) clearTimeout(f.timer); f.timer = null }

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
    while (current(f)) {
      await stopBehind(f)
      const plan = deps.plan()
      if (!plan || !current(f)) return
      const done = (n: number): boolean => plan.steps[n]?.state === 'done'
      const through = (n: number): boolean => done(n) && (plan.steps[n].check?.ok === true || (plan.steps[n].check?.ok !== false && f.passed.has(n)))
      const waits = (i: number): number[] => f.steps[i]?.after ?? []
      const i = plan.steps.findIndex((s, at) => s.state === 'waiting' && waits(at).every(through))
      if (i < 0) {
        if (plan.steps.some((s, at) => s.state === 'waiting' && waits(at).every(done))) await hold(f, 'Az előző lépés munkáját az app nem tudta ellenőrizni.')
        break
      }
      const old = stale(f)
      if (old) { await hold(f, old); break }
      const step = f.steps[i]
      const room = await deps.room(step.program, opened)
      if (!current(f)) return
      if (stale(f)) continue
      if (!room.ok) {
        f.timer = setTimeout(() => { void advance().catch(() => undefined) }, ROOM_RETRY_MS)
        f.timer.unref()
        break
      }
      try {
        const id = await deps.open(step, () => current(f) && !stale(f))
        if (!current(f)) return
        setStep(i, { agent: id, state: 'working' })
        f.started.push(`${step.name}, id ${id}`)
        opened++
      } catch (err) {
        if (!current(f)) return
        // Stopped because the yes no longer holds: it waits for a new one.
        if (stale(f)) continue
        setStep(i, { state: 'failed' })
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

  return {
    async start(title, steps) {
      drop()
      const f: Flow = flow = { title, steps, era: deps.era(), at: deps.now(), strange: deps.strange(), passed: new Set(), asked: false, started: [], timer: null }
      await advance()
      return f.started
    },
    advance,
    renew() {
      const f = flow
      if (!f) return Promise.resolve()
      Object.assign(f, { at: deps.now(), strange: deps.strange(), asked: false })
      deps.plan()?.steps.forEach((s, i) => { if (s.state === 'done' && s.check?.ok !== false) f.passed.add(i) })
      return advance()
    },
    abandon,
    drop
  }
}
