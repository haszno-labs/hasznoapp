// The owner's Claude cloud as fcc-worker runs it: which of his accounts has room, and whose week ends soon. Only `fcc-worker cloud-state`
// is asked; it knows no task, and its answer is checked field by field. What does not fit, or an older fcc-worker, is "not known", never an error.
import { execFile } from 'node:child_process'
import { MIN_LEFT_PCT } from './limits'
import { cleanText, isObject, oneLine, visible } from './logic'
import { hideSecrets } from './machine'

const FRESH_MS = 15_000
/** So long nobody asks again after no answer, or none that fits. */
const UNKNOWN_MS = 3 * 60_000
const TIMEOUT_MS = 10_000
/** Within this an account that goes first does so because its week ends; later, the owner has sent the work there by hand. */
const SOON_MS = 2 * 86_400_000
/** From here on an account gets no new work, unless fcc-worker puts it first. */
export const WEEK_FULL_PCT = 90

/** null: fcc-worker does not know it. Times are seconds since 1970. */
type Known<T> = T | null
export interface CloudAccount {
  id: string
  /** The folder of its profile. */ name: string
  /** false: the owner has not switched it on for shared cloud work, so it is never chosen by itself. */ shares: Known<boolean>
  /** New work goes there first: its week ends within a working day, or the owner has sent the work there (`fcc-worker use`). */ first: Known<boolean>
  week: Known<{ used: Known<number>; resetsAt: Known<number>; usedUpAt: Known<number> }>
  hours: Known<{ used: Known<number>; resetsAt: Known<number> }>
  working: Known<number>; /** So many at once. */ max: Known<number>
  jobs: Known<number>; tests: Known<number>; waiting: Known<number>; /** Of low priority, until the plan has room. */ held: Known<number>; failedLastHour: Known<number>
  /** Why Claude takes nothing for it now. */ refused: Known<string>
}
export interface CloudState { at: Known<number>; accounts: CloudAccount[]; waiting: Known<number>; /** About when all is over. */ endsAt: Known<number> }

// ── The answer ──────────────────────────────────────────────────────────────

const NAME = /^[\p{L}\p{N}_.][\p{L}\p{N}_. -]{0,59}$/u
class Unfit extends Error {}
const known = <T>(v: unknown, fits: (v: unknown) => v is T): Known<T> => {
  if (v === null) return null
  if (!fits(v)) throw new Unfit()
  return v
}
const pct = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1000
const count = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 1_000_000
/** Milliseconds do not fit. */
const time = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 1e11
const yes = (v: unknown): v is boolean => typeof v === 'boolean'
const words = (v: unknown): v is string => typeof v === 'string'

function account(v: unknown): CloudAccount {
  if (!isObject(v) || typeof v.id !== 'string' || !/^[0-9a-f]{16}$/.test(v.id) || typeof v.name !== 'string' || !NAME.test(v.name)) throw new Unfit()
  const week = known(v.week, isObject), hours = known(v.hours, isObject), refused = known(v.refused, words)
  return {
    id: v.id, name: v.name, shares: known(v.shares, yes), first: known(v.first, yes),
    week: week && { used: known(week.used, pct), resetsAt: known(week.resetsAt, time), usedUpAt: known(week.usedUpAt, time) },
    hours: hours && { used: known(hours.used, pct), resetsAt: known(hours.resetsAt, time) },
    working: known(v.working, count), max: known(v.max, count), jobs: known(v.jobs, count), tests: known(v.tests, count),
    waiting: known(v.waiting, count), held: known(v.held, count), failedLastHour: known(v.failedLastHour, count),
    // These words may be Claude's own.
    refused: refused === null ? null : hideSecrets(oneLine(visible(cleanText(refused, 300)))).replace(/\S*@\S*/g, '…').trim().slice(0, 160) || '…'
  }
}
/** null: not what was agreed. */
export function parseCloudState(text: string): CloudState | null {
  try {
    const v: unknown = JSON.parse(text)
    if (!isObject(v) || v.version !== 1 || !Array.isArray(v.accounts) || v.accounts.length > 100) return null
    return { at: known(v.at, time), accounts: v.accounts.map(account), waiting: known(v.waiting, count), endsAt: known(v.endsAt, time) }
  } catch { return null }
}

