// „Beállítások mentése fájlba” and „Beállítások betöltése”: what goes into the file, and what a file may change. Pure.
// The file is built field by field from the lists here, so nothing gets into it that is not named: no key, sign-in, note,
// rule or conversation. It is read as if a stranger had written it: unknown fields are dropped, every value is checked, and
// what gives BLUE more power is never switched on by it.
import type { BlueState } from '../workspace/types'
import { cleanText, isObject, visible } from '../workspace/main/blue/logic'
import { hideSecrets } from '../workspace/main/blue/hide'
import { GOALS_MAX } from '../workspace/main/blue/answers'
import { RECIPES_MAX } from '../workspace/main/blue/recipes'
import { check, checkWords, SCHEDULES_MAX, type Fields } from '../workspace/main/blue/schedule'
import { parseLook, type Look } from '../workspace/look'
import { DAY_NAMES } from './agent/ads-schedule-logic'
import { UNLOAD_CHOICES } from './memory-logic'
import { KINDS } from './notification-kinds'
import { quietLabel } from './quiet-hours'
import { DEFAULT_SETTINGS, parseSettings, type Settings } from './settings'

/** More than all of it can be. */
export const TRANSFER_MAX = 400_000

/** take: as the file says. printer: only one that this computer has. stricter: a sign-in may only get safer. power: stays as
 *  it is here. never: says something about one computer. A new setting has to be put in one of these to compile. */
type Way = 'take' | 'printer' | 'stricter' | 'power' | 'never'
const onOff = (v: unknown): string => v ? 'be' : 'ki'
const FIELDS: Record<keyof Settings, { way: Way; label: string; says?(v: never): string }> = {
  runInBackground: { way: 'take', label: 'Futtatás a háttérben' },
  launchAtLogin: { way: 'take', label: 'Indítás bejelentkezéskor' },
  notifications: { way: 'take', label: 'Értesítések' },
  notifyOrders: { way: 'take', label: `Értesítés: ${KINDS.orders.label}` },
  notifyMessages: { way: 'take', label: `Értesítés: ${KINDS.messages.label}` },
  notifyFailedOrders: { way: 'take', label: `Értesítés: ${KINDS.failedOrders.label}` },
  notifyStuckOrders: { way: 'take', label: `Értesítés: ${KINDS.stuckOrders.label}` },
  notifyReturns: { way: 'take', label: `Értesítés: ${KINDS.returns.label}` },
  notifyStock: { way: 'take', label: `Értesítés: ${KINDS.stock.label}` },
  notifyPayment: { way: 'take', label: `Értesítés: ${KINDS.payment.label}` },
  quietHours: { way: 'take', label: 'Csendes órák', says: (v: Settings['quietHours']) => quietLabel(v).toLowerCase() },
  directLabelPrint: { way: 'printer', label: 'Címkék közvetlen nyomtatása' },
  labelPrinter: { way: 'printer', label: 'Címkenyomtató', says: (v: string | null) => v ?? 'nincs' },
  // It is taken from every other program, so only the one the menu offers.
  quickSearchShortcut: { way: 'take', label: 'Gyorskeresés (Ctrl+Shift+H)' },
  unloadWhenHiddenMinutes: { way: 'take', label: 'Memóriakímélés a háttérben', says: (v: number) => UNLOAD_CHOICES.find((c) => c.minutes === v)?.label.toLowerCase() ?? `${v} perc után` },
  updateChannel: { way: 'take', label: 'Frissítési csatorna', says: (v: Settings['updateChannel']) => v === 'beta' ? 'béta' : 'stabil' },
  autoUpdate: { way: 'take', label: 'Automatikus frissítés' },
  lastSeenVersion: { way: 'never', label: '' },
  introDue: { way: 'never', label: '' },
  adsWeeklyEnabled: { way: 'power', label: 'Heti Google Ads áttekintés' },
  adsWeeklyDay: { way: 'take', label: 'Heti Google Ads áttekintés napja', says: (v: number) => DAY_NAMES[v] },
  adsWeeklyHour: { way: 'take', label: 'Heti Google Ads áttekintés órája', says: (v: number) => `${v}:00` },
  autoLogin: { way: 'stricter', label: 'Automatikus belépés indításkor' },
  confirmSavedLogin: { way: 'stricter', label: 'Touch ID kérése a mentett belépéshez' },
  autoLockMinutes: { way: 'stricter', label: 'Automatikus zárolás', says: (v: number) => v ? `${v} perc tétlenség után` : 'ki' }
}
const KEYS = Object.keys(FIELDS) as (keyof Settings)[]
const say = <K extends keyof Settings>(key: K, v: Settings[K]): string => ((FIELDS[key].says as ((v: Settings[K]) => string) | undefined) ?? onOff)(v)
const STRICTER: { [K in keyof Settings]?: (file: Settings[K], here: Settings[K]) => boolean } = {
  autoLogin: (file) => !file, confirmSavedLogin: (file) => file, autoLockMinutes: (file, here) => file > 0 && (here === 0 || file < here)
}

