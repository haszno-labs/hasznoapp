// What BLUE keeps for one Haszno account and what only the owner may do with it: notes, "do not ask again" rules, times, recipes,
// the search of earlier work and the morning summary. The calls here come from the owner's window alone: none of them is a
// tool of BLUE, and neither the phone nor the `blue` command reaches them.
import type { BlueDigest, BlueHistoryHit, BlueKeptTalks, BlueRecipe, BlueRule, BlueRuleOffer, BlueRun, BlueSchedule, WorkspaceMainContext } from '../../types'
import { UserError } from '../repos'
import { digest, type DigestFacts } from './digest'
import { searchRuns } from './history'
import { fromFile, rewritten } from '../../loaded'
import { RECIPES } from '../../renderer/blue/ready-recipes'
import { cleanText, dayOf, isObject } from './logic'
import { createMemory, type MemoryResult } from './memory'
import { createRecipes, type RecipeResult } from './recipes'
import { createRules, type RuleAsk } from './rules'
import { allTalks, createTalks, talkFits } from './talks'
import { createSchedule, mayDraft, type Fields, type ScheduleResult } from './schedule'

/** The summary of a new day is made from this hour on. */
export const MORNING_HOUR = 5
const TALKS_SHOWN = 30

export interface OwnerDeps {
  dir: string
  now(): number
  ready(): Promise<unknown>
  /** The account of the active key; null without one. */
  account(): string | null
  /** The running and the past runs. */
  runs(): BlueRun[]
  facts(): Promise<Omit<DigestFacts, 'now' | 'since' | 'runs' | 'schedules'>>
  /** The day the summary was put away, and when. */
  seen(): { day: string | null; since: string | null }
  putAway(day: string, at: string): void
  /** The owner's answer to "stop asking?", before it counts. */
  ruled?(ask: RuleAsk, yes: boolean): void
  changed(): void
}

export interface Taken { recipes: Pick<BlueRecipe, 'title' | 'task'>[]; schedules: Fields[] }

