// "Do not ask this again": after three yeses to the same narrow thing the owner may, by their own click, let BLUE do it
// without a card for a while. Only the app calls this and nothing BLUE says can make a rule. In doubt the answer is "ask".
import { randomUUID } from 'node:crypto'
import { realpathSync, statSync } from 'node:fs'
import * as path from 'node:path'
import { isObject } from './logic'
import { isAccount, readJson, writeJson } from './memory'

export type RuleAction = 'start' | 'message' | 'interrupt'
/** What BLUE is about to do, as the app knows it. Anything not listed in RuleAction is always asked. */
export interface RuleAsk {
  action: string
  /** The program of the agent: claude or codex. */
  program: string
  /** The folder to start in, or the folder the agent works in. */
  folder: string
  /** For message and interrupt: BLUE itself opened that agent. */
  own?: boolean
  /** For start: the agent gets a work tree of its own. Where it works in the folder itself, that is another thing to allow. */
  ownTree?: boolean
  risk: 'normal' | 'high'
  /** The run holds a message from the phone, or has read shop data. */
  phone?: boolean
  sawShopData?: boolean
}
export interface Rule { id: string; action: RuleAction; program: 'claude' | 'codex'; /** real path */ folder: string; /** start: always said, so that one of an older app, which did not, is told apart. */ ownTree?: boolean; at: string; used: number; /** When it ends by itself. */ until: string }

export const YES_BEFORE_OFFER = 3
export const RULE_DAYS = 30
export const RULE_USES = 50
const RULES_MAX = 50
const COUNTS_MAX = 100
const FILE_MAX = 300_000
const DAY = 86_400_000

type Target = Pick<Rule, 'action' | 'program' | 'folder' | 'ownTree'>
/** yes: how many in a row; `offer` is the id the owner's click sends back. */
interface Count extends Target { offer: string; yes: number; at: string }
interface Stored { rules: Omit<Rule, 'until'>[]; counts: Count[] }

const isAction = (v: unknown): v is RuleAction => v === 'start' || v === 'message' || v === 'interrupt'
const isProgram = (v: unknown): v is 'claude' | 'codex' => v === 'claude' || v === 'codex'
const isTarget = (v: unknown): v is Record<string, unknown> & Target => isObject(v) && isAction(v.action) && isProgram(v.program) && typeof v.folder === 'string' && path.isAbsolute(v.folder) && typeof v.ownTree === (v.action === 'start' ? 'boolean' : 'undefined')
const isCounted = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const isTime = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v))
const near = (a: Target, b: Target): boolean => a.action === b.action && a.program === b.program && a.folder === b.folder
const same = (a: Target, b: Target): boolean => near(a, b) && a.ownTree === b.ownTree
const tree = (t: Pick<Rule, 'ownTree'>): Pick<Rule, 'ownTree'> => t.ownTree === undefined ? {} : { ownTree: t.ownTree }

export interface Rules {
  /** The owner said yes to this. Returns the id to offer "ezt többé ne kérdezd" with, or null. */
  yes(account: string, ask: RuleAsk): string | null
  /** The owner said no: the count starts again, and a rule for it ends. */
  no(account: string, ask: RuleAsk): void
  /** The owner clicked the offer. Never to be reached by BLUE. */
  accept(account: string, offer: string): Rule | null
  /** True when a rule lets this be done without asking; that is one use of it, written down before it is true. */
  use(account: string, ask: RuleAsk): boolean
  list(account: string): Rule[]
  remove(account: string, id: string): void
}

