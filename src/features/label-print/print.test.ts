// The pages a label is printed from, drawn in a real Electron: every bar in its place, and nothing gets out of the file.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { deflateSync } from 'node:zlib'

/** Outside Electron its package is the path of the program. */
const electron = ((): string => { try { return require('electron') as unknown as string } catch { return '' } })()
// Only Linux draws without a screen.
const skip = process.platform !== 'linux' ? 'only on Linux' : !existsSync(electron) ? 'Electron is not installed' : false

const MM = 72 / 25.4
/** One module is half a millimetre, as on a parcel label. */
const CODE = '11010010000110100101100111000101110110111000101100011101011'

interface Page { w: number; h: number; rotate?: number; more?: string; image?: Buffer }
const stream = (dict: string, data: Buffer): Buffer => Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`), data, Buffer.from('\nendstream')])
/** The same code as a picture of one bit a pixel, one pixel a module. */
function codePicture(): Buffer {
  const row = Buffer.alloc(Math.ceil(CODE.length / 8));
  [...CODE].forEach((bit, i) => { if (bit === '0') row[i >> 3]! |= 0x80 >> (i & 7) })
  return stream(`/Type /XObject /Subtype /Image /Width ${CODE.length} /Height 1 /BitsPerComponent 1 /ColorSpace /DeviceGray`, row)
}
/** The code twice from 5 mm: drawn (5–15 mm from the bottom) and as a picture (17–25 mm). A red corner bottom left. */
function pdf(pages: Page[], catalog = ''): Buffer {
  const objects: Buffer[] = [], add = (s: string | Buffer): number => objects.push(Buffer.isBuffer(s) ? s : Buffer.from(s))
  add(`<< /Type /Catalog /Pages 2 0 R ${catalog} >>`)
  add('')
  const kids = pages.map((p) => {
    const bars = [...CODE].map((bit, i) => bit === '1' ? `${((5 + i / 2) * MM).toFixed(4)} ${5 * MM} ${(MM / 2).toFixed(4)} ${10 * MM} re` : '').join(' ')
    const content = add(stream('', Buffer.from(`${bars} f q ${(CODE.length / 2) * MM} 0 0 ${8 * MM} ${5 * MM} ${17 * MM} cm /I Do Q 1 0 0 rg 0 0 ${2 * MM} ${2 * MM} re f`)))
    const image = add(p.image ?? codePicture())
    return add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${(p.w * MM).toFixed(3)} ${(p.h * MM).toFixed(3)}] /Rotate ${p.rotate ?? 0} /Contents ${content} 0 R /Resources << /XObject << /I ${image} 0 R >> >> ${p.more ?? ''} >>`)
  })
  objects[1] = Buffer.from(`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`)
  let out = Buffer.from('%PDF-1.5\n')
  const at = objects.map((o, i) => { const start = out.length; out = Buffer.concat([out, Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from('\nendobj\n')]); return start })
  return Buffer.concat([out, Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${out.length}\n%%EOF`)])
}

/** A line of a drawn page as it changes between white and dark: [pixel, dark from here on]. */
type Line = [number, boolean][]
interface Job { options: { deviceName: string; landscape: boolean; pageSize: { width: number; height: number } } & Record<string, unknown>; sheets: { w: number; h: number; inches: number[]; drawn: Line; picture: Line; red: number[][] }[]; boxes: string[] }
interface Done { error?: string; part?: number[]; jobs: Job[] }

/** Runs in the hidden window instead of the printer: what is on the sheets. `turned`: the page was read by 90 degrees. */
const look = `(() => [...document.images].map((img) => {
  const c = document.createElement('canvas'), w = c.width = img.naturalWidth, h = c.height = img.naturalHeight, x = c.getContext('2d')
  x.drawImage(img, 0, 0)
  const px = 600 / 25.4, red = []
  for (const [a, b] of [[10, 10], [w - 10, 10], [10, h - 10], [w - 10, h - 10]]) { const [r, g, l] = x.getImageData(a, b, 1, 1).data; if (r > 200 && g < 50 && l < 50) red.push([a > 10 ? 1 : 0, b > 10 ? 1 : 0]) }
  const turned = red[0][1] === 0
  const line = (mm) => {
    const at = Math.round(turned ? mm * px : h - mm * px), d = turned ? x.getImageData(at, 0, 1, h).data : x.getImageData(0, at, w, 1).data
    const out = []; let dark = false
    for (let i = 0; i < d.length / 4; i++) { const now = d[i * 4] < 128; if (now !== dark) out.push([i, dark = now]) }
    return out
  }
  const box = img.getBoundingClientRect()
  return { w, h, inches: [box.width / 96, box.height / 96], drawn: line(10), picture: line(21), red }
}))()`

/** `failsAt`: the printer refuses that job of every file. */
async function printed(files: readonly Buffer[], failsAt = -1): Promise<{ all: Done[]; net: string }> {
  const box = mkdtempSync(path.join(tmpdir(), 'hl-'))
  try {
    files.forEach((data, i) => writeFileSync(path.join(box, `${i}.pdf`), data))
    writeFileSync(path.join(box, 'main.js'), `
      const { app } = require('electron')
      app.on('window-all-closed', () => {})
      app.whenReady().then(async () => {
        const { PartlyPrinted, printLabelPdf } = require(${JSON.stringify(path.join(__dirname, 'print.js'))})
        const print = (jobs) => async (wc, options) => {
          if (jobs.length === ${failsAt}) throw new Error('no paper')
          const sheets = await wc.executeJavaScript(${JSON.stringify(look)})
          const { pageSize: { width, height }, landscape } = options
          const pdf = await wc.printToPDF({ landscape, printBackground: true, margins: { marginType: 'none' }, pageSize: { width: width / 25400, height: height / 25400 } })
          jobs.push({ options, sheets, boxes: pdf.toString('latin1').match(/\\/MediaBox ?\\[[^\\]]*\\]/g) })
        }
        // All at once: they come out one after the other.
        const all = await Promise.all(${JSON.stringify(files.map((_, i) => path.join(box, `${i}.pdf`)))}.map((file) => { const jobs = []; return printLabelPdf(file, 'Címke', print(jobs)).then(() => ({ jobs }), (e) => ({ jobs, error: e.message, ...(e instanceof PartlyPrinted ? { part: [e.done, e.of] } : {}) })) }))
        await new Promise((done) => setTimeout(done, 500))
        process.stdout.write('DONE' + JSON.stringify(all) + 'END')
        app.exit(0)
      })`)
    const child = spawn(electron, ['--ozone-platform=headless', '--disable-gpu', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${path.join(box, 'data')}`, `--log-net-log=${path.join(box, 'net.json')}`, path.join(box, 'main.js')], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000 })
    let out = '', err = ''
    child.stdout.on('data', (d) => { out += d })
    child.stderr.on('data', (d) => { err += d })
    await new Promise((done) => child.on('close', done))
    const found = /DONE(.*)END/s.exec(out)?.[1]
    assert.ok(found, err.slice(-2000))
    return { all: JSON.parse(found) as Done[], net: readFileSync(path.join(box, 'net.json'), 'utf8') }
  } finally { rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) }
}

