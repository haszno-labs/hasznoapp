// The log behind "Mire mondtál igent?": each card BLUE has put before the owner, and what went without one. Written on this
// computer only, one file for each account. Only the app's own window reads it: no tool of BLUE or its workers, no command of the
// phone or of `blue` leads here, and it stands in no state that leaves the computer.
import { randomUUID } from 'node:crypto'
import { existsSync, renameSync, rmSync } from 'node:fs'
import * as path from 'node:path'
import { UserError } from '../repos'
import type { ApprovalAnswer, ApprovalFrom, ApprovalOutcome, BlueApproval, BlueApprovals, Card } from '../../approvals'
import { isObject } from './logic'
import { hideSecrets } from './machine'
import { isAccount, readJson, writeJson } from './memory'

export const LOG_MAX = 500
/** Of those, so many without a card: a busy day of an owner who is not asked must not push out what they said yes to. */
export const LOG_FREE_MAX = 300
export const LOG_DAYS = 90
export const LOG_BYTES = 2_000_000
/** One entry. An ask is never longer than what a person can read, a plan or a workflow may be. */
const ENTRY_MAX = 40_000
const DAY = 86_400_000
/** Without a key there is no account; what happens then is still written down. */
const NOBODY = '0'.repeat(32)

const ANSWERS: readonly ApprovalAnswer[] = ['waiting', 'yes', 'no', 'expired', 'gone', 'free']
const FROMS: readonly ApprovalFrom[] = ['computer', 'phone', 'schedule', 'machine', 'switch', 'answers', 'rule', 'plan', 'fix', 'auto']
const OUTCOMES: readonly ApprovalOutcome[] = ['started', 'later', 'done', 'failed', 'unsure', 'queued', 'dry', 'dropped', 'undone', 'unknown']
const one = <T extends string>(all: readonly T[], v: unknown): T | null => all.find((x) => x === v) ?? null
const text = (v: unknown): string => typeof v === 'string' ? v : ''
const isTime = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v))
const open = (e: BlueApproval): boolean => e.answer === 'waiting' || e.outcome === 'started' || e.outcome === 'later'

/** The card with its keys and passwords hidden; what is longer than an entry may be ends with a word about it. */
export function kept(card: Card): Card {
  let left = ENTRY_MAX
  const cut = (t: string, hidden = hideSecrets(t)): string => {
    const out = hidden.length <= left ? hidden : `${hidden.slice(0, Math.max(0, left)).replace(/[\ud800-\udbff]$/, '')}… (a naplóban itt levágva)`
    left -= out.length
    return out
  }
  const title = cut(card.title), why = cut(card.why), after = cut(card.after)
  const details: Card['details'] = []
  for (const d of card.details) {
    if (left <= 0) { details.push({ label: '…', value: 'A kártya többi része nem fért a naplóba.' }); break }
    // In a row the name of a key is its label, and the key stands alone.
    const pair = hideSecrets(`${d.label}: x1`) !== `${d.label}: x1`
    details.push({ label: cut(d.label), value: cut(d.value, pair ? '[elrejtve]' : undefined) })
  }
  return { title, why, details, after }
}

/** From the file. crashed: the app that wrote it is gone, so nothing in it still waits or runs. */
export function parseLog(v: unknown, crashed = false): BlueApproval[] | null {
  if (!isObject(v) || v.version !== 1 || !Array.isArray(v.list)) return null
  return (v.list as unknown[]).flatMap((e): BlueApproval[] => {
    if (!isObject(e) || typeof e.id !== 'string' || !isTime(e.at)) return []
    const answer = one(ANSWERS, e.answer)
    if (!answer) return []
    const outcome = one(OUTCOMES, e.outcome)
    return [{
      id: e.id, at: e.at, run: typeof e.run === 'string' ? e.run : null, title: text(e.title), why: text(e.why), after: text(e.after),
      details: (Array.isArray(e.details) ? e.details as unknown[] : []).flatMap((d) => isObject(d) ? [{ label: text(d.label), value: text(d.value) }] : []),
      answer: crashed && answer === 'waiting' ? 'gone' : answer, answeredAt: isTime(e.answeredAt) ? e.answeredAt : null, from: one(FROMS, e.from),
      // What waited for a busy panel was never sent: the queue lives as long as the app.
      outcome: crashed && outcome === 'started' ? 'unknown' : crashed && outcome === 'later' ? 'dropped' : outcome,
      ...(typeof e.times === 'number' && Number.isSafeInteger(e.times) && e.times > 1 ? { times: e.times } : {}), ...(e.draft === true ? { draft: true } : {})
    }]
  })
}

