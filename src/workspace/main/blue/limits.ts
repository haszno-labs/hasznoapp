// How much may start now, and who should get a piece of work. It only reads figures the app has already (memory, the
// running agents, the plan usage of usage.ts); it asks no server and reads no login. An unknown figure never blocks.
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { freemem } from 'node:os'
import type { ProviderUsage, UsageProvider } from '../../types'

export type Program = 'claude' | 'codex' | 'worker'
/** hard: needs judgement. mechanical: simple, repetitive, easy to check. */
export type TaskKind = 'hard' | 'mechanical'
export interface MayStart { ok: boolean; memory?: true; /** Only the plan is used up: an agent on another plan may still start. */ plan?: true; /** For the owner. */ reason: string; /** For BLUE. */ told: string; /** For BLUE, when the plan is used up: another Claude account that has room. */ elsewhere?: string }
export interface Advice { program: Program; /** Another Claude account than the default one. */ account?: string; /** For the owner. */ reason: string; /** For BLUE. */ told: string }

export const AGENT_BYTES = 700 * 1024 ** 2
export const RESERVE_BYTES = 2 * 1024 ** 3
export const SINGLE_WORKER_BELOW = 4 * 1024 ** 3
export const RUNNING_MAX = 12
/** With less of the plan left an agent would stop almost at once. */
export const MIN_LEFT_PCT = 3
/** Another Claude account comes up only when the default one has less than this: each use of it needs the owner's yes. */
export const ACCOUNT_BELOW_PCT = 20

const NAMES: Record<UsageProvider, string> = { claude: 'Claude', codex: 'Codex' }

// ── Memory ──────────────────────────────────────────────────────────────────

export function memoryRefusal(bytes: number | null, busy: number): string | null {
  if (bytes === null || bytes >= SINGLE_WORKER_BELOW) return null
  if (bytes < RESERVE_BYTES) return 'Kevés a szabad memória. Új ügynökhöz legalább 2 GB kell.'
  return busy > 0 ? '4 GB-nál kevesebb a szabad memória, ezért egyszerre csak egy ügynök dolgozhat. Várd meg, amíg végez.' : null
}

export function parseMeminfo(text: string): number | null {
  const m = /^MemAvailable:\s+(\d+)\s*kB/m.exec(text)
  return m ? Number(m[1]) * 1024 : null
}
/** macOS counts only the unused pages as free; what it can give back at once belongs to them. */
export function parseVmStat(text: string): number | null {
  const size = Number(/page size of (\d+) bytes/.exec(text)?.[1])
  const pages = ['free', 'inactive', 'speculative'].map((k) => Number(new RegExp(`^Pages ${k}:\\s+(\\d+)\\.`, 'm').exec(text)?.[1]))
  return size > 0 && pages.every(Number.isFinite) ? size * pages.reduce((a, b) => a + b, 0) : null
}
export async function systemFreeMemory(platform: NodeJS.Platform = process.platform): Promise<number | null> {
  if (platform === 'linux') {
    try { return parseMeminfo(readFileSync('/proc/meminfo', 'utf8')) } catch { return null }
  }
  if (platform === 'darwin') {
    return new Promise((done) => {
      execFile('/usr/bin/vm_stat', [], { timeout: 3000, env: { LC_ALL: 'C' }, maxBuffer: 64 * 1024 }, (err, out) => done(err ? null : parseVmStat(out)))
    })
  }
  return freemem() // Windows: the available memory
}

// ── Plans ───────────────────────────────────────────────────────────────────

interface Left { pct: number; label: string; resetsAt: string | null }

/** The fullest window decides; one that has reset since it was measured counts as unused. null: not known. */
export function planLeft(usage: ProviderUsage | undefined, now: Date): Left | null {
  let worst: Left | null = null
  for (const w of usage?.windows ?? []) {
    if (!Number.isFinite(w.usedPct)) continue
    const over = w.resetsAt !== null && Date.parse(w.resetsAt) <= now.getTime()
    const pct = over ? 100 : Math.min(100, Math.max(0, 100 - w.usedPct))
    if (!worst || pct < worst.pct) worst = { pct, label: w.label, resetsAt: over ? null : w.resetsAt }
  }
  return worst
}

