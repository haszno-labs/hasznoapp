// The agent browser (ego-browser, github.com/opencue/agenticbrowser), when the owner has it: BLUE's team checks a draft in a
// real browser, and BLUE sees, pauses and messages the agents that work there.
import { execFile } from 'node:child_process'
import { hideSecrets } from './machine'
import { PART_HEIGHT } from './look'
import { LONGEST_MAX, SHARP_MAX, SHARP_QUALITY, sharpness } from './pictures'
import { closeScript, listScript, parseClosed, parseList, type Closed, type Space } from './tidy'
import { parseVideo, videoScript, type Recording, type VideoStep } from './video'

export interface Finding { size: 'phone' | 'desktop'; problem: string; where: string }
/** picture: the top of the page on a phone, as a JPEG in base64; null when the browser gave none. */
export interface Checkup { found: Finding[]; picture: string | null }
export interface BrowserSpace { id: number; name: string; ownership: string; title: string; url: string; pane: { id: string; socket: string } | null }
/** One open tab. url: the whole address, to know the page by; it may hold a sign-in code, so BLUE only gets the domain. */
export interface BrowserTab { id: string; title: string; url: string; active: boolean }
export interface Browser {
  check(url: string, version: number): Promise<Checkup>
  spaces(): Promise<BrowserSpace[]>
  /** The open tabs of every space an agent has, by the id of the space. */
  tabs(): Promise<Map<number, BrowserTab[]>>
  /** What a page shows now, as a JPEG in base64. Another agent's space only while that agent has it, never while the owner does. */
  picture(of: ShotOf): Promise<ScreenShot>
  /** The agent walks through a saved draft in a browser space of its own, filmed. */
  record(o: { url: string; version: number; phone: boolean; steps: VideoStep[] }): Promise<Recording>
  command(what: 'say' | 'pause' | 'resume', id: number, text?: string): Promise<void>
  /** For tidy.ts. Pages used after `rested` are not looked into. Empty when the browser does not run. */
  tidyList(rested: number): Promise<Space[]>
  tidyClose(space: Space): Promise<Closed>
  /** Makes BLUE the chief there and gives its key, or dismisses it. */
  appoint(on: boolean): Promise<string | null>
}

/** Runs in the page. Only what a visitor would notice; the texts go back as data, cut short. */
function inspect(): { problem: string; where: string }[] {
  const found: { problem: string; where: string }[] = []
  const name = (e: Element): string => `${e.tagName.toLowerCase()} „${(e.getAttribute('aria-label') || e.getAttribute('alt') || e.textContent || (e.getAttribute('src') ?? '').split(/[?#]/)[0].split('/').pop() || '').replace(/\s+/g, ' ').trim().slice(0, 60)}”`
  const add = (problem: string, list: Element[]): void => { for (const e of list.slice(0, 5)) found.push({ problem, where: name(e) }) }
  const seen = (e: Element): boolean => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.opacity !== '0' }
  const all = Array.from(document.body.querySelectorAll('*')).filter((e) => !e.closest('[role=status], svg') && seen(e))
  if (document.documentElement.scrollWidth > innerWidth + 1) {
    // Only the innermost: every wrapper around it is as wide.
    const wide = all.filter((e) => e.getBoundingClientRect().right > innerWidth + 1)
    found.push({ problem: 'the page can be dragged sideways', where: `${document.documentElement.scrollWidth}px on ${innerWidth}px` })
    add('wider than the screen', wide.filter((e) => !wide.some((x) => x !== e && e.contains(x))))
  }
  add('picture does not load', all.filter((e) => e instanceof HTMLImageElement && e.complete && e.naturalWidth === 0))
  add('picture without a description', all.filter((e) => e instanceof HTMLImageElement && !e.hasAttribute('alt')))
  add('link or button without a name', all.filter((e) => e.matches('a[href], button') && !(e.textContent ?? '').trim() && !e.getAttribute('aria-label') && !e.getAttribute('title') && !e.querySelector('img[alt]:not([alt=""]), svg title')))
  add('link that leads nowhere', all.filter((e) => e.matches('a') && ['', '#'].includes(e.getAttribute('href') ?? '')))
  add('text is cut off', all.filter((e) => e.childElementCount === 0 && (e.textContent ?? '').trim() && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX !== 'visible' && getComputedStyle(e).textOverflow !== 'ellipsis' && e.clientWidth > 0))
  if (innerWidth < 500) add('too small to tap', all.filter((e) => e.matches('button, [role=button], input:not([type=hidden]), select') && e.getBoundingClientRect().height < 32))
  if (document.querySelectorAll('h1').length !== 1) found.push({ problem: 'the page should have one main heading', where: `${document.querySelectorAll('h1').length} h1` })
  return found
}

