// An agent stands before a sign-in page that only the owner can pass. It says so itself with `blue login <space>`; nothing is
// guessed from a page. The owner gets one question on the phone, and the space is marked, so that no clean-up closes it.
// Never a password, a code, a whole address or a page's text: a page's domain and its title are all that is kept.
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { UserError } from '../repos'
import type { Browser, BrowserSpace } from './browser'
import { MESSAGE, STANDS_MS, taskId, WATCHED_MS, type FarQuestion } from './far'
import { cleanText, isObject, oneLine, visible } from './logic'
import { hideSecrets, notSure, PanelBusy, type Machine, type MachineAgent } from './machine'
import { namesPlace, outwardName } from './outward'
import { orUnseen } from './sent'

/** Memory is short: every space kept open is a page in the browser. */
export const LOGINS_MAX = 3
export const LOGIN_MS = 24 * 60 * 60_000
/** After „Most ráérek” the agent may take the space back, or open another one, for this long. */
export const RENEW_MS = 10 * 60_000
/** Its space or its agent must be missing on so many looks: one that failed ends nothing. */
const MISSES = 2
/** …and a space its agent has taken back, perhaps only to see how it stands: handed over again it must not be news. */
export const TAKEN_LOOKS = 8
/** What a space is while its agent has handed it to the owner (taskSpaces.handOff). */
const HANDED = 'agentDelegatedToUser'

