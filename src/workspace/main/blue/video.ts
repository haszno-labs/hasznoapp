// The short video BLUE puts into the chat: the agent browser walks through a saved draft, and the walk is filmed. The film
// is made in film.ts. A saved draft is read-only (no order, no form, no way out), so a click in it changes nothing.

/** In one run; the oldest gives way. */
export const VIDEOS_MAX = 3
/** As base64 it must fit into one request to haszno.com, which takes 4.5 MB. */
export const VIDEO_BYTES_MAX = 2_500_000
export const STEPS_IN_VIDEO = 12
/** The walk stops here, whatever is left of it. */
export const VIDEO_MS = 40_000
const SAY_MAX = 60
const TARGET_MAX = 120

export type VideoStep = { click: string; say: string } | { scroll_to: string; say: string } | { scroll: 'down' | 'up'; say: string }
export interface Frame { /** Milliseconds from the first one. */ at: number; jpeg: string }
export interface Recording { frames: Frame[]; ms: number; /** What the walk could not do, for BLUE. */ missed: string[] }
/** Makes one MP4 (H.264) of the frames, no bigger than `bytes`. */
export type Film = (r: Pick<Recording, 'frames' | 'ms'>, bytes: number) => Promise<Buffer>

const line = (v: unknown, max: number): string => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : ''
/** The steps as BLUE gave them, or why not. None: the page is shown from top to bottom. */
export function videoSteps(given: unknown): VideoStep[] | string {
  if (given === undefined) return []
  if (!Array.isArray(given) || given.length > STEPS_IN_VIDEO) return `steps must be a list of at most ${STEPS_IN_VIDEO}.`
  const steps: VideoStep[] = []
  for (const raw of given as unknown[]) {
    const s = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
    const say = line(s.say, SAY_MAX), click = line(s.click, TARGET_MAX), to = line(s.scroll_to, TARGET_MAX)
    const kinds = ['click', 'scroll_to', 'scroll'].filter((k) => s[k] !== undefined)
    if (kinds.length !== 1) return 'Each step needs exactly one of click, scroll_to and scroll.'
    if (click) steps.push({ click, say })
    else if (to) steps.push({ scroll_to: to, say })
    else if (s.scroll === 'down' || s.scroll === 'up') steps.push({ scroll: s.scroll, say })
    else return 'click and scroll_to are the visible text of something on the page; scroll is down or up.'
  }
  return steps
}

/** An MP4 file begins with its ftyp box. */
export const isMp4 = (b: Buffer): boolean => b.length > 12 && b.toString('latin1', 4, 8) === 'ftyp'

