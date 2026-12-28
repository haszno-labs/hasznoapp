// Eyes for BLUE's team: a hidden window opens the saved draft with the owner's own login, takes the pictures and closes.
import { BrowserWindow, nativeImage } from 'electron'
import { PART_HEIGHT, type Eyes, type Shot } from './look'
import { SHARP_QUALITY, sharpness } from './pictures'

const SIZES = [{ name: 'phone', width: 375, height: 812, mobile: true }, { name: 'desktop', width: 1280, height: 800, mobile: false }] as const
const READY_MS = 20_000
const LIMIT_MS = 60_000

export function createEyes(log: (message: string, err?: unknown) => void): Eyes {
  /** A page that is destroyed mid-way may never answer; the next picture must not wait for it. */
  const bounded = <T>(p: Promise<T>): Promise<T> => {
    let timer: NodeJS.Timeout
    return Promise.race([p, new Promise<never>((_done, fail) => { timer = setTimeout(() => fail(new Error('The picture took too long.')), LIMIT_MS + 2000) })]).finally(() => clearTimeout(timer))
  }
  async function take(url: string, version: number, part: number, sharp: boolean): Promise<Shot[]> {
    // offscreen: a window that is only hidden never gives a picture.
    const win = new BrowserWindow({ show: false, width: 1280, height: 800, webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } })
    const wc = win.webContents
    const limit = setTimeout(() => win.destroy(), LIMIT_MS)
    try {
      wc.setAudioMuted(true)
      wc.setWindowOpenHandler(() => ({ action: 'deny' }))
      wc.on('will-navigate', (e) => e.preventDefault())
      // A window without any page yet does not answer the debugger.
      await win.loadURL('about:blank')
      wc.debugger.attach('1.3')
      const cdp = (method: string, params: object = {}): Promise<Record<string, unknown>> => wc.debugger.sendCommand(method, params)
      const shots: Shot[] = []
      for (const size of SIZES) {
        await cdp('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: sharp ? sharpness(size.width, PART_HEIGHT, size.mobile) : 1, mobile: size.mobile })
        await win.loadURL(url)
        // Only the preview's own bar says that this is the draft: a login or error page must never pass for it.
        const ready = `[...document.querySelectorAll('[role=status]')].some((e) => e.textContent.includes('· v${version} ·'))`
        for (const until = Date.now() + READY_MS; !await wc.executeJavaScript(ready);) {
          if (Date.now() > until) throw new Error('The draft did not open. The owner must be signed in to the app with the account of this webshop.')
          await new Promise((done) => setTimeout(done, 250))
        }
        // Pictures further down load only when they come into view.
        const height = Number(await wc.executeJavaScript(`(async () => {
          const wait = (ms) => new Promise((done) => setTimeout(done, ms))
          const full = () => document.documentElement.scrollHeight
          for (let y = 0; y < Math.min(full(), 20000); y += innerHeight) { scrollTo(0, y); await wait(80) }
          scrollTo(0, 0)
          await Promise.race([Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.complete || new Promise((done) => { i.onload = i.onerror = done }))]), wait(4000)])
          await wait(300)
          return full()
        })()`))
        const parts = Math.max(1, Math.ceil(height / PART_HEIGHT))
        const y = (part - 1) * PART_HEIGHT
        const picture = part > parts ? null : await cdp('Page.captureScreenshot', { format: 'jpeg', quality: sharp ? SHARP_QUALITY : 70, captureBeyondViewport: true, clip: { x: 0, y, width: size.width, height: Math.min(PART_HEIGHT, height - y), scale: 1 } })
        shots.push({ name: size.name, jpeg: typeof picture?.data === 'string' ? picture.data : null, parts })
      }
      return shots
    } finally {
      clearTimeout(limit)
      if (!win.isDestroyed()) win.destroy()
    }
  }
  // One window at a time: each needs a few hundred megabytes.
  let last: Promise<unknown> = Promise.resolve()
  return {
    shoot(url, version, part, sharp = false) {
      const job = last.then(() => bounded(take(url, version, part, sharp)))
      last = job.catch((err) => log('blue: look', err))
      return job
    },
    smaller(jpeg, longest, quality) {
      const image = nativeImage.createFromBuffer(jpeg)
      if (image.isEmpty()) return null
      const { width, height } = image.getSize()
      const to = Math.max(width, height) <= longest ? image : image.resize(width >= height ? { width: longest } : { height: longest })
      return to.toJPEG(quality)
    }
  }
}
