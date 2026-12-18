import { contextBridge, ipcRenderer } from 'electron'

// Sandboxed preload cannot import `app`; main passes the version as an argument.
const prefix = '--haszno-version='
const version = process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length) ?? ''

// The page learns the app version and platform. savedLogin answers only on haszno.com/belepes (checked in main).
// signInWithBrowser asks main to open the system browser for „Belépés a böngészővel” (features/session-sync.ts);
// nothing secret ever comes back to the page from it.
contextBridge.exposeInMainWorld('hasznoDesktop', Object.freeze({
  version,
  platform: process.platform,
  savedLogin: Object.freeze({
    get: (): Promise<unknown> => ipcRenderer.invoke('saved-login:get'),
    save: (email: string, password: string): Promise<boolean> => ipcRenderer.invoke('saved-login:save', String(email), String(password)),
    clear: (): Promise<void> => ipcRenderer.invoke('saved-login:clear')
  }),
  signInWithBrowser: (next?: unknown) => {
    ipcRenderer.send('haszno:sign-in-with-browser', typeof next === 'string' ? next.slice(0, 512) : undefined)
  }
}))
