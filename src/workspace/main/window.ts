import { app as electronApp, BrowserWindow, Notification, dialog, ipcMain, powerMonitor, powerSaveBlocker, screen, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import * as path from 'node:path'
import type { AppContext } from '../../features/context'
import { findProgram } from '../../features/agent/detect'
import type { BlueState, HasznoAccess, WorkspaceMainContext } from '../types'
import { parseLook, type Look } from '../look'
import { installArtifacts } from './artifacts'
import { installBlue, type BlueDeps } from './blue'
import { createEyes } from './blue/eyes'
import { createFilm } from './blue/film'
import { createShrink } from './blue/shrink'
import { linuxOnBattery } from './blue/awake'
import { createExtras } from './blue/extras'
import { readJson, writeJson } from './blue/memory'
import { createStage } from './blue/stage'
import { installChanges } from './changes'
import { installCredits } from './credits'
import { installHasznoProjects, type HasznoProjectsDeps } from './haszno-projects'
import { allowCheck, allowRequest } from './permissions'
import { installPreview } from './preview'
import { installRaces } from './races'
import { installRepos } from './repos'
import { leaveGuard, writeGuard } from './guard'
import { installTerminals } from './terminals'
import { installUsage } from './usage'

/**
 * The workspace: projects, worktrees, terminals, artifacts. A separate window with its own local page and preload, so the
 * haszno.com page in the main window can never reach a terminal or a file.
 */
export function installWorkspace(ctx: AppContext, userDataDir: string, access: HasznoAccess, haszno: Omit<HasznoProjectsDeps, 'projects'> & { /** A POST with `{}` on haszno.com with the main window's sign-in. */ post(path: string): Promise<Response> }, app?: BlueDeps['app'], help?: { needs(): void }): { open(at?: 'blue'): void; window(): BrowserWindow | null; mini(): BrowserWindow | null; reopenMini(): void; closeMini(): void; moved(): void; busy(asked?: boolean): boolean; dispose(): void; look(): Look; setLook(v: Look): void; blue: { state(): Promise<BlueState>; set: ReturnType<typeof createExtras>['set']; take: ReturnType<typeof installBlue>['take'] } } {
  let win: BrowserWindow | null = null
  const page = path.join(__dirname, '..', 'renderer', 'index.html')
  /** Unfinished requests of the page: a repository being cloned goes on after the window is closed. */
  let calls = 0

  const trusted = (e: IpcMainEvent | IpcMainInvokeEvent): boolean =>
    !!win && !win.isDestroyed() && e.sender === win.webContents && e.senderFrame === win.webContents.mainFrame

  const main: WorkspaceMainContext = {
    userDataDir,
    handle: (channel, fn) => ipcMain.handle(`workspace:${channel}`, async (e, ...args: unknown[]) => {
      if (!trusted(e)) return { ok: false, message: 'Nem engedélyezett hívás.' }
      calls++
      try {
        return { ok: true, value: await fn(...args) }
      } catch (err) {
        ctx.log(`workspace ${channel}`, err)
        return { ok: false, message: err instanceof Error ? err.message : 'Ismeretlen hiba.' }
      } finally {
        calls--
      }
    }),
    on: (channel, fn) => void ipcMain.on(`workspace:${channel}`, (e, ...args: unknown[]) => {
      if (trusted(e)) fn(...args)
    }),
    send: (channel, ...args) => {
      if (win && !win.isDestroyed()) win.webContents.send(`workspace:${channel}`, ...args)
    },
    pickFolder: async () => {
      if (!win) return null
      const res = await dialog.showOpenDialog(win, { title: 'Projekt mappája', properties: ['openDirectory'] })
      return res.canceled ? null : res.filePaths[0] ?? null
    },
    openPath: async (p) => {
      const problem = await shell.openPath(p)
      if (problem) throw new Error('A fájlt nem sikerült megnyitni.')
    },
    trash: (p) => shell.trashItem(p),
    notify: (title, body, away) => {
      const there = !!win && !win.isDestroyed()
      if ((there ? win!.isFocused() : !away) || !Notification.isSupported()) return
      const n = new Notification({ title, body })
      n.on('click', () => there ? open() : open('blue'))
      n.show()
    },
    log: ctx.log
  }
  // Not in the page's own storage: this window's session is in memory only, so there it was gone at the next start.
  const lookFile = path.join(userDataDir, 'workspace-look.json')
  let look = parseLook(readJson(lookFile, 1000))
  const keepLook = (v: unknown): void => {
    look = parseLook(v)
    try { writeJson(lookFile, look, 1000) } catch (err) { ctx.log('workspace look', err) }
  }
  main.handle('look.set', keepLook)
  // Asked before the first render, so that a light window does not begin dark.
  ipcMain.on('workspace:look.get', (e) => { e.returnValue = trusted(e) ? look : null })
  main.handle('help.needs', () => help?.needs())

  // Also for the agents in tmux that were started before the app was.
  writeGuard(userDataDir, ctx.log)
  const terminals = installTerminals(main, () => repos)
  const repos = installRepos(main, { hasRunningTerminal: (id) => terminals.hasRunning(id) })
  installHasznoProjects(main, { ...haszno, projects: repos.projects })
  installArtifacts(main, repos)
  const usage = installUsage(main, terminals.claudeUsage)
  const signedIn = { onAccountChange: ctx.onAccountChange, onPageLoad: (listener: () => void) => {
    const page = ctx.getWindow()?.webContents
    page?.on('did-navigate', listener)
    return () => void page?.removeListener('did-navigate', listener)
  } }
  const credits = installCredits(main, { ...signedIn, get: haszno.get, openPage: (p) => ctx.navigate(ctx.appOrigin + p) })
  installChanges(main, repos)
  installRaces(main, repos, terminals.start)
  const extras = createExtras(main, path.join(userDataDir, 'blue'), {
    find: findProgram,
    createWindow: (o) => new BrowserWindow(o),
    ipc: ipcMain,
    screen: {
      workAreas: () => {
        const first = screen.getPrimaryDisplay()
        return [first, ...screen.getAllDisplays().filter((d) => d.id !== first.id)].map((d) => d.workArea)
      },
      onChange: (listener) => {
        screen.on('display-removed', listener)
        screen.on('display-metrics-changed', listener)
        return () => {
          screen.removeListener('display-removed', listener)
          screen.removeListener('display-metrics-changed', listener)
        }
      }
    },
    open: () => open('blue'),
    awake: {
      blocker: powerSaveBlocker,
      power: {
        onBattery: () => process.platform === 'linux' ? linuxOnBattery() : powerMonitor.isOnBatteryPower(),
        onChange: (listener) => {
          powerMonitor.on('on-ac', listener)
          powerMonitor.on('on-battery', listener)
          return () => {
            powerMonitor.removeListener('on-ac', listener)
            powerMonitor.removeListener('on-battery', listener)
          }
        }
      }
    }
  })
  const blue = installBlue(main, { app, credits: { ...signedIn, post: haszno.post, origin: ctx.appOrigin, spent: credits.refresh }, projects: () => repos.projects.list(), usage, extra: extras, access, find: findProgram, attach: terminals.attach, isRunning: terminals.isRunning, appShells: terminals.shells, appFolders: terminals.folders, command: path.join(ctx.assetsDir, 'blue-cli.sh'),
    code: () => electronApp?.isPackaged && process.env.APPIMAGE && process.env.APPDIR && process.execPath.startsWith(`${process.env.APPDIR}/`) // not inherited from another AppImage
      ? { exec: process.env.APPIMAGE, script: 'app.asar/dist/blue-code/main.js', launcher: process.env.APPIMAGE }
      : { exec: process.execPath, script: path.join(ctx.assetsDir, '..', 'dist', 'blue-code', 'main.js'), launcher: electronApp?.isPackaged ? process.execPath : null }, eyes: createEyes(main.log), film: createFilm(), shrink: createShrink(), stage: createStage(main.log) })
  const preview = installPreview(main, () => win, ctx.openExternal)

  function open(at?: 'blue'): void {
    if (win && !win.isDestroyed()) {
      if (at) main.send('page', at)
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
      return
    }
    const w = new BrowserWindow({
      width: 1440, height: 900, minWidth: 900, minHeight: 600,
      title: 'Haszno munkaterület', icon: path.join(ctx.assetsDir, 'icon.png'),
      backgroundColor: '#0a0a0a', autoHideMenuBar: true, show: false,
      titleBarStyle: 'hidden',
      ...(process.platform === 'darwin'
        ? { trafficLightPosition: { x: 12, y: 12 } }
        : { titleBarOverlay: { height: 36, color: '#171717', symbolColor: '#fafafa' } }),
      webPreferences: {
        contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false,
        partition: 'workspace', preload: path.join(__dirname, '..', 'preload.js')
      }
    })
    win = w
    w.setMenuBarVisibility(false)
    // The page picks the theme (look.ts); the strip of the window buttons follows it.
    if (process.platform !== 'darwin') w.webContents.on('did-change-theme-color', (_e, color) => {
      const light = color?.toLowerCase() === '#e9e9e9'
      w.setTitleBarOverlay({ height: 36, color: light ? '#e9e9e9' : '#171717', symbolColor: light ? '#171717' : '#fafafa' })
    })
    const own = (wc: Electron.WebContents | null, isMainFrame: boolean): boolean => !w.isDestroyed() && wc === w.webContents && isMainFrame
    w.webContents.session.setPermissionRequestHandler((wc, permission, cb, details) => {
      cb(allowRequest(permission, own(wc, details.isMainFrame), 'mediaTypes' in details ? details.mediaTypes : undefined))
    })
    w.webContents.session.setPermissionCheckHandler((wc, permission, _origin, details) => allowCheck(permission, own(wc, details.isMainFrame), details.mediaType))
    w.webContents.setWindowOpenHandler(({ url }) => {
      ctx.openExternal(url)
      return { action: 'deny' }
    })
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.webContents.on('will-frame-navigate', (e) => {
      if (!e.isMainFrame) e.preventDefault()
    })
    w.once('ready-to-show', () => w.show())
    w.on('close', preview.dispose)
    w.on('closed', () => {
      if (win === w) win = null
    })
    void w.loadFile(page, at ? { hash: at } : undefined)
    extras.reopen()
  }
  return { look: () => look, setLook: (v) => { keepLook(v); main.send('look', look) }, blue: { state: blue.state, set: extras.set, take: blue.take }, open, window: () => win && !win.isDestroyed() ? win : null, mini: extras.window, reopenMini: extras.reopen, closeMini: extras.close, moved: blue.moved, busy: (asked) => calls > 0 || terminals.working() || terminals.holds() || blue.busy(asked), dispose: () => { credits.dispose(); blue.dispose(); extras.dispose(); terminals.dispose(); leaveGuard(userDataDir) } }
}
