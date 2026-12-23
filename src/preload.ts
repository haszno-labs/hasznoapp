import { contextBridge, ipcRenderer } from 'electron'

// Sandboxed preload cannot import `app`; main passes the version as an argument.
const prefix = '--haszno-version='
const version = process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length) ?? ''

// The page learns the app version and platform. savedLogin answers only on haszno.com/belepes (checked in main) and
// never returns the saved password: only its e-mail, and the API's answer when main signs in with it.
// signInWithBrowser asks main to open the system browser for „Belépés a böngészővel” (features/session-sync.ts);
// nothing secret ever comes back to the page from it.
contextBridge.exposeInMainWorld('hasznoDesktop', Object.freeze({
  version,
  platform: process.platform,
  savedLogin: Object.freeze({
    email: (): Promise<string | null> => ipcRenderer.invoke('saved-login:email'),
    remember: (keep: boolean): Promise<void> => ipcRenderer.invoke('saved-login:remember', keep === true),
    signIn: (): Promise<{ status: number; body: unknown }> => ipcRenderer.invoke('saved-login:sign-in')
  }),
  /** BLUE's page in the workspace window. */
  openBlue: () => { ipcRenderer.send('haszno:open-blue') },
  signInWithBrowser: (next?: unknown) => {
    ipcRenderer.send('haszno:sign-in-with-browser', typeof next === 'string' && next.length <= 512 ? next : undefined)
  }
}))