/** Where the code changes from white to dark at 600 dpi, from `start` mm. */
const expected = (start: number, bits = CODE): Line => {
  const line: Line = []
  let dark = false;
  [...bits, '0'].forEach((bit, i) => { if ((bit === '1') !== dark) line.push([((start + i / 2) / 25.4) * 600, dark = bit === '1']) })
  return line
}
function sameLine(got: Line, want: Line, what: string): void {
  assert.deepEqual(got.map(([, dark]) => dark), want.map(([, dark]) => dark), what)
  got.forEach(([at], i) => assert.ok(Math.abs(at - want[i]![0]) <= 1, `${what}: edge ${i} is at ${at}, not ${want[i]![0]}`))
}

test('every page comes out in its own size, with every bar of its code within a dot', { skip, timeout: 90_000 }, async () => {
  const { all: [labels] } = await printed([pdf([{ w: 105, h: 148 }, { w: 105, h: 148 }, { w: 148, h: 105 }, { w: 105, h: 148, rotate: 90 }, { w: 100, h: 50 }])])
  assert.equal(labels!.error, undefined)
  assert.deepEqual(labels!.jobs.map((j) => [j.sheets.length, j.options.pageSize.width, j.options.pageSize.height, j.options.landscape]), [[2, 105_000, 148_000, false], [2, 105_000, 148_000, true], [1, 100_000, 50_000, false]])
  for (const { options } of labels!.jobs) {
    assert.deepEqual([options.silent, options.deviceName, options.margins, options.printBackground, options.duplexMode], [true, 'Címke', { marginType: 'none' }, true, 'simplex'])
  }
  const [first, second, lying, turned, small] = labels!.jobs.flatMap((j) => j.sheets)
  assert.deepEqual([first, lying, turned, small].map((s) => [s!.w, s!.h]), [[2480, 3496], [3496, 2480], [3496, 2480], [2362, 1181]])
  // On paper a dot is a 600th of an inch: nothing is scaled.
  for (const s of [first, second, lying, turned, small]) assert.ok(Math.abs(s!.inches[0]! - s!.w / 600) < 0.001 && Math.abs(s!.inches[1]! - s!.h / 600) < 0.001)
  for (const [name, s] of Object.entries({ first, second, lying, small })) {
    assert.deepEqual(s!.red, [[0, 1]])
    sameLine(s!.drawn, expected(5), `${name}, drawn`)
    sameLine(s!.picture, expected(5), `${name}, picture`)
  }
  // Turned clockwise: its bottom left corner is top left, and the code runs downwards.
  assert.deepEqual(turned!.red, [[0, 0]])
  sameLine(turned!.drawn, expected(5), 'turned, drawn')
  sameLine(turned!.picture, expected(5), 'turned, picture')
  // As many sheets as pages, in the size of the page: no empty one after the last.
  assert.deepEqual(labels!.jobs.map((j) => j.boxes.length), [2, 2, 1])
})

