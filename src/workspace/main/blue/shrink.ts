// A finished video that is too big for the chat, made smaller in a hidden window: it plays there, is drawn onto a smaller canvas
// and recorded as film.ts does. The sound is lost: Chromium has no AAC encoder on Linux, and not every phone plays another one.
// The file comes from outside, so the window has a session of its own that reaches no network.
import { BrowserWindow, session } from 'electron'
import { VIDEO_SECONDS_MAX, type Shrink } from './made-video'

const TYPE = 'video/mp4;codecs=avc1.42E01F'
/** Characters of base64 handed over at once: a whole number of bytes. */
const PART = 4_000_000
/** Moving pictures need about so many bits for each pixel of each frame to look right. */
const BITS_PER_PIXEL = 0.07
/** The most this encoder profile takes, and as much as a phone shows. */
const PIXELS_MAX = 1280 * 720

/** Runs in the hidden window: takes a part of the file. */
function take(b64: string): void {
  const all = globalThis as unknown as { parts?: Uint8Array<ArrayBuffer>[] }
  ;(all.parts ??= []).push(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))
}

/** Runs in the hidden window. */
async function redraw(o: { type: string; limit: number; seconds: number; perPixel: number; pixels: number }): Promise<string> {
  const video = document.createElement('video')
  video.muted = true
  video.src = URL.createObjectURL(new Blob((globalThis as unknown as { parts: Uint8Array<ArrayBuffer>[] }).parts, { type: 'video/mp4' }))
  await new Promise<void>((done, fail) => { video.onloadeddata = () => done(); video.onerror = () => fail(new Error('This video cannot be opened here.')) })
  const { videoWidth: width, videoHeight: height, duration } = video
  if (!width || !height || !(duration > 0)) throw new Error('This video cannot be opened here.')
  if (duration > o.seconds) throw new Error('This video is too long for the chat.')
  // The encoder does not keep to the bits it is told, so there is a second and a third try.
  for (const share of [0.9, 0.5, 0.25]) {
    const bits = o.limit * 8 / duration * share
    const scale = Math.min(1, Math.sqrt(Math.min(o.pixels, bits / 30 / o.perPixel) / (width * height)))
    const canvas = document.createElement('canvas')
    // H.264 takes even sizes only.
    canvas.width = Math.max(2, Math.round(width * scale) & ~1)
    canvas.height = Math.max(2, Math.round(height * scale) & ~1)
    const pen = canvas.getContext('2d', { alpha: false })!
    pen.imageSmoothingQuality = 'high'
    const draw = (): void => pen.drawImage(video, 0, 0, canvas.width, canvas.height)
    if (video.currentTime > 0) await new Promise<void>((done) => { video.onseeked = () => done(); video.currentTime = 0 })
    draw()
    const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: o.type, videoBitsPerSecond: Math.round(bits) })
    const parts: Blob[] = []
    recorder.ondataavailable = (e) => { parts.push(e.data) }
    const stopped = new Promise<void>((done, fail) => { recorder.onstop = () => done(); recorder.onerror = () => fail(new Error('The video could not be recorded.')) })
    const ended = new Promise<void>((done, fail) => { video.onended = () => done(); video.onerror = () => fail(new Error('This video broke off.')) })
    const next = (): void => { video.requestVideoFrameCallback(() => { draw(); if (!video.ended) next() }) }
    next()
    recorder.start()
    await video.play()
    await ended
    draw()
    recorder.stop()
    await stopped
    const made = new Blob(parts)
    if (made.size > o.limit) continue
    const url = await new Promise<string>((done, fail) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.onerror = () => fail(new Error('The video could not be read.')); r.readAsDataURL(made) })
    return url.slice(url.indexOf(',') + 1)
  }
  throw new Error('This video could not be made small enough.')
}

export const createShrink = (): Shrink => async (mp4, limit) => {
  const alone = session.fromPartition('blue-shrink')
  // It would fetch a dictionary from Google by itself, even with the spelling turned off.
  alone.setSpellCheckerLanguages([])
  alone.webRequest.onBeforeRequest((d, done) => done({ cancel: !/^(?:about|blob|data):/.test(d.url) }))
  const win = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: { session: alone, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } })
  const watch = setTimeout(() => win.destroy(), 3 * VIDEO_SECONDS_MAX * 1000 + 45_000)
  try {
    const gone = new Promise<never>((_done, fail) => { win.once('closed', () => fail(new Error('Making the video smaller took too long.'))) })
    gone.catch(() => undefined)
    win.webContents.setAudioMuted(true)
    await win.loadURL('about:blank')
    const run = (code: string): Promise<unknown> => Promise.race([win.webContents.executeJavaScript(code), gone])
    const b64 = mp4.toString('base64')
    for (let at = 0; at < b64.length; at += PART) await run(`(${take.toString()})(${JSON.stringify(b64.slice(at, at + PART))})`)
    const o = { type: TYPE, limit, seconds: VIDEO_SECONDS_MAX, perPixel: BITS_PER_PIXEL, pixels: PIXELS_MAX }
    return Buffer.from(await run(`(${redraw.toString()})(${JSON.stringify(o)})`) as string, 'base64')
  } finally {
    clearTimeout(watch)
    if (!win.isDestroyed()) win.destroy()
  }
}
