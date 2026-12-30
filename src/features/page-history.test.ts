import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { BrowserWindow } from 'electron'
import { attachMouseHistory, historyItems, stepHistory } from './page-history'

const HOME = 'https://haszno.com/app'

/** A window with a history that moves, as the real one does. */
function fakeWindow(pages: string[], at = pages.length - 1) {
  let loads = 0
  let command: ((e: unknown, c: string) => void) | undefined
  const w = {
    isDestroyed: () => false,
    on: (name: string, listener: typeof command) => { if (name === 'app-command') command = listener },
    webContents: {
      getURL: () => pages[at],
      loadURL: (url: string) => {
        loads++
        pages = [...pages.slice(0, at + 1), url]
        at = pages.length - 1
        return Promise.resolve()
      },
      navigationHistory: {
        canGoBack: () => at > 0, canGoForward: () => at < pages.length - 1,
        goBack: () => { at-- }, goForward: () => { at++ },
        clear: () => { pages = [pages[at]]; at = 0 }
      }
    }
  } as unknown as BrowserWindow
  return { w, url: () => pages[at], loads: () => loads, press: (c: string) => command?.({}, c) }
}
const settle = () => new Promise((r) => setImmediate(r))

test('back goes to the page before, forward returns', () => {
  const f = fakeWindow(['/a', '/b'])
  stepHistory(f.w, 'back', HOME)
  assert.equal(f.url(), '/a')
  stepHistory(f.w, 'forward', HOME)
  assert.equal(f.url(), '/b')
  stepHistory(f.w, 'forward', HOME)
  assert.equal(f.url(), '/b')
})

test('back with no page before leads to the start page once, and never back to the page that was left', async () => {
  const f = fakeWindow(['https://haszno.com/valtozas/x'])
  stepHistory(f.w, 'back', HOME)
  await settle()
  assert.equal(f.url(), HOME)
  stepHistory(f.w, 'back', HOME)
  await settle()
  assert.equal(f.url(), HOME)
  assert.equal(f.loads(), 1)
})

test('back on the start page does not load it again', () => {
  const f = fakeWindow([HOME + '/?tab=1#top'])
  stepHistory(f.w, 'back', HOME)
  assert.equal(f.loads(), 0)
})

test('home opens the start page, and back returns from it', async () => {
  const f = fakeWindow(['/a', '/b'])
  stepHistory(f.w, 'home', HOME)
  await settle()
  assert.equal(f.url(), HOME)
  stepHistory(f.w, 'back', HOME)
  assert.equal(f.url(), '/b')
})

test('no window: nothing happens', () => {
  stepHistory(null, 'back', HOME)
})

test('the side buttons of the mouse go back and forward, others are left alone', () => {
  const f = fakeWindow(['/a', '/b'])
  attachMouseHistory(f.w, HOME)
  f.press('browser-backward')
  assert.equal(f.url(), '/a')
  f.press('browser-forward')
  f.press('volume-up')
  assert.equal(f.url(), '/b')
})

test('a Mac keeps Option+arrow for moving in a text', () => {
  assert.deepEqual(historyItems(() => {}, 'linux').map((i) => i.accelerator), ['Alt+Left', 'Alt+Right', 'Alt+Home'])
  assert.ok(historyItems(() => {}, 'darwin').every((i) => String(i.accelerator).startsWith('Cmd+')))
})
