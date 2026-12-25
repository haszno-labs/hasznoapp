// Floating update card, styled after stablyai/orca's maintenance/update-card/UpdateCard
// (MIT, Copyright (c) 2026 Lovecast Inc.): bottom-right notice card with close button,
// progress bar and one primary action. Rendered in its own WebContentsView so the remote
// haszno.com page never gets access to updater actions.
import { BrowserWindow, clipboard, ipcMain, WebContentsView } from 'electron'
import * as path from 'node:path'
import { DEB_CARD_JS } from './update-card-linux'
import type { UpdateStatus } from './updater/types'

const CARD_WIDTH = 340
const MARGIN = 16

export interface UpdateCardActions {
  install: () => void
  check: () => void
  download: () => void
  openNotes: (version: string) => void
}

const CARD_HTML = `<!doctype html><html lang="hu"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>
:root{--surface:#ffffff;--fg:#111827;--muted:#6b7280;--border:color-mix(in srgb,#111827 14%,transparent);--primary:#0f766e;--primary-fg:#fff;--track:color-mix(in srgb,#0f766e 18%,transparent);--code:#f3f4f6}
@media (prefers-color-scheme:dark){:root{--surface:#1f2329;--fg:#f3f4f6;--muted:#9ca3af;--border:color-mix(in srgb,#f3f4f6 20%,transparent);--code:#2a2f37}}
*{box-sizing:border-box}html,body{margin:0;background:transparent;font:14px/1.45 Inter,system-ui,sans-serif;color:var(--fg)}
.card{position:relative;margin:8px;border:1px solid var(--border);border-radius:12px;background:var(--surface);
 box-shadow:0 8px 28px rgba(0,0,0,.16),0 1px 3px rgba(0,0,0,.08);padding:14px;display:flex;flex-direction:column;gap:10px;
 animation:enter .22s cubic-bezier(.2,.8,.2,1)}
@keyframes enter{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.card{animation:none}}
h3{margin:0;font-size:14px;font-weight:600;padding-right:24px}
p{margin:0;color:var(--muted)}small{font-size:12px;color:var(--muted)}
.close{position:absolute;top:8px;right:8px;width:24px;height:24px;border:0;border-radius:6px;background:transparent;color:var(--muted);cursor:pointer;font-size:16px;line-height:1}
.close:hover{background:var(--code);color:var(--fg)}
.btn{width:100%;height:34px;border:0;border-radius:8px;background:var(--primary);color:var(--primary-fg);font:600 13px Inter,system-ui,sans-serif;cursor:pointer}
.btn:hover{filter:brightness(1.08)}
.link{align-self:flex-start;border:0;background:none;padding:0;color:var(--muted);font:12px Inter,system-ui,sans-serif;text-decoration:underline;cursor:pointer}.link:hover{color:var(--fg)}.btn.secondary{background:var(--code);color:var(--fg)}
.track{height:6px;border-radius:999px;background:var(--track);overflow:hidden}.bar{height:100%;background:var(--primary);transition:width .3s ease-out}
code{display:block;font:12px ui-monospace,monospace;background:var(--code);border-radius:8px;padding:8px;word-break:break-all;user-select:all}
</style></head><body><div class="card" id="card"></div>
<script>
const card=document.getElementById('card');
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let instTimer=null,instOn=false;
${DEB_CARD_JS}
function render(s){
  const installing=s.state==='downloaded'&&s.installing&&s.packageType!=='deb';
  if(!installing){instOn=false;if(instTimer){clearTimeout(instTimer);instTimer=null;}}
  const close='<button class="close" aria-label="Bezárás" data-a="dismiss">×</button>';
  let h='';
  if(s.state==='available'&&s.manual){h=close+'<h3>Új verzió érhető el</h3><p>Haszno v'+esc(s.version)+'. A letöltés után lépj ki a Hasznóból (⌘Q), nyisd meg a fájlt, húzd a Hasznót az Alkalmazások mappába, és válaszd a Cserét.</p><button class="link" data-a="notes">Újdonságok</button><button class="btn" data-a="download">Letöltés</button>';}
  else if(s.state==='available'){h=close+'<h3>Frissítés érhető el</h3><p>A Haszno v'+esc(s.version)+' kész a telepítésre.</p><button class="link" data-a="notes">Újdonságok</button><button class="btn" data-a="download">Frissítés</button>';}
  else if(s.state==='downloading'){const p=Math.max(0,Math.min(100,Math.round(s.percent)));
    h=close+'<h3>Frissítés letöltése</h3><p>Haszno v'+esc(s.version)+'</p><div class="track"><div class="bar" style="width:'+p+'%"></div></div><small>'+p+'%</small>';}
  else if(installing){
    if(!instOn){instOn=true;instTimer=setTimeout(()=>{instTimer=null;card.innerHTML=close+'<h3>Az újraindítás késik</h3><p>A Haszno v'+esc(s.version)+' telepítése nem indult el magától. Próbáld újra.</p><button class="btn" data-a="install">Újraindítás most</button>';requestAnimationFrame(()=>window.hasznoCard.resize(Math.ceil(card.getBoundingClientRect().height)+16));},15000);}
    if(instTimer||!card.querySelector('[data-a="install"]'))h=close+'<h3>Újraindítás…</h3><p>A Haszno v'+esc(s.version)+' települ, mindjárt visszajön.</p>';else return;}
  else if(s.state==='downloaded'&&(s.packageType==='AppImage'||s.packageType==='nsis')){h=close+'<h3>Frissítés kész</h3><p>A Haszno v'+esc(s.version)+' telepítésre kész. A munkád a haszno.com-on mentve marad.</p><button class="btn" data-a="install">Újraindítás és frissítés</button>';}
  else if(s.state==='downloaded'&&s.packageType==='deb'){h=debCard(s,close);}
  else if(s.state==='downloaded'){h=close+'<h3>Frissítés kész</h3><p>A Haszno v'+esc(s.version)+' letöltve. A csomagkezelő telepíti — futtasd terminálban:</p>'+(s.installCommand?'<code>'+esc(s.installCommand)+'</code><button class="btn" data-a="copy">Parancs másolása</button>':'<p>Frissítsd a rendszered csomagkezelőjével.</p>');}
  else if(s.state==='not-available'){h=close+'<h3>A Haszno naprakész</h3><p>Nincs újabb verzió.</p>';}
  else if(s.state==='checking'){h='<h3>Frissítések keresése…</h3><div class="track"><div class="bar" style="width:35%"></div></div>';}
  else if(s.state==='error'){h=close+'<h3>Nem sikerült frissítést keresni</h3><p>'+esc(s.message)+'</p><button class="btn secondary" data-a="check">Újrapróbálás</button>';}
  card.innerHTML=h;
  requestAnimationFrame(()=>window.hasznoCard.resize(Math.ceil(card.getBoundingClientRect().height)+16));
}
card.addEventListener('click',e=>{const a=e.target.closest('[data-a]');if(a)window.hasznoCard.action(a.dataset.a);});
window.hasznoCard.onStatus(render);
</script></body></html>`

