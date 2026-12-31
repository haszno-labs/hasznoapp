// A budget the owner sets for one task. It counts with what spent.ts has measured, says so once at 80 %, and at the limit nothing new
// starts until the owner raises it in the app. No tool of BLUE, no command and no message of the phone leads to raise().
import { tokens } from '../../spent'
import type { BlueBudget, BlueBudgetOffer, BlueBudgetView, BlueRun } from '../../types'
import { UserError } from '../repos'

type Unit = BlueBudget['unit']
type Of = Pick<BlueRun, 'spent' | 'credits' | 'tasks' | 'workflow'>

const LIMIT_MAX = 1e12
const RUNS_MIN = 5
const isUnit = (v: unknown): v is Unit => v === 'credits' || v === 'tokens'
const isLimit = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= LIMIT_MAX
/** What the owner sent, or what the app's own file holds. */
export function parseBudget(v: unknown): BlueBudget | undefined {
  if (typeof v !== 'object' || v === null) return undefined
  const { unit, limit, said, held, broken } = v as Record<string, unknown>
  if (!isUnit(unit) || !isLimit(limit)) return undefined
  return { unit, limit, ...(said === 80 || said === 100 ? { said } : {}), ...(held === true ? { held } : {}), ...(broken === true ? { broken } : {}) }
}
/** From the app's own file. A limit was set but cannot be read: nothing new starts until the owner gives one again, for without a word there would be none. */
export function keptBudget(v: unknown): BlueBudget | undefined {
  if (v === undefined) return undefined
  const unit = (v as { unit?: unknown } | null)?.unit
  return parseBudget(v) ?? { unit: isUnit(unit) ? unit : 'tokens', limit: 1, broken: true }
}

const number = (unit: Unit, n: number): string => unit === 'credits' ? n.toLocaleString('hu-HU') : tokens(n)
const NAME: Record<Unit, string> = { credits: 'Haszno-kredit', tokens: 'token' }
const amount = (unit: Unit, n: number): string => `${number(unit, n)} ${NAME[unit]}`

/** least: some of it is not known, so it is at least this much. */
export function usedOf(unit: Unit, r: Of): { n: number; least: boolean } {
  // The other agents of the computer are in no measure of the run.
  const others = !!r.workflow || (r.tasks ?? []).some((t) => t.kind === 'computer')
  const s = r.spent, c = s?.claude
  if (unit === 'tokens') return { n: c ? c.input + c.cacheWrite + c.cacheRead + c.output : 0, least: others || !c || s!.missing > 0 }
  // What the gateway takes for a Claude on credits is in no answer the app sees.
  return { n: s?.credits ?? 0, least: others || !!r.credits || (s?.unsaid ?? 0) > 0 }
}
const said = (unit: Unit, u: { n: number; least: boolean }): string => `${u.least ? 'legalább ' : ''}${amount(unit, u.n)}`
const stage = (b: BlueBudget, n: number): 0 | 80 | 100 => b.broken || n >= b.limit ? 100 : n * 10 >= b.limit * 8 ? 80 : 0

/** Runs are alike when they work on the same kind of shop, were begun the same way and have the same payer. */
const kindOf = (r: Pick<BlueRun, 'store' | 'noShop' | 'survey' | 'scheduled' | 'fix' | 'credits'>): string =>
  [r.store ? 'store' : r.noShop ? 'none' : 'shop', !!r.survey, !!r.scheduled, !!r.fix, !!r.credits].join()
const at = (sorted: readonly number[], part: number): number => {
  const i = (sorted.length - 1) * part, low = sorted[Math.floor(i)]!
  return low + (sorted[Math.ceil(i)]! - low) * (i - Math.floor(i))
}
/** The middle half of the earlier runs of this kind. */
export function estimate(unit: Unit, like: Parameters<typeof kindOf>[0], past: readonly BlueRun[]): string {
  const runs = past.filter((r) => r.state === 'finished' && kindOf(r) === kindOf(like) && r.spent && (unit === 'credits' || r.spent.claude)).map((r) => usedOf(unit, r))
  if (runs.length < RUNS_MIN) return 'Becslés: ehhez még nincs elég adat.'
  const sorted = runs.map((u) => u.n).sort((a, b) => a - b)
  const [low, high] = [at(sorted, 0.25), at(sorted, 0.75)].map((n) => number(unit, Math.round(n))) as [string, string]
  return `Becslés ${runs.length} korábbi hasonló futásodból: általában ${runs.some((u) => u.least) ? 'legalább ' : ''}${low === high ? low : `${low} – ${high}`} ${NAME[unit]}.`
}

const OVER = 'Ami már fut, az befejeződik és elszámolódik, ezért kicsit túl is mehet rajta. A gép többi ügynökének fogyasztását nem méri.'
const ABOUT: Record<Unit, string> = {
  tokens: `BLUE és a csapata tokenjeit számolja. ${OVER}`,
  credits: `A fizetős lekérdezéseket számolja. Amit a Haszno a Claude munkájáért von le, azt az app nem látja, ezért ebben nincs benne; arra a Kredit oldal korlátja vagy egy tokenkeret való. ${OVER} A Kredit oldalon beállított korlátaid ettől függetlenül érvényesek.`
}
const BROKEN = 'A feladathoz beállított keret megsérült a mentésben, ezért nem tudom, mennyi volt.'
const REST = 'Ami már fut, az befejeződik, és BLUE válaszolhat is neki. Újat viszont nem indít, és a pihenő ügynököknek sem ad új feladatot, amíg nem döntesz.'
const REFUSED = 'The budget the owner set for this task is used up, so the app starts nothing new and gives an agent that is at rest no new task; one that is at work or waits for an answer can still be written to. Only the owner can raise it, in the app, and the question is before them already. Do not try again or by another way: finish what is under way, tell where the work stands, and end your turn. You are told when it is raised.'

