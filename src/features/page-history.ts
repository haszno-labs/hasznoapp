// Back, forward and home for the main window: it has no toolbar, and some pages have no way out of their own.
// Types only from electron, so it is testable under plain node.
import type { BaseWindow, BrowserWindow, MenuItemConstructorOptions } from 'electron'

export type HistoryStep = 'back' | 'forward' | 'home'

const isPage = (url: string, page: string): boolean => {
  const plain = (u: string): string => u.replace(/[?#].*$/, '').replace(/\/$/, '')
  return plain(url) === plain(page)
}

/** With nothing to go back to (a page opened from a link), „Vissza” leads to the start page instead of doing nothing. */
export function stepHistory(w: BrowserWindow | null, step: HistoryStep, home: string): void {
  if (!w || w.isDestroyed()) return
  const wc = w.webContents
  const history = wc.navigationHistory
  if (step === 'forward') {
    if (history.canGoForward()) history.goForward()
    return
  }
  if (step === 'home') {
    void wc.loadURL(home).catch(() => {})
    return
  }
  if (history.canGoBack()) history.goBack()
  // Already there: loading it again would only lose what is typed in it.
  else if (!isPage(wc.getURL(), home)) {
    // The page that was left must not be what the next „Vissza” leads to.
    void wc.loadURL(home).then(() => { if (!w.isDestroyed()) history.clear() }, () => {})
  }
}

/** The side buttons of a mouse (Windows, Linux). */
export function attachMouseHistory(w: BrowserWindow, home: string): void {
  w.on('app-command', (_e, command) => {
    if (command === 'browser-backward') stepHistory(w, 'back', home)
    else if (command === 'browser-forward') stepHistory(w, 'forward', home)
  })
}

/**
 * On a Mac Option+arrow moves the cursor in a text, so it has Cmd+[ and Cmd+] there. Cmd+Shift+H is quick search's.
 * `step` gets the window the keys were pressed in: the menu is every window's.
 */
export function historyItems(step: (s: HistoryStep, from?: BaseWindow) => void, platform: string): MenuItemConstructorOptions[] {
  const mac = platform === 'darwin'
  return [
    { label: 'Vissza', accelerator: mac ? 'Cmd+[' : 'Alt+Left', click: (_i, from) => step('back', from) },
    { label: 'Előre', accelerator: mac ? 'Cmd+]' : 'Alt+Right', click: (_i, from) => step('forward', from) },
    { label: 'Kezdőlap', accelerator: mac ? 'Cmd+Shift+Home' : 'Alt+Home', click: (_i, from) => step('home', from) }
  ]
}
