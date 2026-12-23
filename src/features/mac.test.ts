import { test } from 'node:test'
import assert from 'node:assert/strict'
import { trayTitle } from './mac-logic'
import { macMenuTemplate } from './mac-menu'

test('trayTitle: the count, empty at 0', () => {
  assert.equal(trayTitle(0), '')
  assert.equal(trayTitle(3), '3')
})

test('macMenuTemplate adds the app, Edit and Window menus and moves Quit out of Fájl', () => {
  const menus = macMenuTemplate([
    { label: 'Fájl', submenu: [{ label: 'Újratöltés' }, { type: 'separator' }, { role: 'quit' }] },
    { label: 'Nézet', submenu: [] },
    { label: 'Súgó', submenu: [] }
  ])
  assert.deepEqual(menus.map((m) => m.label), ['Haszno', 'Fájl', 'Szerkesztés', 'Nézet', 'Ablak', 'Súgó'])
  assert.deepEqual(menus[1].submenu, [{ label: 'Újratöltés' }])
})