export function createRules(deps: { dir: string; now?: () => Date; id?: () => string }): Rules {
  const now = deps.now ?? (() => new Date())
  const id = deps.id ?? randomUUID
  const file = (account: string): string => path.join(deps.dir, `rules-${account}.json`)
  /** A rule or a count of the future (the clock was set back) counts no more than an old one. */
  const current = (at: string): boolean => { const age = now().getTime() - Date.parse(at); return age >= -DAY && age < RULE_DAYS * DAY }

  function target(ask: RuleAsk): Target | null {
    const { action, program } = ask
    if (!isAction(action) || !isProgram(program) || ask.risk !== 'normal' || ask.phone || ask.sawShopData) return null
    if (action !== 'start' && ask.own !== true) return null
    if (typeof ask.folder !== 'string' || !path.isAbsolute(ask.folder)) return null
    try {
      const folder = realpathSync.native(ask.folder)
      return statSync(folder).isDirectory() ? { action, program, folder, ...(action === 'start' ? { ownTree: ask.ownTree === true } : {}) } : null
    } catch { return null }
  }

  function load(account: string): Stored {
    const v = readJson(file(account), FILE_MAX)
    if (!isObject(v) || v.version !== 1) return { rules: [], counts: [] }
    return {
      rules: (Array.isArray(v.rules) ? v.rules as unknown[] : []).flatMap((r): Stored['rules'] => isTarget(r) && typeof r.id === 'string' && isTime(r.at) && isCounted(r.used) && current(r.at) && r.used < RULE_USES
        ? [{ id: r.id, action: r.action, program: r.program, folder: r.folder, ...tree(r), at: r.at, used: r.used }] : []),
      counts: (Array.isArray(v.counts) ? v.counts as unknown[] : []).flatMap((c): Count[] => isTarget(c) && typeof c.offer === 'string' && isTime(c.at) && isCounted(c.yes) && current(c.at)
        ? [{ offer: c.offer, action: c.action, program: c.program, folder: c.folder, ...tree(c), yes: c.yes, at: c.at }] : [])
    }
  }
  const save = (account: string, s: Stored): void => writeJson(file(account), { version: 1, rules: s.rules.slice(-RULES_MAX), counts: s.counts.slice(-COUNTS_MAX) }, FILE_MAX)
  const shown = (r: Omit<Rule, 'until'>): Rule => ({ ...r, until: new Date(Date.parse(r.at) + RULE_DAYS * DAY).toISOString() })

  return {
    yes(account, ask) {
      const t = isAccount(account) ? target(ask) : null
      if (!t) return null
      const s = load(account)
      if (s.rules.some((r) => same(r, t))) return null
      const old = s.counts.find((c) => same(c, t))
      const count: Count = { ...t, offer: old?.offer ?? id(), yes: (old?.yes ?? 0) + 1, at: now().toISOString() }
      save(account, { ...s, counts: [...s.counts.filter((c) => c !== old), count] })
      return count.yes >= YES_BEFORE_OFFER ? count.offer : null
    },
    no(account, ask) {
      if (!isAccount(account)) return
      // Also after a phone message or shop data, and at high risk: a no is a no.
      const t = target({ ...ask, risk: 'normal', phone: false, sawShopData: false })
      if (!t) return
      const s = load(account)
      // …and a no to the one kind of start is a no to the other.
      save(account, { rules: s.rules.filter((r) => !near(r, t)), counts: s.counts.filter((c) => !near(c, t)) })
    },
    accept(account, offer) {
      if (!isAccount(account)) return null
      const s = load(account)
      const count = s.counts.find((c) => c.offer === offer && c.yes >= YES_BEFORE_OFFER)
      if (!count) return null
      const rule = { id: id(), action: count.action, program: count.program, folder: count.folder, ...tree(count), at: now().toISOString(), used: 0 }
      save(account, { rules: [...s.rules.filter((r) => !same(r, count)), rule], counts: s.counts.filter((c) => c !== count) })
      return shown(rule)
    },
    use(account, ask) {
      const t = isAccount(account) ? target(ask) : null
      if (!t) return false
      const s = load(account)
      const rule = s.rules.find((r) => same(r, t))
      if (!rule) return false
      try {
        save(account, { ...s, rules: s.rules.map((r) => r === rule ? { ...r, used: r.used + 1 } : r) })
        return true
      } catch { return false }
    },
    list: (account) => isAccount(account) ? load(account).rules.map(shown) : [],
    remove(account, ruleId) {
      if (!isAccount(account)) return
      const s = load(account)
      if (s.rules.some((r) => r.id === ruleId)) save(account, { ...s, rules: s.rules.filter((r) => r.id !== ruleId) })
    }
  }
}