export interface Budget {
  /** What may be set before a start, with the estimate. */
  offer(like: { store: boolean }): BlueBudgetOffer[]
  /** The owner's wish at the start. A wrong one stops the start: without this the run would go on with no limit. */
  begin(v: unknown): BlueBudget | undefined
  /** After each change of what the run used. */
  check(): void
  /** Before anything new starts: why not, for BLUE. Null: it may. call: a paid call to Haszno, which uses no tokens. */
  no(call?: 'call'): Promise<string | null>
  /** The same for the owner's yes to a card that has waited since before the limit. */
  blocks(call?: 'call'): Promise<void>
  /** The owner's new limit, higher or lower. */
  raise(limit: unknown): void
  view(): BlueBudgetView | null
}
export function createBudget(deps: {
  run(): BlueRun | null
  set(budget: BlueBudget): void
  /** Measures the run anew. */
  look(): Promise<void>
  /** Of the account connected now. */
  past(): readonly BlueRun[]
  /** Whether a Claude starts on Haszno credits now. */
  credits(): boolean
  /** The run is not just being closed. */
  open(): boolean
  tell(title: string, text: string): void
  /** Work was held back and may go on. */
  goOn(): void
}): Budget {
  const now = (): { b: BlueBudget; r: BlueRun; u: ReturnType<typeof usedOf> } | null => {
    const r = deps.run()
    return r?.budget ? { b: r.budget, r, u: usedOf(r.budget.unit, r) } : null
  }
  const units = (): Unit[] => deps.credits() ? ['credits', 'tokens'] : ['tokens']
  function check(): void {
    const x = now()
    if (!x || x.r.state !== 'running' || !deps.open()) return
    const { b, u } = x, to = stage(b, u.n)
    if (to <= (b.said ?? 0)) return
    // First written down, so that whoever looks at the same moment finds it said.
    deps.set({ ...b, said: to as 80 | 100 })
    if (b.broken) return deps.tell('A feladat kerete nem olvasható', `${BROKEN} ${REST} Add meg újra a keretet.`)
    const facts = `Eddig ${said(b.unit, u)} fogyott a legfeljebb ${amount(b.unit, b.limit)} keretből.`
    if (to === 80) deps.tell('A feladat kerete 80%-on jár', facts)
    else deps.tell('Elfogyott a feladat kerete', `${facts} ${REST}`)
  }
  async function no(call?: 'call'): Promise<string | null> {
    const b = now()?.b
    if (!b || (call && b.unit !== 'credits' && !b.broken)) return null
    await deps.look()
    check()
    const x = now()
    if (!x || stage(x.b, x.u.n) < 100) return null
    if (!x.b.held) deps.set({ ...x.b, held: true })
    return REFUSED
  }
  return {
    offer: ({ store }) => units().map((unit) => ({
      unit, about: ABOUT[unit],
      estimate: estimate(unit, { survey: false, ...(store ? { store: {} as NonNullable<BlueRun['store']> } : {}), ...(deps.credits() ? { credits: true as const } : {}) }, deps.past())
    })),
    begin(v) {
      if (v === undefined || v === null) return undefined
      const b = parseBudget(v)
      if (!b) throw new UserError('A keret egy pozitív egész szám legyen.')
      if (!units().includes(b.unit)) throw new UserError('Közben megváltozott, miből dolgozik a Claude. Add meg újra a keretet.')
      return { unit: b.unit, limit: b.limit }
    },
    check,
    no,
    async blocks(call) { if (await no(call)) throw new UserError(now()?.b.broken ? 'A feladat kerete nem olvasható, ezért ez most nem indul el. Előbb add meg újra a keretet; ez a kérés addig itt marad.' : 'Elfogyott a feladat kerete, ezért ez most nem indul el. Előbb emeld a keretet; ez a kérés addig itt marad.') },
    raise(limit) {
      const x = now()
      if (!x) throw new UserError('Ennek a feladatnak nincs kerete.')
      if (!isLimit(limit)) throw new UserError('A keret egy pozitív egész szám legyen.')
      const { b, u } = x
      if (stage(b, u.n) === 100 && limit <= u.n) throw new UserError(`Eddig ${said(b.unit, u)} fogyott. Ennél nagyobb keretet adj meg.`)
      const next: BlueBudget = { unit: b.unit, limit }, to = stage(next, u.n)
      // Between 80 % and the limit the owner has just read the figure; that needs no notice.
      deps.set({ ...next, ...(to === 80 ? { said: 80 as const } : {}), ...(to === 100 && b.held ? { held: true as const } : {}) })
      if (to === 100) return check()
      if (b.said === 100 || b.held) deps.goOn()
    },
    view() {
      const x = now()
      if (!x || x.r.state === 'stopped') return null
      const { b, r, u } = x, full = stage(b, u.n) === 100
      return {
        unit: b.unit, limit: b.limit, about: ABOUT[b.unit],
        // A run that ended a little over it has nothing to ask.
        ask: full && (r.state === 'running' || b.held === true),
        ...(b.broken ? { broken: true as const } : {}),
        line: b.broken ? `${BROKEN} Eddig ${said(b.unit, u)} fogyott.` : `Keret: legfeljebb ${amount(b.unit, b.limit)}. Eddig ${said(b.unit, u)} fogyott (${Math.floor(u.n / b.limit * 100)}%).`
      }
    }
  }
}