export interface FccCloudDeps { find(): Promise<string | null>; env: Record<string, string>; now(): number; timeout?: number }
/** What fcc-worker says of the cloud, at most 15 seconds old; null: not known, or not within the milliseconds given. Never throws. */
export function createFccCloud(deps: FccCloudDeps): (within?: number) => Promise<CloudState | null> {
  let kept: { fcc: string; until: number; state: Promise<CloudState | null> } | null = null
  const ask = (fcc: string): Promise<CloudState | null> => new Promise((done) => {
    try {
      execFile(fcc, ['cloud-state'], { env: deps.env, timeout: deps.timeout ?? TIMEOUT_MS, killSignal: 'SIGKILL', maxBuffer: 256 * 1024, windowsHide: true }, (err, out) => done(err ? null : parseCloudState(out))).stdin?.on('error', () => undefined).end()
    } catch { done(null) }
  })
  const look = async (): Promise<CloudState | null> => {
    const fcc = await deps.find().catch(() => null)
    if (!fcc) return null
    if (kept?.fcc !== fcc || deps.now() >= kept.until) {
      const asked = kept = { fcc, until: Infinity, state: ask(fcc) }
      // Counted from the answer, and "not known" is kept longer, so that nobody waits for a slow program again and again.
      void asked.state.then((state) => { asked.until = deps.now() + (state ? FRESH_MS : UNKNOWN_MS) })
    }
    return kept.state
  }
  return (within) => within === undefined ? look() : new Promise((done) => {
    const late = setTimeout(() => done(null), within)
    void look().then((state) => { clearTimeout(late); done(state) })
  })
}

// ── Which account ───────────────────────────────────────────────────────────

/** Whose accounts they are here. */
export interface CloudMine {
  /** The further accounts that are signed in on this computer. */ names: readonly string[]
  /** The profile the default account is, when it is one of them. */ base?: string
  /** The default account runs from a folder nobody knows, so a row that is only called "claude" may be another one. */ elsewhere?: boolean
  /** BLUE may use them all; otherwise the default one only. */ any: boolean
}
export interface CloudPick { /** '' is the default one. */ account: string; row: CloudAccount; /** For the owner. */ why: string; /** No other one that takes new work has as many free places. */ most: boolean }

/** What is used of a window; one that has begun anew since is unused. */
const used = (w: Known<{ used: Known<number>; resetsAt: Known<number> }>, now: number): number | null => !w ? null : w.resetsAt !== null && w.resetsAt * 1000 <= now ? 0 : w.used
const spent = (pct: number | null): boolean => pct !== null && 100 - pct < MIN_LEFT_PCT
const free = (a: CloudAccount): number | null => a.max === null || a.working === null ? null : Math.max(0, a.max - a.working)
/** Its week has not begun anew since it was marked. */
const isFirst = (a: CloudAccount, now: number): boolean => a.first === true && !(a.week?.resetsAt && a.week.resetsAt * 1000 <= now)
/** …because its week ends, and not only because the owner has sent the work there. */
const endsSoon = (a: CloudAccount, now: number): boolean => isFirst(a, now) && !!a.week?.resetsAt && a.week.resetsAt * 1000 - now <= SOON_MS
/** How the app calls it; null: it is no account of this computer, or nobody can say. */
const nameHere = (a: CloudAccount, mine: CloudMine): string | null => a.name === mine.base ? '' : mine.names.includes(a.name) ? a.name : mine.base === undefined && !mine.elsewhere && /^(?:\.?claude|default)$/.test(a.name) ? '' : null

