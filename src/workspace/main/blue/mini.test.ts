import type { BrowserWindowConstructorOptions } from 'electron'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import type { BlueRun, BlueState } from '../../types'
import { createMini, MINI_SIZE, miniView, type Mini, type MiniDeps } from './mini'

const run = (p: Partial<BlueRun> = {}): BlueRun => ({
  id: 'r', goal: 'Javítsd a kosarat', createdAt: '2026-01-01', state: 'running', shop: null, summary: null, messages: [],
  agents: [{ id: 'blue', name: 'BLUE', page: null, state: 'working', pane: null }], survey: false, shopOnly: false, sawMachine: false, draft: null, ownWords: true, ...p
})
const state = (p: Partial<BlueState> = {}): BlueState => ({ run: run(), asks: [], starting: false, ...p } as BlueState)

test('the view counts who waits and names the task, never a secret or a stranger’s goal', () => {
  assert.deepEqual(miniView(state(), 0), { state: 'working', label: 'Dolgozik', waiting: 0, task: 'Javítsd a kosarat' })
  const asks = [{ id: 'a', kind: 'message', agent: 'x', to: 'y', text: 'KÉPERNYŐ' }] as BlueState['asks']
  const waiting = miniView(state({ asks }), 2)
  assert.equal(waiting.waiting, 3)
  assert.equal(waiting.state, 'waiting')
  assert.doesNotMatch(JSON.stringify(waiting), /KÉPERNYŐ/)
  assert.equal(miniView(state({ run: run({ ownWords: false }) }), 0).task, '')
  const steps = [{ name: 'Fejléc password=hunter2', agent: null, state: 'working' as const }, { name: 'B', agent: null, state: 'working' as const }]
  const planned = miniView(state({ run: run({ plan: { title: 'Terv', steps } }) }), 0).task
  assert.equal(planned, 'Fejléc password=[elrejtve] (+1)')
  assert.equal(miniView(state({ run: run({ goal: 'x'.repeat(30) + ' y'.repeat(100) }) }), 0).task.length, 80)
  assert.equal(miniView(state({ run: run({ state: 'finished', agents: [] }) }), 0).state, 'done')
  assert.deepEqual(miniView(state({ run: run({ state: 'stopped' }) }), -1), { state: 'idle', label: 'Nem dolgozik', waiting: 0, task: '' })
})

type Listener = (...args: unknown[]) => unknown
function fakeWindow(options: BrowserWindowConstructorOptions) {
  const events: Record<string, Listener> = {}
  const sent: unknown[] = []
  const w = {
    options, events, sent, destroyed: false, shown: 0, position: [options.x ?? 0, options.y ?? 0],
    permission: null as Listener | null, permissionCheck: null as Listener | null, openHandler: null as Listener | null,
    webContents: {
      mainFrame: {},
      send: (_channel: string, view: unknown) => { sent.push(view) },
      session: { setPermissionRequestHandler: (fn: Listener) => { w.permission = fn }, setPermissionCheckHandler: (fn: Listener) => { w.permissionCheck = fn } },
      setWindowOpenHandler: (fn: Listener) => { w.openHandler = fn },
      on: (name: string, fn: Listener) => { events[name] = fn }
    },
    on: (name: string, fn: Listener) => { events[name] = fn },
    once: (name: string, fn: Listener) => { events[name] = fn },
    loadFile: async () => undefined,
    showInactive: () => { w.shown++ },
    getPosition: (): number[] => w.position,
    setPosition: (x: number, y: number) => { w.position = [x, y] },
    isDestroyed: (): boolean => w.destroyed,
    destroy: () => { w.destroyed = true; events.closed?.() }
  }
  return w
}

interface Box { dir: string; windows: ReturnType<typeof fakeWindow>[]; ipc: Record<string, Listener>; opened: number; areas: { x: number; y: number; width: number; height: number }[]; screensChanged(): void; tick(): void; make(): Mini }
function box(check: (b: Box) => void): () => void {
  return () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'hmini-'))
    const timers = new Set<() => void>()
    let changed: () => void = () => undefined
    const b: Box = {
      dir, windows: [], ipc: {}, opened: 0, areas: [{ x: 0, y: 0, width: 1920, height: 1040 }],
      screensChanged: () => changed(),
      tick: () => { for (const fn of [...timers]) { timers.delete(fn); fn() } },
      make: () => createMini({
        dir,
        createWindow: (o) => { const w = fakeWindow(o); b.windows.push(w); return w as unknown as ReturnType<MiniDeps['createWindow']> },
        ipc: {
          handle: (c: string, fn: Listener) => { b.ipc[c] = fn },
          on: (c: string, fn: Listener) => { b.ipc[c] = fn },
          removeHandler: (c: string) => { delete b.ipc[c] },
          removeListener: (c: string) => { delete b.ipc[c] }
        } as unknown as MiniDeps['ipc'],
        screen: { workAreas: () => b.areas, onChange: (fn) => { changed = fn; return () => undefined } },
        open: () => { b.opened++ },
        log: (_what, err) => { throw err },
        later: (fn) => { timers.add(fn); return () => void timers.delete(fn) }
      })
    }
    try { check(b) } finally { rmSync(dir, { recursive: true, force: true }) }
  }
}