test('what cannot be printed whole is not printed at all', { skip, timeout: 90_000 }, async () => {
  const a6 = { w: 105, h: 148 }
  const broken = stream('/Type /XObject /Subtype /Image /Width 100 /Height 100 /BitsPerComponent 8 /ColorSpace /DeviceGray /Filter /DCTDecode', Buffer.from('not a picture'))
  const { all } = await printed([
    Buffer.from('<html>Belépés</html>'), Buffer.alloc(0), pdf([a6]).subarray(0, 900), pdf([{ w: 3000, h: 3000 }]), pdf(Array.from({ length: 201 }, () => a6)),
    // The first page is fine: it must not come out alone.
    pdf([a6, { ...a6, image: broken }]), pdf([a6])
  ])
  assert.deepEqual(all.map((d) => [d.error !== undefined, d.jobs.length]), [[true, 0], [true, 0], [true, 0], [true, 0], [true, 0], [true, 0], [false, 1]])
})

/** 32 × 32 pixels of grey noise. */
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAAAAAAD/2wBDABQODxIPDRQSEBIXFRQYHjIhHhwcHj0sLiQySUBMS0dARkVQWnNiUFVtVkVGZIhlbXd7gYKBTmCNl4x9lnN+gXz/wAALCAAgACABAREA/8QAGAAAAwEBAAAAAAAAAAAAAAAAAQIDBQb/xAAjEAABAwMEAgMAAAAAAAAAAAABAAIDBBESITFBUSJhUnGh/9oACAEBAAA/AOfZRgG51CDqFwd4jQpY4zC4ZJXszebc6LohRgNu3yvyFN0RAsNPtAUInafl32oSUDmi2JBC3qSxONvzdUlgbl0eLqLYTE8ktu09FCZjXHHW3BWrDRhsu2ypJSF+oPsKUlKXs2IPvlLHSF5sePS//9k=', 'base64')

test('a picture that is only partly there is not printed: pdf.js would leave it blank or paint it grey', { skip, timeout: 90_000 }, async () => {
  const picture = (filter: string, size: number, data: Buffer): Buffer[] => {
    const label = (d: Buffer): Buffer => pdf([{ w: 105, h: 148, image: stream(`/Type /XObject /Subtype /Image /Width ${size} /Height ${size} /BitsPerComponent 8 /ColorSpace /DeviceGray /Filter /${filter}`, d) }])
    return [label(data), label(data.subarray(0, Math.round(data.length * 0.7)))]
  }
  const noise = Buffer.from(Array.from({ length: 10_000 }, (_, i) => (i * i * 7919) >> 3 & 255))
  const { all } = await printed([...picture('DCTDecode', 32, JPEG), ...picture('FlateDecode', 100, deflateSync(noise)), ...picture('NopeDecode', 100, noise)])
  assert.deepEqual(all.map((d) => [d.error !== undefined, d.jobs.length]), [[false, 1], [true, 0], [false, 1], [true, 0], [true, 0], [true, 0]])
})

test('when the printer stops between two sizes of paper, it is known how many pages are out', { skip, timeout: 90_000 }, async () => {
  const a6 = { w: 105, h: 148 }, a4 = { w: 210, h: 297 }
  const { all: [mixed, same] } = await printed([pdf([a6, a6, a6, a4, a4]), pdf([a6])], 1)
  assert.deepEqual([mixed!.jobs.length, mixed!.part, mixed!.error], [1, [3, 5], '3 of 5 pages printed'])
  assert.deepEqual([same!.jobs.length, same!.error], [1, undefined])
  const { all: [none] } = await printed([pdf([a6, a4])], 0)
  assert.deepEqual([none!.jobs.length, none!.part, none!.error], [0, undefined, 'no paper'])
})

test('nothing in the file runs or reaches the network', { skip, timeout: 90_000 }, async () => {
  const hits: string[] = []
  const server = createServer((q, r) => { hits.push(q.url!); r.end('x') }).on('connection', () => hits.push('a connection'))
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  try {
    const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const asks = (name: string) => `<< /S /URI /URI (${at}/${name}) >>`
    const { all: [out], net } = await printed([pdf([{
      w: 105, h: 148,
      more: `/AA << /O ${asks('page')} >> /Annots [<< /Type /Annot /Subtype /Link /Rect [0 0 200 200] /Border [0 0 0] /A ${asks('link')} >> << /Type /Annot /Subtype /Link /Rect [0 0 90 90] /Border [0 0 0] /A << /S /URI /URI (https://geheim.test/) >> >>]`
    }], `/OpenAction << /S /JavaScript /JS (app.launchURL\\("${at}/js"\\); fetch\\("${at}/fetch"\\)) >> /AA << /WC ${asks('close')} >>`)])
    assert.deepEqual([out!.error, out!.jobs.length], [undefined, 1])
    assert.deepEqual(hits, [])
    // Not even a name is asked for, the page's own neither, and no dictionary comes for the spelling.
    assert.deepEqual([net.length > 1000, net.includes('geheim.test'), net.includes('label.invalid'), net.includes('.bdic')], [true, false, false, false])
    // The same server can be reached.
    await fetch(at)
    assert.equal(hits.length, 2)
  } finally { server.closeAllConnections(); server.close() }
})