/** The newest that fit: by age, by number, and by the size of the file. What is still open stays in any case. */
export function bounded(list: readonly BlueApproval[], now: number): BlueApproval[] {
  let asked = 0, free = 0, bytes = 0
  return [...list].reverse().filter((e) => {
    const size = Buffer.byteLength(JSON.stringify(e)) + 1
    if (!open(e)) {
      if (now - Date.parse(e.at) > LOG_DAYS * DAY) return false
      if (asked + free >= LOG_MAX || (e.answer === 'free' && free >= LOG_FREE_MAX) || bytes + size > LOG_BYTES - 1000) return false
    }
    bytes += size
    if (e.answer === 'free') free++; else asked++
    return true
  }).reverse()
}

export interface FreeEntry { /** What outcome() is called with; left out, free() gives one. */ ask?: string; run: string | null; card: Card; from: ApprovalFrom; draft?: true; /** The same words again in the same run only count: a scheduled run can save a hundred times. */ counted?: true }
/** By the id of the card, or by what free() has given back. */
export interface Approvals {
  /** A card is before the owner now. */
  asked(ask: string, run: string | null, card: Card, draft?: boolean): void
  /** Written before anything happens. A yes goes on also when it cannot be: it is the owner's own word, and they are told. */
  answered(ask: string, answer: 'yes' | 'no' | 'expired' | 'gone', from?: 'computer' | 'phone'): void
  /** The yes led to nothing, and the same card is before the owner once more. */
  again(ask: string): void
  /** About to be done without a card. Null: it could not be written down, so it may not go without one. */
  free(entry: FreeEntry): string | null
  /** What became of it. */
  outcome(ask: string | undefined, outcome: ApprovalOutcome): void
  /** The owner took back everything the run did to the draft. */
  undone(account: string | null, run: string): void
  view(account: string | null): BlueApprovals
  /** The owner's own click. What still waits or runs stays, or a crash would leave no trace of it. */
  clear(account: string | null): void
}

