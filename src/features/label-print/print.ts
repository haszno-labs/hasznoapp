// Prints a label's PDF without a viewer or CUPS (Windows): a hidden window draws the pages, Electron sends them to the
// printer in their own size. Nothing of the label leaves the computer, and nothing in the file can reach the network.
import * as fs from 'node:fs'
import * as path from 'node:path'
import { BrowserWindow, session, type Session, type WebContents, type WebContentsPrintOptions } from 'electron'
import { MAX_PAGES, printRuns, readPageSize, type PageSize } from './layout'
import type { LabelPage } from './page'

/** Only a name: every request to it is answered here, and none to another address gets through. */
const ORIGIN = 'https://label.invalid'
const POLICY = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src blob:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
/** Made by scripts/build-label-page.mjs. */
const FILES = path.join(__dirname, '../../label-page')
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.pfb': 'application/octet-stream' }
const MAX_BYTES = 50_000_000
const PAGE_MS = 30_000
const PRINT_MS = 120_000

export type Print = (wc: WebContents, options: WebContentsPrintOptions) => Promise<void>
const electronPrint: Print = (wc, options) => new Promise((done, fail) => {
  wc.print(options, (ok, why) => { if (ok) done(); else fail(new Error(why || 'failed')) })
})

/** Some of the pages are at the printer, the rest is not. */
export class PartlyPrinted extends Error {
  constructor(readonly done: number, readonly of: number, cause: unknown) { super(`${done} of ${of} pages printed`, { cause }) }
}

let label: Buffer | null = null
let shut: Session | null = null
function closed(): Session {
  if (shut) return shut
  // In memory only.
  const s = session.fromPartition('label-print', { cache: false })
  // It would fetch a dictionary from Google by itself.
  s.setSpellCheckerLanguages([])
  s.webRequest.onBeforeRequest((d, answer) => answer({ cancel: !d.url.startsWith(`${ORIGIN}/`) && !d.url.startsWith(`blob:${ORIGIN}/`) }))
  s.protocol.handle('https', async (request) => {
    const headers = (type: string) => ({ 'content-type': type, 'content-security-policy': POLICY, 'x-dns-prefetch-control': 'off', 'cache-control': 'no-store' })
    const name = new URL(request.url).pathname.slice(1) || 'page.html'
    if (name === 'label.pdf') return new Response(label && new Uint8Array(label), { headers: headers('application/pdf') })
    const type = TYPES[path.extname(name)]
    if (!type || !/^[\w./-]+$/.test(name) || name.includes('..')) return new Response(null, { status: 404 })
    try {
      return new Response(new Uint8Array(await fs.promises.readFile(path.join(FILES, name))), { headers: headers(type) })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
  s.setPermissionRequestHandler((_wc, _permission, answer) => answer(false))
  s.setPermissionCheckHandler(() => false)
  s.setDevicePermissionHandler(() => false)
  s.on('will-download', (e) => e.preventDefault())
  return shut = s
}

/** Throws when the label did not get to the printer, or only in part. Everything is drawn before the first page is sent. */
async function printOne(file: string, deviceName: string, print: Print): Promise<void> {
  if ((await fs.promises.stat(file)).size > MAX_BYTES) throw new Error('file too big')
  label = await fs.promises.readFile(file)
  const win = new BrowserWindow({
    show: false, width: 800, height: 600,
    webPreferences: { session: closed(), sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, backgroundThrottling: false }
  })
  const wc = win.webContents
  const gone = new Promise<never>((_done, fail) => { win.once('closed', () => fail(new Error('the window is gone'))) })
  gone.catch(() => undefined)
  /** One step of the work; a file that never gets ready is given up. */
  const step = async <T>(work: Promise<T>, ms = PAGE_MS): Promise<T> => {
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<never>((_done, fail) => { timer = setTimeout(() => fail(new Error('not ready in time')), ms) })
    try { return await Promise.race([work, gone, late]) } finally { clearTimeout(timer) }
  }
  const page = (<K extends keyof LabelPage>(name: K, ...args: Parameters<LabelPage[K]>): Promise<unknown> =>
    step(wc.executeJavaScript(`labelPage.${name}(${args.map((a) => JSON.stringify(a)).join(',')})`) as Promise<unknown>))
  try {
    wc.setAudioMuted(true)
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-navigate', (e) => e.preventDefault())
    wc.on('will-frame-navigate', (e) => e.preventDefault())
    wc.on('render-process-gone', () => win.destroy())
    await step(win.loadURL(`${ORIGIN}/`))
    const count = await page('open')
    if (typeof count !== 'number' || !(count >= 1 && count <= MAX_PAGES)) throw new Error(`${String(count)} pages`)
    const pages: PageSize[] = []
    for (let i = 0; i < count; i++) pages.push(readPageSize(await page('draw', i)))
    for (const { from, count, paper } of printRuns(pages)) {
      try {
        await page('show', from, count)
        // No dpi: Electron asks the printer for its own.
        await step(print(wc, { silent: true, deviceName, printBackground: true, margins: { marginType: 'none' }, duplexMode: 'simplex', ...paper }), PRINT_MS)
      } catch (err) {
        throw from ? new PartlyPrinted(from, pages.length, err) : err
      }
    }
  } finally {
    label = null
    if (!win.isDestroyed()) win.destroy()
  }
}

let last: Promise<unknown> = Promise.resolve()
/** One after the other: labels come out in the order they were asked for. */
export function printLabelPdf(file: string, deviceName: string, print: Print = electronPrint): Promise<void> {
  const mine = last.then(() => printOne(file, deviceName, print))
  last = mine.catch(() => undefined)
  return mine
}