/** What gives BLUE more power, by the names of its settings page. The file only says that it was on. */
const POWERS = {
  daily: ['Reggeli átnézés', (b) => b.daily], phone: ['Telefonról is elérhető', (b) => b.phone.on], machine: ['Egész gép', (b) => b.machine],
  machineFree: ['Kérdezés nélkül irányíthat', (b) => b.machineFree], machineAccounts: ['Másik Claude-fiókodat is használhatja kérdezés nélkül', (b) => b.machineAccounts],
  machineAnswers: ['Válaszol az ügynökök kérdéseire', (b) => b.machineAnswers], machineTerminal: ['Terminált is használhat', (b) => b.machineTerminal],
  machinePhone: ['Telefonról is irányíthatja a gépet', (b) => b.machinePhone], machinePhoneWords: ['A telefonon BLUE válaszai is olvashatók', (b) => b.machinePhoneWords],
  machinePhonePicks: ['Telefonról engedélyt is adhatok', (b) => b.machinePhonePicks]
} satisfies Record<string, [string, (b: BlueState) => boolean]>
type Power = keyof typeof POWERS | 'adsWeekly'
const POWER_NAMES = Object.keys(POWERS) as (keyof typeof POWERS)[]

export type { Fields }
export interface Recipe { title: string; task: string }
/** The readable file. Each part may be missing in one that is loaded. */
export interface Transfer {
  app: 'haszno'
  kind: 'settings'
  version: 1
  savedAt: string
  settings: Partial<Settings>
  look?: Look
  blue: { mini?: boolean; awake?: boolean; goals?: string; recipes: Recipe[]; schedules: Fields[] }
  /** Switches that were on there. They are told, never switched. */
  wasOn: Power[]
}

const goalsOf = (v: unknown): string | null => {
  const text = visible(cleanText(v, GOALS_MAX))
  return hideSecrets(text) === text ? text : null
}

/** left: what did not get into the file, for the owner. */
export function buildTransfer(s: Settings, look: Look, blue: BlueState | null, savedAt: string): { file: Transfer; left: string[] } {
  const left: string[] = []
  const settings: Partial<Record<keyof Settings, unknown>> = {}
  for (const key of KEYS) if (FIELDS[key].way !== 'never' && FIELDS[key].way !== 'power') settings[key] = s[key]
  const goals = goalsOf(blue?.goals ?? '')
  if (goals === null) left.push('A céljaid: kulcsnak vagy jelszónak látszó rész van benne.')
  if (blue && !blue.account) left.push('A receptek és az időzített feladatok: nincs aktív Haszno-kulcs.')
  return {
    file: {
      app: 'haszno', kind: 'settings', version: 1, savedAt, settings: settings as Partial<Settings>, look: parseLook(look),
      blue: {
        ...(blue ? { mini: blue.mini, awake: blue.awake } : {}), ...(goals ? { goals } : {}),
        recipes: (blue?.recipes ?? []).map(({ title, task }) => ({ title, task })),
        // What BLUE has only proposed is not the owner's yet.
        schedules: (blue?.schedules ?? []).filter((x) => x.by === 'owner' || x.on).map(({ title, task, shop, days, time }) => ({ title, task, shop, days, time }))
      },
      wasOn: [...POWER_NAMES.filter((p) => blue && POWERS[p][1](blue)), ...(s.adsWeeklyEnabled ? ['adsWeekly' as const] : [])]
    }, left
  }
}

const list = (v: unknown, max: number): unknown[] => Array.isArray(v) ? v.slice(0, max) : []

