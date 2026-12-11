// Spotify-style launch screen: the window opens at once with the Haszno "h" centred and
// breathing, then fades out when haszno.com has finished loading underneath it.
import { BrowserWindow, WebContentsView } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'

const MIN_VISIBLE_MS = 700
const FADE_MS = 650
const FAILSAFE_MS = 20_000

export function splashHtml(markDataUrl: string): string {
  return `<!doctype html><html lang="hu"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>
html,body{margin:0;height:100%;overflow:hidden;background:transparent}
.bg{position:fixed;inset:0;background:#f7f9fa;transition:opacity ${FADE_MS}ms ease ${Math.round(FADE_MS * 0.35)}ms}
.stage{position:fixed;inset:0;display:flex;align-items:center;justify-content:center}
img{width:88px;height:88px;user-select:none;-webkit-user-drag:none;animation:pop .5s cubic-bezier(.2,.9,.3,1.25) both, breathe 1.6s ease-in-out .5s infinite}
@keyframes pop{from{transform:scale(.6);opacity:0}to{transform:scale(1);opacity:1}}
@keyframes breathe{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}
/* Reveal: the h shrinks a touch, then blows up past the screen while the backdrop fades — the app opens out of it. */
body.out img{animation:open ${FADE_MS}ms cubic-bezier(.7,0,.3,1) forwards}
body.out .bg{opacity:0}
@keyframes open{0%{transform:scale(1);opacity:1}25%{transform:scale(.88);opacity:1}100%{transform:scale(22);opacity:0}}
@media (prefers-reduced-motion:reduce){img,body.out img{animation:none}body.out img{opacity:0}}
</style></head><body><div class="bg"></div><div class="stage"><img src="${markDataUrl}" alt="Haszno"></div></body></html>`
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
        .finally(() => setTimeout(remove, Math.round(FADE_MS * 1.4)))
    }, wait)
  }
  setTimeout(done, FAILSAFE_MS)
  return { done }
}