const MARK = 'BLUE_CHECK '
/** The script for `ego-browser nodejs`; the address and the version are passed as JSON, never as code. */
export const checkScript = (url: string, version: number): string => `
const input = ${JSON.stringify({ url, bar: `· v${version} ·` })}
const task = await createTaskSpace('BLUE ellenőriz')
try {
  const page = task.page('p1')
  const found = []
  let picture = null
  for (const [size, width, height, mobile] of [['phone', 375, 812, true], ['desktop', 1280, 800, false]]) {
    if (size === 'phone') await page.goto('about:blank')
    await page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? ${sharpness(375, PART_HEIGHT, true)} : 1, mobile })
    await page.goto(input.url)
    const ready = (bar) => [...document.querySelectorAll('[role=status]')].some((e) => e.textContent.includes(bar))
    let ok = false
    for (let n = 0; n < 60 && !(ok = await page.evaluate(ready, input.bar)); n++) await new Promise((done) => setTimeout(done, 250))
    if (!ok) { console.log(${JSON.stringify(MARK)} + JSON.stringify({ error: 'not-open' })); found.length = 0; break }
    await page.evaluate(async () => {
      for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 20000); y += innerHeight) { scrollTo(0, y); await new Promise((done) => setTimeout(done, 80)) }
      scrollTo(0, 0); await new Promise((done) => setTimeout(done, 700))
    })
    for (const f of await page.evaluate(${inspect.toString()})) found.push({ size, ...f })
    // For the owner's eyes; the findings do not depend on it.
    if (size === 'phone') picture = await page.evaluate(() => document.documentElement.scrollHeight)
      .then((full) => new Promise((done, no) => { const late = setTimeout(no, 10000); page.cdp('Page.captureScreenshot', { format: 'jpeg', quality: ${SHARP_QUALITY}, captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: Math.min(${PART_HEIGHT}, Math.max(full, height)), scale: 1 } }).then(done, no).finally(() => clearTimeout(late)) }))
      .then((shot) => shot.data, () => null)
    if (size === 'desktop') console.log(${JSON.stringify(MARK)} + JSON.stringify({ found, picture }))
  }
} finally {
  await task.finish({ keep: [] })
}
`

export function parseCheck(stdout: string): Checkup {
  const line = stdout.split('\n').find((l) => l.startsWith(MARK))
  if (!line) throw new Error('The browser gave no answer.')
  const { error, found, picture } = JSON.parse(line.slice(MARK.length)) as { error?: string; found?: unknown; picture?: unknown }
  if (error) throw new Error('The draft did not open in the agent browser. The owner must sign in there once: ego-browser connect haszno')
  return {
    found: (Array.isArray(found) ? found as Record<string, unknown>[] : []).slice(0, 60).map((f) => ({ size: f.size === 'phone' ? 'phone' : 'desktop', problem: String(f.problem).slice(0, 80), where: String(f.where).slice(0, 120) })),
    picture: typeof picture === 'string' && picture ? picture : null
  }
}

/** From whose page: a space another agent works in (the tab in front, or this one while it still shows `at`), or an address
 *  opened in a space of BLUE's own. */
export type ShotOf = { space: number } | { space: number; tab: string; at: string } | { url: string; phone: boolean }
/** urls: where the page stood before and after the picture. width: of the page in CSS pixels. */
export interface ScreenShot { data: string; urls: string[]; width?: number }
/** Behind other windows, on a busy computer, the browser may need many seconds for one frame; by itself ego-browser gives up after 15. The second try asks for fewer points. */
const SHOT_MS = [30_000, 20_000] as const
/** How ego-browser says that a page gave no answer in time. */
const LATE = /EGO_CDP_REQUEST_TIMEOUT|EGO_PAGE_UNRESPONSIVE|CDP request timed out/
const SHOT = 'BLUE_SHOT '
/** Runs in the page. Is this element there for a visitor? One that is see-through counts: digits are often typed into such a field. */
const shown = function (this: Element): boolean {
  const r = this.getBoundingClientRect(), view = this.ownerDocument.defaultView!
  return r.width > 1 && r.height > 1 && this.checkVisibility({ visibilityProperty: true }) && r.right > 0 && r.left < view.innerWidth && r.bottom + view.scrollY > 0
}
/** Runs in the script. A field for a password or a code, also in a closed shadow root or a frame of another site. One that is not
 *  shown does not count: shops keep a hidden sign-in form in every page. */
