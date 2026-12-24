// A small window that stays on top with BLUE's state. Off until the owner asks for it. It can only look and bring BLUE's
// page in front: it gets no text of an agent's screen and has nothing to approve with.
import type { BrowserWindow, BrowserWindowConstructorOptions, IpcMain, IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import * as path from 'node:path'
import { restorableBounds, type Rect } from '../../../window-bounds'
import type { MiniView } from '../../mini-types'
import type { BlueState } from '../../types'
import { isObject, oneLine, visible } from './logic'
import { hideSecrets } from './machine'
import { readJson, writeJson } from './memory'

export const MINI_SIZE = { width: 300, height: 96 }
const MARGIN = 16
const TASK_MAX = 80
const FILE_MAX = 1000

export interface MiniDeps {
  /** BLUE's folder in the app's data. */
  dir: string
  createWindow(options: BrowserWindowConstructorOptions): BrowserWindow
  ipc: Pick<IpcMain, 'handle' | 'on' | 'removeHandler' | 'removeListener'>
  screen: { /** The primary display's first. */ workAreas(): Rect[]; onChange(listener: () => void): () => void }
  /** Brings BLUE's page in front. */
  open(): void
  log(what: string, err: unknown): void
  later?(fn: () => void, ms: number): () => void
}
export interface Mini {
  isOn(): boolean
  set(on: boolean): void
  /** others: how many agents outside the team wait for the owner. */
  update(state: BlueState, others: number): void
  /** Shows it again after close(), if the owner wants it. */
  restore(): void
  /** Takes the window away without forgetting that the owner wants it. */
  close(): void
  window(): BrowserWindow | null
  dispose(): void
}

const short = (t: string): string => {
  // Secrets first: a cut key would no longer look like one.
  const all = oneLine(visible(hideSecrets(t))).replace(/\s+/g, ' ').trim()
  return all.length > TASK_MAX ? `${all.slice(0, TASK_MAX - 1)}…` : all
}

export function miniView(s: BlueState, others: number): MiniView {
  const run = s.run && s.run.state !== 'stopped' ? s.run : null
  const agents = run?.agents ?? []
  const waiting = s.asks.length + agents.filter((a) => a.state === 'waiting').length + (Number.isInteger(others) && others > 0 ? others : 0)
  const steps = run?.plan?.steps ?? []
  const now = steps.filter((x) => x.state === 'working')
  // A goal that another agent or a suggestion worded is not shown as the task.
  const task = !run ? '' : now.length ? `${short(now[0].name)}${now.length > 1 ? ` (+${now.length - 1})` : ''}` : short(run.plan?.title ?? (run.ownWords ? run.goal : ''))
  const [state, label]: [MiniView['state'], string] = waiting ? ['waiting', 'Rád vár']
    : s.starting ? ['working', 'Indul…']
    : !run ? ['idle', 'Nem dolgozik']
    : run.state === 'finished' ? ['done', 'Elkészült']
    : now.length || agents.some((a) => a.state === 'working') ? ['working', 'Dolgozik']
    : ['idle', 'Várakozik']
  return { state, label, waiting, task }
}

interface Kept { on: boolean; x?: number; y?: number }
function parseKept(v: unknown): Kept {
  if (!isObject(v)) return { on: false }
  const at = Number.isFinite(v.x) && Number.isFinite(v.y) ? { x: v.x as number, y: v.y as number } : {}
  return { on: v.on === true, ...at }
}

export function createMini(deps: MiniDeps): Mini {
  const file = path.join(deps.dir, 'mini.json')
  const page = path.join(__dirname, '..', '..', 'renderer', 'mini', 'index.html')
  const preload = path.join(__dirname, '..', '..', 'mini-preload.js')
  const later = deps.later ?? ((fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t) })
  let kept = parseKept(readJson(file, FILE_MAX))
  let win: BrowserWindow | null = null
  let view: MiniView | null = null
  let forget: (() => void) | null = null
  let disposed = false

  const live = (): BrowserWindow | null => win && !win.isDestroyed() ? win : null
  const trusted = (e: IpcMainEvent | IpcMainInvokeEvent): boolean => {
    const w = live()
    return !!w && e.sender === w.webContents && e.senderFrame === w.webContents.mainFrame
  }
  const save = (): void => {
    try { writeJson(file, kept, FILE_MAX) } catch (err) { deps.log('blue: mini', err) }
  }
  function remember(): void {
    forget?.()
    forget = null
    const w = live()
    if (!w) return
    const [x, y] = w.getPosition()
    if (x === kept.x && y === kept.y) return
    kept = { ...kept, x, y }
    save()
  }
  /** The wanted place while it is on a screen, else the lower right corner of the primary one. */
  function place(at: { x?: number; y?: number }): { x?: number; y?: number } {
    const areas = deps.screen.workAreas()
    const found = restorableBounds({ ...at, ...MINI_SIZE }, areas, MINI_SIZE)
    if (found.x !== undefined && found.y !== undefined) return { x: found.x, y: found.y }
    const a = areas[0]
    return a ? { x: a.x + a.width - MINI_SIZE.width - MARGIN, y: a.y + a.height - MINI_SIZE.height - MARGIN } : {}
  }

  function show(): void {
    if (disposed || live()) return
    const w = deps.createWindow({
      ...MINI_SIZE, ...place(kept), useContentSize: true, title: 'BLUE', frame: false, resizable: false, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, show: false, backgroundColor: '#171717',
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, partition: 'blue-mini', preload }
    })
    win = w
    w.webContents.session.setPermissionRequestHandler((_wc, _permission, cb) => cb(false))
    w.webContents.session.setPermissionCheckHandler(() => false)
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.webContents.on('will-frame-navigate', (e) => e.preventDefault())
    // It must not take the keyboard from what the owner is typing.
    w.once('ready-to-show', () => { if (!w.isDestroyed()) w.showInactive() })
    // Linux has no "moved", and "move" comes all the way through a drag.
    w.on('move', () => {
      forget?.()
      forget = later(remember, 500)
    })
    w.on('close', remember)
    w.on('closed', () => { if (win === w) win = null })
    void w.loadFile(page).catch((err) => deps.log('blue: mini', err))
  }
  function close(): void {
    remember()
    live()?.destroy()
    win = null
  }

  deps.ipc.handle('blue-mini:state', (e) => trusted(e) ? view : null)
  const onOpen = (e: IpcMainEvent): void => { if (trusted(e)) deps.open() }
  deps.ipc.on('blue-mini:open', onOpen)
  const unwatch = deps.screen.onChange(() => {
    const w = live()
    if (!w) return
    const [x, y] = w.getPosition()
    const to = place({ x, y })
    if (to.x !== undefined && to.y !== undefined && (to.x !== x || to.y !== y)) w.setPosition(to.x, to.y)
  })
  if (kept.on) show()

  return {
    isOn: () => kept.on,
    set(on) {
      if (disposed) return
      if (!on) close()
      kept = { ...kept, on }
      save()
      if (on) show()
    },
    update(state, others) {
      const next = miniView(state, others)
      if (JSON.stringify(next) === JSON.stringify(view)) return
      view = next
      live()?.webContents.send('blue-mini:changed', next)
    },
    restore() { if (kept.on) show() },
    close,
    window: live,
    dispose() {
      if (disposed) return
      close()
      disposed = true
      unwatch()
      deps.ipc.removeHandler('blue-mini:state')
      deps.ipc.removeListener('blue-mini:open', onOpen)
    }
  }
}
