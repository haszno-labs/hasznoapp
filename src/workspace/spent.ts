// What a run has used, as the programs themselves report it: Claude's tokens and time from its own log on this computer, Haszno
// credits from Haszno's answers. No bill, and no money anywhere. What nobody has reported is "nem ismert", never 0. Pure.

/** Tokens as Claude counts them. ms: how long the agents waited for Claude's answers, added up; null: not reported. */
export interface ClaudeUse { input: number; output: number; cacheRead: number; cacheWrite: number; ms: number | null; agents: number }
export interface RunSpent {
  /** Null: nothing could be read. */ claude: ClaudeUse | null
  /** Conversations of the run whose use is not in it: their log could not be read. */ missing: number
  /** Haszno credits that Haszno's answers named. */ credits: number
  /** Calls that may have cost credits, and Haszno did not say how many. */ unsaid: number
  /** Of claude: the thinkers without a panel (ideas), who leave no log. */ thought?: ClaudeUse
  /** …and how many of those did not say. */ lost?: number
}
/** Several runs together. unknown: how many of them left nothing about Claude's use. */
export interface SpentSum { runs: number; unknown: number; claude: ClaudeUse | null; missing: number; credits: number; unsaid: number }
/** since: the first run that was measured; null: none yet. */
export interface BlueSpent { since: string | null; week: SpentSum; month: SpentSum }

export const addUse = (a: ClaudeUse | null | undefined, b: ClaudeUse | null | undefined): ClaudeUse | null => !a || !b ? a ?? b ?? null : {
  input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite,
  // One that is not known makes the sum "at least"; without any it stays unknown.
  ms: a.ms === null ? b.ms : b.ms === null ? a.ms : a.ms + b.ms, agents: a.agents + b.agents
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
function parseUse(v: unknown): ClaudeUse | null {
  if (!isObject(v) || !isCount(v.input) || !isCount(v.output) || !isCount(v.cacheRead) || !isCount(v.cacheWrite) || !isCount(v.agents)) return null
  return { input: v.input, output: v.output, cacheRead: v.cacheRead, cacheWrite: v.cacheWrite, ms: isCount(v.ms) ? v.ms : null, agents: v.agents }
}
/** From a file; undefined: a run from before this, about which nothing is known. */
export function parseSpent(v: unknown): RunSpent | undefined {
  if (!isObject(v) || !isCount(v.missing) || !isCount(v.credits) || !isCount(v.unsaid)) return undefined
  const thought = parseUse(v.thought)
  return { claude: parseUse(v.claude), missing: v.missing, credits: v.credits, unsaid: v.unsaid, ...(thought ? { thought } : {}), ...(isCount(v.lost) && v.lost ? { lost: v.lost } : {}) }
}

// ── In words ────────────────────────────────────────────────────────────────

const short = (n: number): string => n.toLocaleString('hu-HU', { maximumFractionDigits: n < 10 ? 1 : 0 })
/** 940 · 12 ezer · 1,3 millió */
export const tokens = (n: number): string => n < 1000 ? String(Math.round(n)) : n < 999_500 ? `${short(n / 1000)} ezer` : `${short(n / 1_000_000)} millió`
export function lasted(ms: number): string {
  const s = Math.round(ms / 1000)
  if (s < 60) return `${Math.max(1, s)} mp`
  const m = Math.round(s / 60)
  return m < 60 ? `${m} perc` : `${Math.floor(m / 60)} óra${m % 60 ? ` ${m % 60} perc` : ''}`
}
export const UNKNOWN = 'nem ismert'
/** Credits in one phrase, honest about what Haszno did not say. */
export const creditWords = (s: Pick<RunSpent, 'credits' | 'unsaid'>): string =>
  !s.unsaid ? s.credits ? `${s.credits.toLocaleString('hu-HU')}` : 'nem volt fizetős lekérdezés'
    : `${s.credits ? `legalább ${s.credits.toLocaleString('hu-HU')}, ` : ''}${s.unsaid} lekérdezésnél ${UNKNOWN}`
/** The one quiet line. */
export function spentLine(s: RunSpent | undefined): string {
  if (!s?.claude) return `Claude-használat: ${UNKNOWN}${s && (s.credits || s.unsaid) ? ` · Haszno-kredit: ${creditWords(s)}` : ''}`
  const { claude: c } = s
  return [`${s.missing ? 'legalább ' : ''}${tokens(c.input + c.cacheWrite + c.cacheRead + c.output)} token`, ...(c.ms === null ? [] : [lasted(c.ms)]), ...(s.credits || s.unsaid ? [`Haszno-kredit: ${creditWords(s)}`] : [])].join(' · ')
}
/** Row by row, for whoever opens it. */
export function spentRows(s: Pick<RunSpent, 'claude' | 'missing' | 'credits' | 'unsaid'> | undefined): { label: string; value: string }[] {
  if (!s) return [{ label: 'Claude-használat', value: UNKNOWN }, { label: 'Haszno-kredit', value: UNKNOWN }]
  const c = s.claude, least = s.missing ? 'legalább ' : ''
  return [
    ...(c ? [
      { label: 'Újonnan olvasott', value: `${least}${tokens(c.input + c.cacheWrite)} token` },
      { label: 'Gyorsítótárból olvasott', value: `${least}${tokens(c.cacheRead)} token` },
      { label: 'Írt', value: `${least}${tokens(c.output)} token` },
      { label: 'Claude munkaideje', value: c.ms === null ? UNKNOWN : `${least}${lasted(c.ms)}` },
      { label: 'Hányan', value: c.agents === 1 ? 'BLUE egyedül' : `${c.agents} beszélgetés összeadva` }
    ] : [{ label: 'Claude-használat', value: UNKNOWN }]),
    ...(c && s.missing ? [{ label: 'Ami kimaradt', value: `${s.missing} beszélgetés használata ${UNKNOWN}` }] : []),
    { label: 'Haszno-kredit', value: creditWords(s) }
  ]
}
/** The last days together. */
export function sumRows(s: SpentSum): { label: string; value: string }[] {
  const answers = s.claude && !s.runs
  return [
    { label: 'Beszélgetés', value: `${s.runs}${s.unknown ? ` (ebből ${s.unknown} használata ${UNKNOWN})` : ''}` },
    // Nothing ran: there is nothing to be unknown.
    ...(s.runs || answers ? spentRows(s).filter((r) => r.label !== 'Hányan') : [])
  ]
}
