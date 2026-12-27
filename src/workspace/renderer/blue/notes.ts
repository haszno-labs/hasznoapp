// What BLUE keeps, asks to keep and tells in the morning: texts and small rules; no React here.
import type { BlueDigest, BlueDigestItem, BlueHistoryHit, BlueMemory, BlueRule, BlueSchedule, BlueScheduleInput, BlueShop, BlueState, BlueSuggestion, BlueWaiting } from '../../types'
import { today, type TodayItem } from './model'

export interface DigestPart { key: keyof BlueDigest; title: string; items: BlueDigestItem[] }
const PARTS: readonly [keyof BlueDigest, string][] = [['done', 'Elkészült'], ['waiting', 'Rád vár'], ['next', 'Következik']]

/** The first screen: the morning summary leads "Ma", and what one of them says the other does not repeat. A suggestion
 *  stays under "Ma", where it has its task and its buttons; a waiting agent and the last run stay in the summary. */
export function firstScreen(state: BlueState, waiting: readonly BlueWaiting[]): { parts: DigestPart[]; items: TodayItem[]; more: BlueSuggestion[] } {
  const offered = new Set(state.suggestions.map((s) => s.id))
  const parts = PARTS.flatMap(([key, title]): DigestPart[] => {
    const items = (state.digest?.[key] ?? []).filter((i) => !(i.kind === 'suggestion' && offered.has(i.id)))
    return items.length ? [{ key, title, items }] : []
  })
  const said = parts.flatMap((p) => p.items)
  const agents = new Set(said.filter((i) => i.kind === 'agent').map((i) => i.id))
  const runs = new Set(said.filter((i) => i.kind === 'run' || i.kind === 'draft' || i.kind === 'failed').map((i) => i.id))
  const { items, more } = today(state, waiting.length)
  return { parts, more, items: items.filter((i) => !(i.kind === 'waiting' && waiting.every((w) => agents.has(w.id))) && !(i.kind === 'last' && runs.has(i.run.id))) }
}

export const PROGRAM: Record<BlueRule['program'], string> = { claude: 'Claude Code', codex: 'Codex' }
/** Exactly what is let through without a card: messages and stops only reach agents BLUE itself started. */
export function ruleText({ action, program, ownTree }: Pick<BlueRule, 'action' | 'program' | 'ownTree'>): string {
  if (action === 'start') return `Új ${PROGRAM[program]} ügynök indítása ${ownTree ? 'saját munkafában' : 'közvetlenül a mappában'}`
  if (action === 'message') return `Üzenet egy BLUE által indított ${PROGRAM[program]} ügynöknek`
  return `Egy BLUE által indított ${PROGRAM[program]} ügynök megállítása`
}
export const MESSAGE_FREE = 'BLUE ezeknek bármilyen üzenetet küldhet kérdés nélkül.'

export const MEMORY_KIND: Record<BlueMemory['kind'], string> = { preference: 'Így szereted', project: 'Projekt', decision: 'Döntés' }
/** What waits for a yes first, oldest of it first: a new one must not slide under a "Megjegyezheti" that is being clicked.
 *  Then the newest. */
export const sortMemories = (list: readonly BlueMemory[]): BlueMemory[] =>
  [...list].sort((a, b) => Number(b.state === 'proposed') - Number(a.state === 'proposed') || (a.state === 'proposed' ? a.at.localeCompare(b.at) : b.at.localeCompare(a.at)))

/** Monday first; the numbers are Date.getDay's. */
export const WEEK: readonly { day: number; short: string; name: string }[] = [
  { day: 1, short: 'H', name: 'hétfő' }, { day: 2, short: 'K', name: 'kedd' }, { day: 3, short: 'Sze', name: 'szerda' }, { day: 4, short: 'Cs', name: 'csütörtök' },
  { day: 5, short: 'P', name: 'péntek' }, { day: 6, short: 'Szo', name: 'szombat' }, { day: 0, short: 'V', name: 'vasárnap' }
]
export function daysText(days: readonly number[]): string {
  const on = WEEK.filter((w) => days.includes(w.day))
  if (on.length === 7) return 'minden nap'
  if (on.length === 5 && on.every((w) => w.day >= 1 && w.day <= 5)) return 'hétköznap'
  return on.map((w) => w.name).join(', ')
}
export const toggleDay = (days: readonly number[], day: number): number[] =>
  days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b)

export const NEW_SCHEDULE: BlueScheduleInput = { title: '', task: '', shop: null, days: [1, 2, 3, 4, 5], time: '08:00', drafts: false }
export const scheduleInput = ({ title, task, shop, days, time, drafts }: BlueSchedule): BlueScheduleInput => ({ title, task, shop, days, time, drafts })
/** The owner's yes to drafts is for the words and the webshop they read with it: with either changed it is taken back, and asked again.
 *  Naming the webshop where none stood yet only completes it. */
export const editSchedule = (old: BlueScheduleInput, change: Partial<BlueScheduleInput>): BlueScheduleInput => {
  const next = { ...old, ...change }
  return change.drafts === undefined && (next.task !== old.task || (next.shop !== old.shop && old.shop !== null)) ? { ...next, drafts: false } : next
}
/** Saying it. Drafts go to one webshop by name, never to whichever is the default one that night: the only one is filled in, of more the owner picks. */
export const allowDrafts = (old: BlueScheduleInput, shops: readonly BlueShop[]): BlueScheduleInput => ({ ...old, drafts: true, shop: old.shop ?? (shops.length === 1 ? shops[0].slug : null) })

/** A field that saves when it is left. base: what it held when it was last the same as what is kept. */
export interface KeptField { text: string; base: string }
/** What is kept has changed elsewhere: the field shows it, unless the owner is writing in it. */
export const followKept = (f: KeptField, kept: string): KeptField => f.text === f.base ? { text: kept, base: kept } : f
/** Only what the owner has written there; null: nothing, so what is kept stays. */
export const toKeep = (f: KeptField): string | null => f.text.trim() === f.base.trim() ? null : f.text

/** The shop a timed task names, unless it is the only one there is to name. */
export function scheduleShop(shop: string | null, shops: readonly BlueShop[]): string | null {
  if (!shop || shops.length === 1 && shops[0].slug === shop) return null
  return shops.find((x) => x.slug === shop)?.name ?? shop
}

/** Whether the keyboard may go to the box of a form: it is nowhere, or already in that form. */
export const mayTakeFocus = <T>(active: T | null, body: T, form: { contains(node: T): boolean } | null): boolean =>
  active === null || active === body || !!form?.contains(active)

/** Dictated words go after what is already written. */
export function appendHeard(old: string, heard: string, max = 4000): string {
  const said = heard.trim()
  if (!said) return old
  return (old.trim() ? `${old.replace(/\s+$/, '')} ${said}` : said).slice(0, max)
}

/** The history's hits that the timeline does not show itself. */
export const otherHits = (hits: readonly BlueHistoryHit[], shown: ReadonlySet<string>): BlueHistoryHit[] => hits.filter((h) => !shown.has(h.id))