/** Why it takes no new work, for BLUE; null: it does. An unknown figure holds nothing back. */
function closed(a: CloudAccount, now: number): string | null {
  const week = used(a.week, now), full = week !== null && (spent(week) || (week >= WEEK_FULL_PCT && !isFirst(a, now)))
  return a.refused !== null ? `Claude refuses it now (${a.refused})` : full ? `${Math.floor(week)}% of its week is used${a.week?.resetsAt ? `, it begins anew ${when(a.week.resetsAt, now, EN)}` : ''}`
    : spent(used(a.hours, now)) ? 'its 5 hours are used up' : free(a) === 0 ? `all its ${a.max} places are taken` : null
}

/** The accounts new cloud agents may start with, the best one first. named: the one the owner named, and then no other ('' is the default one). agents: how many start at once.
 *  null: fcc-worker knows none of those BLUE may use, so it has nothing to say here. closed: what each of them lacks, for BLUE. unlisted: those BLUE may use that fcc-worker does not know. */
export function pickCloud(state: CloudState, mine: CloudMine, now: number, named?: string, agents = 1): { picks: CloudPick[]; closed: string[]; unlisted: string[] } | null {
  const others = mine.any ? mine.names.filter((name) => name !== mine.base) : []
  const known = state.accounts.flatMap((row) => {
    const account = nameHere(row, mine)
    if (named !== undefined) return named === account || (named && named === row.name) ? [{ account: named, row }] : []
    return account !== null && (mine.any || account === '') ? [{ account, row }] : []
  })
  const mayUse = known.filter(({ row }) => named !== undefined || row.shares !== false)
  // Where the default account is the only one, nobody chooses.
  if (!known.length || (!mayUse.length && !others.length)) return null
  const ends = (a: CloudAccount): number => isFirst(a, now) ? a.week?.resetsAt ?? Number.MAX_SAFE_INTEGER - 1 : Number.MAX_SAFE_INTEGER
  /** So many of them find a place there; an unknown figure holds nothing back. */
  const fit = (a: CloudAccount): number => Math.min(agents, free(a) ?? agents)
  const open = mayUse.filter(({ row }) => !closed(row, now))
    .sort((a, b) => fit(b.row) - fit(a.row) || ends(a.row) - ends(b.row) || (free(b.row) ?? 0) - (free(a.row) ?? 0) || (used(a.row.week, now) ?? 50) - (used(b.row.week, now) ?? 50))
  const most = (row: CloudAccount): boolean => { const places = free(row); return places !== null && open.every((o) => o.row === row || (free(o.row) ?? Infinity) < places) }
  const why = (row: CloudAccount): string => {
    const places = free(row), week = used(row.week, now)
    if (named !== undefined) return 'mert ez a fiók lett megadva'
    if (endsSoon(row, now)) return `mert a kerete ${when(row.week!.resetsAt!, now, HU)} újraindul`
    if (isFirst(row, now)) return 'mert az fcc-worker most ezt a fiókot veszi előre'
    if (!mine.any && state.accounts.length > 1) return 'mert BLUE-nak a többi fiókodat nem engedélyezted'
    return most(row) ? `mert most ott van a legtöbb szabad hely (${places})` : places === null && week !== null ? `mert a heti keretéből még ${100 - Math.ceil(week)}% megvan` : 'mert most fogad új munkát'
  }
  const few = (row: CloudAccount): string => fit(row) < agents ? `, de most csak ${free(row)} ügynöknek jut ott hely` : ''
  return {
    picks: open.map((p) => ({ ...p, why: why(p.row) + few(p.row), most: most(p.row) })),
    closed: known.flatMap(({ row }) => { const no = named === undefined && row.shares === false ? NOT_SHARED : closed(row, now); return no ? [`${row.name}: ${no}`] : [] }),
    unlisted: named !== undefined ? [] : ['', ...others].filter((name) => !known.some((k) => k.account === name))
  }
}

// ── In words ────────────────────────────────────────────────────────────────

