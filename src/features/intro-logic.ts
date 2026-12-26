// „Bemutató”: which steps there are, what a switch in them changes, and when it may come by itself. Pure.
import { stripLang } from '../auth-guard-logic'
import type { BlueState } from '../workspace/types'
import { phoneUrl, qrPath } from '../workspace/qr'
import { isQuietChoice, QUIET_CHOICES, quietLabel } from './quiet-hours'
import type { Settings } from './settings'

export interface Printer { name: string; label: string }
export interface IntroView {
  notify: { notifications: boolean; quiet: string; choices: [string, string][]; launch: boolean; /** Null: there is no tray to hide into. */ background: boolean | null }
  /** Null: no printer, no step. chosen: '' = labels are saved, as always. */
  label: { printers: [string, string][]; chosen: string } | null
  /** Null until it is read. */
  blue: { supported: boolean; needs: [string, boolean][]; phone: { size: number; path: string; address: string } | null } | null
}

export function introView(s: Settings, o: { tray: boolean; printers: readonly Printer[]; blue: BlueState | null; origin: string }): IntroView {
  const here = o.printers.some((p) => p.name === s.labelPrinter)
  return {
    notify: { notifications: s.notifications, quiet: s.quietHours, choices: QUIET_CHOICES.map((c) => [c, quietLabel(c)]), launch: s.launchAtLogin, background: o.tray ? s.runInBackground : null },
    label: o.printers.length ? { printers: o.printers.map((p) => [p.name, p.label]), chosen: s.directLabelPrint && here ? s.labelPrinter! : '' } : null,
    blue: o.blue && {
      supported: o.blue.supported,
      needs: o.blue.supported ? [['tmux', o.blue.tmux], ['Claude Code', o.blue.claude], ['Haszno-kulcs írási joggal', o.blue.access === 'write']] : [],
      phone: o.blue.supported ? { ...qrPath(phoneUrl(o.origin)), address: phoneUrl(o.origin).replace(/^https:\/\//, '') } : null
    }
  }
}

/** What the page's switch changes; null: it is none of these, or not a value it can have. */
export function introPatch(key: unknown, value: unknown, printers: readonly Printer[]): Partial<Settings> | null {
  switch (key) {
    case 'notifications': case 'launchAtLogin': case 'runInBackground': return typeof value === 'boolean' ? { [key]: value } : null
    case 'quietHours': return isQuietChoice(value) ? { quietHours: value } : null
    // Both at once: one without the other would do nothing, or ask for a printer later.
    case 'label': return value === '' ? { directLabelPrint: false } : printers.some((p) => p.name === value) ? { directLabelPrint: true, labelPrinter: value as string } : null
    default: return null
  }
}

export interface IntroMoment { due: boolean; url: string; origin: string; /** The main window is what the owner looks at. */ inFront: boolean }
/** It may come by itself on this page; whether somebody writes there and is signed in is asked after this. */
export function mayCome(m: IntroMoment): boolean {
  const url = URL.parse(m.url), path = url ? stripLang(url.pathname) : ''
  return m.due && m.inFront && url?.origin === m.origin && (path === '/app' || path.startsWith('/app/'))
}

/**
 * Asked of the page: is a form open, or somebody writing? A field to search in is no form. When in doubt it is one, and
 * „Bemutató” waits for another page.
 */
export const FORM_OPEN = `(() => {
  const seen = (e) => e.checkVisibility ? e.checkVisibility() : e.getClientRects().length > 0
  const text = (e) => e.matches('textarea, select, [contenteditable=""], [contenteditable="true"]') || e.matches('input') && !/^(?:search|button|submit|reset|hidden|image|checkbox|radio)$/.test(e.type)
  const search = (e) => e.closest('[role="search"]') !== null || e.getAttribute('role') === 'searchbox'
  const active = document.activeElement
  if (active && active !== document.body && (text(active) || active.matches('input[type="search"]'))) return true
  const open = [...document.querySelectorAll('dialog[open], [role="dialog"], [aria-modal="true"]')].some(seen)
  return open || [...document.querySelectorAll('form input, form textarea, form select, textarea, [contenteditable="true"]')].some((e) => text(e) && !search(e) && seen(e))
})()`

/** Neither file is there before the app has run once: whoever has used it already does not get „Bemutató” with an update. */
export const isFreshInstall = (exists: (file: string) => boolean): boolean => !exists('settings.json') && !exists('window-state.json')