/** Runs in the page: brings the target into the middle, smoothly, and says where it is. */
async function reach(o: { text: string; click: boolean }): Promise<{ x: number; y: number } | null> {
  const norm = (t: string | null): string => (t ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
  const want = norm(o.text)
  const seen = (e: Element): boolean => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' }
  const all = Array.from(document.querySelectorAll(o.click ? 'a[href], button, summary, label, [role=button], [role=tab]' : 'h1, h2, h3, h4, section, button, a, p, li, label')).filter((e) => seen(e) && !e.closest('[role=status]'))
  const name = (e: Element): string => norm(e.getAttribute('aria-label')) || norm(e.textContent)
  // The whole text before a part of it, then the shortest: the heading, not the section around it.
  const target = all.find((e) => name(e) === want) ?? all.filter((e) => name(e).includes(want)).sort((a, b) => name(a).length - name(b).length)[0]
  if (!target) return null
  const r = target.getBoundingClientRect()
  if (r.top < 90 || r.bottom > innerHeight - 40) {
    scrollTo({ top: Math.max(0, scrollY + r.top - (o.click ? innerHeight / 2 : 110)), behavior: 'smooth' })
    for (let last = -1, n = 0; n < 30 && last !== scrollY; n++) { last = scrollY; await new Promise((done) => setTimeout(done, 120)) }
  }
  const at = target.getBoundingClientRect()
  return { x: Math.round(at.left + at.width / 2), y: Math.round(at.top + Math.min(at.height / 2, innerHeight / 2)) }
}

const MARK = 'BLUE_VIDEO '
/** The script for `ego-browser nodejs`; what BLUE wrote is passed as JSON, never as code. */
export const videoScript = (o: { url: string; version: number; phone: boolean; steps: VideoStep[] }): string => `
const input = ${JSON.stringify({ ...o, bar: `· v${o.version} ·`, limit: VIDEO_MS })}
const say = (answer) => console.log(${JSON.stringify(MARK)} + JSON.stringify(answer))
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const task = await createTaskSpace('BLUE videót készít')
try {
  const page = task.page('p1')
  await page.goto('about:blank')
  const size = input.phone ? { width: 390, height: 844, deviceScaleFactor: 2, mobile: true } : { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }
  await page.cdp('Emulation.setDeviceMetricsOverride', size)
  await page.goto(input.url)
  // Only the preview's own bar, and the version in the address, say that this is still the draft.
  const draft = () => page.evaluate((i) => {
    const here = new URL(location.href), from = new URL(i.url)
    return here.origin === from.origin && ['storefront', 'webshop', 'themeVersion'].every((k) => here.searchParams.get(k) === from.searchParams.get(k))
      && [...document.querySelectorAll('[role=status]')].some((e) => e.textContent.includes(i.bar))
  }, input)
  const open = async (ms) => { for (const until = Date.now() + ms; Date.now() < until; await wait(250)) if (await draft().catch(() => false)) return true; return false }
  const settled = () => page.evaluate(async () => {
    const pause = (ms) => new Promise((done) => setTimeout(done, ms))
    await Promise.race([Promise.all([document.fonts.ready, ...[...document.images].filter((i) => i.getBoundingClientRect().top < innerHeight).map((i) => i.complete || new Promise((done) => { i.onload = i.onerror = done }))]), pause(4000)])
    await pause(300)
  })
  if (!await open(15000)) say({ error: 'not-open' })
  else {
    // Pictures further down load only when they come into view: seen once before the film begins.
    await page.evaluate(async () => {
      for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 20000); y += innerHeight) { scrollTo(0, y); await new Promise((done) => setTimeout(done, 80)) }
      scrollTo(0, 0)
    })
    await settled()
    const missed = [], began = Date.now()
    const over = () => Date.now() - began > input.limit
    let rolling = true, frames = 0
    // Page.startScreencast gives nothing for a tab that is not in front; a picture of the tab always comes.
    const camera = (async () => {
      while (rolling) {
        const at = Date.now() - began
        // One that never comes must not hold the walk, or the space would stay open.
        const shot = await Promise.race([page.cdp('Page.captureScreenshot', { format: 'jpeg', quality: 72, captureBeyondViewport: false }).catch(() => null), wait(5000)])
        if (shot?.data) { say({ at, jpeg: shot.data }); frames++ }
        await wait(Math.max(10, 90 - (Date.now() - began - at)))
      }
    })()
    let left = false
    try {
      const middle = { x: Math.round(size.width / 2), y: Math.round(size.height / 2) }
      // Without words of its own the browser writes there whatever text lies under the pointer.
      const mark = (label) => ({ label: label || 'Megnézem az oldalt' })
      const roll = async (by, label) => {
        await page.mouse.move(middle.x, middle.y, mark(label))
        await page.evaluate(async (dy) => {
          const from = scrollY, to = Math.max(0, Math.min(document.documentElement.scrollHeight - innerHeight, from + dy)), ms = Math.min(1400, 300 + Math.abs(to - from))
          for (let t = 0, start = performance.now(); t < 1;) { t = Math.min(1, (performance.now() - start) / ms); scrollTo(0, from + (to - from) * (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t))); await new Promise((done) => setTimeout(done, 16)) }
        }, by)
        // The pointer's mark stays where it was on the page. Brought back into the picture, and a little aside: a move to the same place is none.
        await page.mouse.move(middle.x + 24, middle.y + 16, mark(label))
      }
      await wait(900)
      if (!input.steps.length) {
        for (let y = -1; !over();) {
          const now = await page.evaluate(() => scrollY)
          if (now === y) break
          y = now
          await roll(size.height * 0.75, '')
          await wait(700)
        }
      }
      for (const step of input.steps) {
        if (over()) { missed.push('The video was long enough before: ' + JSON.stringify(step)); continue }
        if (step.scroll) await roll(size.height * (step.scroll === 'down' ? 0.8 : -0.8), step.say)
        else {
          const at = await page.evaluate(${reach.toString()}, { text: step.click ?? step.scroll_to, click: step.click !== undefined })
          if (!at) { missed.push('Not on the page: ' + JSON.stringify(step)); continue }
          await page.mouse.move(at.x, at.y, mark(step.say || step.click || step.scroll_to))
          await wait(600)
          if (step.click) {
            await page.mouse.click(at.x, at.y, mark(step.say || step.click || step.scroll_to))
            await wait(400)
            if (!await open(8000)) { left = true; break }
            // A slow link may load its page only now, which ends whatever runs in the old one.
            await settled().catch(() => {})
            if (!await open(8000)) { left = true; break }
          }
        }
        await wait(1100)
      }
      await wait(600)
    } finally { rolling = false; await camera }
    if (left || !await draft().catch(() => false)) say({ error: 'left' })
    else say({ done: Date.now() - began, frames, missed })
  }
  await page.close().catch(() => {})
} finally {
  await task.finish({ keep: [] })
}
`

const WHY: Readonly<Record<string, string>> = {
  'not-open': 'The draft did not open in the agent browser. The owner must sign in there once: ego-browser connect haszno',
  left: 'A step led out of the draft, so there is no video. Leave that step out.'
}
export function parseVideo(stdout: string): Recording {
  const frames: Frame[] = []
  let end: { done: number; missed: string[] } | null = null
  for (const l of stdout.split('\n')) {
    if (!l.startsWith(MARK)) continue
    const m = JSON.parse(l.slice(MARK.length)) as Record<string, unknown>
    if (typeof m.error === 'string') throw new Error(WHY[m.error] ?? 'The browser gave no video.')
    if (typeof m.at === 'number' && typeof m.jpeg === 'string') frames.push({ at: m.at, jpeg: m.jpeg })
    else if (typeof m.done === 'number') end = { done: m.done, missed: Array.isArray(m.missed) ? m.missed.map((x) => String(x).slice(0, 200)) : [] }
  }
  if (!end || frames.length < 2) throw new Error('The browser gave no video.')
  const first = frames[0]!.at
  return { frames: frames.map((f) => ({ ...f, at: f.at - first })), ms: Math.min(end.done - first, VIDEO_MS + 15_000), missed: end.missed }
}
