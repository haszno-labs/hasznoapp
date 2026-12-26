// The window BLUE's drawings are made in, in a real Electron: what no stand-in can show is that nothing gets out of it.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { SIZES } from './drawing'

/** Outside Electron its package is the path of the program. */
const electron = ((): string => { try { return require('electron') as unknown as string } catch { return '' } })()
// Only Linux draws without a screen.
const skip = process.platform !== 'linux' ? 'only on Linux' : !existsSync(electron) ? 'Electron is not installed' : false

type Made = { wrong: string[]; notes: string[]; jpeg?: string; frames?: number; error?: string }
/** Draws them one after the other in one Electron. */
async function made(drawings: readonly { html: string; ms?: number; until?: number }[]): Promise<{ all: Made[]; /** Everything the browser's network did: names asked for, connections, requests. */ net: string }> {
  const box = mkdtempSync(path.join(tmpdir(), 'hs-'))
  try {
    writeFileSync(path.join(box, 'main.js'), `
      const { app } = require('electron')
      app.on('window-all-closed', () => {})
      app.whenReady().then(async () => {
        const stage = require(${JSON.stringify(path.join(__dirname, 'stage.js'))}).createStage(() => {})
        const all = []
        for (const { html, ms, until = Infinity } of ${JSON.stringify(drawings)}) {
          let asked = 0
          const d = { html, ...${JSON.stringify(SIZES.square)}, pictures: {} }, may = () => asked++ < until
          all.push(await (ms ? stage.play(d, ms, may) : stage.still(d, may)).then((m) => ({ wrong: m.wrong, notes: m.notes, jpeg: m.jpeg && m.jpeg.toString('base64'), frames: m.frames && m.frames.length }), (e) => ({ wrong: [], notes: [], error: e.message })))
        }
        // What is asked for late still gets the time to come.
        await new Promise((done) => setTimeout(done, 500))
        process.stdout.write('MADE' + JSON.stringify(all) + 'END')
        app.exit(0)
      })`)
    const child = spawn(electron, ['--ozone-platform=headless', '--disable-gpu', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${path.join(box, 'data')}`, `--log-net-log=${path.join(box, 'net.json')}`, path.join(box, 'main.js')], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000 })
    let out = '', err = ''
    child.stdout.on('data', (d) => { out += d })
    child.stderr.on('data', (d) => { err += d })
    await new Promise((done) => child.on('close', done))
    const found = /MADE(.*)END/s.exec(out)?.[1]
    assert.ok(found, err.slice(-2000))
    return { all: JSON.parse(found) as Made[], net: readFileSync(path.join(box, 'net.json'), 'utf8') }
  } finally { rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) }
}

test('nothing in a drawing runs or reaches the network', { skip, timeout: 90_000 }, async () => {
  const hits: string[] = []
  const server = createServer((q, r) => { hits.push(q.url!); r.end('x') }).on('connection', () => hits.push('a connection'))
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  try {
    const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    // Would push the text out of the frame, which is told.
    const ran = 'document.getElementById(\'t\').style.marginLeft=\'2000px\''
    const { all: [out], net } = await made([{ html: `<html><head><base href="${at}/"><meta http-equiv="refresh" content="0;url=${at}/refresh"><link rel="preconnect" href="${at}"><link rel="dns-prefetch" href="//geheim.test"><link rel="preconnect" href="https://geheim.test"><link rel="stylesheet" href="${at}/css"><script>${ran}</script>
      <style>@import url("${at}/import");@font-face{font-family:x;src:url(${at}/font)}body{background:url(${at}/bg)}i{font-family:x}</style></head>
      <body onload="${ran}"><p id="t">Szöveg</p><i>betű</i><details open ontoggle="${ran}"><summary>x</summary></details><img alt="kép" src="${at}/img" onerror="${ran}"><iframe src="${at}/frame"></iframe><iframe srcdoc="<link rel=preconnect href=${at}><img src=${at}/srcdoc>"></iframe>
      <video src="${at}/video" poster="${at}/poster" autoplay></video><object data="${at}/object"></object><svg><image href="${at}/svg"/><use href="${at}/use#a"/></svg><form action="${at}/form"><input type="image" src="${at}/input"></form></body></html>` }])
    assert.deepEqual(hits, [])
    // Not even a name is asked for, and no dictionary comes for the spelling.
    assert.deepEqual([net.length > 1000, net.includes('geheim.test'), net.includes('.bdic')], [true, false, false])
    assert.deepEqual([out!.error, out!.wrong], [undefined, ['A picture did not load: kép.']])
    // The same server can be reached.
    await fetch(at)
    assert.equal(hits.length, 2)
  } finally { server.closeAllConnections(); server.close() }
})

test('what is drawn, what is told of it, and when it is given up', { skip, timeout: 90_000 }, async () => {
  const comes = '<style>h1{animation:in 1s both}@keyframes in{from{opacity:0}}</style><h1 id="animations">Szia</h1>'
  const { all: [still, moving, cut, blank, late, left] } = await made([
    { html: comes }, { html: comes, ms: 2000 }, { html: '<p style="width:900px;white-space:nowrap;font-size:60px">Ez a mondat nem fér ki a keretbe</p>' }, { html: '<b></b>' }, { html: comes, until: 0 }, { html: comes, ms: 2000, until: 10 }
  ])
  assert.deepEqual([still!.error, still!.wrong, still!.notes, Buffer.from(still!.jpeg!, 'base64').subarray(0, 2).toString('hex')], [undefined, [], [], 'ffd8'])
  assert.deepEqual([moving!.error, moving!.wrong, moving!.frames], [undefined, [], 50])
  assert.match(cut!.wrong.join(), /cut off.*„Ez a mondat/)
  assert.match(blank!.wrong.join(), /Nothing can be seen/)
  assert.deepEqual([late!.error, left!.error], ['This run is over.', 'This run is over.'])
})
