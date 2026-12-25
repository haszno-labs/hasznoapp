// An agent stands before a sign-in page that only the owner can pass. It says so itself with `blue login <space>`; nothing is
// guessed from a page. The owner gets one question on the phone, and the space is marked, so that no clean-up closes it.
// Never a password, a code, a whole address or a page's text: a page's domain and its title are all that is kept.
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { UserError } from '../repos'
import type { Browser, BrowserSpace } from './browser'
import { MESSAGE, STANDS_MS, WATCHED_MS, type FarQuestion } from './far'
import { cleanText, isObject, oneLine, visible } from './logic'
import { hideSecrets, PanelBusy, type Machine, type MachineAgent } from './machine'

/** Memory is short: every space kept open is a page in the browser. */
export const LOGINS_MAX = 3
export const LOGIN_MS = 24 * 60 * 60_000
/** After „Most ráérek” the agent may take the space back, or open another one, for this long. */
export const RENEW_MS = 10 * 60_000
/** Its space or its agent must be missing on so many looks: one that failed ends nothing. */
const MISSES = 2
/** What a space is while its agent has handed it to the owner (taskSpaces.handOff). */
const HANDED = 'agentDelegatedToUser'

export type LoginWhat = 'login' | 'code'
export interface LoginWait {
  id: string
  /** The space and its name, exactly as `ego-browser team list` tells them. This is the mark the clean-up reads. */
  space: number
  name: string
  since: string
  until: string
  what: LoginWhat
  host: string
  title: string
  /** Null: its agent works outside tmux and is told through the browser. */
  agent: { id: string; kind: MachineAgent['kind']; pid?: number; title: string } | null
  /** Whose phone it is for (a hash of the key). */
  account: string | null
  /** It has gone to the phone: from then on it is there until it ends. */
  out?: true
  /** The owner said „Most ráérek”, and since then the agent has a fresh page. */
  calledAt?: string
  freshAt?: string
}

const KIND: Record<MachineAgent['kind'], string> = { claude: 'Claude Code', codex: 'Codex', worker: 'Háttérmunkás' }