interface Book { list: BlueApproval[]; trouble: boolean }
/** account: whose the run is. */
export function createApprovals(deps: { dir: string; account(): string | null; now?: () => number; log(message: string, err: unknown): void; /** Once, when writing has begun to fail. */ trouble(): void; write?: typeof writeJson }): Approvals {
  const now = deps.now ?? Date.now
  const write = deps.write ?? writeJson
  const books = new Map<string, Book>()
  /** An answer belongs to the account the card was shown for, whichever is active by then. */
  const tickets = new Map<string, { account: string; id: string }>()
  const file = (account: string): string => path.join(deps.dir, `approvals-${account}.json`)
  const named = (account: string | null): string => isAccount(account) ? account : NOBODY
  function book(account: string): Book {
    let b = books.get(account)
    if (!b) {
      const at = file(account)
      let list: BlueApproval[] | null = null
      if (existsSync(at)) {
        list = parseLog(readJson(at, LOG_BYTES * 2), true)
        // There, but not to be read: it is put aside, never written over.
        if (!list) try { renameSync(at, `${at}.old`) } catch (err) { deps.log('blue: approvals aside', err) }
      }
      books.set(account, b = { list: list ?? [], trouble: false })
    }
    return b
  }
  function save(account: string): boolean {
    const b = book(account)
    b.list = bounded(b.list, now())
    try {
      write(file(account), { version: 1, list: b.list }, LOG_BYTES * 2)
      b.trouble = false
      return true
    } catch (err) {
      deps.log('blue: approvals', err)
      if (!b.trouble) { b.trouble = true; deps.trouble() }
      return false
    }
  }
  const at = (): string => new Date(now()).toISOString()
  /** The entry of a ticket; how gives what stands in its place. */
  function change(ask: string, how: (e: BlueApproval) => BlueApproval[]): void {
    const t = tickets.get(ask)
    if (!t) return
    const b = book(t.account)
    if (!b.list.some((e) => e.id === t.id)) return
    b.list = b.list.flatMap((e) => e.id === t.id ? how(e) : [e])
    save(t.account)
  }

  return {
    asked(ask, run, card, draft) {
      const account = named(deps.account()), id = randomUUID()
      tickets.set(ask, { account, id })
      book(account).list.push({ id, at: at(), run, ...kept(card), answer: 'waiting', answeredAt: null, from: null, outcome: null, ...(draft ? { draft: true } : {}) })
      save(account)
    },
    answered(ask, answer, from) {
      change(ask, (e) => [e.answer === 'waiting' ? { ...e, answer, answeredAt: at(), from: from ?? null, outcome: answer === 'yes' ? 'started' : null } : e])
    },
    again(ask) {
      const id = randomUUID()
      change(ask, (e) => [{ ...e, outcome: 'failed' }, { ...e, id, at: at(), answer: 'waiting', answeredAt: null, from: null, outcome: null }])
      const t = tickets.get(ask)
      if (t) tickets.set(ask, { ...t, id })
    },
    free({ ask, run, card, from, draft, counted }) {
      const account = named(deps.account()), b = book(account), said = kept(card), before = b.list
      const old = counted && run !== null ? before.filter((e) => e.answer === 'free' && e.run === run && e.from === from && e.title === said.title && (e.outcome === 'started' || e.outcome === 'done')).at(-1) : undefined
      const id = old?.id ?? randomUUID()
      const entry: BlueApproval = old ? { ...old, times: (old.times ?? 1) + 1, outcome: 'started' } : { id, at: at(), run, ...said, answer: 'free', answeredAt: null, from, outcome: 'started', ...(draft ? { draft: true } : {}) }
      b.list = old ? before.map((e) => e === old ? entry : e) : [...before, entry]
      if (save(account)) { tickets.set(ask ?? id, { account, id }); return ask ?? id }
      // It will not be done, so it is no entry.
      b.list = before
      return null
    },
    outcome(ask, outcome) {
      if (ask !== undefined) change(ask, (e) => {
        // A no, or an ask that was taken back, has none.
        if (e.outcome === null) return [e]
        // One of several alike that did not work gets a line of its own.
        if (!e.times || outcome === 'done') return [{ ...e, outcome }]
        const { times, ...one } = e
        return [{ ...one, ...(times > 2 ? { times: times - 1 } : {}), outcome: 'done' }, { ...one, id: randomUUID(), outcome }]
      })
    },
    undone(who, run) {
      const account = named(who), b = book(account)
      const mine = (e: BlueApproval): boolean => e.run === run && e.draft === true && (e.outcome === 'done' || e.outcome === 'unsure' || e.outcome === 'unknown')
      if (!b.list.some(mine)) return
      b.list = b.list.map((e) => mine(e) ? { ...e, outcome: 'undone' } : e)
      save(account)
    },
    view(who) {
      const account = named(who), b = book(account)
      if (b.trouble) save(account)
      return { list: structuredClone(bounded(b.list, now())).reverse(), trouble: b.trouble }
    },
    clear(who) {
      const account = named(who), b = book(account), before = b.list
      b.list = before.filter(open)
      if (!save(account)) { b.list = before; throw new UserError('A naplót most nem sikerült törölni. Nézd meg, van-e elég hely a lemezen, és próbáld újra.') }
      rmSync(`${file(account)}.old`, { force: true })
    }
  }
}
