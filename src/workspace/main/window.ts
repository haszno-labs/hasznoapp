import { homedir } from 'node:os'
import { app as electronApp, BrowserWindow, WebContentsView, Notification, dialog, ipcMain, nativeTheme, powerMonitor, powerSaveBlocker, screen, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import * as path from 'node:path'
import type { AppContext } from '../../features/context'
import { findProgram } from '../../features/agent/detect'
import type { BlueState, FrameState, HasznoAccess, PreviewBounds, WorkspaceMainContext } from '../types'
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
import { claudeConsents } from './consents'
import { installChanges } from './changes'
import { installCredits } from './credits'
import { installHasznoProjects, type HasznoProjectsDeps } from './haszno-projects'
import { allowCheck, allowRequest } from './permissions'
import { bluePage, frameChange, placement } from './frame'
import { installPreview } from './preview'
import { installRaces } from './races'
import { installRepos } from './repos'
import { leaveGuard, writeGuard } from './guard'
import { installTerminals } from './terminals'
import { installUsage } from './usage'

/**
 * The workspace: projects, worktrees, terminals, artifacts. A view with its own local page and preload, in the main window or in
 * one of its own: the haszno.com page can never reach a terminal or a file, it only says where the view goes.
 */
export function installWorkspace(ctx: AppContext, userDataDir: string, access: HasznoAccess, haszno: Omit<HasznoProjectsDeps, 'projects'> & { /** A POST with `{}` on haszno.com with the main window's sign-in. */ post(path: string): Promise<Response> }, app?: BlueDeps['app'], help?: { needs(): void }): { open(at?: 'blue'): void; window(): BrowserWindow | null; watch(w: BrowserWindow): void; mini(): BrowserWindow | null; reopenMini(): void; closeMini(): void; moved(): void; busy(asked?: boolean): boolean; dispose(): void; look(): Look; setLook(v: Look): void; blue: { signin: ReturnType<typeof installBlue>['signin']; state(): Promise<BlueState>; set: ReturnType<typeof createExtras>['set']; take: ReturnType<typeof installBlue>['take'] } } {
  let view: WebContentsView | null = null
  let host: BrowserWindow | null = null
  let detached: BrowserWindow | null = null
  const current = (): BrowserWindow | null => host && !host.isDestroyed() ? host : null
  const page = path.join(__dirname, '..', 'renderer', 'index.html')
  /** Unfinished requests of the page: a repository being cloned goes on after the window is closed. */
  let calls = 0

  const trusted = (e: IpcMainEvent | IpcMainInvokeEvent): boolean =>
    !!view && !view.webContents.isDestroyed() && e.sender === view.webContents && e.senderFrame === e.sender.mainFrame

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
      if (view && !view.webContents.isDestroyed()) view.webContents.send(`workspace:${channel}`, ...args)
    },
    pickFolder: async () => {
      const win = current()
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
      const there = !!view
      if ((there ? current()?.isFocused() : !away) || !Notification.isSupported()) return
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
  // The same CLAUDE_CONFIG_DIR the app's terminals get.
  main.handle('claude.consents', async () => claudeConsents(await repos.projects.list(), process.env.CLAUDE_CONFIG_DIR, homedir()))
  const usage = installUsage(main, terminals.claudeUsage)
  /** Who has to hear that the main window loaded a page anew. That window can be closed and made again, and the next shop is chosen in the new one. */
  const pageLoads = new Set<() => void>()
  const signedIn = { onAccountChange: ctx.onAccountChange, onPageLoad: (listener: () => void) => {
    pageLoads.add(listener)
    return () => void pageLoads.delete(listener)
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
  main.handle('blue.signinState', (id) => blue.signin.state(typeof id === 'string' ? id : undefined))
  main.handle('blue.signin', () => blue.signin.start('claude'))
  main.handle('blue.signinCode', (id, code) => blue.signin.paste(typeof id === 'string' ? id : '', typeof code === 'string' ? code : ''))
  main.handle('blue.signinCancel', (id) => blue.signin.cancel(typeof id === 'string' ? id : ''))
  const preview = installPreview(main, ctx.openExternal, () => view && !view.webContents.isDestroyed() ? view.webContents.getZoomFactor() : 1)
  const frameFile = path.join(userDataDir, 'workspace-frame.json')
  let where: FrameState['where'] = readJson(frameFile, 1000) === 'window' ? 'window' : 'inside'
  let rect: unknown = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let requested: 'blue' | undefined
  /** Before the page has told: by the look the owner chose. */
  const wantsLight = (): boolean => look.theme === 'light' || (look.theme === 'system' && !nativeTheme.shouldUseDarkColors)
  let light = wantsLight()
  const ground = (): string => light ? '#ffffff' : '#1f1e1d'
  const state = () => ({ where, open: !!current() })
  let last = state()

  function tellPage(): void {
    const wc = ctx.getWindow()?.webContents
    if (wc && !wc.isDestroyed() && URL.parse(wc.getURL())?.origin === ctx.appOrigin) wc.send('haszno:workspace-state-changed', state())
  }

  function publish(): void {
    const next = state()
    if (last.where === where && last.open === next.open) return
    if (last.where !== where) main.send('frame', { where })
    last = next
    tellPage()
  }

  function change(action: Parameters<typeof frameChange>[0]): void {
    const next = frameChange(action)
    where = next.where
    if (next.remember) {
      try { writeJson(frameFile, where, 1000) } catch (err) { ctx.log('workspace frame', err) }
    }
  }

  function theme(): void {
    if (view && !view.webContents.isDestroyed()) view.setBackgroundColor(ground())
    if (detached && !detached.isDestroyed()) detached.setBackgroundColor(ground())
    if (process.platform !== 'darwin' && detached && !detached.isDestroyed()) {
      detached.setTitleBarOverlay({ height: 36, color: light ? '#f2f2f7' : '#1a1918', symbolColor: light ? '#0f172a' : '#fafafa' })
    }
  }

  function createView(at?: 'blue'): void {
    const v = new WebContentsView({
      webPreferences: {
        contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false,
        partition: 'workspace', preload: path.join(__dirname, '..', 'preload.js')
      }
    })
    view = v
    light = wantsLight()
    v.setBackgroundColor(ground())
    v.webContents.on('did-change-theme-color', (_e, color) => {
      light = color?.toLowerCase() === '#f2f2f7'
      theme()
    })
    const own = (wc: Electron.WebContents | null, isMainFrame: boolean): boolean => view === v && wc === v.webContents && isMainFrame
    v.webContents.session.setPermissionRequestHandler((wc, permission, cb, details) => {
      cb(allowRequest(permission, own(wc, details.isMainFrame), 'mediaTypes' in details ? details.mediaTypes : undefined))
    })
    v.webContents.session.setPermissionCheckHandler((wc, permission, _origin, details) => allowCheck(permission, own(wc, details.isMainFrame), details.mediaType))
    v.webContents.setWindowOpenHandler(({ url }) => {
      ctx.openExternal(url)
      return { action: 'deny' }
    })
    v.webContents.on('will-navigate', (e) => e.preventDefault())
    v.webContents.on('will-frame-navigate', (e) => {
      if (!e.isMainFrame) e.preventDefault()
    })
    const lost = (): void => {
      if (view !== v) return
      rect = null
      release()
      closeHost()
    }
    v.webContents.once('render-process-gone', lost)
    v.webContents.once('destroyed', lost)
    void v.webContents.loadFile(page, at ? { hash: at } : undefined).catch((err) => ctx.log('workspace load', err))
    extras.reopen()
  }

  function cancel(): void {
    if (timer) clearTimeout(timer)
    timer = null
    requested = undefined
  }

  function move(next: BrowserWindow | null, area: PreviewBounds | null): void {
    const focus = !!timer && !!next
    if (next && area) {
      if (!view) createView(timer ? requested : 'blue')
      cancel()
    }
    if (view && host !== next) {
      current()?.contentView.removeChildView(view)
      next?.contentView.addChildView(view)
    }
    host = next
    if (view && area) view.setBounds(area)
    preview.move(next, area)
    if (focus && next?.isFocused()) view?.webContents.focus()
    publish()
  }

  function release(): void {
    preview.dispose()
    move(null, null)
    const old = view
    view = null
    if (old && !old.webContents.isDestroyed()) old.webContents.close()
  }

  function closeHost(): void {
    const w = detached
    detached = null
    if (w && !w.isDestroyed()) w.destroy()
  }

  function separate(): BrowserWindow {
    const w = new BrowserWindow({
      width: 1440, height: 900, minWidth: 900, minHeight: 600,
      title: 'Haszno munkaterület', icon: path.join(ctx.assetsDir, 'icon.png'),
      backgroundColor: ground(), autoHideMenuBar: true, show: false,
      titleBarStyle: 'hidden',
      ...(process.platform === 'darwin'
        ? { trafficLightPosition: { x: 12, y: 12 } }
        : { titleBarOverlay: { height: 36, color: light ? '#f2f2f7' : '#1a1918', symbolColor: light ? '#0f172a' : '#fafafa' } })
    })
    detached = w
    w.setMenuBarVisibility(false)
    // The restart check asks every WebContents about drafts, including this empty host.
    void w.loadURL('about:blank').catch((err) => ctx.log('workspace host', err))
    theme()
    w.on('resize', layout)
    w.once('closed', () => {
      if (detached !== w) return
      detached = null
      if (!ctx.isQuitting()) change('close')
      rect = null
      release()
    })
    return w
  }

  function layout(): void {
    if (where === 'window') {
      if (!detached || detached.isDestroyed()) return
      const [width, height] = detached.getContentSize()
      move(detached, { x: 0, y: 0, width, height })
      return
    }
    const w = ctx.getWindow()
    if (w && rect && !w.webContents.isCrashed() && bluePage(w.webContents.getURL(), ctx.appOrigin)) {
      const [width, height] = w.getContentSize()
      const area = placement(rect, w.webContents.getZoomFactor(), width, height)
      if (area) return move(w, area)
    }
    move(null, null)
  }

  function watch(w: BrowserWindow): void {
    const clear = (): void => {
      rect = null
      if (host === w) move(null, null)
    }
    w.on('resize', layout)
    w.once('closed', clear)
    const wc = w.webContents
    // Not when it only starts: a download never arrives anywhere, and the page would not say its place again.
    wc.on('did-navigate', () => {
      clear()
      for (const l of [...pageLoads]) l()
    })
    wc.on('did-navigate-in-page', (_e, url, top) => {
      if (!top) return
      if (!bluePage(url, ctx.appOrigin)) clear()
      // The place can come before the address does.
      else if (where === 'inside') layout()
    })
    wc.on('render-process-gone', clear)
  }

  function showSeparate(): void {
    const w = detached ?? separate()
    layout()
    if (w.isMinimized()) w.restore()
    w.show()
    w.focus()
    view?.webContents.focus()
  }

  function open(at?: 'blue'): void {
    if (at && view) {
      if (view.webContents.isLoadingMainFrame()) view.webContents.once('did-finish-load', () => main.send('page', at))
      else main.send('page', at)
    }
    if (where === 'window') {
      if (!view) createView(at)
      return showSeparate()
    }
    const w = ctx.getWindow()
    if (w && !w.webContents.isCrashed() && bluePage(w.webContents.getURL(), ctx.appOrigin)) {
      ctx.showWindow()
      if (current() === w) {
        view?.webContents.focus()
        return
      }
    } else ctx.navigate(ctx.appOrigin + '/app/blue')
    if (timer) clearTimeout(timer)
    requested = at
    timer = setTimeout(() => {
      if (ctx.isQuitting()) return
      change('fallback')
      showSeparate()
    }, 5000)
  }

  function attach(): void {
    change('attach')
    layout()
    open()
    closeHost()
  }

  function detach(): void {
    change('detach')
    showSeparate()
  }

  const w = ctx.getWindow()
  if (w) watch(w)
  const fromApp = (e: IpcMainEvent | IpcMainInvokeEvent): boolean =>
    e.sender === ctx.getWindow()?.webContents && e.senderFrame === e.sender.mainFrame && URL.parse(e.senderFrame?.url ?? '')?.origin === ctx.appOrigin
  ipcMain.on('haszno:open-blue', (e) => { if (fromApp(e)) open('blue') })
  ipcMain.handle('haszno:workspace-state', (e) => fromApp(e) ? state() : null)
  ipcMain.on('haszno:workspace-place', (e, raw: unknown) => {
    if (!fromApp(e)) return
    rect = raw
    if (where === 'inside') layout()
  })
  ipcMain.on('haszno:workspace-attach', (e) => { if (fromApp(e)) attach() })
  ipcMain.on('haszno:workspace-detach', (e) => { if (fromApp(e)) detach() })
  ipcMain.on('workspace:frame.get', (e) => { e.returnValue = trusted(e) ? { where } : null })
  main.handle('frame.attach', attach)
  main.handle('frame.detach', detach)
  // The page can be faster than this and have asked in vain.
  tellPage()

  return { look: () => look, setLook: (v) => { keepLook(v); main.send('look', look) }, blue: { signin: blue.signin, state: blue.state, set: extras.set, take: blue.take }, open, window: current, watch, mini: extras.window, reopenMini: extras.reopen, closeMini: extras.close, moved: blue.moved, busy: (asked) => calls > 0 || terminals.working() || terminals.holds() || blue.busy(asked), dispose: () => { cancel(); release(); closeHost(); credits.dispose(); blue.dispose(); extras.dispose(); terminals.dispose(); leaveGuard(userDataDir) } }
}
