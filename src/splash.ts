// Premium launch screen: the Haszno "h" sits calm and centred while the site loads; once it
// has loaded a soft glint sweeps once across the logo, then the splash fades out to the app.
import { BrowserWindow, WebContentsView } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'

const MIN_VISIBLE_MS = 300
const SHEEN_MS = 700
const FADE_DELAY_MS = 520
const FADE_MS = 480
const REMOVE_MS = FADE_DELAY_MS + FADE_MS + 60 // ≈ 1.06 s after done()
const FAILSAFE_MS = 20_000

export function splashHtml(markDataUrl: string): string {
  return `<!doctype html><html lang="hu"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>
html,body{margin:0;height:100%;overflow:hidden;background:transparent}
.bg{position:fixed;inset:0;background:#f7f9fa;transition:opacity ${FADE_MS}ms ease ${FADE_DELAY_MS}ms}
.stage{position:fixed;inset:0;display:flex;align-items:center;justify-content:center}
.mark{position:relative;width:96px;height:96px;animation:in .6s ease-out both, breathe 3.2s ease-in-out .6s infinite}
.mark img{display:block;width:100%;height:100%;user-select:none;-webkit-user-drag:none}
.shine{position:absolute;inset:0;opacity:0;
  -webkit-mask:url("${markDataUrl}") center/contain no-repeat;mask:url("${markDataUrl}") center/contain no-repeat;
  background:linear-gradient(112deg,transparent 38%,rgba(255,255,255,.55) 46%,rgba(255,255,255,.95) 50%,rgba(255,255,255,.55) 54%,transparent 62%) no-repeat;
  background-size:300% 100%;background-position:100% 0}
.glow{position:absolute;inset:-18%;opacity:0;border-radius:50%;background:radial-gradient(closest-side,rgba(60,190,110,.20),transparent)}
@keyframes in{from{opacity:0;transform:scale(.97)}to{opacity:1;transform:scale(1)}}
@keyframes breathe{0%,100%{transform:scale(1)}50%{transform:scale(1.015)}}
/* Reveal: one diagonal glint across the h, a faint glow, then the whole screen fades away. */
body.out .mark{animation:settle ${SHEEN_MS}ms ease-in-out forwards}
body.out .shine{animation:sweep ${SHEEN_MS}ms cubic-bezier(.45,.05,.35,1) forwards}
body.out .glow{animation:glow ${SHEEN_MS + 200}ms ease-in-out forwards}
body.out .bg{opacity:0}
body.out .stage{animation:away ${FADE_MS}ms ease ${FADE_DELAY_MS}ms forwards}
@keyframes sweep{0%{opacity:1;background-position:100% 0}100%{opacity:1;background-position:0% 0}}
@keyframes glow{0%{opacity:0}45%{opacity:1}100%{opacity:0}}
@keyframes settle{0%{transform:scale(1)}50%{transform:scale(1.02)}100%{transform:scale(1)}}
@keyframes away{to{opacity:0}}
@media (prefers-reduced-motion:reduce){.mark,body.out .mark{animation:none}body.out .shine,body.out .glow{animation:none;opacity:0}}
</style></head><body><div class="bg"></div><div class="stage"><div class="mark"><div class="glow"></div><img src="${markDataUrl}" alt="Haszno"><div class="shine"></div></div></div></body></html>`
}

export function attachSplash(win: BrowserWindow, assetsDir: string): { done: () => void } {
  let mark = ''
  try {
    mark = 'data:image/png;base64,' + fs.readFileSync(path.join(assetsDir, 'mark.png')).toString('base64')
  } catch {
    /* splash still shows the loading bar */
  }
  const view = new WebContentsView({
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, javascript: true }
  })
  view.setBackgroundColor('#00000000')
  view.webContents.on('will-navigate', (e) => e.preventDefault())
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  const fit = (): void => {
    const { width, height } = win.getContentBounds()
    view.setBounds({ x: 0, y: 0, width, height })
  }
  win.contentView.addChildView(view)
  fit()
  win.on('resize', fit)
  void view.webContents.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(splashHtml(mark)))

  const shownAt = Date.now()
  let finished = false
  const remove = (): void => {
    win.removeListener('resize', fit)
    if (!win.isDestroyed()) win.contentView.removeChildView(view)
    view.webContents.close()
  }
  const done = (): void => {
    if (finished) return
    finished = true
    const wait = Math.max(0, MIN_VISIBLE_MS - (Date.now() - shownAt))
    setTimeout(() => {
      void view.webContents
        .executeJavaScript("document.body.classList.add('out')")
        .catch(() => undefined)
        .finally(() => setTimeout(remove, REMOVE_MS))
    }, wait)
  }
  setTimeout(done, FAILSAFE_MS)
  return { done }
}
