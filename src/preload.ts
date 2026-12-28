import { contextBridge, ipcRenderer } from 'electron'

// Sandboxed preload cannot import `app`; main passes the version as an argument.
const prefix = '--haszno-version='
const version = process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length) ?? ''

// BLUE's panel follows the page's own „Sötét mód” switch, which lives in the page's localStorage.
function reportAppearance(): void {
  try {
    ipcRenderer.send('haszno:appearance', localStorage.getItem('haszno.app.appearance') === 'dark')
  } catch { /* offline page: no storage, the panel keeps what it had */ }
}
window.addEventListener('DOMContentLoaded', reportAppearance)
window.addEventListener('haszno:appearance-change', reportAppearance)
window.addEventListener('storage', reportAppearance)
ipcRenderer.on('haszno:ask-appearance', reportAppearance)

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
  /**
   * The workspace inside this window. It is a view of the app's own that lies over the page: the page only says where its
   * place is, in CSS pixels of the viewport (null: hide it), and never sees what is in it.
   */
  workspace: Object.freeze({
    place: (at: { x: number; y: number; width: number; height: number } | null): void => {
      ipcRenderer.send('haszno:workspace-place', at && { x: Number(at.x), y: Number(at.y), width: Number(at.width), height: Number(at.height) })
    },
    state: (): Promise<{ where: 'inside' | 'window'; open: boolean }> => ipcRenderer.invoke('haszno:workspace-state'),
    onState: (listener: (state: { where: 'inside' | 'window'; open: boolean }) => void): (() => void) => {
      const fn = (_e: unknown, state: { where: 'inside' | 'window'; open: boolean }): void => listener(state)
      ipcRenderer.on('haszno:workspace-state-changed', fn)
      return () => { ipcRenderer.removeListener('haszno:workspace-state-changed', fn) }
    },
    attach: (): void => { ipcRenderer.send('haszno:workspace-attach') },
    detach: (): void => { ipcRenderer.send('haszno:workspace-detach') }
  }),
  signInWithBrowser: (next?: unknown) => {
    ipcRenderer.send('haszno:sign-in-with-browser', typeof next === 'string' && next.length <= 512 ? next : undefined)
  }
}))
