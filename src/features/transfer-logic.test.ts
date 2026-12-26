import test from 'node:test'
import assert from 'node:assert/strict'
import type { BlueState } from '../workspace/types'
import { DEFAULT_LOOK } from '../workspace/look'
import { buildTransfer, planTransfer, readTransfer, savedText, TRANSFER_MAX, when, type Here, type Transfer } from './transfer-logic'
import { DEFAULT_SETTINGS, type Settings } from './settings'

const ACCOUNT = 'a'.repeat(32)
const settings = (over: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, lastSeenVersion: '0.8.25', ...over })
const recipe = { title: 'Heti kör', task: 'Nézd meg a kosarat.' }
const timed = { title: 'Esti zárás', task: 'Írd össze a napot.', shop: 'bolt', days: [1, 2], time: '18:00' }
const SWITCHES = { daily: true, machine: true, machineFree: true, machineAccounts: true, machineAnswers: true, machineTerminal: true, machinePhone: true, machinePhoneWords: true, machinePhonePicks: true }
const NO_SWITCHES = Object.fromEntries(Object.keys(SWITCHES).map((k) => [k, false]))

/** Everything BLUE's state holds, with a mark in each thing that must never leave. */
const full = (): BlueState => ({
  supported: true, tmux: true, claude: true, access: 'write', keyTrouble: null, account: ACCOUNT, starting: false,
  run: { id: 'r', goal: 'TITOK-run', messages: [{ text: 'TITOK-message' }], agents: [] }, past: [{ id: 'p', goal: 'TITOK-past', messages: [], agents: [] }],
  ...SWITCHES, phone: { on: true, link: 'connected', note: 'TITOK-note', address: 'https://haszno.com/app/blue' },
  goals: 'Több visszatérő vevő.', answers: [{ text: 'TITOK-answer' }], asks: [{ title: 'TITOK-ask' }], starts: [{ text: 'TITOK-start' }], tidy: { items: [{ title: 'TITOK-tidy' }], unknown: [], result: null },
  suggestions: [{ title: 'TITOK-suggestion' }], attachCommand: 'TITOK-attach', memories: [{ id: 'm', text: 'TITOK-memory' }], rules: [{ id: 'x', folder: '/home/TITOK-rule' }], offers: [{ folder: '/home/TITOK-offer' }],
  schedules: [
    { id: 'TITOK-id', ...timed, on: true, by: 'owner', lastAt: 'TITOK-time', drafts: true },
    { id: 's2', ...timed, title: 'TITOK-proposed', on: false, by: 'blue', lastAt: null, drafts: false }
  ],
  recipes: [{ id: 'TITOK-recipe', ...recipe }], digest: { done: [{ id: 'd', kind: 'run', text: 'TITOK-digest' }] }, limit: 'TITOK-limit', mini: true, awake: false, context: null
}) as unknown as BlueState
const empty = (over: Partial<BlueState> = {}): BlueState => ({ ...full(), ...NO_SWITCHES, phone: { on: false }, goals: '', recipes: [], schedules: [], mini: false, awake: true, ...over }) as BlueState
const here = (over: Partial<Here> = {}): Here => ({ settings: settings(), look: DEFAULT_LOOK, blue: empty(), printers: ['Zebra'], ...over })
const read = (v: unknown) => {
  const r = readTransfer(JSON.stringify(v))
  assert.ok(r.ok, r.ok ? '' : r.error)
  return r
}
const saved = (s = settings(), blue: BlueState | null = full()): Transfer => buildTransfer(s, { theme: 'light', size: 'large' }, blue, '2026-12-26').file
const base = { app: 'haszno', kind: 'settings', version: 1 }

test('settings file: exactly these things are in it, and nothing of keys, sign-ins, notes, rules or conversations', () => {
  // What a careless change could pass on together with the settings.
  const s = { ...settings({ labelPrinter: 'Zebra', adsWeeklyEnabled: true }), token: 'TITOK-token', password: 'TITOK-password' } as Settings
  const file = saved(s), text = JSON.stringify(file)
  assert.ok(!text.includes('TITOK'), text)
  assert.ok(!text.includes(ACCOUNT))
  assert.deepEqual(Object.keys(file).sort(), ['app', 'blue', 'kind', 'look', 'savedAt', 'settings', 'version', 'wasOn'])
  assert.deepEqual(Object.keys(file.blue).sort(), ['awake', 'goals', 'mini', 'recipes', 'schedules'])
  assert.deepEqual(file.blue.recipes, [recipe])
  // Neither „on” nor the yes to drafts goes along, and what BLUE has only proposed does not either.
  assert.deepEqual(file.blue.schedules, [timed])
  assert.deepEqual(Object.keys(DEFAULT_SETTINGS).filter((k) => !(k in file.settings)).sort(), ['adsWeeklyEnabled', 'introDue', 'lastSeenVersion'])
  assert.deepEqual(file.wasOn, [...Object.keys(SWITCHES).slice(0, 1), 'phone', ...Object.keys(SWITCHES).slice(1), 'adsWeekly'])
})