/** A file as it may be used; dropped: recipes and schedules in it that are not right. */
export function readTransfer(text: string): { ok: true; file: Transfer; dropped: number } | { ok: false; error: string } {
  const no = (error: string): { ok: false; error: string } => ({ ok: false, error })
  let v: unknown
  try { v = text.length > TRANSFER_MAX ? null : JSON.parse(text) } catch { v = null }
  if (!isObject(v) || v.app !== 'haszno' || v.kind !== 'settings' || typeof v.version !== 'number') return no('Ez nem a Haszno beállításainak a fájlja.')
  if (v.version !== 1) return no('Ezt a fájlt a Haszno egy újabb verziója mentette. Előbb frissítsd ezen a gépen a Hasznót.')
  const raw = isObject(v.settings) ? v.settings : {}, blue = isObject(v.blue) ? v.blue : {}
  const settings: Partial<Record<keyof Settings, unknown>> = {}
  for (const key of KEYS) {
    if (FIELDS[key].way === 'never' || FIELDS[key].way === 'power' || !Object.hasOwn(raw, key)) continue
    // The app's own reading of its settings: a value it would not keep is not in the file.
    if (parseSettings({ [key]: raw[key] })[key] === raw[key]) settings[key] = raw[key]
  }
  if (settings.quickSearchShortcut !== '' && settings.quickSearchShortcut !== DEFAULT_SETTINGS.quickSearchShortcut) delete settings.quickSearchShortcut
  if (!UNLOAD_CHOICES.some((c) => c.minutes === settings.unloadWhenHiddenMinutes)) delete settings.unloadWhenHiddenMinutes
  const recipes = list(blue.recipes, RECIPES_MAX).map((r) => checkWords(isObject(r) ? r : {}))
  const schedules = list(blue.schedules, SCHEDULES_MAX).map((s) => check(isObject(s) ? { title: s.title, task: s.task, shop: s.shop, days: s.days, time: s.time } : {}))
  const goals = blue.goals === undefined ? '' : goalsOf(blue.goals)
  const good = <T extends object>(all: T[]): Exclude<T, { why: unknown }>[] => all.filter((x): x is Exclude<T, { why: unknown }> => !('why' in x))
  return {
    ok: true, dropped: [...recipes, ...schedules].filter((x) => 'why' in x).length + (goals === null ? 1 : 0),
    file: {
      app: 'haszno', kind: 'settings', version: 1, savedAt: typeof v.savedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.savedAt) ? v.savedAt : '',
      settings: settings as Partial<Settings>, ...(isObject(v.look) ? { look: parseLook(v.look) } : {}),
      blue: {
        ...(typeof blue.mini === 'boolean' ? { mini: blue.mini } : {}), ...(typeof blue.awake === 'boolean' ? { awake: blue.awake } : {}), ...(goals ? { goals } : {}),
        recipes: good(recipes), schedules: good(schedules)
      },
      wasOn: [...POWER_NAMES, 'adsWeekly' as const].filter((p) => list(v.wasOn, 50).includes(p))
    }
  }
}

export interface Change { what: string; from?: string; to?: string; /** Long words of the owner's (or the stranger's), shown whole. */ text?: string; old?: string }
export interface Plan {
  changes: Change[]
  /** What the file says was on, or brings, and stays off here. */
  off: string[]
  /** What of the file is not used, and why. */
  left: string[]
  settings: Partial<Settings>
  look?: Look
  mini?: boolean
  awake?: boolean
  goals?: string
  recipes: Recipe[]
  schedules: Fields[]
  /** The Haszno account it was shown for. */
  account: string | null
}
export interface Here { settings: Settings; look: Look; blue: BlueState | null; printers: readonly string[] }

const THEME = { system: 'mint a rendszer', dark: 'sötét', light: 'világos' }, SIZE = { normal: 'normál', large: 'nagy', larger: 'nagyobb' }
const same = (a: string, b: string): boolean => a.toLocaleLowerCase('hu') === b.toLocaleLowerCase('hu')
export const when = (s: Fields): string => `${s.days.length === 7 ? 'minden nap' : s.days.map((d) => DAY_NAMES[d]).join(', ')} ${s.time}${s.shop ? `, webshop: ${s.shop}` : ''}`

