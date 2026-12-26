// Desktop settings, persisted as JSON in userData/settings.json. Pure apart from the file path the caller passes,
// so it is testable under plain node.
import * as fs from 'node:fs'
import type { SettingsStore } from './context'
import { isQuietChoice, type QuietChoice } from './quiet-hours'

export interface Settings {
  /** Closing the window hides it to the tray instead of quitting. */
  runInBackground: boolean
  /** Start Haszno (hidden, in the tray) when the user logs in. */
  launchAtLogin: boolean
  /** Desktop notifications, all of them; the kinds below only count while this is on. */
  notifications: boolean
  notifyOrders: boolean
  notifyMessages: boolean
  notifyFailedOrders: boolean
  notifyStuckOrders: boolean
  notifyReturns: boolean
  notifyStock: boolean
  notifyPayment: boolean
  /** Notifications are only counted in these hours (features/quiet-hours.ts). */
  quietHours: QuietChoice
  /** Send shipping-label PDFs straight to labelPrinter instead of saving them. */
  directLabelPrint: boolean
  /** The system's name of the printer for labels; null = ask / save as usual. */
  labelPrinter: string | null
  /** Global shortcut for quick search, Electron accelerator syntax. */
  quickSearchShortcut: string
  /** Unload the page after this many minutes hidden in the tray (0 = never) to free RAM. */
  unloadWhenHiddenMinutes: number
  /** Update channel: 'stable' releases only, or 'beta' prereleases too. */
  updateChannel: 'stable' | 'beta'
  /** Download a new version by itself, and restart into it when nobody uses the app (features/auto-restart.ts). */
  autoUpdate: boolean
  /** Last app version whose „Újdonságok” card was shown ('' = never). */
  lastSeenVersion: string
  /** A new installation: „Bemutató” still has to come after the first sign-in (features/intro.ts). */
  introDue: boolean
  /** Weekly unattended Google Ads review (read scope) via the local agent. Off by default. */
  adsWeeklyEnabled: boolean
  /** 0 = vasárnap … 6 = szombat. */
  adsWeeklyDay: number
  /** Local hour 0–23. */
  adsWeeklyHour: number
  /** Sign in by itself at start from the saved sign-in when the session has expired. */
  autoLogin: boolean
  /** Ask for Touch ID before the saved sign-in is used (only offered where the OS can prompt for it). */
  confirmSavedLogin: boolean
  /** Lock (sign out) after this many minutes of system idle time; 0 = off. */
  autoLockMinutes: number
}

export const AUTO_LOCK_CHOICES = [0, 5, 15, 30, 60] as const

export const DEFAULT_SETTINGS: Settings = {
  runInBackground: true,
  launchAtLogin: false,
  notifications: true,
  notifyOrders: true,
  notifyMessages: true,
  notifyFailedOrders: true,
  notifyStuckOrders: true,
  notifyReturns: true,
  notifyStock: true,
  notifyPayment: true,
  quietHours: 'off',
  directLabelPrint: false,
  labelPrinter: null,
  quickSearchShortcut: 'CommandOrControl+Shift+H',
  unloadWhenHiddenMinutes: 15,
  updateChannel: 'stable',
  autoUpdate: true,
  lastSeenVersion: '',
  introDue: false,
  adsWeeklyEnabled: false,
  adsWeeklyDay: 1,
  adsWeeklyHour: 8,
  autoLogin: true,
  confirmSavedLogin: false,
  autoLockMinutes: 0,
}

export function parseSettings(raw: unknown): Settings {
  const s: Settings = { ...DEFAULT_SETTINGS }
  if (!raw || typeof raw !== 'object') return s
  const r = raw as Record<string, unknown>
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const v = r[key]
    const d = DEFAULT_SETTINGS[key]
    if (key === 'updateChannel') {
      if (v === 'stable' || v === 'beta') s.updateChannel = v
    } else if (key === 'quietHours') {
      if (isQuietChoice(v)) s.quietHours = v
    } else if (key === 'labelPrinter') {
      if (v === null || (typeof v === 'string' && v.length > 0 && v.length < 256)) s.labelPrinter = v as string | null
    } else if (key === 'autoLockMinutes') {
      if (typeof v === 'number' && (AUTO_LOCK_CHOICES as readonly number[]).includes(v)) s.autoLockMinutes = v
    } else if (key === 'adsWeeklyDay' || key === 'adsWeeklyHour') {
      const max = key === 'adsWeeklyDay' ? 6 : 23
      if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max) s[key] = v
    } else if (typeof v === typeof d) {
      if (typeof v === 'number' && !(Number.isFinite(v) && v >= 0 && v <= 24 * 60)) continue
      ;(s as unknown as Record<string, unknown>)[key] = v
    }
  }
  return s
}

export function createSettingsStore(file: string): SettingsStore {
  let current: Settings
  try {
    current = parseSettings(JSON.parse(fs.readFileSync(file, 'utf8')))
  } catch {
    current = { ...DEFAULT_SETTINGS }
  }
  const listeners = new Set<(s: Settings) => void>()
  return {
    get: () => current,
    set(patch) {
      current = parseSettings({ ...current, ...patch })
      try {
        fs.writeFileSync(file, JSON.stringify(current, null, 2))
      } catch {
        /* non-fatal: keeps working in memory */
      }
      for (const l of [...listeners]) l(current)
      return current
    },
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
