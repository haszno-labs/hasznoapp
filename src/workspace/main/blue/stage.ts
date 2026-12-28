// Draws what BLUE wrote (drawing.ts) in a hidden window that is shut off from everything: no scripts, no network, no way out.
// BLUE may have read strangers' words, so the drawing is treated like a page of a stranger.
import { BrowserWindow, nativeImage, session, type Session } from 'electron'
import { BOARD, POLICY, readable, withPictures, type Drawing, type Faults, type Stage, type Word } from './drawing'
import { LONGEST_MAX } from './pictures'
import type { Frame } from './video'

/** Frames in a second. */
export const FPS = 25
/** Of a video, as many as H.264 takes at 1280×720: every phone plays it, and 15 seconds stay sharp in the size the server takes. */
const PIXELS_MAX = 1280 * 720
const STILL_MS = 30_000
const PLAY_MS = 150_000
/** How long pictures and fonts may take to be ready. */
const READY_MS = 8000
/** An animation is looked at so often before it is drawn. */
const LOOKS = 6

const SCHEME = 'blue-stage'
const ADDRESS = `${SCHEME}://board/`

/** Characters of a data: address. Haszno's picture service gives less. */
const BIG = 700_000

// The next six run in the window, called from here only: the page's own scripts are off, and nothing in them may wait.

/** A photo as the owner uploaded it may have forty times the points of the frame, and every frame would pay for them. Here
 *  and not with nativeImage, which forgets that a phone's photo is to be turned. */
function bring(data: string): void {
  const i = (globalThis as { photo?: HTMLImageElement }).photo = new Image()
  i.src = data
}
/** The photo brought in, not longer than this; null while it is on its way. */
function smaller(longest: number): string | null {
  const i = (globalThis as { photo?: HTMLImageElement }).photo!
  if (!i.complete) return null
  const scale = longest / Math.max(i.naturalWidth, i.naturalHeight)
  if (!(scale < 1)) return i.src
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(i.naturalWidth * scale)
  canvas.height = Math.round(i.naturalHeight * scale)
  canvas.getContext('2d')!.drawImage(i, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/webp', 0.9)
}

/** What BLUE wrote is read in a document that is shown nowhere, loses what could reach out, and only then comes in. This is
 *  needed beside the policy and the session: a <link> asks the DNS for a name before either of them, and so does one in a frame. */
function put(html: string): void {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('link, meta, base, script, iframe, frame, frameset, object, embed, fencedframe, portal, template').forEach((e) => e.remove())
  // A whole page has its styles in the head and may have some on the body itself.
  for (const [from, to] of [[doc.documentElement, document.documentElement], [doc.body, document.body]] as const) for (const a of Array.from(from.attributes)) to.setAttribute(a.name, a.value)
  document.body.append(...Array.from(doc.head.childNodes), ...Array.from(doc.body.childNodes))
}

/** Null while something is still on its way; then the pictures that did not come. */
function ready(): string[] | null {
  if (document.fonts.status !== 'loaded') return null
  const all = Array.from(document.images)
  return all.every((i) => i.complete) ? all.filter((i) => !i.naturalWidth).map((i) => i.alt || (i.getAttribute('src') ?? '').slice(0, 60) || 'without an address') : null
}

/** Puts every animation to this moment (ms); null: to where it comes to rest. */
function moment(ms: number | null): void {
  // Not by a name: an element with that id would stand there.
  const kept = globalThis as { [key: symbol]: Animation[] | undefined }, key = Symbol.for('animations')
  // One that is over is no longer in the browser's list.
  for (const a of kept[key] ??= document.getAnimations()) {
    const t = a.effect?.getComputedTiming()
    if (!t || a.timeline !== document.timeline) continue
    // An endless one has no end: well into its first round what comes and goes is there.
    a.currentTime = ms ?? (Number.isFinite(Number(t.endTime)) ? Number(t.endTime) : (t.delay ?? 0) + Number(t.duration) * 0.6)
  }
  for (const svg of Array.from(document.querySelectorAll('svg'))) {
    if (svg.ownerSVGElement) continue
    let end = 0
    if (ms === null) for (const e of Array.from(svg.querySelectorAll<SVGAnimationElement>('animate, animateTransform, animateMotion, set'))) {
      let begin = 0, round = 0
      try { begin = e.getStartTime() } catch { /* it never starts */ }
      try { round = e.getSimpleDuration() } catch { /* <set> without an end */ }
      const times = e.getAttribute('repeatCount')
      end = Math.max(end, begin + round * (times === 'indefinite' || e.getAttribute('repeatDur') ? 0.6 : Number(times) || 1))
    }
    svg.pauseAnimations()
    svg.setCurrentTime(ms === null ? end : ms / 1000)
  }
}

/** The texts that can be seen now. */
function words(): Word[] {
  const found: Word[] = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let id = 0; walk.nextNode() && found.length < 300; id++) {
    const node = walk.currentNode, e = node.parentElement!, text = (node.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!text || e.closest('[aria-hidden=true], style, title, desc, defs') || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const range = document.createRange()
    range.selectNodeContents(node)
    const r = range.getBoundingClientRect()
    if (!r.width || !r.height) continue
    // Letters are lower than the line they stand in.
    const past = (l: number, t: number, right: number, b: number): boolean => r.left < l - 2 || r.right > right + 2 || r.top < t - r.height * 0.2 || r.bottom > b + r.height * 0.2
    let cut = past(0, 0, innerWidth, innerHeight), at = ''
    for (let box: Element | null = e; box && box !== document.body && !cut; box = box.parentElement) {
      const s = getComputedStyle(box)
      // One that is placed freely is cut only by the box it is placed in.
      if (at === 'fixed' || (at === 'absolute' && s.position === 'static' && s.transform === 'none')) continue
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible') { const o = box.getBoundingClientRect(); cut = past(o.left, o.top, o.right, o.bottom) }
      at = s.position
    }
    const m = e instanceof SVGGraphicsElement ? e.getScreenCTM() : null
    found.push({ id, text: text.slice(0, 80), px: parseFloat(getComputedStyle(e).fontSize) * (m ? Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) : 1), lines: Array.from(range.getClientRects(), (l) => [l.left, l.top, l.right, l.bottom] as const), cut })
  }
  return found
}

