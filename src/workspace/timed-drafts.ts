// What a scheduled run left behind, for the app and its page alike. Pure.
import type { BlueRun } from './types'

/** Begins the app's line about a saved article; an article is no part of the draft that "before and after" is about. */
export const BLOG_SAVED = 'Blogvázlat mentve: '

/** The scheduled run has saved a draft that nobody has seen yet. */
export const madeDrafts = (r: Pick<BlueRun, 'drafts' | 'messages'>): boolean =>
  r.drafts === true && r.messages.some((m) => m.kind === 'save' || (m.from === 'app' && m.text.startsWith(BLOG_SAVED)))

/** A look-around has the app's own task as its goal, and a schedule's goal begins with the app's words: neither is a name. */
export const runTitle = (r: Pick<BlueRun, 'survey' | 'scheduled' | 'title' | 'goal'>): string =>
  r.scheduled ? r.title ?? 'Időzített feladat' : r.survey ? 'Webshop átnézése' : r.goal
