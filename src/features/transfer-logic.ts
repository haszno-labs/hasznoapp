// „Beállítások mentése fájlba” and „Beállítások betöltése”: what goes into the file, and what a file may change. Pure.
// The file is built field by field from the lists here, so nothing gets into it that is not named: no key, sign-in, note,
// rule or conversation. It is read as if a stranger had written it: unknown fields are dropped, every value is checked, and
// what gives BLUE more power is never switched on by it.
import type { BlueState } from '../workspace/types'
import { cleanText, isObject, visible } from '../workspace/main/blue/logic'
import { hideSecrets } from '../workspace/main/blue/hide'
import { GOALS_MAX } from '../workspace/main/blue/answers'
import { RECIPES_MAX } from '../workspace/main/blue/recipes'
import { check, checkWords, SCHEDULES_MAX, TASK_MAX, TITLE_MAX, type Fields } from '../workspace/main/blue/schedule'
import { CUSTOM_WORD, LEVEL_WORD, levelOf, switchesOf, type Switches } from '../workspace/levels'
import { parseLook, type Look } from '../workspace/look'
import { collapse } from '../workspace/loaded'
import { DAY_NAMES } from './agent/ads-schedule-logic'
import { UNLOAD_CHOICES } from './memory-logic'
import { KINDS } from './notification-kinds'
import { maskPersonal, personalIn } from './personal'
import { quietLabel } from './quiet-hours'
import { DEFAULT_SETTINGS, parseSettings, type Settings } from './settings'

/** More than all of it can be. */
export const TRANSFER_MAX = 400_000

/** take: as the file says. stricter: it may only get safer by a file. told: the file only says that it was on. never: it says
 *  something about one computer, and is not in the file. A new setting has to be put in one of these to compile. */
type Way = 'take' | 'stricter' | 'told' | 'never'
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
  // A printer's name may hold the name of a computer or its user, and without a printer the switch means nothing.
  directLabelPrint: { way: 'told', label: 'Címkék közvetlen nyomtatása' },
  labelPrinter: { way: 'never', label: '' },
  // It is taken from every other program, so only the one the menu offers.
  quickSearchShortcut: { way: 'take', label: 'Gyorskeresés (Ctrl+Shift+H)' },
  unloadWhenHiddenMinutes: { way: 'take', label: 'Memóriakímélés a háttérben', says: (v: number) => UNLOAD_CHOICES.find((c) => c.minutes === v)?.label.toLowerCase() ?? `${v} perc után` },
  updateChannel: { way: 'stricter', label: 'Frissítési csatorna', says: (v: Settings['updateChannel']) => v === 'beta' ? 'béta' : 'stabil' },
  autoUpdate: { way: 'stricter', label: 'Automatikus frissítés' },
  lastSeenVersion: { way: 'never', label: '' },
  introDue: { way: 'never', label: '' },
  adsWeeklyEnabled: { way: 'told', label: 'Heti Google Ads áttekintés' },
  adsWeeklyDay: { way: 'take', label: 'Heti Google Ads áttekintés napja', says: (v: number) => DAY_NAMES[v] },
  adsWeeklyHour: { way: 'take', label: 'Heti Google Ads áttekintés órája', says: (v: number) => `${v}:00` },
  autoLogin: { way: 'stricter', label: 'Automatikus belépés indításkor' },
  confirmSavedLogin: { way: 'stricter', label: 'Touch ID kérése a mentett belépéshez' },
  autoLockMinutes: { way: 'stricter', label: 'Automatikus zárolás', says: (v: number) => v ? `${v} perc tétlenség után` : 'ki' }
}
const KEYS = Object.keys(FIELDS) as (keyof Settings)[]
const say = <K extends keyof Settings>(key: K, v: Settings[K]): string => ((FIELDS[key].says as ((v: Settings[K]) => string) | undefined) ?? onOff)(v)
const STRICTER: { [K in keyof Settings]?: (file: Settings[K], here: Settings[K]) => boolean } = {
  // Fixes must go on arriving, and only tried ones.
  autoUpdate: (file) => file, updateChannel: (file) => file === 'stable',
  autoLogin: (file) => !file, confirmSavedLogin: (file) => file, autoLockMinutes: (file, here) => file > 0 && (here === 0 || file < here)
}

