// The agent browser (ego-browser, github.com/opencue/agenticbrowser), when the owner has it: BLUE's team checks a draft in a
// real browser, and BLUE sees, pauses and messages the agents that work there.
import { execFile } from 'node:child_process'
import { hideSecrets } from './machine'
import { PART_HEIGHT } from './look'
import { LONGEST_MAX } from './pictures'
import { closeScript, listScript, parseClosed, parseList, type Closed, type Space } from './tidy'
import { parseVideo, videoScript, type Recording, type VideoStep } from './video'

export interface Finding { size: 'phone' | 'desktop'; problem: string; where: string }
/** picture: the top of the page on a phone, as a JPEG in base64; null when the browser gave none. */
export interface Checkup { found: Finding[]; picture: string | null }
export interface BrowserSpace { id: number; name: string; ownership: string; title: string; url: string; pane: { id: string; socket: string } | null }
export interface Browser {
  check(url: string, version: number): Promise<Checkup>
  spaces(): Promise<BrowserSpace[]>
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
    await page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile })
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
      .then((full) => new Promise((done, no) => { const late = setTimeout(no, 10000); page.cdp('Page.captureScreenshot', { format: 'jpeg', quality: 70, captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: Math.min(${PART_HEIGHT}, Math.max(full, height)), scale: 1 } }).then(done, no).finally(() => clearTimeout(late)) }))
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

/** From whose page: a space another agent works in, or an address opened in a space of BLUE's own. */
export type ShotOf = { space: number } | { url: string; phone: boolean }
/** urls: where the page stood before and after the picture. */
export interface ScreenShot { data: string; urls: string[] }
const SHOT = 'BLUE_SHOT '
/** The visible part of `page` at most `longest` px long. Through cdp: page.screenshot() can come back blank. */
const CAPTURE = `
const say = (answer) => console.log(${JSON.stringify(SHOT)} + JSON.stringify(answer))
const capture = async (page) => {
  const look = () => ({ url: location.href, x: scrollX, y: scrollY, width: innerWidth, height: innerHeight, dpr: devicePixelRatio || 1 })
  const v = await page.evaluate(look)
  const scale = Math.min(1, ${LONGEST_MAX} / Math.max(v.width, v.height)) / v.dpr
  const shot = await page.cdp('Page.captureScreenshot', { format: 'jpeg', quality: 70, captureBeyondViewport: false, clip: { x: v.x, y: v.y, width: v.width, height: v.height, scale } })
  say({ data: shot.data, urls: [v.url, (await page.evaluate(look)).url] })
}
`
/** The script for `ego-browser nodejs`. In another agent's space it opens, scrolls, types and closes nothing. */
export const shotScript = (of: ShotOf): string => 'space' in of ? `${CAPTURE}
const id = ${JSON.stringify(of.space)}
const space = (await listTaskSpaces()).find((s) => s.id === id)
if (!space) say({ error: 'gone' })
else if (space.ownership !== 'agent') say({ error: 'held' })
else {
  const tabs = await (await useTaskSpace(id)).tabs()
  const tab = tabs.find((t) => t.active) ?? tabs[0]
  if (tab?.label) await capture(tab.page)
  else say({ error: 'empty' })
}
` : `${CAPTURE}
const input = ${JSON.stringify(of)}
const task = await createTaskSpace('BLUE képet készít')
try {
  const page = task.page('p1')
  await page.goto('about:blank')
  await page.cdp('Emulation.setDeviceMetricsOverride', input.phone ? { width: 375, height: 812, deviceScaleFactor: 1, mobile: true } : { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
  await page.goto(input.url)
  await page.evaluate(async () => {
    const wait = (ms) => new Promise((done) => setTimeout(done, ms))
    await Promise.race([Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.complete || new Promise((done) => { i.onload = i.onerror = done }))]), wait(4000)])
    await wait(500)
  })
  await capture(page)
  // Tried on the real browser: a page still open at finish() is kept there for the owner, one more tab for every picture.
  await page.close().catch(() => {})
} finally {
  await task.finish({ keep: [] })
}
`
const NO_SHOT: Readonly<Record<string, string>> = {
  gone: 'There is no such browser space now. Look at list_browser again.',
  held: 'The owner has this browser space in hand, or it is paused; no picture is taken of it then.',
  empty: 'No page is open in this browser space.'
}
export function parseShot(stdout: string): ScreenShot {
  const line = stdout.split('\n').find((l) => l.startsWith(SHOT))
  if (!line) throw new Error('The browser gave no answer.')
  const { error, data, urls } = JSON.parse(line.slice(SHOT.length)) as { error?: unknown; data?: unknown; urls?: unknown }
  if (typeof error === 'string') throw new Error(NO_SHOT[error] ?? 'The browser gave no picture.')
  // Without the address nobody can tell whether the page is a closed one.
  if (typeof data !== 'string' || !data || !Array.isArray(urls) || !urls.length || !urls.every((u) => typeof u === 'string')) throw new Error('The browser gave no picture.')
  return { data, urls: urls as string[] }
}

export function parseSpaces(stdout: string): BrowserSpace[] {
  const { spaces } = JSON.parse(stdout) as { spaces?: unknown }
  return (Array.isArray(spaces) ? spaces as Record<string, unknown>[] : []).flatMap((s): BrowserSpace[] => {
    if (typeof s.id !== 'number') return []
    // The query of an address may carry a sign-in code.
    const url = URL.parse(String(s.url ?? ''))
    const pane = s.pane as { id?: unknown; socket?: unknown } | null
    return [{
      id: s.id, name: String(s.name ?? '').slice(0, 80), ownership: String(s.ownership ?? ''), title: hideSecrets(String(s.title ?? '')).slice(0, 120), url: url ? url.origin + url.pathname : '',
      pane: typeof pane?.id === 'string' && typeof pane.socket === 'string' ? { id: pane.id, socket: pane.socket } : null
    }]
  })
}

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
    check: async (url, version) => parseCheck(await run(['nodejs'], 90_000, checkScript(url, version))),
    picture: async (of) => parseShot(await run(['nodejs'], 60_000, shotScript(of))),
    // A frame is about 100 KB, ten a second.
    record: async (o) => parseVideo(await run(['nodejs'], 120_000, videoScript(o), asBlue, 150_000_000)),
    spaces: async () => parseSpaces(await run(['team', 'list'], 15_000)),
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
