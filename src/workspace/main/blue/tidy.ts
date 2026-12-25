// Spaces of the agent browser that nobody comes back to: BLUE proposes, the owner chooses, and only then is something closed.
// Nothing here closes by itself. What a page says is data for the owner, never an instruction, and its text stays in the page.
import { randomUUID } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import type { BlueTidy, BlueTidyItem } from '../../types'
import { cleanText, isObject, oneLine, visible } from './logic'
import { hideSecrets } from './machine'
import type { PhoneAsk } from './phone'
import type { Opened, PaneRef, User, Verdict } from './space-owner'

/** Used less long ago than this, a space is not proposed yet: its agent may only just have ended, or come back. */
export const REST_MS = 10 * 60_000
/** After a no the same space is not proposed again for this long. */
export const NO_MS = 24 * 60 * 60_000
/** So many at once on the phone, one card each: the owner chooses with its yes and no. */
export const PHONE_MAX = 3
const TABS_MAX = 10

/** What the page's own state says, never its words. null: could not be looked at. */
export interface PageLook { password: boolean; filled: boolean; signOut: boolean; /** Cookies or storage a sign-in could live in. */ traces: boolean; /** Parts of it could not be looked into. */ hidden: boolean }
export interface Space extends Opened {
  /** Everyone who worked in it; null from a browser that does not say. */
  users: User[] | null
  id: number
  name: string
  touchedAt: number
  ownership: string
  /** BLUE took it from its agent. */
  paused: boolean
  /** A run of the agent browser works in it now. */
  running: boolean
  title: string
  /** The addresses of its tabs, whole: only to see that they are still the same. They never leave this file. */
  urls: string[]
  looks: (PageLook | null)[]
}
export type Closed = 'closed' | 'used' | 'gone' | 'failed'
export interface TidyDeps {
  dir: string
  now(): number
  /** The owner lets BLUE see the whole computer. */
  on(): boolean
  /** Empty when the browser does not run; it is never started for this. */
  spaces(): Promise<Space[]>
  /** One look at what runs, for all of them. */
  owners(spaces: readonly Space[]): Promise<Verdict[]>
  /** Closes it only if it is still exactly this one, unused since. */
  close(space: Space): Promise<Closed>
  changed(): void
  log(what: string, err?: unknown): void
}

const words = (text: string, max: number): string => hideSecrets(oneLine(visible(cleanText(text, 500)))).trim().slice(0, max).replace(/[\ud800-\udbff]$/, '')
/** The domain alone: a path can hold a code as well as a query can. */
export function pageOf(url: string | undefined): string {
  const u = URL.parse(url ?? '')
  return !u || u.href === 'about:blank' ? 'üres lap' : /^https?:$/.test(u.protocol) ? u.host : u.protocol === 'file:' ? 'fájl a gépen' : 'belső lap'
}
/** A yes closes every tab, so the domains of all are told; with more than three the space gets a mark too. */
export function pagesOf(urls: readonly string[]): string {
  const all = [...new Set((urls.length ? urls : [undefined]).map(pageOf))]
  return all.slice(0, 3).join(', ') + (all.length > 3 ? ` és még ${all.length - 3}` : '')
}
/** Why the owner should look twice. Any of them, and it is not chosen from the start. */
export function marksOf(s: Pick<Space, 'ownership' | 'paused' | 'looks' | 'urls'>): string[] {
  const looks = s.looks.filter((l) => l !== null)
  const blind = looks.length < s.looks.length || looks.some((l) => l.hidden)
  const marks: string[] = []
  if (s.paused) marks.push('Meg van állítva')
  else if (s.ownership !== 'agent') marks.push('Te vetted át, vagy neked maradt nyitva')
  if (looks.some((l) => l.password)) marks.push('Belépésre vár')
  if (looks.some((l) => l.signOut)) marks.push('Be vagy lépve')
  else if (blind || looks.some((l) => l.traces)) marks.push('Nem tudni, be vagy-e lépve')
  if (looks.some((l) => l.filled)) marks.push('Félig kitöltött űrlap')
  else if (blind) marks.push('Nem tudni, van-e rajta félkész űrlap')
  if (new Set(s.urls.map(pageOf)).size > 3) marks.push('Sok különböző oldal van nyitva benne')
  return marks
}
const KEPT: Record<Exclude<Closed, 'closed'>, string> = {
  used: 'közben valaki használatba vette, vagy megváltozott az oldal',
  gone: 'már nem volt nyitva',
  failed: 'a böngésző nem tudta bezárni'
}
const keyOf = (s: Pick<Space, 'id' | 'createdAt'>): string => `${s.id}:${s.createdAt}`

