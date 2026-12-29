import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { AppContext } from '../../features/context'
import type { BlueCredits, FrameState } from '../types'
import { KEY_PATH } from './blue/credit-key'
import type { installWorkspace as InstallWorkspace } from './window'

const ORIGIN = 'https://haszno.test', BLUE = `${ORIGIN}/app/blue`
const PLACE = { x: 200, y: 0, width: 900, height: 700 }

/** A page of Electron's, as far as the workspace knows it. */
class Page extends EventEmitter {
  mainFrame = { url: '' }
  session = { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} }
  sent: string[] = []
  constructor(url = '') { super(); this.mainFrame.url = url }
  getURL() { return this.mainFrame.url }
  isDestroyed() { return false }
  isCrashed() { return false }
  isLoadingMainFrame() { return false }
  getZoomFactor() { return 1 }
  setWindowOpenHandler() {}
  async loadFile() {}
  focus() {}
  close() {}
  send(channel: string) { this.sent.push(channel) }
  goTo(url: string) { this.mainFrame.url = url; this.emit('did-navigate') }
}
class View { webContents = new Page(); setBackgroundColor() {} setBounds() {} setVisible() {} }
class Window extends EventEmitter {
  static made: Window[] = []
  views: View[] = []
  webContents = new Page()
  contentView = { addChildView: (v: View) => { this.views.push(v) }, removeChildView: (v: View) => { this.views = this.views.filter((x) => x !== v) } }
  constructor() { super(); Window.made.push(this) }
  getContentSize() { return [1200, 800] }
  isDestroyed() { return false }
  isFocused() { return true }
  isMinimized() { return false }
  setMenuBarVisibility() {}
  setTitleBarOverlay() {}
  setBackgroundColor() {}
  async loadURL() {}
  show() {}
  focus() {}
  destroy() { this.emit('closed') }
}

type Call = (e: unknown, ...a: unknown[]) => unknown
const calls = new Map<string, Call>()
const ipcMain = Object.assign(new EventEmitter(), { handle: (c: string, f: Call) => { calls.set(c, f) }, removeHandler: (c: string) => { calls.delete(c) } })
const electron = {
  app: { isPackaged: false }, BrowserWindow: Window, WebContentsView: View, ipcMain, Notification: { isSupported: () => false }, dialog: {}, shell: {}, nativeImage: {},
  screen: Object.assign(new EventEmitter(), { getPrimaryDisplay: () => ({ id: 1, workArea: PLACE }), getAllDisplays: () => [] }), powerMonitor: Object.assign(new EventEmitter(), { isOnBatteryPower: () => false }), powerSaveBlocker: { start: () => 1, stop() {}, isStarted: () => false }
}
const at = require.resolve('electron'), original = require.cache[at]
require.cache[at] = { exports: electron } as NodeModule
const install = (require('./window') as { installWorkspace: typeof InstallWorkspace }).installWorkspace
if (original) require.cache[at] = original
else delete require.cache[at]

