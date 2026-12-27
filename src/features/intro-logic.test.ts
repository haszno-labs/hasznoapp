import test from 'node:test'
import assert from 'node:assert/strict'
import type { BlueState } from '../workspace/types'
import { introPatch, introView, isFreshInstall, mayCome } from './intro-logic'
import { createSettingsStore, DEFAULT_SETTINGS, parseSettings } from './settings'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const origin = 'https://haszno.com'
const zebra = { name: 'Zebra_LP', label: 'Zebra LP' }
const blue = (over: Partial<BlueState> = {}): BlueState => ({ supported: true, tmux: true, claude: false, access: 'read', ...over }) as BlueState

test('intro: only a new installation gets it, never an app that was here before an update', () => {
  assert.equal(isFreshInstall(() => false), true)
  for (const there of ['settings.json', 'window-state.json']) assert.equal(isFreshInstall((f) => f === there), false)
  const dir = mkdtempSync(join(tmpdir(), 'hi-'))
  try {
    // The settings of an earlier version do not know the field.
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ notifications: false, lastSeenVersion: '0.8.25' }))
    assert.equal(createSettingsStore(join(dir, 'settings.json')).get().introDue, false)
  } finally { rmSync(dir, { recursive: true, force: true }) }
  assert.equal(DEFAULT_SETTINGS.introDue, false)
  assert.equal(parseSettings({ introDue: true }).introDue, true)
})

test('intro: it comes by itself only on a page of the signed-in app that the owner looks at', () => {
  const moment = { due: true, url: `${origin}/app`, origin, inFront: true }
  assert.equal(mayCome(moment), true)
  assert.equal(mayCome({ ...moment, url: `${origin}/hu/app/rendelesek?x=1` }), true)
  for (const url of [`${origin}/belepes?next=%2Fapp`, `${origin}/hu/belepes`, `${origin}/regisztracio`, origin, `${origin}/application`, 'https://evil.example/app', 'data:text/html,x', '']) assert.equal(mayCome({ ...moment, url }), false, url)
  assert.equal(mayCome({ ...moment, due: false }), false)
  assert.equal(mayCome({ ...moment, inFront: false }), false)
})

test('intro: the printer step is there only with a printer, and the tray switch only with a tray', () => {
  const view = (o: Partial<Parameters<typeof introView>[1]> = {}, s = DEFAULT_SETTINGS) => introView(s, { tray: true, printers: [], blue: null, origin, ...o })
  assert.deepEqual([view().label, view().blue, view().notify.background], [null, null, true])
  assert.equal(view({ tray: false }).notify.background, null)
  assert.deepEqual(view({ printers: [zebra] }).label, { printers: [['Zebra_LP', 'Zebra LP']], chosen: '' })
  assert.equal(view({ printers: [zebra] }, { ...DEFAULT_SETTINGS, directLabelPrint: true, labelPrinter: 'Zebra_LP' }).label?.chosen, 'Zebra_LP')
  // Chosen once, but not here now: nothing is ticked that would not print.
  assert.equal(view({ printers: [zebra] }, { ...DEFAULT_SETTINGS, directLabelPrint: true, labelPrinter: 'Régi' }).label?.chosen, '')
})

test('intro: BLUE says what it needs; on Windows neither that nor the phone is offered', () => {
  const v = introView(DEFAULT_SETTINGS, { tray: true, printers: [], blue: blue(), origin }).blue!
  assert.deepEqual(v.needs, [['tmux', true], ['Claude Code', false], ['Haszno-kulcs írási joggal', false]])
  assert.equal(v.phone?.address, 'haszno.com/app/blue')
  assert.deepEqual(introView(DEFAULT_SETTINGS, { tray: true, printers: [], blue: blue({ supported: false }), origin }).blue, { supported: false, needs: [], phone: null })
})

test('intro: its page can change these settings only, to values they can have', () => {
  assert.deepEqual(introPatch('notifications', false, []), { notifications: false })
  assert.deepEqual(introPatch('quietHours', '22-7', []), { quietHours: '22-7' })
  assert.deepEqual(introPatch('label', 'Zebra_LP', [zebra]), { directLabelPrint: true, labelPrinter: 'Zebra_LP' })
  assert.deepEqual(introPatch('label', '', [zebra]), { directLabelPrint: false })
  for (const [key, value] of [['label', 'Másik'], ['quietHours', 'x'], ['launchAtLogin', 'true'], ['autoLockMinutes', 0], ['introDue', true], [undefined, true], ['__proto__', true]]) assert.equal(introPatch(key, value, [zebra]), null, String(key))
})
