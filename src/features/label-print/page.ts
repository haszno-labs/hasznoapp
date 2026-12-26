// Runs in the hidden window of print.ts (bundled into dist/label-page): draws the label's pages with pdf.js.
// The file comes from outside, so this page can reach nothing but itself, and pdf.js runs none of a PDF's scripts.
import * as pdfjs from 'pdfjs-dist'
import { drawingDpi, leavesOut, readPageSize, type PageSize } from './layout'

// pdf.js only mentions what it could not read and goes on: a label must not be printed without its barcode.
let missing = ''
const heard = (said: string): void => { if (leavesOut(said)) missing ||= said }
const warn = console.warn
console.warn = (...said: unknown[]) => {
  heard(String(said[0]))
  warn(...said)
}
const worker = new Worker('/worker.js', { type: 'module' })
worker.addEventListener('message', ({ data }: MessageEvent<{ said?: unknown } | null>) => { if (typeof data?.said === 'string') console.warn(data.said) })
pdfjs.GlobalWorkerOptions.workerPort = worker

let doc: pdfjs.PDFDocumentProxy | null = null
const drawn: { url: string; inches: { width: number; height: number } }[] = []

const labelPage = {
  async open(): Promise<number> {
    const data = new Uint8Array(await (await fetch('/label.pdf')).arrayBuffer())
    doc = await pdfjs.getDocument({
      data, stopAtErrors: true, verbosity: pdfjs.VerbosityLevel.INFOS, useWorkerFetch: true, disableWorkerRendering: true,
      standardFontDataUrl: '/fonts/', wasmUrl: '/wasm/'
    }).promise
    return doc.numPages
  },
  async draw(index: number): Promise<PageSize> {
    const page = await doc!.getPage(index + 1)
    const { width, height } = readPageSize(page.getViewport({ scale: 1 }))
    const dpi = drawingDpi({ width, height })
    const viewport = page.getViewport({ scale: dpi / 72 })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    // Not opaque: Chromium would smooth the letters in colours for a screen. Read often: drawn without the graphics card.
    const context = canvas.getContext('2d', { alpha: true, willReadFrequently: true })!
    await page.render({ canvas, canvasContext: context, viewport, intent: 'print', background: '#fff' }).promise
    if (missing) throw new Error(missing)
    const png = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
    if (!png) throw new Error('no picture')
    drawn[index] = { url: URL.createObjectURL(png), inches: { width: canvas.width / dpi, height: canvas.height / dpi } }
    canvas.width = canvas.height = 0
    page.cleanup()
    return { width, height }
  },
  /** Puts these pages on the sheets, one each, in their own size. */
  async show(from: number, count: number): Promise<void> {
    const sheets = drawn.slice(from, from + count).map(({ url, inches }) => {
      const img = new Image()
      img.src = url
      img.style.width = `${inches.width}in`
      img.style.height = `${inches.height}in`
      const sheet = document.createElement('div')
      sheet.append(img)
      return sheet
    })
    document.body.replaceChildren(...sheets)
    await Promise.all(sheets.map((s) => (s.firstChild as HTMLImageElement).decode()))
  }
}
export type LabelPage = typeof labelPage
Object.assign(globalThis, { labelPage })