test('off by default, also with a broken file', box((b) => {
  assert.equal(b.make().isOn(), false)
  writeFileSync(path.join(b.dir, 'mini.json'), '{"on":')
  assert.equal(b.make().isOn(), false)
  assert.equal(b.windows.length, 0)
}))

test('the window is locked down and only its own page may ask or open', box((b) => {
  const mini = b.make()
  mini.set(true)
  const [w] = b.windows
  const prefs = w.options.webPreferences!
  assert.deepEqual([prefs.contextIsolation, prefs.sandbox, prefs.nodeIntegration, prefs.webviewTag, w.options.alwaysOnTop], [true, true, false, false, true])
  assert.deepEqual(w.openHandler!({ url: 'https://pelda.hu' }), { action: 'deny' })
  let granted: unknown = null
  w.permission!(null, 'media', (v: unknown) => { granted = v })
  assert.equal(granted, false)
  for (const permission of ['media', 'clipboard-read', 'notifications']) assert.equal(w.permissionCheck!(null, permission), false)
  for (const name of ['will-navigate', 'will-frame-navigate']) {
    let stopped = false
    w.events[name]({ preventDefault: () => { stopped = true } })
    assert.equal(stopped, true)
  }
  mini.update(state(), 0)
  mini.update(state(), 0)
  assert.equal(w.sent.length, 1)
  const own = { sender: w.webContents, senderFrame: w.webContents.mainFrame }
  const stranger = { sender: {}, senderFrame: {} }
  const frame = { sender: w.webContents, senderFrame: {} }
  assert.equal((b.ipc['blue-mini:state'](own) as { label: string }).label, 'Dolgozik')
  assert.equal(b.ipc['blue-mini:state'](stranger), null)
  b.ipc['blue-mini:open'](stranger)
  b.ipc['blue-mini:open'](frame)
  assert.equal(b.opened, 0)
  b.ipc['blue-mini:open'](own)
  assert.equal(b.opened, 1)
  mini.dispose()
  assert.equal(w.destroyed, true)
  assert.deepEqual(Object.keys(b.ipc), [])
}))

test('it remembers its place, and comes back onto a screen that is there', box((b) => {
  const first = b.make()
  first.set(true)
  const corner = { x: 1920 - MINI_SIZE.width - 16, y: 1040 - MINI_SIZE.height - 16 }
  assert.deepEqual([b.windows[0].options.x, b.windows[0].options.y], [corner.x, corner.y])
  b.windows[0].position = [40, 60]
  b.windows[0].events.move()
  b.tick()
  const file = path.join(b.dir, 'mini.json')
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { on: true, x: 40, y: 60 })
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
  first.dispose()
  b.make()
  assert.deepEqual([b.windows[1].options.x, b.windows[1].options.y], [40, 60])
  writeFileSync(file, JSON.stringify({ on: true, x: 5000, y: 60 }))
  b.make()
  assert.deepEqual([b.windows[2].options.x, b.windows[2].options.y], [corner.x, corner.y])
  b.areas = [{ x: 0, y: 0, width: 800, height: 600 }]
  b.screensChanged()
  assert.deepEqual(b.windows[2].position, [800 - MINI_SIZE.width - 16, 600 - MINI_SIZE.height - 16])
}))

test('switching it off is kept, close() is not', box((b) => {
  const mini = b.make()
  mini.set(true)
  mini.close()
  assert.equal(mini.window(), null)
  assert.equal(b.make().isOn(), true)
  mini.set(false)
  assert.equal(b.make().isOn(), false)
}))

test('restore() brings back a closed window the owner still wants, and only that', box((b) => {
  const mini = b.make()
  mini.restore()
  assert.equal(b.windows.length, 0)
  mini.set(true)
  mini.close()
  mini.restore()
  mini.restore()
  assert.equal(b.windows.length, 2)
  assert.equal(mini.window() !== null, true)
  mini.set(false)
  mini.restore()
  assert.equal(b.windows.length, 2)
}))

test('the page loads nothing from outside and its bridge has four calls', () => {
  const src = path.join(__dirname, '..', '..', '..', '..', 'src', 'workspace')
  const html = readFileSync(path.join(src, 'renderer', 'mini', 'index.html'), 'utf8')
  assert.match(html, /default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'/)
  const preload = readFileSync(path.join(src, 'mini-preload.ts'), 'utf8')
  assert.deepEqual([...new Set(preload.match(/blue-mini:\w+/g))].sort(), ['blue-mini:changed', 'blue-mini:open', 'blue-mini:state'])
  // The fourth only hands over BLUE's pictures (features/blue-design.ts).
  assert.deepEqual(preload.match(/ipcRenderer\.invoke\('[^']+'/g)?.sort(), ["ipcRenderer.invoke('blue-art'", "ipcRenderer.invoke('blue-mini:state'"])
  assert.doesNotMatch(preload, /workspace:/)
})
