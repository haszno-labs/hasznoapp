import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { BrowserWindow } from 'electron'
import { attachMouseHistory, historyItems, stepHistory } from './page-history'

const HOME = 'https://haszno.com/app'

function fakeWindow(back: boolean, forward = false) {
  const did: string[] = []
  let command: ((e: unknown, c: string) => void) | undefined
  const w = {
    isDestroyed: () => false,
    on: (name: string, listener: typeof command) => { if (name === 'app-command') command = listener },
    webContents: {
      loadURL: (url: string) => { did.push(url); return Promise.resolve() },
      navigationHistory: {
        canGoBack: () => back, canGoForward: () => forward,
        goBack: () => did.push('back'), goForward: () => did.push('forward')
      }
    }
  } as unknown as BrowserWindow
  return { w, did, press: (c: string) => command?.({}, c) }
}

test('back goes to the page before', () => {
  const { w, did } = fakeWindow(true)
  stepHistory(w, 'back', HOME)
  assert.deepEqual(did, ['back'])
})

test('back with no page before leads to the start page, forward then does nothing', () => {
  const { w, did } = fakeWindow(false)
  stepHistory(w, 'back', HOME)
  stepHistory(w, 'forward', HOME)
  assert.deepEqual(did, [HOME])
})

test('home opens the start page also when there is a page before', () => {
  const { w, did } = fakeWindow(true)
  stepHistory(w, 'home', HOME)
  assert.deepEqual(did, [HOME])
})

test('no window: nothing happens', () => {
  stepHistory(null, 'back', HOME)
})

test('the side buttons of the mouse go back and forward, others are left alone', () => {
  const { w, did, press } = fakeWindow(true, true)
  attachMouseHistory(w, HOME)
  press('browser-backward')
  press('browser-forward')
  press('volume-up')
  assert.deepEqual(did, ['back', 'forward'])
})

test('a Mac keeps Option+arrow for moving in a text', () => {
  assert.deepEqual(historyItems(() => {}, 'linux').map((i) => i.accelerator), ['Alt+Left', 'Alt+Right', 'Alt+Home'])
  assert.ok(historyItems(() => {}, 'darwin').every((i) => String(i.accelerator).startsWith('Cmd+')))
})