/** Spaces that wait for the owner's sign-in stay open whoever has them: another part of the app writes them down here. Throws when
 *  the file cannot be understood; then nothing is proposed or closed. The id alone decides: a changed name is no reason to close. */
export function awaited(dir: string, now: number): (id: number) => boolean {
  let text: string
  try { text = readFileSync(path.join(dir, 'login-waits.json'), 'utf8') } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return () => false
    throw err
  }
  const saved: unknown = JSON.parse(text)
  if (!isObject(saved) || saved.version !== 1 || !Array.isArray(saved.waits)) throw new Error('login-waits.json: unknown form')
  const ids = new Set(saved.waits.map((w: unknown) => {
    const until = isObject(w) && typeof w.space === 'number' ? Date.parse(String(w.until)) : NaN
    if (Number.isNaN(until)) throw new Error('login-waits.json: unknown form')
    return until > now ? (w as { space: number }).space : null
  }))
  return (id) => ids.has(id)
}

export interface Tidy {
  look(): Promise<{ found: number; unknown: number }>
  view(): BlueTidy | null
  /** ids: what the owner marked; from: where they said yes. */
  close(ids: readonly string[], from: 'computer' | 'phone'): Promise<NonNullable<BlueTidy['result']>>
  /** The owner's no. */
  dismiss(ids: readonly string[]): void
  /** The result was read. */
  seen(): void
  forPhone(room: number): PhoneAsk[]
  drop(): void
}