/** What gives BLUE more power, by the names of its settings page. The file only says that it was on. */
const POWERS = {
  daily: ['Reggeli átnézés', (b) => b.daily], phone: ['Telefonról is elérhető', (b) => b.phone.on], machine: ['Egész gép', (b) => b.machine],
  machineFree: ['Kérdezés nélkül irányíthat', (b) => b.machineFree], machineAccounts: ['Másik Claude-fiókodat is használhatja kérdezés nélkül', (b) => b.machineAccounts],
  machineAnswers: ['Válaszol az ügynökök kérdéseire', (b) => b.machineAnswers], machineTerminal: ['Terminált is használhat', (b) => b.machineTerminal], machineAuto: ['Automata mód', (b) => b.machineAuto],
  machinePhone: ['Telefonról is irányíthatja a gépet', (b) => b.machinePhone], machinePhoneWords: ['A telefonon BLUE válaszai is olvashatók', (b) => b.machinePhoneWords],
  machinePhonePicks: ['Telefonról engedélyt is adhatok', (b) => b.machinePhonePicks]
} satisfies Record<string, [string, (b: BlueState) => boolean]>
/** Switches of the app itself that are only told: where they are here. */
const TOLD = { adsWeekly: ['adsWeeklyEnabled', 'Beállítások menü'], labelPrint: ['directLabelPrint', 'Beállítások menü, a nyomtatóval együtt'] } as const satisfies Record<string, [keyof Settings, string]>
/** The level „Csak néz” is a switch as well, but one that takes away. */
const LOOKS = 'looksOnly' as const
type Power = keyof typeof POWERS | keyof typeof TOLD | typeof LOOKS
const POWER_NAMES = Object.keys(POWERS) as (keyof typeof POWERS)[]
const TOLD_NAMES = Object.keys(TOLD) as (keyof typeof TOLD)[]
const NO_SWITCH: Switches = { looksOnly: false, machine: false, machineFree: false, machineTerminal: false, machineAuto: false, machineAccounts: false, machineAnswers: false, machinePhone: false, machinePhoneWords: false, machinePhonePicks: false }
const levelWord = (s: Switches): string => { const l = levelOf(s); return l ? LEVEL_WORD[l] : CUSTOM_WORD }
const isTold = (p: Power): p is keyof typeof TOLD => p in TOLD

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
  /** Switches that were on there. They are told, never switched. Missing: the file does not say. */
  wasOn?: Power[]
}

const goalsOf = (v: unknown): string | null => {
  const text = visible(cleanText(v, GOALS_MAX))
  return hideSecrets(text) === text ? text : null
}
const inFile = (key: keyof Settings): boolean => FIELDS[key].way === 'take' || FIELDS[key].way === 'stricter'

/** The owner's own words that would go into the file. What BLUE has only proposed is not the owner's yet. */
function wordsOf(blue: BlueState | null): { goals: string | null; recipes: Recipe[]; schedules: Fields[] } {
  return {
    goals: goalsOf(blue?.goals ?? ''), recipes: (blue?.recipes ?? []).map(({ title, task }) => ({ title, task })),
    schedules: (blue?.schedules ?? []).filter((x) => x.by === 'owner' || x.on).map(({ title, task, shop, days, time }) => ({ title, task, shop, days, time }))
  }
}
const NAMES = { goals: 'A céljaid', recipe: (r: Recipe) => `Recept: ${r.title}`, schedule: (s: Fields) => `Időzített feladat: ${s.title}` }
const hasPersonal = (r: Recipe): boolean => personalIn(`${r.title}\n${r.task}`).length > 0
/** What of it may name customers or this computer's user; the owner says what happens to these before anything is saved. */
export function personalItems(blue: BlueState | null): { name: string; kinds: string[] }[] {
  const { goals, recipes, schedules } = wordsOf(blue)
  return [{ name: NAMES.goals, text: goals ?? '' }, ...recipes.map((r) => ({ name: NAMES.recipe(r), text: `${r.title}\n${r.task}` })), ...schedules.map((s) => ({ name: NAMES.schedule(s), text: `${s.title}\n${s.task}` }))]
    .map(({ name, text }) => ({ name, kinds: personalIn(text) })).filter((x) => x.kinds.length > 0)
}