/** What loading the file would do here. The owner sees changes, off and left before anything happens. */
export function planTransfer(file: Transfer, here: Here, dropped = 0): Plan {
  const plan: Plan = { changes: [], off: [], left: [], settings: {}, recipes: [], schedules: [], account: here.blue?.account ?? null }
  const wanted: Partial<Settings> = { ...file.settings }
  if (typeof wanted.labelPrinter === 'string' && !here.printers.includes(wanted.labelPrinter)) {
    plan.left.push(`Címkenyomtató: ezen a gépen nincs „${wanted.labelPrinter}” nevű nyomtató.`)
    delete wanted.labelPrinter
    // Switched on for a printer that is not here, it would send labels to another one.
    if (wanted.directLabelPrint) delete wanted.directLabelPrint
  }
  const take = <K extends keyof Settings>(key: K): void => {
    const to = wanted[key], now = here.settings[key]
    if (to === undefined || to === now) return
    const rule = STRICTER[key] as ((file: Settings[K], here: Settings[K]) => boolean) | undefined
    if (rule && !rule(to as Settings[K], now)) return void plan.left.push(`${FIELDS[key].label}: itt szigorúbb (${say(key, now)}), így marad.`)
    plan.settings[key] = to
    plan.changes.push({ what: FIELDS[key].label, from: say(key, now), to: say(key, to as Settings[K]) })
  }
  KEYS.forEach(take)

  if (file.look) {
    const { theme, size } = file.look
    if (theme !== here.look.theme) plan.changes.push({ what: 'BLUE témája', from: THEME[here.look.theme], to: THEME[theme] })
    if (size !== here.look.size) plan.changes.push({ what: 'BLUE betűmérete', from: SIZE[here.look.size], to: SIZE[size] })
    if (theme !== here.look.theme || size !== here.look.size) plan.look = file.look
  }
  const { blue } = here, b = file.blue
  if (!blue) {
    if (b.goals || b.recipes.length || b.schedules.length) plan.left.push('BLUE beállításai: BLUE most nem érhető el.')
    return plan
  }
  for (const [key, what] of [['mini', 'Kis ablak a többi ablak fölött'], ['awake', 'Ne aludjon el a gép, amíg BLUE dolgozik']] as const) {
    const to = b[key]
    if (to === undefined || to === blue[key]) continue
    plan[key] = to
    plan.changes.push({ what, from: onOff(blue[key]), to: onOff(to) })
  }
  if (b.goals && b.goals !== blue.goals) {
    plan.goals = b.goals
    plan.changes.push({ what: blue.goals ? 'A céljaid (a mostani szöveg helyére)' : 'A céljaid', text: b.goals, ...(blue.goals ? { old: blue.goals } : {}) })
  }
  if (!blue.account) {
    if (b.recipes.length || b.schedules.length) plan.left.push('A receptek és az időzített feladatok: előbb kösd össze a gépet a Hasznóval, aztán töltsd be újra a fájlt.')
  } else {
    for (const r of b.recipes) {
      const known = [...blue.recipes, ...plan.recipes].find((x) => same(x.title, r.title))
      if (known) {
        if (known.task !== r.task) plan.left.push(`Recept: „${r.title}” néven már van egy, az marad.`)
      } else if (blue.recipes.length + plan.recipes.length >= RECIPES_MAX) plan.left.push(`Recept: „${r.title}” nem fér be, legfeljebb ${RECIPES_MAX} lehet.`)
      else {
        plan.recipes.push(r)
        plan.changes.push({ what: `Új recept: ${r.title}`, text: r.task })
      }
    }
    for (const s of b.schedules) {
      const known = [...blue.schedules, ...plan.schedules].find((x) => same(x.title, s.title))
      if (known) {
        if (known.task !== s.task || when(known) !== when(s)) plan.left.push(`Időzített feladat: „${s.title}” néven már van egy, az marad.`)
      } else if (blue.schedules.length + plan.schedules.length >= SCHEDULES_MAX) plan.left.push(`Időzített feladat: „${s.title}” nem fér be, legfeljebb ${SCHEDULES_MAX} lehet.`)
      else {
        plan.schedules.push(s)
        plan.changes.push({ what: `Új időzített feladat: ${s.title}`, to: `${when(s)}, kikapcsolva`, text: s.task })
      }
    }
  }
  if (plan.schedules.length) plan.off.push('Az időzített feladatok, és bennük a vázlatkészítés engedélye. A Tudástárban kapcsolhatod be őket.')
  for (const p of file.wasOn) {
    if (p === 'adsWeekly' ? here.settings.adsWeeklyEnabled : POWERS[p][1](blue)) continue
    plan.off.push(p === 'adsWeekly' ? `${FIELDS.adsWeeklyEnabled.label} (Beállítások menü)` : `${POWERS[p][0]} (BLUE beállításai)`)
  }
  if (dropped) plan.left.push(`${dropped} hibás vagy kulcsot tartalmazó tétel.`)
  return plan
}

export const transferFileName = (day: string): string => `haszno-beallitasok-${day}.json`
/** What the owner is told after saving. */
export function savedText({ file, left }: ReturnType<typeof buildTransfer>): string {
  const { recipes, schedules, goals } = file.blue
  const parts = ['az app beállításai', 'BLUE megjelenése', ...(goals ? ['a céljaid'] : []), ...(recipes.length ? [`${recipes.length} saját recept`] : []), ...(schedules.length ? [`${schedules.length} időzített feladat`] : [])]
  return `Benne van: ${parts.join(', ')}.\n\nNincs benne: kulcs, jelszó, belépés, BLUE jegyzetei és a beszélgetések.${left.length ? `\n\nKimaradt:\n${left.map((x) => `• ${x}`).join('\n')}` : ''}`
}