const ASKS_SECRET = `
const asksSecret = async (send, deep = 0) => {
  const { root } = await send('DOM.getDocument', { depth: -1, pierce: true })
  const found = [], digits = [], frames = [], fields = [], labels = {}
  const words = (n) => (n.nodeValue ?? '') + ' ' + (n.children ?? []).map(words).join(' ')
  // label: the words of the label around the element.
  for (const left = [[root, '']]; left.length;) {
    let [n, label] = left.pop()
    const a = {}
    for (let i = 0; i < (n.attributes ?? []).length; i += 2) a[n.attributes[i].toLowerCase()] = n.attributes[i + 1]
    if (n.nodeName === 'LABEL') { label = words(n).slice(0, 200); if (a.for) labels['#' + a.for] = label }
    if (n.nodeName === 'INPUT') fields.push({ id: n.nodeId, a, label })
    if (/^I?FRAME$/.test(n.nodeName) && !n.contentDocument) frames.push(n)
    for (const next of [...(n.children ?? []), ...(n.shadowRoots ?? []), ...(n.contentDocument ? [n.contentDocument] : [])]) left.push([next, label])
  }
  for (const { id, a, label } of fields) {
    const type = (a.type ?? 'text').toLowerCase()
    if (/^(hidden|radio|checkbox|button|submit|reset|image|file|range|color|date|time)$/.test(type)) continue
    // emailCode reads as email Code.
    const said = [a.name, a.id, a.placeholder, a['aria-label'], label, labels['#' + a.id]].join(' ').replace(/([a-z])([A-Z])/g, '$1 $2')
    const short = type === 'tel' || type === 'number' || /numeric/i.test(a.inputmode ?? '') || (a.maxlength > 2 && a.maxlength < 9)
    if (type === 'password' || /password|one-time-code/i.test(a.autocomplete ?? '')
      || /pass ?w|jelsz|(^|[^a-z])(otp|totp|2fa|mfa)|pass[- ]?code|one.?time|(verif|security|login|auth|sms|confirm|digit|bel[eé]p|ellen[oő]rz|meger[oő]s|bizton|sz[aá]mjegy).{0,12}(code|k[oó]d)/i.test(said)
      || (short && /(^|[^a-z])(code|k[oó]d|pin|cvc|cvv|token)([^a-z]|$)/i.test(said) && !/zip|post|ir[aá]ny|coupon|kupon|promo|discount|gift|country|area|product|item|(^|[^a-z])(vat|tax)([^a-z]|$)/i.test(said))) found.push(id)
    else if (a.maxlength === '1') digits.push(id)
  }
  // A code typed into one box per digit.
  if (digits.length >= 4) found.push(...digits)
  const isShown = async (nodeId) => {
    const { object } = await send('DOM.resolveNode', { nodeId })
    return (await send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: ${JSON.stringify(shown.toString())}, returnByValue: true })).result.value !== false
  }
  for (const nodeId of found) if (await isShown(nodeId)) return true
  for (const n of frames) {
    if (!await isShown(n.nodeId)) continue
    // Another site's frame is a target of its own. One that cannot be looked into may hold anything.
    if (deep > 3) return true
    const inside = await cdp('Target.attachToTarget', { targetId: n.frameId, flatten: true }).catch(() => null)
    if (!inside) return true
    try { if (await asksSecret((method, params) => cdp(method, params, inside.sessionId), deep + 1)) return true }
    finally { await cdp('Target.detachFromTarget', { sessionId: inside.sessionId }).catch(() => {}) }
  }
  return false
}
`
/** The visible part of `page` as sharp as on a good screen, at most SHARP_MAX px long. The scale of the clip draws the page anew, so the letters get sharper and not only bigger. Through cdp: page.screenshot() can come back blank. */
const CAPTURE = `${ASKS_SECRET}
const say = (answer) => console.log(${JSON.stringify(SHOT)} + JSON.stringify(answer))
const capture = async (page) => {
  const secret = () => asksSecret((method, params) => page.cdp(method, params))
  if (await secret()) return { error: 'secret' }
  const look = () => ({ url: location.href, x: scrollX, y: scrollY, width: innerWidth, height: innerHeight, dpr: devicePixelRatio || 1 })
  const v = await page.evaluate(look)
  const long = Math.max(v.width, v.height)
  let shot = null
  for (const [scale, timeout] of [[Math.min(Math.max(2, v.dpr), ${SHARP_MAX} / long) / v.dpr, ${SHOT_MS[0]}], [Math.min(1, ${LONGEST_MAX} / long) / v.dpr, ${SHOT_MS[1]}]]) {
    try {
      shot = await page.cdp('Page.captureScreenshot', { format: 'jpeg', quality: ${SHARP_QUALITY}, captureBeyondViewport: false, clip: { x: v.x, y: v.y, width: v.width, height: v.height, scale } }, { timeout })
      break
    } catch (error) { if (!${LATE}.test(error?.code + ' ' + error?.message)) throw error }
  }
  if (!shot) return { error: 'slow' }
  const after = await page.evaluate(look)
  return await secret() ? { error: 'secret' } : { data: shot.data, urls: [v.url, after.url], width: v.width }
}
`
/** A tab behind the others gives a picture where it is. Read past useTaskSpace(), which counts as use of the space and starts the
 *  browser's own tidying. */