/** Of two measurements the later one; one that does not say when it was made gives way. */
export const newestUsage = (a: ProviderUsage | null | undefined, b: ProviderUsage | null | undefined): ProviderUsage | undefined => {
  const at = (u: ProviderUsage): number => Date.parse(u.measuredAt ?? '') || 0
  return !a?.windows.length ? b ?? a ?? undefined : b?.windows.length && at(b) > at(a) ? b : a
}
/** What is left of each window, for the eye; one that has reset since it was measured is unused. */
export const windowsLeft = (usage: ProviderUsage | undefined, now: number): { label: string; left: number; resetsAt: string | null }[] => (usage?.windows ?? []).filter((w) => Number.isFinite(w.usedPct)).map((w) => {
  const over = w.resetsAt !== null && Date.parse(w.resetsAt) <= now
  return { label: w.label, left: over ? 100 : Math.floor(Math.min(100, Math.max(0, 100 - w.usedPct))), resetsAt: over ? null : w.resetsAt }
})

const two = (n: number): string => String(n).padStart(2, '0')
function resetText(iso: string | null): string {
  const d = new Date(iso ?? '')
  return Number.isNaN(d.getTime()) ? '' : ` (megújul: ${d.getMonth() + 1}. ${d.getDate()}. ${two(d.getHours())}:${two(d.getMinutes())})`
}
const gb = (bytes: number): string => (bytes / 1024 ** 3).toFixed(1)

// ── The answers ─────────────────────────────────────────────────────────────

export interface LimitsDeps {
  /** The same list the screen gets from 'usage.get'. */
  usage(/** For an agent that uses the owner's own plan, whatever BLUE works with. */ own?: boolean): ProviderUsage[] | Promise<ProviderUsage[]>
  /** What Haszno knows of the default Claude account. It goes by the name "default" on every computer of the owner, so it may be
   *  about another login: good for a proposal, never for a no. */
  reported?(): Promise<ProviderUsage | undefined>
  /** The further Claude accounts that are signed in on this computer; usage undefined: not known. */
  accounts?(): Promise<{ name: string; usage?: ProviderUsage }[]>
  /** Agents BLUE itself started that are at work or open now; the owner's own do not count. */
  running(): number | Promise<number>
  /** Whether the fcc-worker program is installed. */
  hasWorker(): boolean | Promise<boolean>
  /** Bytes; null when the computer does not say. */
  freeMemory?: () => number | null | Promise<number | null>
  now?: () => Date
}
export interface Limits {
  /** Memory alone, for a program that soon ends again: how many agents run, and what is left of a plan, says nothing here. */
  hasRoom(pending?: number): Promise<boolean>
  /** pending: agents already allowed that may not have taken their memory yet (the earlier steps of a plan). */
  mayStart(program: Program, pending?: number, /** It is open already: only the limit of its plan counts. */ open?: boolean, /** claude only: whose plan it uses; without it the default account's. */ account?: string, /** The owner's own plan counts, also while BLUE works on credits. */ own?: boolean): Promise<MayStart>
  advice(kind: TaskKind): Promise<Advice>
  /** The Claude account a new agent should start with, '' for the default one; only for an owner who lets BLUE use them all. account: the one that was named.
   *  why: for the owner, when it is another one than that. The answer may be used up too, when none is better: mayStart() says so. */
  pick(account?: string): Promise<{ account: string; why?: string }>
}