const HU = 'hu', EN = 'en'
const DAYS = ['vasárnap', 'hétfőn', 'kedden', 'szerdán', 'csütörtökön', 'pénteken', 'szombaton']
const MONTHS = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december']
/** "1-jén", "8-án", "9-én". */
const onDay = (day: number): string => `${day}-${day === 1 ? 'jén' : [2, 3, 6, 8, 13, 16, 18, 20, 23, 26, 28, 30].includes(day) ? 'án' : 'én'}`
const two = (n: number): string => String(n).padStart(2, '0')
/** By the clock of this computer: "holnap 11:00-kor", "január 8-án 11:00-kor", "2027-01-02 11:00". */
function when(seconds: number, now: number, language: 'hu' | 'en'): string {
  const d = new Date(seconds * 1000), today = new Date(now), clock = `${two(d.getHours())}:${two(d.getMinutes())}`
  if (language === EN) return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${clock}`
  const days = Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86_400_000)
  return `${days === 0 ? 'ma' : days === 1 ? 'holnap' : days > 1 && days < 7 ? DAYS[d.getDay()] : `${MONTHS[d.getMonth()]} ${onDay(d.getDate())}`} ${clock}-kor`
}
const the = (name: string): string => `${/^(?:[aáeéiíoóöőuúüű5]|1(?!\d))/i.test(name) ? 'az' : 'a'} ${name}`
/** The sentence on the card. hidden: for the phone, where the name of an account stays away. */
export const startsWith = (p: Pick<CloudPick, 'account' | 'why'>, hidden = false): string => `${!p.account ? 'Az alapértelmezett' : hidden ? 'Nem az alapértelmezett' : the(p.account).replace('a', 'A')} fiókkal indul, ${p.why}.`

const sum = (of: readonly Known<number>[]): number => of.reduce<number>((a, b) => a + (b ?? 0), 0)
const NOT_SHARED = 'the owner has not switched it on for shared cloud work'
const NOT_KNOWN = 'Not known: fcc-worker is not installed on this computer, or this version cannot tell. start_cloud_agents works as always.'

/** What look_cloud answers. */
export function cloudTold(state: CloudState | null, mine: CloudMine, now: number): string {
  if (!state) return NOT_KNOWN
  if (!state.accounts.length) return 'fcc-worker uses no Claude cloud account now.'
  const found = pickCloud(state, mine, now), [best] = found?.picks ?? []
  const row = (a: CloudAccount): string => {
    const here = nameHere(a, mine), week = used(a.week, now), hours = used(a.hours, now), no = closed(a, now)
    return `- ${a.name}${here === '' ? ' (the default account)' : ''}: ${[
      `${week === null ? 'its week is not known' : `${Math.floor(week)}% of its week used`}${a.week?.resetsAt && a.week.resetsAt * 1000 > now ? `, begins anew ${when(a.week.resetsAt, now, EN)}` : ''}`,
      ...(hours === null ? [] : [`${Math.floor(hours)}% of its 5 hours used`]),
      `${a.working ?? 'unknown'} at work of ${a.max ?? 'unknown'} at once (${a.jobs ?? 'unknown'} jobs, ${a.tests ?? 'unknown'} tests)`,
      `${a.waiting ?? 'unknown'} waiting${a.held ? `, ${a.held} of low priority held until the plan has room` : ''}`,
      `${a.failedLastHour ?? 'unknown'} failed in the last hour`,
      ...(no ? [`takes no new work: ${no}`] : []),
      ...(a.shares === false ? [NOT_SHARED] : []),
      ...(here === null ? ['not signed in on this computer'] : !mine.any && here !== '' ? ['the owner has not opened it to you'] : [])
    ].join('; ')}.`
  }
  return ['The Claude cloud as fcc-worker runs it, for all its jobs:', ...state.accounts.map(row),
    `In line: ${state.waiting ?? 'unknown'}. All over: ${state.endsAt === null || state.endsAt * 1000 <= now ? 'not known yet' : `about ${when(state.endsAt, now, EN)}`}.`,
    best ? `New cloud work goes first to ${best.row.name}: ${endsSoon(best.row, now) ? `its week begins anew ${when(best.row.week!.resetsAt!, now, EN)}, and what is unused then is lost` : isFirst(best.row, now) ? 'fcc-worker puts it first now' : best.most ? `it has the most free places (${free(best.row)})` : 'it takes new work now'}. start_cloud_agents chooses by itself, and takes another one when this one is used up by the app's own figures, is signed out or has too few places.`
      : found ? `None of the accounts you may use takes new cloud work now.${found.unlisted.length ? ' start_cloud_agents then tries those that are not listed here.' : ''}` : 'It can choose none of the accounts you may use; start_cloud_agents chooses as always.'].join('\n')
}
/** The short line in list_machine. */
export function cloudLine(state: CloudState | null, mine: CloudMine, now: number): string | null {
  if (!state?.accounts.length) return null
  const best = pickCloud(state, mine, now)?.picks[0]
  return `Claude cloud: ${sum(state.accounts.map((a) => a.working))} at work, ${state.waiting ?? 'unknown'} in line${best ? `; new work first to ${best.row.name}` : ''}. More: look_cloud.`
}
/** What `blue cloud` prints for the owner. */
export function cloudText(state: CloudState | null, mine: CloudMine, now: number): string {
  if (!state) return 'A felhőről most nincs adat: nincs fcc-worker ezen a gépen, vagy a mostani változata ezt még nem tudja megmondani.'
  if (!state.accounts.length) return 'Az fcc-worker most egy fiókkal sem dolgozik a Claude felhőben.'
  const found = pickCloud(state, mine, now), [best] = found?.picks ?? []
  const row = (a: CloudAccount): string => {
    const week = used(a.week, now)
    return `- ${a.name}: ${[
      `${week === null ? 'a heti kerete nem ismert' : `a heti keretéből ${Math.floor(week)}% fogyott el`}${a.week?.resetsAt && a.week.resetsAt * 1000 > now ? `, ${when(a.week.resetsAt, now, HU)} újraindul` : ''}`,
      a.working === null ? 'nem látszik, hányan dolgoznak' : `${a.working} dolgozik${a.max === null ? '' : `, egyszerre ${a.max} dolgozhat`}`,
      ...(a.waiting ? [`${a.waiting} sorban áll`] : []), ...(a.held ? [`${a.held} a keretre vár`] : []), ...(a.failedLastHour ? [`${a.failedLastHour} nem sikerült az elmúlt órában`] : []),
      ...(a.refused !== null ? [`a Claude most nem fogad tőle új munkát (${a.refused})`] : spent(used(a.hours, now)) ? ['az 5 órás kerete elfogyott'] : []),
      ...(a.shares === false ? ['közös felhős munkára nincs bekapcsolva'] : [])
    ].join('; ')}.`
  }
  return [`A Claude felhőben most ${sum(state.accounts.map((a) => a.working))} ügynök dolgozik, ${state.waiting === null ? 'a sor hossza nem ismert' : state.waiting ? `${state.waiting} sorban áll` : 'senki nem áll sorban'}.${state.endsAt === null || state.endsAt * 1000 <= now ? '' : ` Körülbelül ${when(state.endsAt, now, HU)} végeznek.`}`,
    ...state.accounts.map(row),
    best ? `BLUE új munkája várhatóan először ${the(best.account ? best.row.name : 'alapértelmezett')} fiókkal indul, ${best.why}.` : found ? `Új munkát most egyik olyan fiók sem fogad ezek közül, amelyet BLUE használhat${found.unlisted.length ? ', ilyenkor a többi fiókoddal próbálja' : ''}.` : 'Ezek között nincs olyan fiók, amelyet BLUE magától választhat, ilyenkor a megszokott módon választ.'].join('\n')
}