test('settings file: goals with a password in them stay out, and the owner is told', () => {
  const made = buildTransfer(settings(), DEFAULT_LOOK, { ...full(), goals: 'A jelszó: password=hunter2abc' }, '2026-12-26')
  assert.equal(made.file.blue.goals, undefined)
  assert.ok(!JSON.stringify(made.file).includes('hunter2'))
  assert.match(savedText(made), /Kimaradt:\n• A céljaid/)
  assert.match(savedText(buildTransfer(settings(), DEFAULT_LOOK, full(), '')), /a céljaid, 1 saját recept, 1 időzített feladat\.\n\nNincs benne: kulcs, jelszó/)
  // Without BLUE the app's own settings are still there.
  assert.deepEqual(saved(settings(), null).blue, { recipes: [], schedules: [] })
})

test('settings file: a round to another computer, and a second time nothing is left to do', () => {
  const file = read(saved(settings({ quietHours: '22-7', labelPrinter: 'Zebra', directLabelPrint: true }))).file
  assert.deepEqual(file, saved(settings({ quietHours: '22-7', labelPrinter: 'Zebra', directLabelPrint: true })))
  const plan = planTransfer(file, here())
  assert.deepEqual(plan.settings, { quietHours: '22-7', labelPrinter: 'Zebra', directLabelPrint: true })
  assert.deepEqual([plan.look, plan.mini, plan.awake, plan.goals, plan.recipes, plan.schedules, plan.account], [{ theme: 'light', size: 'large' }, true, false, 'Több visszatérő vevő.', [recipe], [timed], ACCOUNT])
  // Every one of them is on the list the owner reads.
  assert.deepEqual(plan.changes.map((c) => c.what), ['Csendes órák', 'Címkék közvetlen nyomtatása', 'Címkenyomtató', 'BLUE témája', 'BLUE betűmérete', 'Kis ablak a többi ablak fölött', 'Ne aludjon el a gép, amíg BLUE dolgozik', 'A céljaid', 'Új recept: Heti kör', 'Új időzített feladat: Esti zárás'])
  assert.deepEqual(plan.changes.at(-1), { what: 'Új időzített feladat: Esti zárás', to: 'hétfő, kedd 18:00, webshop: bolt, kikapcsolva', text: timed.task })
  const again = planTransfer(file, here({ settings: settings(plan.settings), look: plan.look, blue: empty({ mini: true, awake: false, goals: plan.goals, recipes: [{ id: '1', ...recipe }], schedules: [{ id: '2', ...timed, on: false, by: 'owner', lastAt: null, drafts: false }] }) }))
  assert.deepEqual([again.changes, again.left], [[], []])
})

test('settings file: no switch that gives BLUE more power can be turned on by it, whatever it says', () => {
  const evil = { ...base,
    settings: { adsWeeklyEnabled: true, introDue: true, lastSeenVersion: '9.9.9' },
    blue: { ...SWITCHES, phone: { on: true }, account: ACCOUNT, rules: [{ action: 'start' }], memories: [{ text: 'x' }], access: 'write', recipes: [], schedules: [{ ...timed, on: true, drafts: true, by: 'blue', sawMachine: false, id: 'x' }] },
    ...SWITCHES, wasOn: [...Object.keys(SWITCHES), 'phone', 'adsWeekly', 'evil', { x: 1 }], token: 'x' }
  const { file } = read(evil)
  assert.deepEqual([file.settings, file.blue], [{}, { recipes: [], schedules: [timed] }])
  const plan = planTransfer(file, here())
  assert.deepEqual(Object.keys(plan).sort(), ['account', 'changes', 'left', 'off', 'recipes', 'schedules', 'settings'])
  assert.deepEqual([plan.settings, plan.schedules], [{}, [timed]])
  // The page says each by name.
  assert.equal(plan.off.length, 12)
  for (const name of ['Az időzített feladatok', 'Telefonról is elérhető', 'Egész gép', 'Terminált is használhat', 'Kérdezés nélkül irányíthat', 'Reggeli átnézés', 'Heti Google Ads']) assert.ok(plan.off.some((x) => x.startsWith(name)), name)
  // One that is on here already is left alone and not talked about.
  assert.ok(!planTransfer(file, here({ blue: empty({ machine: true }) })).off.some((x) => x.startsWith('Egész gép')))
})