export function createTidy(deps: TidyDeps): Tidy {
  const file = path.join(deps.dir, 'tidy.json'), logFile = path.join(deps.dir, 'closed-spaces.jsonl')
  const no = new Map<string, number>()
  try {
    const saved: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (isObject(saved) && isObject(saved.no)) for (const [k, at] of Object.entries(saved.no)) if (typeof at === 'number') no.set(k, at)
  } catch { /* the first time */ }
  let found: { item: BlueTidyItem; space: Space }[] = []
  let unknown: BlueTidy['unknown'] = []
  let result: BlueTidy['result'] = null
  /** One after the other: a look must not bring back what is being closed. */
  let turn: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => { const job = turn.then(work); turn = job.catch(() => undefined); return job }

  const about = (s: Space): { name: string; page: string } => ({ name: words(s.name, 80) || `${s.id}. felület`, page: pagesOf(s.urls) })
  /** Throws when it cannot be written: then nothing is closed. */
  const write = (line: object): void => { mkdirSync(deps.dir, { recursive: true, mode: 0o700 }); appendFileSync(logFile, `${JSON.stringify(line)}\n`, { mode: 0o600 }) }

  async function look(): Promise<{ found: number; unknown: number }> {
    const waits = awaited(deps.dir, deps.now())
    const spaces = deps.on() ? (await deps.spaces()).filter((s) => !waits(s.id)) : []
    const verdicts = spaces.length ? await deps.owners(spaces) : []
    if (!deps.on()) return { found: 0, unknown: 0 }
    const before = JSON.stringify([found.map((f) => f.item), unknown])
    const old = found
    // One that came to rest only while the browser was asked has not been looked into: next time.
    const rested = spaces.map((space, i) => ({ space, verdict: verdicts[i]! })).filter(({ space }) => !space.running && space.looks.length === space.urls.length && deps.now() - space.touchedAt >= REST_MS)
    found = rested.filter(({ space, verdict }) => verdict.state === 'orphan' && deps.now() - (no.get(keyOf(space)) ?? -Infinity) >= NO_MS).map(({ space, verdict }) => {
      const same = old.find((f) => keyOf(f.space) === keyOf(space) && f.space.touchedAt === space.touchedAt)
      const item = { ...about(space), title: words(space.title, 120), tabs: space.urls.length, since: new Date(space.touchedAt).toISOString(), why: verdict.why, marks: marksOf(space) }
      // A card says yes to what stood on it: with other facts it is another card. A title may count unread letters, so it does not matter.
      const kept = same && JSON.stringify({ ...same.item, id: '', title: '' }) === JSON.stringify({ id: '', ...item, title: '' }) && String(same.space.urls) === String(space.urls)
      return { item: { id: kept ? same.item.id : randomUUID(), ...item }, space }
    })
    unknown = rested.flatMap(({ space, verdict }) => verdict.state === 'unknown' ? [{ ...about(space), why: verdict.why }] : [])
    if (before !== JSON.stringify([found.map((f) => f.item), unknown])) deps.changed()
    return { found: found.length, unknown: unknown.length }
  }

  return {
    look: () => inTurn(look),
    view: () => deps.on() && (found.length || result) ? { items: found.map((f) => f.item), unknown, result } : null,
    close: (ids, from) => {
      const saidAt = new Date(deps.now()).toISOString()
      return inTurn(async () => {
        const chosen = found.filter((f) => ids.includes(f.item.id))
        const done: NonNullable<BlueTidy['result']> = { closed: [], kept: [] }
        for (const { item, space } of chosen) {
          const line = { space: space.id, name: item.name, page: item.page, yes: { at: saidAt, from } }
          let end: Closed = 'failed', why = ''
          try {
            // Asked anew right before: its agent may have come back since the proposal.
            const [verdict] = deps.on() ? await deps.owners([space]) : []
            if (!verdict) why = 'a gép figyelése ki van kapcsolva'
            else if (verdict.state !== 'orphan') { end = 'used'; why = `már nem gazdátlan: ${verdict.why}` }
            else if (awaited(deps.dir, deps.now())(space.id)) { end = 'used'; why = 'közben a belépésedre vár' }
            else {
              write({ at: new Date(deps.now()).toISOString(), what: 'approved', ...line })
              end = await deps.close(space)
            }
          } catch (err) { deps.log('blue: close a browser space', err) }
          if (end === 'closed') {
            done.closed.push(item.name)
            try { write({ at: new Date(deps.now()).toISOString(), what: 'closed', ...line }) } catch (err) { deps.log('blue: log of closed spaces', err) }
          } else {
            done.kept.push({ name: item.name, why: why || KEPT[end] })
            try { write({ at: new Date(deps.now()).toISOString(), what: end === 'gone' ? 'gone' : 'kept', ...line }) } catch (err) { deps.log('blue: log of closed spaces', err) }
          }
          // One that did not close is proposed again only by a new look at it.
          found = found.filter((f) => f.item.id !== item.id)
        }
        if (chosen.length < new Set(ids).size) done.kept.push({ name: 'Egy másik felület', why: 'ez a javaslat már nem érvényes' })
        result = done
        deps.changed()
        return done
      })
    },
    dismiss(ids) {
      for (const f of found) if (ids.includes(f.item.id)) no.set(keyOf(f.space), deps.now())
      for (const [k, at] of no) if (deps.now() - at >= NO_MS) no.delete(k)
      found = found.filter((f) => !ids.includes(f.item.id))
      try {
        mkdirSync(deps.dir, { recursive: true, mode: 0o700 })
        writeFileSync(`${file}.tmp`, JSON.stringify({ no: Object.fromEntries(no) }), { mode: 0o600 })
        renameSync(`${file}.tmp`, file)
      } catch (err) { deps.log('blue: save', err) }
      deps.changed()
    },
    seen() { result = null; deps.changed() },
    // The ones without a mark first; the next ones follow when these are answered.
    forPhone: (room) => [...found].sort((a, b) => Number(a.item.marks.length > 0) - Number(b.item.marks.length > 0)).slice(0, Math.max(0, Math.min(room, PHONE_MAX))).map(({ item }) => ({
      id: item.id, title: `Bezárjam? ${item.name}`.slice(0, 120), risk: item.marks.length ? 'high' as const : 'normal' as const,
      why: `Gazdátlannak tűnik ez a böngészőfelület a gépeden. ${item.why} Ha nemet mondasz, egy napig nem kérdezem újra.`,
      details: [{ label: 'Oldal', value: [item.page, item.title].filter(Boolean).join(', ') + (item.tabs > 1 ? ` (${item.tabs} lap)` : '') }, { label: 'Nem nyúltak hozzá', value: restText(deps.now() - Date.parse(item.since)) },
        ...(item.marks.length ? [{ label: 'Figyelj rá', value: item.marks.join('. ') }] : [])]
    })),
    drop() { found = []; unknown = []; result = null }
  }
}
export function restText(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000))
  return m < 60 ? `${m} perce` : m < 2880 ? `${Math.floor(m / 60)} órája` : `${Math.floor(m / 1440)} napja`
}