export type LoginWhat = 'login' | 'code'
export interface LoginWait {
  id: string
  /** The mark the clean-up of idle spaces reads (tidy.ts): it leaves this space alone until then. */
  space: number
  name: string
  since: string
  until: string
  what: LoginWhat
  host: string
  title: string
  /** Null: it works outside tmux, where nothing can be typed to it. It looks for the answer itself, with `blue login`. */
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

/** Chrome gives a page without a title its address, without the scheme. */
const ADDRESS = /[^\s/]\.[^\s/]*[/?#]\S|[?#&][^\s=]*=|^\S+\.\p{L}{2,}$/u
/** The title of a page for the owner: nothing at all when it is an address. */
export const pageTitle = (text: string, host: string): string => ADDRESS.test(text) || text.toLowerCase().includes(host.toLowerCase()) ? '' : plainTitle(text)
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

/** The title of a panel; '' when it names a place on the computer or somebody (outward.ts). */
const agentTitle = (title: string): string => { const name = title.replace(/^[^\p{L}\p{N}[~/\\.]+/u, ''); return namesPlace(name) ? '' : plainTitle(name) }

/** What the phone shows. words: the owner lets it read names and texts. lead: it may tell the agents something. */
export function loginQuestion(w: LoginWait, { lead, words }: { lead: boolean; words: boolean }): FarQuestion {
  // Again here: a wait kept from before may still have a folder in it.
  const name = (words && outwardName(w.agent?.title, 80)) || (w.agent ? KIND[w.agent.kind] : 'Ügynök')
  if (!lead) return { id: w.id, name, kind: 'question', text: null }
  const what = w.what === 'code' ? 'Kétlépcsős kódra vár.' : 'Belépésre vár.'
  const page = words ? [`Oldal: ${w.host}`, ...(w.title ? [`Az oldal címe: „${w.title}”`] : [])] : ['Hogy melyik oldalon, azt a gépnél látod.']
  const next = w.freshAt ? `Az ügynök frissítette a belépőlapot (${clock(w.freshAt)}). Lépj be a gépeden, az ügynök böngészőablakában, aztán válaszd ezt: Beléptem.`
    : w.calledAt ? w.agent ? `Szóltam az ügynöknek (${clock(w.calledAt)}): most frissíti a belépőlapot a gépeden.` : `Átadtam (${clock(w.calledAt)}): az ügynök a következő ránézésekor látja, és frissíti a belépőlapot.`
      : 'Teendő: ha a gépednél vagy, válaszd ezt: Most ráérek. Az ügynök ekkor frissíti a belépőlapot, és beléphetsz.'
  // Two panels can have the same name, and a title changes: the phone finds the panel by its id.
  return { id: w.id, ...(w.agent ? { agent: taskId(w.agent) } : {}), name, kind: 'question', text: [what, ...page, `Mióta vár: ${clock(w.since)}`, '', next, NOT_HERE].join('\n'), options: LOGIN_OPTIONS }
}

export interface LoginDeps {
  /** login-waits.json: the clean-up of idle spaces reads it too, and leaves what stands in it alone. */
  file: string
  now(): number
  browser(): Promise<Pick<Browser, 'spaces'>>
  machine(): Promise<Pick<Machine, 'list' | 'send'>>
  account(): string | null
  /** What the owner's phone can do now: answer, only see it, or nothing. */
  reach(): 'answer' | 'see' | 'none'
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
  /** For agents outside tmux: what the owner answered, by space. */
  const answers = new Map<number, string>()
  /** Ended ones: a late tap on the phone is still about a sign-in. */
  const ended = new Set<string>()
  /** One after the other: two signals at once must not pass the limit together. */
  let turn: Promise<unknown> = Promise.resolve()
  /** Goes up when the owner switches the computer off: what was under way then leaves no mark. */
  let era = 0
  const inTurn = <T>(job: () => Promise<T>): Promise<T> => { const mine = turn.then(job); turn = mine.catch(() => undefined); return mine }

  function save(next: LoginWait[]): void {
    for (const w of waits) if (!next.some((x) => x.id === w.id)) ended.add(w.id)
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
  const isSpace = (w: LoginWait, s: BrowserSpace): boolean => s.id === w.space && plainTitle(s.name) === w.name
  const isAgent = (w: LoginWait, a: MachineAgent): boolean => a.id === w.agent?.id && a.kind === w.agent.kind && a.pid === w.agent.pid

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
      const there = !w.agent || agents.some((a) => isAgent(w, a))
      missed.set(w.id, there && (renewing(w) || space?.ownership === HANDED) ? 0 : (missed.get(w.id) ?? 0) + 1)
      return missed.get(w.id)! >= (there && space ? TAKEN_LOOKS : MISSES)
    })
    if (over.length) save(waits.filter((w) => !over.includes(w)))
  }

  const TOLD = { answer: 'Szólok a tulajdonosnak a telefonján.', see: 'Szólok a tulajdonosnak a telefonján, de onnan most nem tud válaszolni.', none: 'A tulajdonos telefonja most nincs összekapcsolva: csak a gépén kapott értesítést.' }
  /** What the agent does now. Nobody can message it while the phone cannot answer. */
  const waitFor = (agent: LoginWait['agent']): string => deps.reach() !== 'answer' ? 'Addig folytasd azzal, amihez nem kell belépés, és ne nyúlj a felülethez.' : agent ? 'Várj, amíg üzen; addig ne nyúlj a felülethez.' : 'Ide nem tudok üzenni: nézd meg percenként a válaszát ezzel: blue login. Addig ne nyúlj a felülethez.'

  async function wait(id: number, what: LoginWhat, from: string | null): Promise<string> {
    const began = era
    const [spaces, agents] = await Promise.all([deps.browser().then((b) => b.spaces()), deps.machine().then((m) => m.list())])
    if (era !== began) throw new UserError('Ez most ki van kapcsolva a Haszno appban.')
    const space = spaces.find((s) => s.id === id)
    if (!space) throw new UserError(`Nincs ${id}. böngészőfelület. A számát a taskSpaces.list() mutatja.`)
    // Handed over, the browser itself leaves it alone, and no agent types into it.
    if (space.ownership !== HANDED) throw new UserError(`Előbb add át a felületet a tulajdonosnak: taskSpaces.handOff(${id}). Utána futtasd újra.`)
    const host = hostOf(space.url)
    if (!host) throw new UserError('Ezen a felületen nincs weboldal nyitva. Előbb nyisd meg a belépőlapot.')
    // Only the panel the command was given in: the space knows who opened it, and that may be another agent by now.
    const a = agents.find((x) => x.id === from)
    const agent = a ? { id: a.id, kind: a.kind, ...(a.pid === undefined ? {} : { pid: a.pid }), title: agentTitle(a.title) } : null
    answers.delete(id)
    const now = new Date(deps.now()).toISOString()
    const page = { space: space.id, name: plainTitle(space.name), what, host, title: pageTitle(space.title, host), agent }
    waits = waits.filter(stands)
    // The same stop, also when its fresh page is in another space: no second message.
    const known = waits.find((w) => isSpace(w, space)) ?? waits.find((w) => a && renewing(w) && isAgent(w, a) && (w.host === host || !spaces.some((s) => isSpace(w, s))))
    if (known) {
      // With another key since, it is a new question on another phone.
      const account = deps.account()
      put({ ...known, ...page, account, ...(account === known.account ? {} : { out: undefined }), ...(known.calledAt ? { freshAt: now } : {}) })
      return `${known.calledAt ? 'A tulajdonos látja, hogy friss a belépőlap.' : 'Ez a jelzés már áll.'} ${waitFor(agent)}`
    }
    if (waits.length >= LOGINS_MAX) throw new UserError(`Már ${LOGINS_MAX} felület vár belépésre, több most nem lehet. Folytasd mással, vagy várd meg, amíg az egyik megoldódik.`)
    save([...waits, {
      id: randomUUID(), ...page, since: now, until: new Date(deps.now() + LOGIN_MS).toISOString(), account: deps.account()
    }])
    deps.notify('Egy ügynök belépésre vár', `${host}: az ügynök böngészőablakában tudsz belépni.`)
    return `${TOLD[deps.reach()]} ${waitFor(agent)} Jelszót vagy kódot ne kérj, ne olvass és ne írj be. Ha már nem kell: blue login ${id} --kesz`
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
        const missed = new Set<string>()
        if (!(await m.list(missed)).some((a) => isAgent(w, a))) throw new UserError(orUnseen(missed, 'Ez az ügynök most nincs ott. Nézd meg a gépnél.', 'message'))
        await m.send(w.agent.id, MESSAGE + say(w), may)
      } else {
        if (!may()) throw new UserError('Közben kikapcsoltad.')
        answers.set(w.space, MESSAGE + say(w))
      }
    } catch (err) {
      if (err instanceof UserError) throw err
      deps.log('blue: login answer', err)
      throw new UserError(err instanceof PanelBusy ? 'Valaki épp gépel vagy görget abban az ablakban, ezért nem ment el. Küldd el később.' : notSure(err) ? 'Elküldtem, de nem látom, hogy az ügynök megkapta-e. Nézd meg a gépnél, mielőtt újra küldöd.' : 'Nem sikerült átadni az ügynöknek. Nézd meg a gépnél.')
    }
    if (era !== began) return
    if (key !== '1') return drop(w.id)
    const { freshAt: _old, ...rest } = w
    put({ ...rest, calledAt: new Date(deps.now()).toISOString() })
  }

  return {
    /** The agent says that it waits. */
    wait: (id: number, what: LoginWhat, from: string | null = null): Promise<string> => inTurn(() => wait(id, what, from)),
    /** …and that it does not any more. */
    done: (id: number): Promise<string> => inTurn(async () => {
      answers.delete(id)
      const w = waits.find((x) => x.space === id)
      if (!w) return 'Ez a felület nem vár belépésre.'
      drop(w.id)
      return 'Rendben, a jelzés eltűnt.'
    }),
    list: (): string => {
      const list = waits.filter(stands)
      const lines = [...list.map((w) => `${w.space}. felület: ${w.what === 'code' ? 'kétlépcsős kódra' : 'belépésre'} vár (${w.host}), ${clock(w.since)} óta`), ...[...answers].map(([id, text]) => `${id}. felület: ${text}`)]
      return lines.join('\n') || 'Egyetlen felület sem vár belépésre.'
    },
    look: (): Promise<void> => inTurn(look).catch((err) => deps.log('blue: login look', err)),
    has: (id: string): boolean => ended.has(id) || waits.some((w) => w.id === id),
    choose: (id: string, key: string, alive: () => boolean): Promise<void> => inTurn(() => choose(id, key, alive)),
    /** For the phone of this account. Like any question it stands a while before it calls the owner: they may be sitting in front of it. */
    questions(account: string, o: { lead: boolean; words: boolean; watched: boolean }): FarQuestion[] {
      const ripe = (w: LoginWait): boolean => w.out === true || deps.now() - Date.parse(w.since) >= (o.watched ? WATCHED_MS : STANDS_MS)
      const mine = waits.filter((w) => w.account === account && stands(w) && ripe(w))
      if (mine.some((w) => !w.out)) save(waits.map((w) => mine.includes(w) ? { ...w, out: true as const } : w))
      return mine.map((w) => loginQuestion(w, o))
    },
    /** The owner has switched the computer off. */
    clear(): void { era++; answers.clear(); if (waits.length) save([]) }
  }
}
