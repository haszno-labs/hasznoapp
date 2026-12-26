// Tasks at a time. A schedule is a standing instruction, so only the owner makes one count: what BLUE proposes is off
// until the owner turns it on. A scheduled run has nobody at the screen; the caller starts it as a run that only looks, and that
// may save drafts only where the owner has said so for exactly this text and webshop.
import { randomUUID } from 'node:crypto'
import * as path from 'node:path'
import { draftMark } from './drafts'
import { cleanText, dayOf, isObject, noFiles, oneLine, visible } from './logic'
import { hideSecrets } from './machine'
import { isAccount, readJson, writeJson } from './memory'

export interface Schedule { id: string; title: string; task: string; shop: string | null
  /** As Date.getDay counts: 0 is Sunday. */ days: number[]
  /** 'HH:MM', local time. */ time: string; on: boolean
  /** The time of the last slot that was run. */ lastAt: string | null
  /** When it was last switched on or changed: earlier slots are not caught up. */ since: string
  by: 'owner' | 'blue'
  /** BLUE had read strangers' words when it proposed this; its runs have then seen them too. */ sawMachine: boolean
  /** The owner's yes to saving drafts: the mark of the text and the webshop it was given for (draftMark). */ drafts?: string }
export interface Due { schedule: Schedule; /** Give it back to ran(). */ at: string }
export type ScheduleResult = { ok: true; schedule: Schedule } | { ok: false; error: string }
export interface ScheduleInput { title?: unknown; task?: unknown; shop?: unknown; days?: unknown; time?: unknown; /** true: the owner's yes to drafts for exactly the text and webshop that come with it. */ drafts?: unknown }

/** Never a mere switch: a yes given for another text or webshop counts for nothing, however the text was changed. And never without
 *  a webshop by name: which one is the account's default can change between two runs. */
export const mayDraft = (s: Pick<Schedule, 'task' | 'shop' | 'drafts'>): boolean => s.shop !== null && s.drafts !== undefined && s.drafts === draftMark(s.task, s.shop)

export const SCHEDULES_MAX = 20
/** So that a misled BLUE cannot fill the list. */
export const PROPOSALS_MAX = 5
export const CATCH_UP_MS = 3 * 3_600_000
export const TITLE_MAX = 80
export const TASK_MAX = 2000
const FILE_MAX = 200_000

type Why = 'title' | 'task' | 'long' | 'secret' | 'shop' | 'which' | 'days' | 'time' | 'full' | 'waiting' | 'same' | 'gone' | 'account'
/** For BLUE. */
const TOLD: Record<Why, string> = {
  title: 'title is required.', task: 'task is required.', long: `The title has at most ${TITLE_MAX} characters, the task at most ${TASK_MAX}.`,
  secret: 'Refused: it holds a key, a password or a token.', shop: 'shop must be a shop slug or left out.', which: 'Drafts need a shop by name.', days: 'days must be a list of numbers 0-6 (0 is Sunday).',
  time: 'time must be HH:MM.', full: `The list is full (${SCHEDULES_MAX}).`, waiting: 'Too many proposals wait for the owner already.',
  same: 'There is a schedule with this title already.', gone: 'There is no such schedule.', account: 'No account is active.'
}
/** For the owner. */
const SHOWN: Record<Why, string> = {
  title: 'Adj címet a feladatnak.', task: 'Írd le, mi legyen a feladat.', long: `A cím legfeljebb ${TITLE_MAX}, a feladat legfeljebb ${TASK_MAX} karakter lehet.`,
  secret: 'Kulcsot, jelszót vagy tokent ne írj időzített feladatba.', shop: 'Ismeretlen webshop.', which: 'Válaszd ki, melyik webshop vázlatába írhat.', days: 'Válassz legalább egy napot.', time: 'Az időpont óra:perc alakú legyen.',
  full: `Legfeljebb ${SCHEDULES_MAX} időzített feladat lehet. Előbb törölj egyet.`, waiting: 'Már több javasolt időzítés vár rád.', same: 'Ilyen című időzített feladat már van.',
  gone: 'Ez az időzített feladat már nincs meg.', account: 'Nincs aktív Haszno-fiók.'
}

export type Fields = Pick<Schedule, 'title' | 'task' | 'shop' | 'days' | 'time'>
const tidy = (v: unknown): string => noFiles(visible(cleanText(v, 10_000))).trim()

/** A title and a task as they may be kept, or why not. */
export function checkWords(input: { title?: unknown; task?: unknown }): { why: 'title' | 'task' | 'long' | 'secret' } | { title: string; task: string } {
  const title = oneLine(tidy(input.title)).trim()
  if (!title) return { why: 'title' }
  const task = tidy(input.task)
  if (!task) return { why: 'task' }
  if (title.length > TITLE_MAX || task.length > TASK_MAX) return { why: 'long' }
  const plain = `${title}\n${task}`.normalize('NFKC').replace(/\p{Cf}/gu, '')
  return hideSecrets(plain) !== plain ? { why: 'secret' } : { title, task }
}