export function createOwner(main: WorkspaceMainContext, deps: OwnerDeps) {
  const date = (): Date => new Date(deps.now())
  const memory = createMemory({ dir: deps.dir, now: date })
  const talks = createTalks({ dir: deps.dir, now: date })
  const rules = createRules({ dir: deps.dir, now: date })
  const schedules = createSchedule({ dir: deps.dir, now: date })
  const recipes = createRecipes({ dir: deps.dir })
  /** Offers of a rule wait for the owner's click; after a restart the next yes offers again. */
  const offers = new Map<string, { account: string; ask: RuleAsk }>()
  let morning: { day: string; account: string; digest: BlueDigest | null } | null = null
  let looking = false

  /** A run saved before runs were tagged is the owner's to see (the window lists it anyway), never BLUE's. */
  const mine = (account: string): BlueRun[] => deps.runs().filter((r) => r.account === account || !r.account)

  function handle(channel: string, fn: (account: string, ...args: unknown[]) => unknown): void {
    main.handle(channel, async (...args) => {
      await deps.ready()
      const account = deps.account()
      if (!account) throw new UserError('Nincs aktív Haszno-fiók.')
      return fn(account, ...args)
    })
  }
  function done(result: MemoryResult | ScheduleResult | RecipeResult): void {
    if (!result.ok) throw new UserError(result.error)
    deps.changed()
  }
  const input = (v: unknown): Record<string, unknown> => isObject(v) ? v : {}
  /** Words of a loaded recipe are not the owner's own; picked: the recipe that was put into the field, wasLoaded: a loaded one then. */
  const loaded = (account: string | null, text: unknown, picked?: unknown, wasLoaded = false): boolean => !!account && fromFile(cleanText(text, 10_000), [...recipes.list(account), ...RECIPES], picked, wasLoaded)

  handle('blue.memoryAccept', (account, id) => done(memory.accept(account, String(id))))
  handle('blue.memoryEdit', (account, id, text) => done(memory.edit(account, String(id), { text })))
  handle('blue.memoryRemove', (account, id) => { memory.remove(account, String(id)); deps.changed() })
  handle('blue.ruleAnswer', (account, id, yes) => {
    const offer = offers.get(String(id))
    if (!offer || offer.account !== account) return
    offers.delete(String(id))
    deps.ruled?.(offer.ask, yes === true)
    if (yes === true) rules.accept(account, String(id))
    else rules.no(account, offer.ask)
    deps.changed()
  })
  handle('blue.ruleRemove', (account, id) => { rules.remove(account, String(id)); deps.changed() })
  handle('blue.scheduleAdd', (account, v) => {
    const s = input(v)
    // Only a loaded one is named there, and it may be gone by now.
    done(loaded(account, s.task, s.recipe, typeof s.recipe === 'string') ? schedules.bring(account, s) : schedules.add(account, s))
  })
  handle('blue.scheduleEdit', (account, id, v) => done(schedules.edit(account, String(id), input(v), loaded(account, input(v).task))))
  handle('blue.scheduleTurn', (account, id, on) => done(schedules.turn(account, String(id), on === true)))
  handle('blue.scheduleRemove', (account, id) => { schedules.remove(account, String(id)); deps.changed() })
  handle('blue.recipeAdd', (account, v) => {
    const r = input(v)
    // As it was put into the field, also when it is not in the list any more.
    const same = typeof r.from === 'string' && typeof r.task === 'string' && !rewritten(r.from, r.task) && loaded(account, r.task, undefined, true)
    done(same ? recipes.bring(account, r) : recipes.add(account, r))
  })
  handle('blue.recipeRename', (account, id, title) => done(recipes.rename(account, String(id), title)))
  handle('blue.recipeEdit', (account, id, v) => done(recipes.edit(account, String(id), input(v))))
  handle('blue.recipeRemove', (account, id) => { recipes.remove(account, String(id)); deps.changed() })
  handle('blue.history', (account, query): BlueHistoryHit[] =>
    searchRuns(allTalks(mine(account), talks.list(account), talks.gone(account)), cleanText(query, 200), { now: date }).map(({ id, at, goal, extracts }) => ({ id, at, goal, extracts })))
  handle('blue.talks', (account, query): BlueKeptTalks => {
    const all = allTalks(mine(account).filter((r) => r.state !== 'running'), talks.list(account), talks.gone(account)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    const found = all.filter((t) => talkFits(t, cleanText(query, 200)))
    return { all: all.length, found: found.length, list: found.slice(0, TALKS_SHOWN).map((t) => ({ id: t.id, at: t.createdAt, goal: cleanText(t.goal, 300), summary: t.summary ? cleanText(t.summary, 400) : null })) }
  })
  handle('blue.talkRemove', (account, id) => { talks.remove(account, String(id)); deps.changed() })
  main.handle('blue.digestSeen', async () => {
    await deps.ready()
    deps.putAway(dayOf(date()), date().toISOString())
    deps.changed()
  })

  return {
    loaded,
    memory,
    talks,
    rules,
    schedules,
    recipes,
    state(account: string | null): { memories: ReturnType<typeof memory.list>; rules: BlueRule[]; offers: BlueRuleOffer[]; schedules: BlueSchedule[]; recipes: BlueRecipe[]; digest: BlueDigest | null } {
      const today = dayOf(date())
      return {
        memories: account ? memory.list(account) : [],
        rules: account ? rules.list(account).map(({ id, action, program, folder, ownTree, used, until }) => ({ id, action, program, folder, ...(ownTree ? { ownTree } : {}), used, until })) : [],
        offers: [...offers].flatMap(([id, o]) => o.account === account ? [{ id, action: o.ask.action as BlueRule['action'], program: o.ask.program as BlueRule['program'], folder: o.ask.folder, ...(o.ask.ownTree ? { ownTree: true as const } : {}) }] : []),
        schedules: account ? schedules.list(account).map((s) => ({ id: s.id, title: s.title, task: s.task, shop: s.shop, days: s.days, time: s.time, on: s.on, by: s.by, lastAt: s.lastAt, drafts: mayDraft(s), ...(s.by === 'owner' && s.sawMachine ? { loaded: true as const } : {}) })) : [],
        recipes: account ? recipes.list(account) : [],
        digest: morning && morning.day === today && morning.account === account && deps.seen().day !== today ? morning.digest : null
      }
    },
    /** What the owner loads from a file, after they have seen it (features/transfer.ts). Returns why what was refused was. */
    take(account: string, v: Taken): string[] {
      const refused = [...v.recipes.map((r) => ({ title: r.title, result: recipes.bring(account, r) })), ...v.schedules.map((s) => ({ title: s.title, result: schedules.bring(account, s) }))]
      return refused.flatMap(({ title, result }) => result.ok ? [] : [`${title}: ${result.error}`])
    },
    /** The owner said yes to an ask a rule could cover. */
    yes(account: string, ask: RuleAsk): void {
      const id = rules.yes(account, ask)
      if (id) offers.set(id, { account, ask })
    },
    no(account: string, ask: RuleAsk): void {
      rules.no(account, ask)
      for (const [id, o] of offers) if (o.account === account && o.ask.action === ask.action && o.ask.program === ask.program && o.ask.folder === ask.folder) offers.delete(id)
    },
    /** The owner looks: once a day, from the morning on, the summary is made. again: something came that must stand in today's. */
    async look(again = false): Promise<void> {
      const account = deps.account()
      const now = date()
      const today = dayOf(now)
      if (looking || !account || now.getHours() < MORNING_HOUR || (!again && morning?.day === today && morning.account === account) || deps.seen().day === today) return
      looking = true
      try {
        const { since } = deps.seen()
        const found = digest({ ...await deps.facts(), now, since: since ? new Date(since) : null, runs: mine(account), schedules: schedules.list(account) })
        morning = { day: today, account, digest: Object.keys(found).length ? found : null }
        if (morning.digest) deps.changed()
      } finally { looking = false }
    }
  }
}