/** personal: what the owner chose for personalItems. left: what did not get into the file, for the owner. */
export function buildTransfer(s: Settings, look: Look, blue: BlueState | null, savedAt: string, personal: 'mask' | 'leave'): { file: Transfer; left: string[]; masked: string[] } {
  const left: string[] = []
  const settings: Partial<Record<keyof Settings, unknown>> = {}
  for (const key of KEYS) if (inFile(key)) settings[key] = s[key]
  const words = wordsOf(blue), found = personalItems(blue).map((x) => x.name)
  if (words.goals === null) left.push(`${NAMES.goals}: kulcsnak vagy jelszónak látszó rész van benne.`)
  if (blue && !blue.account) left.push('A receptek és az időzített feladatok: nincs aktív Haszno-kulcs.')
  if (personal === 'leave') left.push(...found.map((name) => `${name}: így kérted.`))
  const kept = <T extends Recipe>(all: T[]): T[] => personal === 'leave' ? all.filter((x) => !hasPersonal(x)) : all.map((x) => ({ ...x, title: maskPersonal(x.title).slice(0, TITLE_MAX), task: maskPersonal(x.task).slice(0, TASK_MAX) }))
  const goals = personal === 'leave' && personalIn(words.goals ?? '').length ? '' : maskPersonal(words.goals ?? '').slice(0, GOALS_MAX)
  return {
    file: {
      app: 'haszno', kind: 'settings', version: 1, savedAt, settings: settings as Partial<Settings>, look: parseLook(look),
      blue: {
        ...(blue ? { mini: blue.mini, awake: blue.awake } : {}), ...(goals ? { goals } : {}),
        recipes: kept(words.recipes), schedules: kept(words.schedules)
      },
      wasOn: [...POWER_NAMES.filter((p) => blue && POWERS[p][1](blue)), ...TOLD_NAMES.filter((p) => s[TOLD[p][0]] === true), ...(blue?.looksOnly ? [LOOKS] as const : [])]
    }, left, masked: personal === 'mask' ? found : []
  }
}

const list = (v: unknown, max: number): unknown[] => Array.isArray(v) ? v.slice(0, max) : []
/** A long text as it is listed: more is what is not shown of it yet. Its rest is one click away on the page. */
export function shown(text: string): { text: string; more: { lines: number; chars: number } | null } {
  const lines = text.split('\n'), head = lines.slice(0, SHOWN_LINES).join('\n').slice(0, SHOWN_CHARS)
  return head.length === text.length ? { text, more: null } : { text: head, more: { lines: lines.length - head.split('\n').length, chars: text.length - head.length } }
}
const SHOWN_LINES = 12, SHOWN_CHARS = 700