export function createLimits(deps: LimitsDeps): Limits {
  const now = deps.now ?? (() => new Date())
  const free = deps.freeMemory ?? (() => systemFreeMemory())
  /** A figure that cannot be had is unknown, never a no. */
  const figure = async <T>(get: () => T | Promise<T>): Promise<T | null> => { try { return await get() } catch { return null } }

  /** The Claude account with the most left, among those whose figures are known. '' is the default one. */
  async function roomiest(except: string): Promise<{ name: string; left: Left } | null> {
    const all = [{ name: '', usage: (await figure(deps.usage))?.find((u) => u.provider === 'claude') }, ...await figure(async () => deps.accounts?.()) ?? []]
    return all.flatMap(({ name, usage }) => {
      const left = name === except ? null : planLeft(usage, now())
      return left && left.pct >= MIN_LEFT_PCT ? [{ name, left }] : []
    }).sort((a, b) => b.left.pct - a.left.pct)[0] ?? null
  }

  async function pick(account = ''): Promise<{ account: string; why?: string }> {
    const at = now()
    const own = planLeft((await figure(deps.usage))?.find((u) => u.provider === 'claude'), at) ?? planLeft(await figure(async () => deps.reported?.()) ?? undefined, at)
    const others = (await figure(async () => deps.accounts?.()) ?? []).map((a) => ({ name: a.name, left: planLeft(a.usage, at) }))
    const all = [{ name: '', left: own }, ...others]
    const left = all.find((a) => a.name === account)?.left ?? null
    // A named one is used as long as it has anything; the default one gives way early. Where nothing is known nobody can say that there is room.
    if (account ? !left || left.pct >= MIN_LEFT_PCT : left && left.pct >= ACCOUNT_BELOW_PCT) return { account }
    const best = all.flatMap((a) => a.name !== account && a.left ? [{ name: a.name, left: a.left }] : []).sort((a, b) => b.left.pct - a.left.pct)[0]
    if (!best || best.left.pct < (left ? Math.max(MIN_LEFT_PCT, left.pct + 1) : ACCOUNT_BELOW_PCT)) return { account }
    const of = (name: string): string => name ? `a(z) ${name} fiók` : 'az alapértelmezett fiók'
    const state = !left ? 'kerete nem ismert' : left.pct < MIN_LEFT_PCT ? `kerete elfogyott (${left.label})` : `keretéből már csak ${Math.floor(left.pct)}% maradt (${left.label})`
    return { account: best.name, why: `${of(account)} ${state}, ${of(best.name)} keretéből pedig ${Math.floor(best.left.pct)}% van meg` }
  }

  /** What there is and what is needed, when that is too little. */
  async function lacks(pending: number): Promise<{ bytes: number; need: number } | null> {
    const bytes = await figure(free), need = RESERVE_BYTES + (pending + 1) * AGENT_BYTES
    return bytes !== null && bytes < need ? { bytes, need } : null
  }

  async function mayStart(program: Program, pending = 0, open = false, account = '', own = false): Promise<MayStart> {
    const no = (reason: string, told: string): MayStart => ({ ok: false, reason, told })
    const running = await figure(deps.running)
    // Not plus pending: an opened agent is in the figure already.
    if (!open && running !== null && running >= RUNNING_MAX) {
      return no(`BLUE már ${running} ügynököt futtat, egyszerre legfeljebb ${RUNNING_MAX} futhat.`, `${running} agents you started are running already; at most ${RUNNING_MAX} at once. Wait until one has finished.`)
    }
    const bytes = open ? null : await figure(free)
    const reason = memoryRefusal(bytes, pending + (running ?? 0))
    if (reason) return { ...no(reason, 'Not enough memory for another agent. An agent that has reported still holds its memory: close it with stop_agent, then try again. Otherwise wait for a report.'), memory: true }
    const need = RESERVE_BYTES + (pending + 1) * AGENT_BYTES
    if (bytes !== null && bytes >= SINGLE_WORKER_BELOW && bytes < need) {
      return { ...no(`Kevés a szabad memória: ${gb(bytes)} GB van, ${gb(need)} GB kellene.`, `Not enough memory for another agent: ${gb(bytes)} GB available, ${gb(need)} GB needed. Wait until one has finished.`), memory: true }
    }
    if (program !== 'worker') {
      const usage = account ? (await figure(async () => deps.accounts?.()))?.find((a) => a.name === account)?.usage : (await figure(() => deps.usage(own)))?.find((u) => u.provider === program)
      const left = planLeft(usage, now())
      if (left && left.pct < MIN_LEFT_PCT) {
        const other = program === 'claude' ? await roomiest(account) : null
        const whose = account ? ` (${account} fiók)` : ''
        const refusal: MayStart = { plan: true, ...no(`A ${NAMES[program]}-előfizetés${whose} kerete elfogyott (${left.label})${resetText(left.resetsAt)}.`,
          `The ${NAMES[program]} plan${account ? ` of the account "${account}"` : ''} is used up (${left.label} window${left.resetsAt ? `, resets at ${left.resetsAt}` : ''}). Use another program or wait.`) }
        return other ? { ...refusal, elsewhere: other.name ? `The Claude account "${other.name}" has ${Math.floor(other.left.pct)}% left: give it as account.` : `The default Claude account has ${Math.floor(other.left.pct)}% left: leave out account.` } : refusal
      }
    }
    return { ok: true, reason: 'Indulhat.', told: 'It may start.' }
  }

  async function advice(kind: TaskKind): Promise<Advice> {
    const worker = await figure(deps.hasWorker) === true
    if (kind === 'mechanical' && worker) {
      return { program: 'worker', reason: 'Egyszerű, gépies munka: az ingyenes fcc-worker elvégzi.', told: 'Simple mechanical work: give it to the free fcc-worker, and check what it did.' }
    }
    const usage = await figure(deps.usage) ?? []
    const at = now()
    const there: { p: UsageProvider; account?: string; left: Left | null }[] = (['claude', 'codex'] as const).flatMap((p) => {
      const u = usage.find((x) => x.provider === p)
      return u?.state === 'not-installed' || u?.state === 'signed-out' ? [] : [{ p, left: planLeft(u, at) }]
    })
    const own = there.find((t) => t.p === 'claude')
    const guessed = own && !own.left ? own : undefined
    if (guessed) guessed.left = planLeft(await figure(async () => deps.reported?.()) ?? undefined, at)
    // An unknown account is not proposed: it would cost the owner a yes for nothing.
    const main = there.find((t) => t.p === 'claude')
    if (!main || (main.left?.pct ?? 50) < ACCOUNT_BELOW_PCT) {
      for (const a of await figure(async () => deps.accounts?.()) ?? []) {
        const left = planLeft(a.usage, at)
        if (left) there.push({ p: 'claude', account: a.name, left })
      }
    }
    if (!there.length) {
      return worker
        ? { program: 'worker', reason: 'Sem a Claude, sem a Codex nem használható; marad az fcc-worker.', told: 'Neither Claude nor Codex can be used; only the fcc-worker is left. Check its work closely.' }
        : { program: 'claude', reason: 'Nem látszik, melyik program használható; a Claude az alapértelmezés.', told: 'It is not known which program can be used; try claude.' }
    }
    // An unknown one counts as half full: a nearly empty known plan loses to it, a fresh one does not.
    const best = there.reduce((a, b) => (b.left?.pct ?? 50) > (a.left?.pct ?? 50) ? b : a)
    const nameOf = (t: { p: UsageProvider; account?: string }): string => t.account ? `${NAMES[t.p]} (${t.account})` : NAMES[t.p]
    const name = nameOf(best)
    if (best.left && best.left.pct < MIN_LEFT_PCT) {
      // Haszno's own row may be another computer's account: it advises, it never says no.
      if (guessed) return { program: guessed.p, reason: `A Haszno adatai szerint a ${nameOf(guessed)} kerete elfogyhatott, de ezen a gépen ez nem látszik biztosan; megpróbálható.`, told: `According to Haszno the ${guessed.p} plan may be used up, but this computer does not know it for sure. You can try ${guessed.p}.` }
      return { program: best.p, reason: `Az előfizetések kerete elfogyott; elsőként a ${name} jöhet szóba${resetText(best.left.resetsAt)}.`, told: `The plans are used up; ${best.p} cannot start now. Wait for the reset and tell the owner.` }
    }
    const figures = there.map((t) => ({ name: nameOf(t), pct: t.left ? Math.floor(t.left.pct) : null }))
    return {
      program: best.p,
      ...(best.account ? { account: best.account } : {}),
      reason: `${name}: ${figures.map((f) => f.pct === null ? `a ${f.name} kerete nem ismert` : `a ${f.name} keretéből ${f.pct}% maradt`).join(', ')}.`,
      told: `Use ${best.p}${best.account ? ` with account "${best.account}" (start_machine or propose_plan; the owner decides)` : ''}. Plan left: ${figures.map((f) => `${f.name} ${f.pct === null ? 'unknown' : `${f.pct}%`}`).join(', ')}.`
    }
  }

  return { mayStart, advice, pick, hasRoom: async (pending = 0) => !await lacks(pending) }
}