test('settings file: a sign-in gets stricter by it, never laxer', () => {
  const lax = read({ ...base, settings: { autoLogin: true, confirmSavedLogin: false, autoLockMinutes: 60 } }).file
  const strict = read({ ...base, settings: { autoLogin: false, confirmSavedLogin: true, autoLockMinutes: 5 } }).file
  const mine = settings({ autoLogin: false, confirmSavedLogin: true, autoLockMinutes: 15 })
  const plan = planTransfer(lax, here({ settings: mine }))
  assert.deepEqual([plan.settings, plan.changes.length, plan.left.length], [{}, 0, 3])
  assert.deepEqual(planTransfer(strict, here()).settings, { autoLogin: false, confirmSavedLogin: true, autoLockMinutes: 5 })
  assert.deepEqual(planTransfer(read({ ...base, settings: { autoLockMinutes: 0 } }).file, here({ settings: mine })).settings, {})
})

test('settings file: a printer that is not here is neither chosen nor printed to', () => {
  const file = read({ ...base, settings: { labelPrinter: 'Másik', directLabelPrint: true } }).file
  const plan = planTransfer(file, here({ settings: settings({ labelPrinter: 'Zebra' }) }))
  assert.deepEqual(plan.settings, {})
  assert.match(plan.left[0], /nincs „Másik” nevű nyomtató/)
})

test('settings file: values the app would not keep, foreign shortcuts and strange files', () => {
  const { file, dropped } = read({ ...base, savedAt: '<b>', settings: { notifications: 'yes', quietHours: '1-2', autoLockMinutes: 7, updateChannel: 'evil', adsWeeklyDay: 9, unloadWhenHiddenMinutes: 1, quickSearchShortcut: 'Enter', labelPrinter: 5, __proto__: { autoLogin: false }, constructor: 1 },
    look: { theme: 'pink' }, blue: { mini: 'x', goals: 'password=hunter2abc', recipes: [recipe, { title: 'x' }, 'x', { title: 'Kulcs', task: 'token=abcdef123456' }], schedules: [{ ...timed, time: '25:00' }, { ...timed, shop: '../x' }, null] } })
  assert.deepEqual([file.savedAt, file.settings, file.look, file.blue], ['', {}, DEFAULT_LOOK, { recipes: [recipe], schedules: [] }])
  assert.equal(dropped, 7)
  assert.ok(planTransfer(file, here(), dropped).left.includes('7 hibás vagy kulcsot tartalmazó tétel.'))
  for (const bad of ['', 'null', '[]', '{}', '"x"', '{"app":"haszno"}', '{"app":"other","kind":"settings","version":1}', ' '.repeat(TRANSFER_MAX + 1) + JSON.stringify(base)]) assert.equal(readTransfer(bad).ok, false, bad.slice(0, 40))
  const newer = readTransfer(JSON.stringify({ ...base, version: 2 }))
  assert.match(newer.ok ? '' : newer.error, /újabb verziója/)
  assert.deepEqual(read(base).file.blue, { recipes: [], schedules: [] })
})

test('settings file: nothing of the owner is overwritten, and the lists have an end', () => {
  const own = empty({ goals: 'Régi cél.', recipes: [{ id: '1', title: 'HETI KÖR', task: 'Mást csinál.' }], schedules: [{ id: '2', ...timed, time: '19:00', on: true, by: 'owner', lastAt: null, drafts: false }] })
  const plan = planTransfer(read(saved()).file, here({ blue: own }))
  assert.deepEqual([plan.recipes, plan.schedules], [[], []])
  assert.deepEqual(plan.left, ['Recept: „Heti kör” néven már van egy, az marad.', 'Időzített feladat: „Esti zárás” néven már van egy, az marad.'])
  // The goals are one text: the new one is shown with the old one.
  assert.deepEqual(plan.changes.find((c) => c.what.startsWith('A céljaid')), { what: 'A céljaid (a mostani szöveg helyére)', text: 'Több visszatérő vevő.', old: 'Régi cél.' })
  const many = read({ ...base, blue: { recipes: Array.from({ length: 500 }, (_, i) => ({ title: `r${i}`, task: 'x' })), schedules: Array.from({ length: 500 }, (_, i) => ({ ...timed, title: `s${i}` })) } }).file
  assert.deepEqual([many.blue.recipes.length, many.blue.schedules.length], [30, 20])
  const packed = planTransfer(many, here({ blue: own }))
  assert.deepEqual([packed.recipes.length, packed.schedules.length, packed.left.length], [29, 19, 2])
})

test('settings file: without a key, or without BLUE, the rest is still loaded and the page says what is not', () => {
  const file = read(saved(settings({ runInBackground: false }))).file
  const noKey = planTransfer(file, here({ blue: empty({ account: null }) }))
  assert.deepEqual([noKey.recipes, noKey.schedules, noKey.account, noKey.settings], [[], [], null, { runInBackground: false }])
  assert.match(noKey.left[0], /előbb kösd össze/)
  const noBlue = planTransfer(file, here({ blue: null }))
  assert.deepEqual([noBlue.goals, noBlue.mini, noBlue.settings], [undefined, undefined, { runInBackground: false }])
  assert.equal(when({ ...timed, shop: null, days: [0, 1, 2, 3, 4, 5, 6] }), 'minden nap 18:00')
})