function fixture(t: TestContext) {
  const box = mkdtempSync(path.join(tmpdir(), 'hwin-')), before = { HOME: process.env.HOME, PATH: process.env.PATH }
  mkdirSync(path.join(box, 'home'))
  // Nothing of the computer these tests run on: neither its Claude Code nor its tmux.
  Object.assign(process.env, { HOME: path.join(box, 'home'), PATH: '/nincs' })
  Window.made = []
  ipcMain.removeAllListeners()
  let win = new Window()
  const asked: string[] = [], opened: string[] = []
  win.webContents.mainFrame.url = BLUE
  const ctx = {
    appUrl: `${ORIGIN}/app`, appOrigin: ORIGIN, assetsDir: path.join(process.cwd(), 'assets'), getWindow: () => win, showWindow() {}, navigate: (url: string) => { opened.push(url) }, onNavigate: () => () => undefined,
    onAccountChange: () => () => undefined, openExternal() {}, isQuitting: () => false, log() {}
  } as unknown as AppContext
  const none = async (): Promise<Response> => new Response('{}', { status: 404 })
  const w = install(ctx, box, { origin: ORIGIN, get: () => ({ token: 'csak-teszt', scope: 'write' }), fetch: none as typeof fetch, connect: async () => null, openEditor() {} }, {
    home: path.join(box, 'home'), get: none, openLinking() {},
    post: async (p) => { asked.push(p); return Response.json({ token: `hbc_${'a'.repeat(40)}.${'0'.repeat(64)}`, expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), baseUrl: `${ORIGIN}/api/blue/code`, maxOutputTokens: 16_000 }, { status: 201 }) }
  })
  t.after(() => { w.dispose(); Object.assign(process.env, before); rmSync(box, { recursive: true, force: true }) })
  const from = (page: Page): unknown => ({ sender: page, senderFrame: page.mainFrame, returnValue: undefined })
  return {
    w, asked, opened, main: () => win.webContents,
    /** The workspace's own page, wherever it stands. */
    page: (): Page => (Window.made.flatMap((x) => x.views)[0]!).webContents,
    holds: (which: 'main' | 'own'): boolean => which === 'main' ? win.views.length > 0 : Window.made.some((x) => x !== win && x.views.length > 0),
    call: async (page: Page, channel: string, ...a: unknown[]): Promise<{ ok: boolean; message?: string; value?: unknown }> => await calls.get(`workspace:${channel}`)!(from(page), ...a) as never,
    tell: (page: Page, channel: string, ...a: unknown[]): unknown => { const e = from(page) as { returnValue: unknown }; ipcMain.emit(channel, e, ...a); return e.returnValue },
    /** The main window is closed and made again. */
    renew: () => { win.emit('closed'); win = new Window(); win.webContents.mainFrame.url = BLUE; w.watch(win as never) }
  }
}
const skip = process.platform === 'win32' ? 'BLUE does not run on Windows' : false

test('the switch to credits works inside the main window and in a window of its own, and never from the page of haszno.com', { skip }, async (t) => {
  const f = fixture(t)
  f.tell(f.main(), 'haszno:workspace-place', PLACE)
  const page = f.page()
  for (const where of ['main', 'own'] as const) {
    if (where === 'own') f.tell(f.main(), 'haszno:workspace-detach')
    assert.deepEqual([f.holds('main'), f.holds('own'), f.page() === page], [where === 'main', where === 'own', true])
    assert.deepEqual(f.tell(page, 'workspace:frame.get'), { where: where === 'main' ? 'inside' : 'window' } satisfies FrameState)
    const n = f.asked.length
    for (const [channel, ...a] of [['blue.credits', true], ['blue.state'], ['blue.start', 'Munka', 'bolt'], ['credits.get']] as const) assert.deepEqual(await f.call(f.main(), channel, ...a), { ok: false, message: 'Nem engedélyezett hívás.' }, `${where} ${channel}`)
    assert.equal(f.asked.length, n)
    for (const on of [true, false]) {
      assert.equal((await f.call(page, 'blue.credits', on)).ok, true)
      assert.equal(((await f.call(page, 'blue.state')).value as { credits: BlueCredits }).credits.on, on)
    }
    assert.deepEqual(f.asked.slice(n), [KEY_PATH])
    await f.call(page, 'credits.open')
    assert.deepEqual(f.opened.splice(0), [`${ORIGIN}/app/api-egyenleg`])
  }
  // Of the workspace that page hears only where it stands.
  assert.deepEqual([...new Set(f.main().sent)], ['haszno:workspace-state-changed'])
})

test('another shop chosen in a main window that was closed and made again is heard: the credits of before are dropped', { skip }, async (t) => {
  const f = fixture(t)
  f.tell(f.main(), 'haszno:workspace-place', PLACE)
  f.tell(f.main(), 'haszno:workspace-detach')
  const page = f.page(), changed = (): number => page.sent.filter((c) => c === 'workspace:credits.changed').length
  f.renew()
  const n = changed()
  f.main().goTo(`${ORIGIN}/app`)
  assert.equal(changed(), n + 1)
})