/** A schedule as it may be kept, or why not. */
export function check(input: ScheduleInput): { why: Why } | Fields {
  const words = checkWords(input)
  if ('why' in words) return words
  const none = input.shop === null || input.shop === undefined || input.shop === ''
  if (!none && !(typeof input.shop === 'string' && /^[\w.-]{1,40}$/.test(input.shop))) return { why: 'shop' }
  const days = input.days
  if (!Array.isArray(days) || !days.length || !days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) return { why: 'days' }
  if (typeof input.time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.time)) return { why: 'time' }
  return { ...words, shop: none ? null : (input.shop as string).toLowerCase(), days: [...new Set(days as number[])].sort(), time: input.time }
}

// ── When ────────────────────────────────────────────────────────────────────

/** The slot on the calendar day `offset` days from now's. A time the spring change skips moves forward an hour; one that
 *  comes twice in autumn is the first of the two. */
function slot(s: Schedule, now: Date, offset: number): Date | null {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12)
  if (!s.days.includes(day.getDay())) return null
  const [h, m] = s.time.split(':').map(Number)
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m)
}
/** Not run for that day yet, not from before it was switched on, and not missed by too much. */
function open(s: Schedule, at: Date, now: Date): boolean {
  if (!s.on || at.getTime() <= Date.parse(s.since) || now.getTime() - at.getTime() > CATCH_UP_MS) return false
  if (s.lastAt === null) return true
  const last = new Date(s.lastAt)
  return at.getTime() > last.getTime() && dayOf(at) !== dayOf(last)
}

/** The one to run now, the longest waiting first; never more than one. */
export function nextDue(items: Schedule[], now: Date): Due | null {
  const due = items.flatMap((schedule) => [-1, 0].flatMap((offset) => {
    const at = slot(schedule, now, offset)
    return at && at.getTime() <= now.getTime() && open(schedule, at, now) ? [{ schedule, at }] : []
  })).sort((a, b) => a.at.getTime() - b.at.getTime())[0]
  return due ? { schedule: due.schedule, at: due.at.toISOString() } : null
}

/** What will still run today, earliest first. */
export function pendingToday(items: Schedule[], now: Date): { schedule: Schedule; at: Date }[] {
  return items.flatMap((schedule) => {
    const at = slot(schedule, now, 0)
    return at && open(schedule, at, now) ? [{ schedule, at }] : []
  }).sort((a, b) => a.at.getTime() - b.at.getTime())
}

/** The goal of the run. BLUE's own proposal stays marked as that. */
export const scheduledGoal = (s: Pick<Schedule, 'by' | 'title' | 'task'>, drafts = false): string =>
  `[Időzített feladat${s.by === 'blue' ? ', a saját javaslatod, amit a tulajdonos bekapcsolt' : ''}: ${s.title}] A tulajdonos most nincs a gépnél. ${drafts
    ? 'Vázlatot menthetsz: hozzáadhatsz és átírhatsz, de eltávolítani, élesíteni és jóváhagyást kérni nem tudsz.' : 'Most csak nézz körül és javasolj: módosítani és jóváhagyást kérni nem tudsz.'}\n${s.task}`

// ── The store ───────────────────────────────────────────────────────────────

export interface ScheduleStore {
  list(account: string): Schedule[]
  /** The owner's way; on at once. The errors of the owner's calls are for the owner. */
  add(account: string, input: ScheduleInput): ScheduleResult
  /** From a file the owner loads: as if a stranger had written it. Off, without the yes to drafts, and its runs count as having read strangers' words. */
  bring(account: string, input: ScheduleInput): ScheduleResult
  /** BLUE's way; always off. The error is for BLUE. */
  propose(account: string, input: ScheduleInput, sawMachine: boolean): ScheduleResult
  /** loaded: the words in it come from a settings file, so it is kept as bring() keeps one. */
  edit(account: string, id: string, change: ScheduleInput, loaded?: boolean): ScheduleResult
  turn(account: string, id: string, on: boolean): ScheduleResult
  remove(account: string, id: string): void
  /** busy: a run is going on, so nothing is due. */
  due(account: string, now: Date, busy: boolean): Due | null
  /** Call before starting it, so a failing one is not tried again and again. */
  ran(account: string, id: string, at: string): void
}

const isTime = (v: unknown): v is string => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v))

