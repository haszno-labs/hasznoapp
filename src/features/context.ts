// Shared contract for desktop features (tray, notifications, label printing, deep links, quick search, memory).
// main.ts builds one AppContext and calls each feature's install(ctx) once the main window exists.
// Features must not import main.ts; everything they need from the shell comes through this context.
import type { BrowserWindow, MenuItemConstructorOptions } from 'electron'
import type { Settings } from './settings'

export interface AppContext {
  /** https://haszno.com/app (or HASZNO_URL in dev). */
  appUrl: string
  /** Origin of appUrl, e.g. https://haszno.com — use it for API calls with the window's session cookies. */
  appOrigin: string
  /** Absolute path of the packaged assets/ dir (icon.png, mark.png). */
  assetsDir: string
  /** The main window, or null while it does not exist. */
  getWindow(): BrowserWindow | null
  /** Show + focus the main window (restores it from the tray / minimised state). */
  showWindow(): void
  /** Load an internal haszno.com URL in the main window and show it. External URLs are refused. */
  navigate(url: string): void
  /** Called right before navigate() loads a URL (e.g. the memory saver drops its pending restore). */
  onNavigate(listener: (url: string) => void): () => void
  /** Another account (or none: null) is signed in now: drop what was read for the previous one. */
  onAccountChange(listener: (accountId: number | null) => void): () => void
  /** Open an http(s)/mailto URL in the system browser. */
  openExternal(url: string): void
  /** True once the user really quits (menu Kilépés, tray Kilépés, update install) — not on window close. */
  isQuitting(): boolean
  /** Mark the app as quitting and quit. */
  quit(): void
  settings: SettingsStore
  /** Features add their entries to the shared „Beállítások” submenu (app menu + tray menu). */
  registerSettingsItems(build: () => MenuItemConstructorOptions[]): void
  /** Rebuild the app menu and the tray menu (call after a setting changed). */
  refreshMenus(): void
  log(message: string, err?: unknown): void
}

export interface SettingsStore {
  get(): Settings
  set(patch: Partial<Settings>): Settings
  onChange(listener: (s: Settings) => void): () => void
}

/** Every feature module exports one installer with this shape. */
export type FeatureInstaller = (ctx: AppContext) => void | { dispose?: () => void }