/** Runs in the page, in a world of its own. It answers with yes and no only: nothing that stands in a field comes out. */
export function lookAtPage(): PageLook {
  const seen = (el: Element): boolean => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(el).visibility !== 'hidden' }
  const tag = (el: Element): string => el.tagName.toLowerCase()
  const all: Element[] = []
  let hidden = false
  const walk = (root: Document | ShadowRoot): void => {
    for (const el of Array.from(root.querySelectorAll('*'))) {
      all.push(el)
      if (el.shadowRoot) walk(el.shadowRoot)
      // Not instanceof: a frame in a frame is of another window.
      if (tag(el) === 'iframe' && seen(el)) { const inner = (el as HTMLIFrameElement).contentDocument; if (inner) walk(inner); else hidden = true }
    }
  }
  walk(document)
  const password = all.some((el) => tag(el) === 'input' && (el as HTMLInputElement).type === 'password' && seen(el))
  // A framework keeps the typed text as the default too, so any text in a field counts.
  const filled = all.some((el) => {
    if (tag(el) === 'textarea') return seen(el) && !!(el as HTMLTextAreaElement).value.trim()
    if (tag(el) === 'select') return seen(el) && Array.from((el as HTMLSelectElement).options).some((o, _i, os) => o.selected !== o.defaultSelected && os.some((x) => x.defaultSelected))
    if (tag(el) !== 'input') return (el as HTMLElement).isContentEditable && !el.parentElement?.isContentEditable && seen(el) && !!el.textContent?.trim()
    const i = el as HTMLInputElement
    if (i.type === 'checkbox' || i.type === 'radio') return i.checked !== i.defaultChecked
    if (i.type === 'file') return !!i.files?.length
    return !/^(?:hidden|submit|button|reset|image|range|color)$/.test(i.type) && seen(i) && !!i.value.trim()
  })
  const signOut = all.some((el) => /^(?:a|button)$/.test(tag(el)) && /kijelentkez|kilépés|log ?out|sign ?out|abmelden|odhlási/i.test(`${el.textContent?.slice(0, 200)} ${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('href')?.split('?')[0] ?? ''}`))
  let traces = true
  try { traces = localStorage.length + sessionStorage.length > 0 } catch { /* the page may not have any: not known */ }
  return { password, filled, signOut, traces, hidden }
}