export function createSchedule(deps: { dir: string; now?: () => Date; id?: () => string }): ScheduleStore {
  const now = deps.now ?? (() => new Date())
  const id = deps.id ?? randomUUID
  const file = (account: string): string => path.join(deps.dir, `schedule-${account}.json`)

  function list(account: string): Schedule[] {
    if (!isAccount(account)) return []
    const v = readJson(file(account), FILE_MAX)
    if (!isObject(v) || v.version !== 1 || !Array.isArray(v.items)) return []
    return (v.items as unknown[]).flatMap((s): Schedule[] => {
      if (!isObject(s) || typeof s.id !== 'string' || !isTime(s.since)) return []
      const c = check(s)
      return 'why' in c ? [] : [{ id: s.id, ...c, on: s.on === true, lastAt: isTime(s.lastAt) ? s.lastAt : null, since: s.since, by: s.by === 'owner' ? 'owner' : 'blue', sawMachine: s.sawMachine === true, ...(typeof s.drafts === 'string' && mayDraft({ ...c, drafts: s.drafts }) ? { drafts: s.drafts } : {}) }]
    }).slice(0, SCHEDULES_MAX)
  }
  const save = (account: string, items: Schedule[]): void => writeJson(file(account), { version: 1, items }, FILE_MAX)

  const asked = (input: ScheduleInput, c: Fields): { drafts?: string } => input.drafts === true ? { drafts: draftMark(c.task, c.shop) } : {}
  const nowhere = (input: ScheduleInput, c: Fields): boolean => input.drafts === true && c.shop === null

  function create(account: string, input: ScheduleInput, by: Schedule['by'], sawMachine: boolean, own = by === 'owner'): ScheduleResult {
    const no = (why: Why): ScheduleResult => ({ ok: false, error: (by === 'owner' ? SHOWN : TOLD)[why] })
    if (!isAccount(account)) return no('account')
    const c = check(input)
    if ('why' in c) return no(c.why)
    if (by === 'owner' && nowhere(input, c)) return no('which')
    const items = list(account)
    if (items.length >= SCHEDULES_MAX) return no('full')
    if (by === 'blue') {
      if (items.filter((s) => s.by === 'blue' && !s.on).length >= PROPOSALS_MAX) return no('waiting')
      if (items.some((s) => s.title.toLocaleLowerCase('hu') === c.title.toLocaleLowerCase('hu'))) return no('same')
    }
    // BLUE can propose a time and a task, never this: whatever it sends in the field is dropped.
    const schedule: Schedule = { id: id(), ...c, on: own, lastAt: null, since: now().toISOString(), by, sawMachine, ...(own ? asked(input, c) : {}) }
    save(account, [...items, schedule])
    return { ok: true, schedule }
  }
  function change(account: string, scheduleId: string, to: (old: Schedule) => { why: Why } | Schedule): ScheduleResult {
    if (!isAccount(account)) return { ok: false, error: SHOWN.account }
    const items = list(account)
    const old = items.find((s) => s.id === scheduleId)
    if (!old) return { ok: false, error: SHOWN.gone }
    const next = to(old)
    if ('why' in next) return { ok: false, error: SHOWN[next.why] }
    save(account, items.map((s) => s === old ? next : s))
    return { ok: true, schedule: next }
  }

  return {
    list,
    add: (account, input) => create(account, input, 'owner', false),
    // A yes to drafts in it is no yes, so it needs no webshop for one either.
    bring: (account, input) => create(account, { ...input, drafts: undefined }, 'owner', true, false),
    propose: (account, input, sawMachine) => create(account, input, 'blue', sawMachine),
    edit: (account, scheduleId, to, loaded = false) => change(account, scheduleId, (old) => {
      const c = check({ title: to.title ?? old.title, task: to.task ?? old.task, shop: to.shop === undefined ? old.shop : to.shop, days: to.days ?? old.days, time: to.time ?? old.time })
      if ('why' in c) return c
      const { drafts, ...rest } = old
      if (loaded && !(old.sawMachine && old.by === 'owner')) return { ...rest, ...c, since: now().toISOString(), on: false, sawMachine: true }
      if (nowhere(to, c)) return { why: 'which' }
      // Said again with these words, or kept only while text and webshop are the same.
      const kept = to.drafts === undefined && drafts === draftMark(c.task, c.shop) ? { drafts } : asked(to, c)
      return { ...rest, ...c, since: now().toISOString(), ...kept }
    }),
    turn: (account, scheduleId, on) => change(account, scheduleId, (old) => old.on === on ? old : { ...old, on, since: now().toISOString() }),
    remove(account, scheduleId) {
      if (!isAccount(account)) return
      const items = list(account)
      if (items.some((s) => s.id === scheduleId)) save(account, items.filter((s) => s.id !== scheduleId))
    },
    due: (account, at, busy) => busy ? null : nextDue(list(account), at),
    ran(account, scheduleId, at) {
      if (isTime(at)) change(account, scheduleId, (old) => ({ ...old, lastAt: at }))
    }
  }
}