/** A file as it may be used. dropped: what in it is not right, or did not fit, in the owner's words. */
export function readTransfer(text: string): { ok: true; file: Transfer; dropped: string[] } | { ok: false; error: string } {
  const no = (error: string): { ok: false; error: string } => ({ ok: false, error })
  let v: unknown
  try { v = text.length > TRANSFER_MAX ? null : JSON.parse(text) } catch { v = null }
  if (!isObject(v) || v.app !== 'haszno' || v.kind !== 'settings' || typeof v.version !== 'number') return no('Ez nem a Haszno beállításainak a fájlja.')
  if (v.version !== 1) return no('Ezt a fájlt a Haszno egy újabb verziója mentette. Előbb frissítsd ezen a gépen a Hasznót.')
  const raw = isObject(v.settings) ? v.settings : {}, blue = isObject(v.blue) ? v.blue : {}
  const settings: Partial<Record<keyof Settings, unknown>> = {}
  for (const key of KEYS) {
    if (!inFile(key) || !Object.hasOwn(raw, key)) continue
    // The app's own reading of its settings: a value it would not keep is not in the file.
    if (parseSettings({ [key]: raw[key] })[key] === raw[key]) settings[key] = raw[key]
  }
  if (settings.quickSearchShortcut !== '' && settings.quickSearchShortcut !== DEFAULT_SETTINGS.quickSearchShortcut) delete settings.quickSearchShortcut
  if (!UNLOAD_CHOICES.some((c) => c.minutes === settings.unloadWhenHiddenMinutes)) delete settings.unloadWhenHiddenMinutes
  const squeezed = (v: unknown): unknown => typeof v === 'string' ? collapse(v) : v
  const recipes = list(blue.recipes, RECIPES_MAX).map((r) => checkWords(isObject(r) ? { title: squeezed(r.title), task: squeezed(r.task) } : {}))
  const schedules = list(blue.schedules, SCHEDULES_MAX).map((s) => check(isObject(s) ? { title: squeezed(s.title), task: squeezed(s.task), shop: s.shop, days: s.days, time: s.time } : {}))
  const written = typeof blue.goals === 'string' ? visible(cleanText(collapse(blue.goals), TRANSFER_MAX)) : ''
  const goals = goalsOf(written)
  const dropped: string[] = []
  const wrong = [...recipes, ...schedules].filter((x) => 'why' in x).length + (goals === null ? 1 : 0)
  if (wrong) dropped.push(`${wrong} hibás vagy kulcsot tartalmazó tétel.`)
  for (const [v, max, what] of [[blue.recipes, RECIPES_MAX, 'recept'], [blue.schedules, SCHEDULES_MAX, 'időzített feladat']] as const) {
    if (Array.isArray(v) && v.length > max) dropped.push(`${v.length - max} ${what}: legfeljebb ${max} lehet, a többit nem olvastuk be.`)
  }
  if (goals && written.length > goals.length) dropped.push(`A céljaid vége, ${written.length - goals.length} karakter: legfeljebb ${GOALS_MAX} fér be.`)
  const good = <T extends object>(all: T[]): Exclude<T, { why: unknown }>[] => all.filter((x): x is Exclude<T, { why: unknown }> => !('why' in x))
  return {
    ok: true, dropped,
    file: {
      app: 'haszno', kind: 'settings', version: 1, savedAt: typeof v.savedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.savedAt) ? v.savedAt : '',
      settings: settings as Partial<Settings>, ...(isObject(v.look) ? { look: parseLook(v.look) } : {}),
      blue: {
        ...(typeof blue.mini === 'boolean' ? { mini: blue.mini } : {}), ...(typeof blue.awake === 'boolean' ? { awake: blue.awake } : {}), ...(goals ? { goals } : {}),
        recipes: good(recipes), schedules: good(schedules)
      },
      ...(Array.isArray(v.wasOn) ? { wasOn: ([...POWER_NAMES, ...TOLD_NAMES, LOOKS] as Power[]).filter((p) => list(v.wasOn, 50).includes(p)) } : {})
    }
  }
}

export interface Change { what: string; from?: string; to?: string; /** Long words of the owner's (or a stranger's). */ text?: string }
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
  /** They wait in BLUE's settings for the owner's yes. */
  goals?: string
  recipes: Recipe[]
  schedules: Fields[]
  /** The Haszno account it was shown for. */
  account: string | null
}
export interface Here { settings: Settings; look: Look; blue: BlueState | null }

const THEME = { system: 'mint a rendszer', dark: 'sötét', light: 'világos' }, SIZE = { normal: 'normál', large: 'nagy', larger: 'nagyobb' }
const same = (a: string, b: string): boolean => a.toLocaleLowerCase('hu') === b.toLocaleLowerCase('hu')
export const when = (s: Fields): string => `${s.days.length === 7 ? 'minden nap' : s.days.map((d) => DAY_NAMES[d]).join(', ')} ${s.time}${s.shop ? `, webshop: ${s.shop}` : ''}`