const LINE = 'HASZNO_SPACES '
/** Common to both scripts: a space is read over the browser's own protocol, so it is neither selected nor counted as used. */
const READ = `
const say = (r) => console.log(${JSON.stringify(LINE)} + JSON.stringify(r))
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))])
const alive = (pid) => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }
const lookAt = async (targetId, url) => {
  let session
  try {
    return await within((async () => {
      session = (await cdp('Target.attachToTarget', { targetId, flatten: true })).sessionId
      const { frameTree } = await cdp('Page.getFrameTree', {}, session)
      const { executionContextId } = await cdp('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'haszno-tidy' }, session)
      const { result, exceptionDetails } = await cdp('Runtime.evaluate', { contextId: executionContextId, returnByValue: true, expression: ${JSON.stringify(`(${lookAtPage})()`)} }, session)
      if (exceptionDetails || !result?.value) return null
      if (url === 'about:blank') return { ...result.value, traces: false }
      const { cookies } = await cdp('Network.getCookies', { urls: [url] }, session)
      return { ...result.value, traces: result.value.traces || cookies.length > 0 }
    })(), 5000)
  } catch { return null } finally { if (session) await within(cdp('Target.detachFromTarget', { sessionId: session }), 1000).catch(() => {}) }
}
const read = async (looks) => {
  const { taskSpaces } = await ego.listTaskSpaces()
  const live = new Map((await cdp('Target.getTargets')).targetInfos.map((t) => [t.targetId, t]))
  const out = []
  for (const s of taskSpaces) {
    const ids = [s.activeTargetId, ...(s.targetIds ?? []).filter((id) => id !== s.activeTargetId)].filter((id) => live.has(id))
    // A page can be an address of megabytes.
    const urls = ids.map((id) => live.get(id).url).map((u) => u.length > 2000 ? u.slice(0, 2000) + '#' + u.length : u)
    out.push({ id: s.id, name: s.name, createdAt: s.createdAt, touchedAt: s.touchedAt ?? s.createdAt, ownership: s.ownership, paused: s.pausedBy === 'team', session: s.session ?? null, pane: s.pane ?? null, reused: s.reusedByAnotherInvocation === true, users: s.users ?? null,
      running: (s.runPids ?? []).some((p) => alive(Number(p))), title: ids.length ? live.get(ids[0]).title : '', urls,
      looks: looks && looks(s) ? await Promise.all(ids.map((id, i) => i < ${TABS_MAX} ? lookAt(id, urls[i]) : null)) : [] })
  }
  return out
}
`
/** rested: a page that is in use now is not even looked at. */
export const listScript = (rested: number): string => `${READ}
say(await read((s) => (s.touchedAt ?? s.createdAt ?? 0) <= ${JSON.stringify(rested)}))
`
/** What must be the same at the yes and at the closing. */
const mark = (s: Space): object => ({ createdAt: s.createdAt, touchedAt: s.touchedAt, ownership: s.ownership, paused: s.paused, session: s.session, pane: s.pane && [s.pane.id, s.pane.socket], reused: s.reused, users: s.users && s.users.map((u) => [u.session, u.pane && [u.pane.id, u.pane.socket], u.at]), urls: s.urls })
const lookMark = (s: Space): object => s.looks.map((l) => l && [l.password, l.filled, l.signOut, l.traces, l.hidden])
export const closeScript = (s: Space): string => `${READ}
const want = ${JSON.stringify({ id: s.id, mark: JSON.stringify(mark(s)), looks: JSON.stringify(lookMark(s)) })}
const mark = (s) => JSON.stringify({ createdAt: s.createdAt, touchedAt: s.touchedAt, ownership: s.ownership, paused: s.paused, session: s.session, pane: s.pane && [s.pane.id, s.pane.socket], reused: s.reused, users: s.users && s.users.map((u) => [u.session, u.pane && [u.pane.id, u.pane.socket], u.at]), urls: s.urls })
const looks = (s) => JSON.stringify(s.looks.map((l) => l && [l.password, l.filled, l.signOut, l.traces, l.hidden]))
const find = async (look) => (await read((s) => look && s.id === want.id)).find((s) => s.id === want.id)
const fits = (s) => !s.running && mark(s) === want.mark
const seen = await find(true)
if (!seen) say('gone')
else if (!fits(seen) || looks(seen) !== want.looks) say('used')
else {
  // Looking into the page takes a moment: once more, right before.
  const now = await find(false)
  if (!now) say('gone')
  else if (!fits(now)) say('used')
  else {
    const r = await ego.closeTaskSpace(want.id)
    say(r?.error || await find(false) ? 'failed' : 'closed')
  }
}
`
const paneOf = (p: unknown): PaneRef | null => isObject(p) && typeof p.id === 'string' && typeof p.socket === 'string' ? { id: p.id, socket: p.socket } : null
/** One entry that cannot be read is somebody who cannot be named: then nobody is. */
function usersOf(v: unknown): User[] | null {
  if (!Array.isArray(v) || !v.length || !v.every((u) => isObject(u) && typeof u.at === 'number')) return null
  return (v as Record<string, unknown>[]).map((u) => ({ session: typeof u.session === 'string' && u.session ? u.session : null, pane: paneOf(u.pane), at: u.at as number }))
}
const answer = (stdout: string): unknown => {
  const line = stdout.split('\n').filter((l) => l.startsWith(LINE)).at(-1)
  if (!line) throw new Error('The browser gave no answer.')
  return JSON.parse(line.slice(LINE.length))
}
export function parseClosed(stdout: string): Closed {
  const said = answer(stdout)
  return said === 'closed' || said === 'used' || said === 'gone' ? said : 'failed'
}
export function parseList(stdout: string): Space[] {
  const said = answer(stdout)
  return (Array.isArray(said) ? said as unknown[] : []).flatMap((s): Space[] => {
    if (!isObject(s) || typeof s.id !== 'number' || typeof s.createdAt !== 'number' || typeof s.touchedAt !== 'number' || !Array.isArray(s.urls) || !Array.isArray(s.looks)) return []
    const pane = paneOf(s.pane)
    const looks = s.looks.map((l): PageLook | null => isObject(l) ? { password: l.password === true, filled: l.filled === true, signOut: l.signOut === true, traces: l.traces !== false, hidden: l.hidden !== false } : null)
    return [{ id: s.id, name: String(s.name ?? ''), createdAt: s.createdAt, touchedAt: s.touchedAt, ownership: String(s.ownership ?? ''), paused: s.paused === true, running: s.running === true, session: typeof s.session === 'string' && s.session ? s.session : null, pane, reused: s.reused !== false, users: usersOf(s.users), title: String(s.title ?? ''), urls: s.urls.map(String), looks }]
  })
}