/** Nothing in it but one colour. */
function empty(jpeg: Buffer): boolean {
  const small = nativeImage.createFromBuffer(jpeg).resize({ width: 160, quality: 'good' }).toBitmap()
  for (let i = 0; i < small.length; i++) if (Math.abs(small[i]! - small[i % 4]!) > 6) return false
  return true
}

export function createStage(log: (message: string, err?: unknown) => void): Stage {
  let shut: Session | null = null
  /** In memory only, and nothing but the empty page comes through. */
  function closed(): Session {
    if (shut) return shut
    const s = session.fromPartition(SCHEME)
    // It would fetch a dictionary from Google by itself, even with the spelling turned off.
    s.setSpellCheckerLanguages([])
    s.webRequest.onBeforeRequest((d, answer) => answer({ cancel: d.url !== ADDRESS }))
    s.protocol.handle(SCHEME, () => new Response(BOARD, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': POLICY, 'x-dns-prefetch-control': 'off' } }))
    s.setPermissionRequestHandler((_wc, _permission, answer) => answer(false))
    s.setPermissionCheckHandler(() => false)
    s.setDevicePermissionHandler(() => false)
    s.on('will-download', (e) => e.preventDefault())
    return shut = s
  }

  interface Board { run<A extends unknown[], T>(fn: (...args: A) => T, ...args: A): Promise<T>; shot(quality: number): Promise<string>; missing: string[] }
  async function draw<T>(d: Drawing, scale: number, limit: number, work: (b: Board) => Promise<T>): Promise<T> {
    // offscreen: a window that is only hidden never gives a picture.
    const win = new BrowserWindow({ show: false, width: d.width, height: d.height, webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false, webviewTag: false, backgroundThrottling: false, session: closed() } })
    const wc = win.webContents
    const gone = new Promise<never>((_done, fail) => { win.once('closed', () => fail(new Error('The drawing was not finished in time. Draw less: fewer shapes, filters and shadows.'))) })
    gone.catch(() => undefined)
    const timer = setTimeout(() => win.destroy(), limit)
    try {
      wc.setAudioMuted(true)
      wc.setWindowOpenHandler(() => ({ action: 'deny' }))
      wc.on('will-navigate', (e) => e.preventDefault())
      wc.on('will-frame-navigate', (e) => e.preventDefault())
      wc.on('render-process-gone', () => win.destroy())
      const job = (async () => {
        await win.loadURL(ADDRESS)
        wc.debugger.attach('1.3')
        const cdp = (method: string, params: object = {}): Promise<Record<string, unknown>> => wc.debugger.sendCommand(method, params)
        const run: Board['run'] = async (fn, ...args) => {
          const r = await cdp('Runtime.evaluate', { expression: `(${fn.toString()})(${args.map((a) => JSON.stringify(a)).join(',')})`, returnByValue: true }) as { result: { value: never }; exceptionDetails?: { exception?: { description?: string } } }
          if (r.exceptionDetails) throw new Error(`The drawing could not be read: ${r.exceptionDetails.exception?.description?.split('\n')[0] ?? 'unknown'}`)
          return r.result.value
        }
        const shot = async (quality: number): Promise<string> => (await cdp('Page.captureScreenshot', { format: 'jpeg', quality })).data as string
        await cdp('Emulation.setDeviceMetricsOverride', { width: d.width, height: d.height, deviceScaleFactor: scale, mobile: false })
        await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'no-preference' }] })
        const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))
        const there = async <T>(look: () => Promise<T | null>): Promise<T | null> => {
          for (const until = Date.now() + READY_MS; ; await wait(50)) { const it = await look(); if (it !== null || Date.now() > until) return it }
        }
        const pictures = { ...d.pictures }
        for (const [name, data] of Object.entries(pictures)) {
          if (data.length < BIG) continue
          await run(bring, data)
          pictures[name] = await there(() => run(smaller, d.longest ?? LONGEST_MAX)) ?? data
        }
        await run(put, withPictures({ html: d.html, pictures }))
        const missing = await there(() => run(ready))
        // Big pictures are unpacked beside the drawing of a frame: the first one may still be without them.
        for (let i = 0; i < 2; i++) { await shot(10); await wait(100) }
        return await work({ run, shot, missing: missing ?? ['one that takes too long'] })
      })()
      job.catch(() => undefined)
      return await Promise.race([job, gone])
    } finally {
      clearTimeout(timer)
      if (!win.isDestroyed()) win.destroy()
    }
  }
  const faults = (d: Drawing, seen: readonly (readonly Word[])[], missing: readonly string[], blank: boolean): Faults => {
    const f = readable(seen, d.width)
    return { notes: f.notes, wrong: [
      ...(missing.length ? [`A picture did not load: ${missing.slice(0, 5).join(', ')}.`] : []),
      ...(blank ? ['Nothing can be seen: the frame has one colour only. What comes in with an animation needs animation-fill-mode: both, or it is gone again at the end.'] : []),
      ...f.wrong
    ] }
  }

  const goOn = (may: () => boolean): void => { if (!may()) throw new Error('This run is over.') }
  // One window at a time: each needs a few hundred megabytes.
  let last: Promise<unknown> = Promise.resolve()
  const next = <T>(may: () => boolean, work: () => Promise<T>): Promise<T> => {
    const job = last.then(() => { goOn(may); return work() })
    last = job.catch((err) => log('blue: stage', err))
    return job
  }
  return {
    still: (d, may) => next(may, () => draw(d, Math.min(2, (d.longest ?? LONGEST_MAX) / Math.max(d.width, d.height)), STILL_MS, async ({ run, shot, missing }) => {
      await run(moment, null)
      const seen = await run(words)
      const jpeg = Buffer.from(await shot(88), 'base64')
      return { jpeg, ...faults(d, [seen], missing, empty(jpeg)) }
    })),
    // In steps of a 24th both sides stay whole, even numbers in every size of drawing.ts, as H.264 needs them.
    play: (d, ms, may) => next(may, () => draw(d, Math.floor(24 * Math.sqrt(PIXELS_MAX / (d.width * d.height))) / 24, PLAY_MS, async ({ run, shot, missing }) => {
      const seen: Word[][] = [], looks: Frame[] = []
      for (let i = 1; i <= LOOKS; i++) {
        const at = Math.round(ms * i / LOOKS)
        await run(moment, at)
        seen.push(await run(words))
        looks.push({ at, jpeg: await shot(80) })
      }
      const f = faults(d, seen, missing, looks.every((l) => empty(Buffer.from(l.jpeg, 'base64'))))
      if (f.wrong.length) return { ...f, frames: looks, ms }
      const frames: Frame[] = []
      for (let at = 0; at < ms; at += 1000 / FPS) {
        goOn(may)
        await run(moment, at)
        frames.push({ at, jpeg: await shot(88) })
      }
      return { ...f, frames, ms }
    }))
  }
}