const tabScript = (of: { space: number; tab: string; at: string }): string => `${CAPTURE}
const input = ${JSON.stringify(of)}
const wrong = async () => {
  const space = (await listTaskSpaces()).find((s) => s.id === input.space)
  return !space ? 'gone' : space.ownership !== 'agent' ? 'held' : !space.targetIds.includes(input.tab) ? 'closed' : null
}
const shoot = async () => {
  const no = await wrong()
  if (no) return { error: no }
  const { sessionId } = await cdp('Target.attachToTarget', { targetId: input.tab, flatten: true })
  try {
    const page = {
      cdp: (method, params, o) => cdp(method, params, sessionId, o?.timeout),
      evaluate: async (f) => (await cdp('Runtime.evaluate', { expression: '(' + f + ')()', returnByValue: true }, sessionId)).result.value
    }
    const state = () => page.evaluate(() => ({ at: location.href, ready: document.readyState === 'complete' }))
    let now = await state()
    for (let n = 0; n < 20 && now.at === input.at && !now.ready; n++) { await new Promise((done) => setTimeout(done, 250)); now = await state() }
    if (now.at !== input.at) return { error: 'changed' }
    if (!now.ready) return { error: 'loading' }
    const shot = await capture(page)
    if (shot.error) return shot
    now = await state()
    if (now.at !== input.at || !now.ready) return { error: 'changed' }
    const late = await wrong()
    return late ? { error: late } : shot
  } finally { await cdp('Target.detachFromTarget', { sessionId }).catch(() => {}) }
}
// The browser judges a script that has selected no space by the one selected last, by whichever agent. While its owner has that
// one in hand nothing may be read, and one refused step costs the script all it says. So this space is selected then, as for the
// tab in front.
if (!await wrong() && (await listTaskSpaces()).some((s) => s.ownership !== 'agent')) await useTaskSpace(input.space)
// Closed while it was looked at: the browser's own error says nothing useful then.
say(await shoot().catch(async (error) => { const no = await wrong(); if (no) return { error: no }; throw error }))
`
/** The script for `ego-browser nodejs`. In another agent's space it opens, scrolls, types and closes nothing. */
export const shotScript = (of: ShotOf): string => 'tab' in of ? tabScript(of) : 'space' in of ? `${CAPTURE}
const id = ${JSON.stringify(of.space)}
const space = (await listTaskSpaces()).find((s) => s.id === id)
if (!space) say({ error: 'gone' })
else if (space.ownership !== 'agent') say({ error: 'held' })
else {
  const tabs = await (await useTaskSpace(id)).tabs()
  const tab = tabs.find((t) => t.active) ?? tabs[0]
  if (tab?.label) {
    const shot = await capture(tab.page)
    // Taken over while it was looked at.
    say((await listTaskSpaces()).find((s) => s.id === id)?.ownership === 'agent' ? shot : { error: 'held' })
  }
  else say({ error: 'empty' })
}
` : `${CAPTURE}
const input = ${JSON.stringify(of)}
const task = await createTaskSpace('BLUE képet készít')
try {
  const page = task.page('p1')
  await page.goto('about:blank')
  // mobile on the desktop too: without it ego-browser drops a size this wide and the page is as wide as its window, 2500 px on a big screen.
  await page.cdp('Emulation.setDeviceMetricsOverride', input.phone ? { width: 375, height: 812, deviceScaleFactor: ${sharpness(375, 812, true)}, mobile: true } : { width: 1280, height: 800, deviceScaleFactor: ${sharpness(1280, 800, false)}, mobile: true })
  await page.goto(input.url)
  await page.evaluate(async () => {
    const wait = (ms) => new Promise((done) => setTimeout(done, ms))
    await Promise.race([Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.complete || new Promise((done) => { i.onload = i.onerror = done }))]), wait(4000)])
    await wait(500)
  })
  say(await capture(page))
  // Tried on the real browser: a page still open at finish() is kept there for the owner, one more tab for every picture.
  await page.close().catch(() => {})
} finally {
  await task.finish({ keep: [] })
}
`
const NO_SHOT: Readonly<Record<string, string>> = {
  gone: 'There is no such browser space now. Look at list_browser again.',
  held: 'The owner has this browser space in hand, or it is paused; no picture is taken of it then.',
  empty: 'No page is open in this browser space.',
  closed: 'This tab has been closed. Look at list_browser again.',
  changed: 'This tab shows another page now than in list_browser. Look at list_browser again.',
  loading: 'This tab is still loading. Try again in a moment.',
  slow: 'The browser did not draw this page in time, in two tries; nothing was shown. Try once more later, not at once. If the owner waits for the picture, tell them so in their language, for example: „Most nem tudtam képet készíteni: a böngésző nem rajzolta ki időben a lapot, mert a gép túlterhelt, vagy a lap nem válaszol.”',
  secret: 'No picture is taken of a page where one signs in or types a password or a code.'
}
export function parseShot(stdout: string): ScreenShot {
  const line = stdout.split('\n').find((l) => l.startsWith(SHOT))
  if (!line) throw new Error('The browser gave no answer.')
  const { error, data, urls, width } = JSON.parse(line.slice(SHOT.length)) as { error?: unknown; data?: unknown; urls?: unknown; width?: unknown }
  if (typeof error === 'string') throw new Error(NO_SHOT[error] ?? 'The browser gave no picture.')
  // Without the address nobody can tell whether the page is a closed one.
  if (typeof data !== 'string' || !data || !Array.isArray(urls) || !urls.length || !urls.every((u) => typeof u === 'string')) throw new Error('The browser gave no picture.')
  return { data, urls: urls as string[], ...(typeof width === 'number' && width > 0 ? { width } : {}) }
}