export function createUpdateCard(win: BrowserWindow, actions: UpdateCardActions) {
  const view = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'update-card-preload.js')
    }
  })
  view.setBackgroundColor('#00000000')
  let height = 0
  let visible = false
  let current: UpdateStatus = { state: 'idle' }
  let autoHide: NodeJS.Timeout | null = null
  // Dismissed card stays hidden until the update moves to a different state (progress ticks don't count).
  // A different version of the same state (newer release announced) un-dismisses it.
  let dismissedKey: string | null = null
  const keyOf = (s: UpdateStatus): string =>
    `${s.state}:${'version' in s ? s.version : ''}:${s.state === 'downloaded' && s.installing ? 'installing' : ''}`
  let ready = false

  const layout = (): void => {
    if (!visible || height === 0) {
      view.setBounds({ x: 0, y: 0, width: 0, height: 0 })
      return
    }
    const { width, height: winH } = win.getContentBounds()
    view.setBounds({ x: width - CARD_WIDTH - MARGIN + 8, y: winH - height - MARGIN + 8, width: CARD_WIDTH, height })
  }

  const hide = (): void => {
    visible = false
    layout()
  }

  const send = (): void => {
    if (ready) view.webContents.send('update-card:status', current)
  }

  const isOwn = (e: Electron.IpcMainEvent): boolean => e.sender === view.webContents
  ipcMain.on('update-card:resize', (e, h: unknown) => {
    if (!isOwn(e) || typeof h !== 'number' || !Number.isFinite(h)) return
    height = Math.max(0, Math.min(400, Math.round(h)))
    layout()
  })
  ipcMain.on('update-card:action', (e, action: unknown) => {
    if (!isOwn(e)) return
    if (action === 'dismiss') {
      dismissedKey = keyOf(current)
      hide()
    }
    else if (action === 'install') actions.install()
    else if (action === 'check') actions.check()
    else if (action === 'download') actions.download()
    else if (action === 'notes' && 'version' in current) actions.openNotes(current.version)
    else if (action === 'copy' && current.state === 'downloaded' && current.installCommand) {
      clipboard.writeText(current.installCommand)
    }
  })

  win.contentView.addChildView(view)
  win.on('resize', layout)
  view.webContents.on('did-finish-load', () => {
    ready = true
    send()
  })
  // Card never navigates anywhere.
  view.webContents.on('will-navigate', (e) => e.preventDefault())
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  void view.webContents.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(CARD_HTML))
  hide()

  return {
    /** Menu "Frissítések keresése…": an explicit check may re-show a dismissed card. */
    undismiss(): void {
      dismissedKey = null
    },
    show(status: UpdateStatus): void {
      if (autoHide) clearTimeout(autoHide)
      autoHide = null
      const quietBackground =
        status.state === 'idle' ||
        (status.state === 'downloading' && status.quiet === true) ||
        ((status.state === 'checking' || status.state === 'not-available' || status.state === 'error') &&
          !status.userInitiated)
      if (quietBackground) {
        hide()
        return
      }
      current = status
      if (dismissedKey !== null && dismissedKey === keyOf(status)) return
      dismissedKey = null
      visible = true
      send()
      layout()
      // Orca auto-dismisses the "up to date" feedback after 3s.
      if (status.state === 'not-available') autoHide = setTimeout(hide, 3000)
    }
  }
}
