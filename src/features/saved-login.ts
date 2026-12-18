import { ipcMain, safeStorage } from 'electron'
import * as path from 'node:path'
import type { AppContext } from './context'
import { createSavedLoginStore, isSignInPage } from './saved-login-logic'

/**
 * „Belépési adatok megjegyzése ezen a gépen”: the sign-in page asks for the saved pair on open and saves (or forgets)
 * it after the server accepted the password. Only the main window's top frame on haszno.com/belepes is answered.
 */
export function installSavedLogin(ctx: AppContext, userData: string): void {
  const store = createSavedLoginStore(path.join(userData, 'saved-login.enc'), safeStorage)
  const fromSignInPage = (e: Electron.IpcMainInvokeEvent): boolean => {
    const w = ctx.getWindow()
    const frame = e.senderFrame
    return !!w && e.sender === w.webContents && !!frame && frame === e.sender.mainFrame && isSignInPage(frame.url, ctx.appUrl)
  }
  ipcMain.handle('saved-login:get', (e) => (fromSignInPage(e) ? store.get() : null))
  ipcMain.handle('saved-login:save', (e, email: unknown, password: unknown) => {
    if (!fromSignInPage(e) || typeof email !== 'string' || typeof password !== 'string') return false
    return store.set({ email: email.trim(), password })
  })
  ipcMain.handle('saved-login:clear', (e) => {
    if (fromSignInPage(e)) store.clear()
  })
}