/** Somebody else's words, on one line, without what could be a code, a key, an address or an e-mail address. */
export const plainTitle = (text: unknown, max = 80): string => hideSecrets(oneLine(visible(cleanText(text, 300))))
  .replace(/\S+:\/\/\S+|\S+@\S+/g, '…')
  .replace(/\d(?:[ .-]?\d){3,}/g, '…')
  .replace(/(?=[\p{L}_-]*\d)[\p{L}\d_-]{6,}/gu, '…')
  .replace(/[„”“"«»]/g, '\'')
  .trim().slice(0, max).replace(/[\ud800-\udbff]$/, '')

/** Only the domain; null when no web page is open. The end of a long one stays: that is the part that says whose it is. */
export function hostOf(address: string): string | null {
  const url = URL.parse(address)
  if (!url || !/^https?:$/.test(url.protocol) || !url.hostname) return null
  return url.hostname.length > 80 ? `…${url.hostname.slice(-80)}` : url.hostname
}

const clock = (at: string): string => new Date(at).toLocaleString('hu-HU', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
export const LOGIN_OPTIONS = [{ key: '1', label: 'Most ráérek' }, { key: '2', label: 'Beléptem, folytathatja' }, { key: '3', label: 'Most nem tudok belépni' }]
const NOT_HERE = 'A jelszót és a kódot soha ne ide írd: a gépeden, magán az oldalon add meg.'

/** What the phone shows. words: the owner lets it read names and texts. lead: it may tell the agents something. */
export function loginQuestion(w: LoginWait, { lead, words }: { lead: boolean; words: boolean }): FarQuestion {
  const name = (words && w.agent?.title) || (w.agent ? KIND[w.agent.kind] : 'Ügynök')
  if (!lead) return { id: w.id, name, kind: 'question', text: null }
  const what = w.what === 'code' ? 'Kétlépcsős kódra vár.' : 'Belépésre vár.'
  const page = words ? [`Oldal: ${w.host}`, ...(w.title ? [`Az oldal címe: „${w.title}”`] : [])] : ['Hogy melyik oldalon, azt a gépnél látod.']
  const next = w.freshAt ? `Az ügynök frissítette a belépőlapot (${clock(w.freshAt)}). Lépj be a gépeden, az ügynök böngészőablakában, aztán válaszd ezt: Beléptem.`
    : w.calledAt ? `Szóltam az ügynöknek (${clock(w.calledAt)}): most frissíti a belépőlapot a gépeden.`
      : 'Teendő: ha a gépednél vagy, válaszd ezt: Most ráérek. Az ügynök ekkor frissíti a belépőlapot, és beléphetsz.'
  return { id: w.id, name, kind: 'question', text: [what, ...page, `Mióta vár: ${clock(w.since)}`, '', next, NOT_HERE].join('\n'), options: LOGIN_OPTIONS }
}

export interface LoginDeps {
  /** login-waits.json: the clean-up of idle spaces reads it too, and leaves what stands in it alone. */
  file: string
  now(): number
  browser(): Promise<Pick<Browser, 'spaces' | 'command'>>
  machine(): Promise<Pick<Machine, 'list' | 'send'>>
  account(): string | null
  /** At the computer. */
  notify(title: string, body: string): void
  changed(): void
  log(message: string, err?: unknown): void
}
export type Logins = ReturnType<typeof createLogins>

const isDate = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v))
function parse(raw: string): LoginWait[] {
  const v: unknown = JSON.parse(raw)
  return (isObject(v) && Array.isArray(v.waits) ? v.waits as unknown[] : []).filter((w): w is LoginWait => isObject(w) && typeof w.id === 'string' && Number.isInteger(w.space) && typeof w.name === 'string'
    && isDate(w.since) && isDate(w.until) && (w.what === 'login' || w.what === 'code') && typeof w.host === 'string' && typeof w.title === 'string'
    && (w.account === null || typeof w.account === 'string') && (w.agent === null || (isObject(w.agent) && typeof w.agent.id === 'string' && typeof w.agent.title === 'string' && String(w.agent.kind) in KIND))).slice(0, LOGINS_MAX)
}

export function createLogins(deps: LoginDeps) {
  let waits: LoginWait[] = []
  try { waits = parse(readFileSync(deps.file, 'utf8')) } catch { /* none yet */ }
  const missed = new Map<string, number>()
  /** One after the other: two signals at once must not pass the limit together. */
  let turn: Promise<unknown> = Promise.resolve()
  /** Goes up when the owner switches the computer off: what was under way then leaves no mark. */
  let era = 0
  const inTurn = <T>(job: () => Promise<T>): Promise<T> => { const mine = turn.then(job); turn = mine.catch(() => undefined); return mine }

  function save(next: LoginWait[]): void {
    waits = next
    for (const id of missed.keys()) if (!waits.some((w) => w.id === id)) missed.delete(id)
    try {
      mkdirSync(path.dirname(deps.file), { recursive: true, mode: 0o700 })
      writeFileSync(`${deps.file}.tmp`, JSON.stringify({ version: 1, waits }), { mode: 0o600 })
      renameSync(`${deps.file}.tmp`, deps.file)
    } catch (err) { deps.log('blue: login waits', err) }
    deps.changed()
  }
  const put = (w: LoginWait): void => save(waits.map((x) => x.id === w.id ? w : x))
  const drop = (id: string): void => save(waits.filter((w) => w.id !== id))
  const stands = (w: LoginWait): boolean => Date.parse(w.until) > deps.now()
  /** Its agent is busy with a fresh page: the space may be back in its hands, or gone. */
  const renewing = (w: LoginWait): boolean => w.calledAt !== undefined && w.freshAt === undefined && deps.now() - Date.parse(w.calledAt) < RENEW_MS
  const isSpace = (w: LoginWait, s: BrowserSpace): boolean => s.id === w.space && s.name === w.name
  const isAgent = (w: LoginWait, a: MachineAgent): boolean => a.id === w.agent?.id && a.kind === w.agent.kind && a.pid === w.agent.pid
  const agentIn = (s: BrowserSpace, list: readonly MachineAgent[]): MachineAgent | undefined =>
    s.pane ? list.find((a) => a.id === `tmux:${path.basename(s.pane!.socket)}:${s.pane!.id}`) : undefined

  /** Ends what is over: too old, its space closed or taken back, its agent gone. */
  async function look(): Promise<void> {
    if (!waits.length) return
    if (!waits.every(stands)) save(waits.filter(stands))
    if (!waits.length) return
    const began = era
    const [spaces, agents] = await Promise.all([deps.browser().then((b) => b.spaces()), deps.machine().then((m) => m.list())])
    if (era !== began) return
    const over = waits.filter((w) => {
      const space = spaces.find((s) => isSpace(w, s))
      const here = (renewing(w) || space?.ownership === HANDED) && (!w.agent || agents.some((a) => isAgent(w, a)))
      missed.set(w.id, here ? 0 : (missed.get(w.id) ?? 0) + 1)
      return missed.get(w.id)! >= MISSES
    })
    if (over.length) save(waits.filter((w) => !over.includes(w)))
  }

  async function wait(id: number, what: LoginWhat): Promise<string> {
    const began = era
    const [spaces, agents] = await Promise.all([deps.browser().then((b) => b.spaces()), deps.machine().then((m) => m.list())])
    if (era !== began) throw new UserError('Ez most ki van kapcsolva a Haszno appban.')
    const space = spaces.find((s) => s.id === id)
    if (!space) throw new UserError(`Nincs ${id}. böngészőfelület. A számát a taskSpaces.list() mutatja.`)
    // Handed over, the browser itself leaves it alone, and no agent types into it.
    if (space.ownership !== HANDED) throw new UserError(`Előbb add át a felületet a tulajdonosnak: taskSpaces.handOff(${id}). Utána futtasd újra.`)
    const host = hostOf(space.url)
    if (!host) throw new UserError('Ezen a felületen nincs weboldal nyitva. Előbb nyisd meg a belépőlapot.')
    const a = agentIn(space, agents)
    const now = new Date(deps.now()).toISOString()
    const page = { space: space.id, name: space.name, what, host, title: plainTitle(space.title) }
    waits = waits.filter(stands)
    // The same stop, also when its fresh page is in another space: no second message.
    const known = waits.find((w) => isSpace(w, space)) ?? waits.find((w) => a && renewing(w) && isAgent(w, a))
    if (known) {
      put({ ...known, ...page, ...(known.calledAt ? { freshAt: now } : {}) })
      return known.calledAt ? 'A tulajdonos látja, hogy friss a belépőlap. Várj, amíg szól; addig ne nyúlj a felülethez.' : 'Erről már szóltam a tulajdonosnak. Várj, amíg válaszol.'
    }
    if (waits.length >= LOGINS_MAX) throw new UserError(`Már ${LOGINS_MAX} felület vár belépésre, több most nem lehet. Folytasd mással, vagy várd meg, amíg az egyik megoldódik.`)
    save([...waits, {
      id: randomUUID(), ...page, since: now, until: new Date(deps.now() + LOGIN_MS).toISOString(), account: deps.account(),
      agent: a ? { id: a.id, kind: a.kind, ...(a.pid === undefined ? {} : { pid: a.pid }), title: plainTitle(a.title.replace(/^[^\p{L}\p{N}[]+/u, '')) } : null
    }])
    deps.notify('Egy ügynök belépésre vár', `${host}: az ügynök böngészőablakában tudsz belépni.`)
    return 'Szólok a tulajdonosnak. Várj, amíg üzen; addig ne nyúlj a felülethez, és jelszót vagy kódot ne kérj, ne olvass és ne írj be. Ha már nem kell: blue login ' + `${id} --kesz`
  }

  const SAYS: Record<string, (w: LoginWait) => string> = {
    1: (w) => `Most ráérek belépni. Vedd vissza a(z) ${w.space}. böngészőfelületet, frissítsd vagy nyisd meg újra rajta a belépőlapot, add át megint (taskSpaces.handOff), aztán futtasd: blue login ${w.space}${w.what === 'code' ? ' --kod' : ''}. Jelszót vagy kódot ne kérj, ne olvass és ne írj be.`,
    2: (w) => `Beléptem a(z) ${w.space}. böngészőfelületen. Vedd vissza, nézd meg, hogy sikerült-e, és folytasd. Ha újabb kód vagy belépés kell, add át, és futtasd megint a blue login parancsot.`,
    3: (w) => `Most nem tudok belépni a(z) ${w.space}. böngészőfelületen. Ne várj rám: zárd be a felületet, és folytasd azzal, amihez nem kell belépés.`
  }
  async function choose(id: string, key: string, alive: () => boolean): Promise<void> {
    const w = waits.find((x) => x.id === id && stands(x))
    if (!w) throw new UserError('Ez a kérdés már nem vár válaszra.')
    const say = SAYS[key]
    if (!say) throw new UserError('Ennél a kérdésnél nincs ilyen válasz.')
    const began = era
    const may = (): boolean => alive() && era === began
    try {
      if (w.agent) {
        const m = await deps.machine()
        if (!(await m.list()).some((a) => isAgent(w, a))) { drop(w.id); throw new UserError('Ez az ügynök már nincs ott, ezért nem vár tovább.') }
        await m.send(w.agent.id, MESSAGE + say(w), may)
      } else {
        const b = await deps.browser()
        if (!(await b.spaces()).some((s) => isSpace(w, s))) { drop(w.id); throw new UserError('Ez a felület már bezárult, ezért nem vár tovább.') }
        if (!may()) throw new UserError('Közben kikapcsoltad.')
        await b.command('say', w.space, MESSAGE + say(w))
      }
    } catch (err) {
      if (err instanceof UserError) throw err
      deps.log('blue: login answer', err)
      throw new UserError(err instanceof PanelBusy ? 'Valaki épp gépel vagy görget abban az ablakban, ezért nem ment el. Küldd el később.' : 'Nem sikerült átadni az ügynöknek. Nézd meg a gépnél.')
    }
    if (era !== began) return
    if (key !== '1') return drop(w.id)
    const { freshAt: _old, ...rest } = w
    put({ ...rest, calledAt: new Date(deps.now()).toISOString() })
  }

  return {
    /** The agent says that it waits. */
    wait: (id: number, what: LoginWhat): Promise<string> => inTurn(() => wait(id, what)),
    /** …and that it does not any more. */
    done: (id: number): Promise<string> => inTurn(async () => {
      const w = waits.find((x) => x.space === id)
      if (!w) return 'Ez a felület nem vár belépésre.'
      drop(w.id)
      return 'Rendben, a jelzés eltűnt.'
    }),
    list: (): string => {
      const list = waits.filter(stands)
      return list.length ? list.map((w) => `${w.space}. felület: ${w.what === 'code' ? 'kétlépcsős kódra' : 'belépésre'} vár (${w.host}), ${clock(w.since)} óta`).join('\n') : 'Egyetlen felület sem vár belépésre.'
    },
    look: (): Promise<void> => inTurn(look).catch((err) => deps.log('blue: login look', err)),
    has: (id: string): boolean => waits.some((w) => w.id === id),
    choose: (id: string, key: string, alive: () => boolean): Promise<void> => inTurn(() => choose(id, key, alive)),
    /** For the phone of this account. Like any question it stands a while before it calls the owner: they may be sitting in front of it. */
    questions(account: string, o: { lead: boolean; words: boolean; watched: boolean }): FarQuestion[] {
      const ripe = (w: LoginWait): boolean => w.out === true || deps.now() - Date.parse(w.since) >= (o.watched ? WATCHED_MS : STANDS_MS)
      const mine = waits.filter((w) => w.account === account && stands(w) && ripe(w))
      if (mine.some((w) => !w.out)) save(waits.map((w) => mine.includes(w) ? { ...w, out: true as const } : w))
      return mine.map((w) => loginQuestion(w, o))
    },
    /** The owner has switched the computer off. */
    clear(): void { era++; if (waits.length) save([]) }
  }
}
