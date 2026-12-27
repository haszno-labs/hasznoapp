// What a scheduled run left behind, for the app and its page alike. Pure.
import type { BlueRun } from './types'

/** Begins the app's line about a saved article; an article is no part of the draft that "before and after" is about. */
export const BLOG_SAVED = 'Blogvázlat mentve: '

/** The titles of the articles a scheduled run has saved, each once: the page's only word of them once the run is over. */
export const blogDrafts = (r: Pick<BlueRun, 'drafts' | 'messages'>): string[] =>
  r.drafts ? [...new Set(r.messages.flatMap((m) => m.from === 'app' && m.text.startsWith(BLOG_SAVED) ? [m.text.slice(BLOG_SAVED.length)] : []))] : []

/** The scheduled run has saved a draft. */
export const madeDrafts = (r: Pick<BlueRun, 'drafts' | 'messages'>): boolean =>
  r.drafts === true && (r.messages.some((m) => m.kind === 'save') || blogDrafts(r).length > 0)

/** …and still waits for the owner: neither looked at nor taken back. */
export const waitsForLook = (r: Pick<BlueRun, 'drafts' | 'messages' | 'seen' | 'draft'>): boolean => madeDrafts(r) && !r.seen && !r.draft?.undone

/** A run keeps no time of its end; the last thing written into it is the nearest. */
export const endedAt = (r: Pick<BlueRun, 'createdAt' | 'messages'>): number => Math.max(Date.parse(r.createdAt), ...r.messages.map((m) => Date.parse(m.at)).filter(Number.isFinite))

/** A look-around has the app's own task as its goal, and a schedule's goal begins with the app's words: neither is a name. */
export const runTitle = (r: Pick<BlueRun, 'survey' | 'scheduled' | 'title' | 'goal'>): string =>
  r.scheduled ? r.title ?? 'Időzített feladat' : r.survey ? 'Webshop átnézése' : r.goal
