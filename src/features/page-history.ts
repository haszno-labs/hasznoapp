// Back, forward and home for the main window: it has no toolbar, and some pages have no way out of their own.
// Types only from electron, so it is testable under plain node.
import type { BrowserWindow, MenuItemConstructorOptions } from 'electron'

export type HistoryStep = 'back' | 'forward' | 'home'

/** With nothing to go back to (a page opened from a link), „Vissza” leads to the start page instead of doing nothing. */
export function stepHistory(w: BrowserWindow | null, step: HistoryStep, home: string): void {
  if (!w || w.isDestroyed()) return
  const history = w.webContents.navigationHistory
  if (step === 'forward') {
    if (history.canGoForward()) history.goForward()
  } else if (step === 'back' && history.canGoBack()) history.goBack()
  else void w.webContents.loadURL(home)
}

/** The side buttons of a mouse (Windows, Linux). */
export function attachMouseHistory(w: BrowserWindow, home: string): void {
  w.on('app-command', (_e, command) => {
    if (command === 'browser-backward') stepHistory(w, 'back', home)
    else if (command === 'browser-forward') stepHistory(w, 'forward', home)
  })
}

/** On a Mac Option+arrow moves the cursor in a text, so it has the browsers' own keys there. */
export function historyItems(step: (s: HistoryStep) => void, platform: string): MenuItemConstructorOptions[] {
  const mac = platform === 'darwin'
  return [
    { label: 'Vissza', accelerator: mac ? 'Cmd+[' : 'Alt+Left', click: () => step('back') },
    { label: 'Előre', accelerator: mac ? 'Cmd+]' : 'Alt+Right', click: () => step('forward') },
    { label: 'Kezdőlap', accelerator: mac ? 'Cmd+Shift+Home' : 'Alt+Home', click: () => step('home') }
  ]
}
