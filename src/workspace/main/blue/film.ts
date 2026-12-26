// Makes the video file in a hidden window: the frames are drawn at their own times and Chromium records them as MP4
// (H.264, which every phone plays). Nothing has to be installed for it. It takes as long as the video is, twice that when the first came out too big.
import { BrowserWindow } from 'electron'
import type { Film } from './video'

/** Pixels times seconds that stay well below 2.5 MB: the encoder does not keep to the bits it is told (measured: up to a tenth of a byte for each). */
const ROOM = 18_000_000

const TYPE = 'video/mp4;codecs=avc1.42E01F'

/** Runs in the hidden window. */
async function record(o: { type: string; frames: { at: number; jpeg: string }[]; ms: number; bits: number; room: number }): Promise<string> {
  const bytes = (b64: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  const load = (jpeg: string): Promise<ImageBitmap> => createImageBitmap(new Blob([bytes(jpeg)], { type: 'image/jpeg' }))
  const first = await load(o.frames[0]!.jpeg)
  const canvas = document.createElement('canvas')
  // A long film is drawn smaller, so that it fits. H.264 takes even sizes only.
  const scale = Math.min(1, Math.sqrt(o.room / (first.width * first.height * o.ms / 1000)))
  canvas.width = Math.round(first.width * scale) & ~1
  canvas.height = Math.round(first.height * scale) & ~1
  const pen = canvas.getContext('2d', { alpha: false })!
  pen.drawImage(first, 0, 0, canvas.width, canvas.height)
  // A filmed walk has about 10 frames in a second, a drawn animation 25.
  const recorder = new MediaRecorder(canvas.captureStream(Math.max(15, Math.ceil(o.frames.length * 1000 / o.ms))), { mimeType: o.type, videoBitsPerSecond: o.bits })
  const parts: Blob[] = []
  recorder.ondataavailable = (e) => { parts.push(e.data) }
  const ended = new Promise<void>((done, fail) => { recorder.onstop = () => done(); recorder.onerror = () => fail(new Error('The video could not be recorded.')) })
  recorder.start()
  const began = performance.now()
  const until = (at: number): Promise<void> => new Promise((done) => setTimeout(done, Math.max(0, at - (performance.now() - began))))
  for (const f of o.frames.slice(1)) {
    const picture = await load(f.jpeg)
    await until(f.at)
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height)
    picture.close()
  }
  await until(o.ms)
  recorder.stop()
  await ended
  const url = await new Promise<string>((done, fail) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.onerror = () => fail(new Error('The video could not be read.')); r.readAsDataURL(new Blob(parts)) })
  return url.slice(url.indexOf(',') + 1)
}

export const createFilm = (): Film => async ({ frames, ms }, limit) => {
  const win = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } })
  const watch = setTimeout(() => win.destroy(), 2 * ms + 45_000)
  try {
    await win.loadURL('about:blank')
    // The encoder may take a fifth more than it is told.
    const bits = Math.round(Math.min(2_000_000, limit * 8 / (ms / 1000) * 0.8))
    const gone = new Promise<never>((_done, fail) => { win.once('closed', () => fail(new Error('The video took too long.'))) })
    gone.catch(() => undefined)
    const make = async (room: number): Promise<Buffer> =>
      Buffer.from(await Promise.race([win.webContents.executeJavaScript(`(${record.toString()})(${JSON.stringify({ type: TYPE, frames, ms, bits, room })})`) as Promise<string>, gone]), 'base64')
    const mp4 = await make(ROOM)
    return mp4.length > limit ? await make(ROOM / 3) : mp4
  } finally {
    clearTimeout(watch)
    if (!win.isDestroyed()) win.destroy()
  }
}