const TABS = 'BLUE_TABS '
/** Reads only: no space is selected, and none counts as used. The tabs of a space the owner has in hand are not listed. */
export const TABS_SCRIPT = `
const spaces = await listTaskSpaces()
const { targetInfos } = await cdp('Target.getTargets')
console.log(${JSON.stringify(TABS)} + JSON.stringify(spaces.filter((s) => s.ownership === 'agent').map((s) => ({ id: s.id, tabs: s.targetIds.flatMap((id) => {
  const page = targetInfos.find((t) => t.targetId === id)
  return page ? [{ id, title: page.title, url: page.url, active: id === s.activeTargetId }] : []
}) }))))
`
export function parseTabs(stdout: string): Map<number, BrowserTab[]> {
  const line = stdout.split('\n').find((l) => l.startsWith(TABS))
  if (!line) throw new Error('The browser gave no answer.')
  return new Map((JSON.parse(line.slice(TABS.length)) as { id: number; tabs: Record<string, unknown>[] }[]).map((s) => [s.id, s.tabs.slice(0, 30).map((t) => ({
    id: String(t.id), title: titleOf(t.title), url: String(t.url ?? ''), active: t.active === true
  }))]))
}
/** A page without a title has its address there, query and all. */
const titleOf = (title: unknown): string => hideSecrets(String(title ?? '').replace(/(\S*[./]\S*?)[?#]\S*/g, '$1')).slice(0, 120)
/** The query of an address may carry a sign-in code. */
const bare = (address: unknown): string => { const url = URL.parse(String(address ?? '')); return url ? url.origin + url.pathname : '' }

export function parseSpaces(stdout: string): BrowserSpace[] {
  const { spaces } = JSON.parse(stdout) as { spaces?: unknown }
  return (Array.isArray(spaces) ? spaces as Record<string, unknown>[] : []).flatMap((s): BrowserSpace[] => {
    if (typeof s.id !== 'number') return []
    const pane = s.pane as { id?: unknown; socket?: unknown } | null
    return [{
      id: s.id, name: String(s.name ?? '').slice(0, 80), ownership: String(s.ownership ?? ''), title: titleOf(s.title), url: bare(s.url),
      pane: typeof pane?.id === 'string' && typeof pane.socket === 'string' ? { id: pane.id, socket: pane.socket } : null
    }]
  })
}

/** Characters of an answer with a sharp picture of a page full of photos in it. */
const SHOT_ROOM = 20_000_000

export function createBrowser(ego: string, env: Record<string, string>, key: string | null): Browser {
  // Its own session and name: BLUE's tabs are told apart from those of the agent that started this app.
  const asBlue = { ...env, EGO_LINUX_CURSOR_NAME: 'BLUE', EGO_BROWSER_SESSION_ID: 'haszno-blue', EGO_BROWSER_CHIEF_KEY: key ?? '' }
  // The appointment is the owner's click in this app, whatever agent the app was once started by.
  const asOwner = Object.fromEntries(Object.entries(env).filter(([k]) => !/^(EGO_BROWSER|CLAUDE_CODE|CODEX|OMX)_/.test(k)))
  const run = (args: string[], ms: number, input = '', as: Record<string, string> = asBlue, most = 4_000_000): Promise<string> => new Promise((resolve, reject) => {
    const child = execFile(ego, args, { env: as, timeout: ms, maxBuffer: most, windowsHide: true },
      (err, out, stderr) => err ? reject(new Error(cut(stderr) || 'The agent browser did not answer.')) : resolve(out))
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(input)
  })
  const cut = (t: string): string => { const lines = t.trim().split('\n'); return (lines.find((l) => /error/i.test(l)) ?? lines.at(-1) ?? '').trim().slice(0, 200) }
  return {
    check: async (url, version) => parseCheck(await run(['nodejs'], 90_000, checkScript(url, version), asBlue, SHOT_ROOM)),
    picture: async (of) => parseShot(await run(['nodejs'], 90_000, shotScript(of), asBlue, SHOT_ROOM).catch((err: Error) => { throw LATE.test(err.message) ? new Error(NO_SHOT.slow) : err })),
    // A frame is about 100 KB, ten a second.
    record: async (o) => parseVideo(await run(['nodejs'], 120_000, videoScript(o), asBlue, 150_000_000)),
    spaces: async () => parseSpaces(await run(['team', 'list'], 15_000)),
    tabs: async () => parseTabs(await run(['nodejs'], 20_000, TABS_SCRIPT)),
    command: async (what, id, text) => { await run(['team', what, String(id), ...(what === 'say' && text ? [text] : [])], 15_000) },
    // `team list` starts no browser; a script would.
    tidyList: async (rested) => parseSpaces(await run(['team', 'list'], 15_000)).length ? parseList(await run(['nodejs'], 60_000, listScript(rested))) : [],
    tidyClose: async (space) => parseSpaces(await run(['team', 'list'], 15_000)).some((s) => s.id === space.id) ? parseClosed(await run(['nodejs'], 60_000, closeScript(space))) : 'gone',
    appoint: async (on) => {
      const { key: fresh } = JSON.parse(await run(on ? ['team', 'grant', 'BLUE'] : ['team', 'revoke'], 15_000, '', asOwner)) as { key?: unknown }
      return typeof fresh === 'string' ? fresh : null
    }
  }
}