/** What loading the file would do here. The owner sees changes, off and left before anything happens. */
export function planTransfer(file: Transfer, here: Here, dropped: readonly string[] = []): Plan {
  const plan: Plan = { changes: [], off: [], left: [], settings: {}, recipes: [], schedules: [], account: here.blue?.account ?? null }
  const take = <K extends keyof Settings>(key: K): void => {
    const to = file.settings[key], now = here.settings[key]
    if (to === undefined || to === now) return
    const rule = STRICTER[key] as ((file: Settings[K], here: Settings[K]) => boolean) | undefined
    if (rule && !rule(to as Settings[K], now)) return void plan.left.push(`${FIELDS[key].label}: itt „${say(key, now)}”, és fájl ezt nem lazíthatja.`)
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
  if (b.goals && b.goals !== collapse(blue.goals) && b.goals !== blue.goalsLoaded) {
    plan.goals = b.goals
    plan.changes.push({ what: 'A céljaid', to: 'elfogadásra vár', text: b.goals })
    plan.off.push(`A céljaid: BLUE beállításaiban olvasd el és fogadd el. Addig ${blue.goals ? 'a mostaniak érvényesek' : 'BLUE nem használja őket'}.`)
  }
  if (!blue.account) {
    if (b.recipes.length || b.schedules.length) plan.left.push('A receptek és az időzített feladatok: előbb kösd össze a gépet a Hasznóval, aztán töltsd be újra a fájlt.')
  } else {
    for (const r of b.recipes) {
      const known = [...blue.recipes, ...plan.recipes].find((x) => same(x.title, r.title))
      if (known) {
        if (collapse(known.task) !== r.task) plan.left.push(`Recept: „${r.title}” néven már van egy, az marad.`)
      } else if (blue.recipes.length + plan.recipes.length >= RECIPES_MAX) plan.left.push(`Recept: „${r.title}” nem fér be, legfeljebb ${RECIPES_MAX} lehet.`)
      else {
        plan.recipes.push(r)
        plan.changes.push({ what: `Új recept: ${r.title}`, to: 'fájlból jött szövegként', text: r.task })
      }
    }
    for (const s of b.schedules) {
      const known = [...blue.schedules, ...plan.schedules].find((x) => same(x.title, s.title))
      if (known) {
        if (collapse(known.task) !== s.task || when(known) !== when(s)) plan.left.push(`Időzített feladat: „${s.title}” néven már van egy, az marad.`)
      } else if (blue.schedules.length + plan.schedules.length >= SCHEDULES_MAX) plan.left.push(`Időzített feladat: „${s.title}” nem fér be, legfeljebb ${SCHEDULES_MAX} lehet.`)
      else {
        plan.schedules.push(s)
        plan.changes.push({ what: `Új időzített feladat: ${s.title}`, to: `${when(s)}, kikapcsolva`, text: s.task })
      }
    }
  }
  if (plan.schedules.length) plan.off.push('Az időzített feladatok, és bennük a vázlatkészítés engedélye. A Tudástárban kapcsolhatod be őket.')
  // Neither up nor down: a level that a file lowers would surprise as well.
  if (file.wasOn) {
    const there = levelWord(Object.fromEntries(Object.keys(NO_SWITCH).map((k) => [k, (file.wasOn as string[]).includes(k)])) as unknown as Switches), now = levelWord(switchesOf(blue))
    if (there !== now) plan.left.push(`BLUE szintje: ott „${there}” volt, itt „${now}” marad. Fájl nem emeli és nem is csökkenti; BLUE beállításaiban te állíthatod át.`)
  }
  for (const p of file.wasOn ?? []) {
    if (p === LOOKS || (isTold(p) ? here.settings[TOLD[p][0]] : POWERS[p][1](blue))) continue
    plan.off.push(isTold(p) ? `${FIELDS[TOLD[p][0]].label} (${TOLD[p][1]})` : `${POWERS[p][0]} (BLUE beállításai)`)
  }
  plan.left.push(...dropped)
  return plan
}

export interface ListedChange extends Change { more?: { lines: number; chars: number }; full?: string }
/** What the page of „Beállítások betöltése” shows. can: there is something to load, and „Betöltöm” does it. */
export interface TransferView { title: string; lead: string; changes: ListedChange[]; off: string[]; left: string[]; can: boolean; message: string }
export const listed = (c: Change): ListedChange => {
  const { text, more } = shown(c.text ?? '')
  return more ? { ...c, text, more, full: c.text } : c
}
/** Nothing is left to press but „Bezárás”: what was shown may be half true by now. */
export const failedView = (why: string | null): TransferView => ({
  title: 'A betöltés nem sikerült', lead: why ?? 'Lehet, hogy egy része már érvényes. Töltsd be újra a fájlt: a lista megmutatja, mi hiányzik még.', changes: [], off: [], left: [], can: false, message: ''
})

export const transferFileName = (day: string): string => `haszno-beallitasok-${day}.json`
/** What the owner is told after saving. */
export function savedText({ file, left, masked }: ReturnType<typeof buildTransfer>): string {
  const { recipes, schedules, goals } = file.blue
  const parts = ['az app beállításai', 'BLUE megjelenése', ...(goals ? ['a céljaid'] : []), ...(recipes.length ? [`${recipes.length} saját recept`] : []), ...(schedules.length ? [`${schedules.length} időzített feladat`] : [])]
  return `Benne van: ${parts.join(', ')}.\n\nNincs benne: kulcs, jelszó, belépés, BLUE jegyzetei, a nyomtatód neve és a beszélgetések.${masked.length ? `\n\nElrejtett részekkel:\n${masked.map((x) => `• ${x}`).join('\n')}` : ''}${left.length ? `\n\nKimaradt:\n${left.map((x) => `• ${x}`).join('\n')}` : ''}`
}
