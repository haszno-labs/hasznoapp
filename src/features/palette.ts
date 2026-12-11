// Command palette (Ctrl+J / Cmd+J) — a native overlay WebContentsView, so the remote haszno.com page
// never sees it. Adapted from stablyai/orca (MIT) — src/renderer/src/components/cmd-j; overlay pattern
// from ../update-card.ts (data: URL HTML + CSP + sandboxed preload, ipc guarded by sender).
import { ipcMain, WebContentsView } from 'electron'
import type { BrowserWindow } from 'electron'
import * as path from 'node:path'
import type { AppContext } from './context'
import { filterActions, navActions, nextZoomLevel, toItem, type PaletteAction } from './palette-logic'

export type { PaletteAction } from './palette-logic'

const PALETTE_HTML = `<!doctype html><html lang="hu"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>
:root{--surface:#fff;--fg:#111827;--muted:#6b7280;--border:rgba(17,24,39,.12);--primary:#0f766e;--sel:rgba(15,118,110,.10)}
@media (prefers-color-scheme:dark){:root{--surface:#1f2329;--fg:#f3f4f6;--muted:#9ca3af;--border:rgba(243,244,246,.16);--sel:rgba(45,212,191,.14)}}
*{box-sizing:border-box}html,body{margin:0;height:100%;font:14px/1.4 Inter,system-ui,sans-serif;color:var(--fg);background:transparent}
.scrim{position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;justify-content:center;align-items:flex-start;padding-top:14vh}
.card{width:min(560px,92vw);max-height:68vh;display:flex;flex-direction:column;background:var(--surface);border:1px solid var(--border);border-radius:14px;overflow:hidden;
 box-shadow:0 24px 64px rgba(0,0,0,.28),0 2px 8px rgba(0,0,0,.12);animation:enter .16s cubic-bezier(.2,.8,.2,1)}
@keyframes enter{from{opacity:0;transform:translateY(6px) scale(.985)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.card{animation:none}}
input{border:0;outline:0;background:transparent;color:var(--fg);font:16px Inter,system-ui,sans-serif;padding:16px 18px;border-bottom:1px solid var(--border);width:100%}
input::placeholder{color:var(--muted)}
.list{overflow-y:auto;padding:6px}
.row{display:flex;flex-direction:column;gap:1px;padding:8px 12px;border-radius:8px;cursor:pointer}
.row.sel{background:var(--sel);box-shadow:inset 3px 0 0 var(--primary)}
.t{font-weight:600}.s{font-size:12px;color:var(--muted)}
.empty{padding:22px;text-align:center;color:var(--muted)}
.hint{display:flex;gap:14px;padding:8px 14px;border-top:1px solid var(--border);font-size:12px;color:var(--muted)}
</style></head><body><div class="scrim" id="scrim"><div class="card" role="dialog" aria-label="Parancspaletta">
<input id="q" type="text" autocomplete="off" spellcheck="false" placeholder="Írj egy parancsot vagy oldalt…" aria-label="Keresés">
<div class="list" id="list" role="listbox"></div>
<div class="hint"><span>↑↓ választás</span><span>Enter megnyitás</span><span>Esc bezárás</span></div>
</div></div>
<script>
const q=document.getElementById('q'),list=document.getElementById('list');
let items=[],sel=0,seq=0;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function draw(){
  if(!items.length){list.innerHTML='<div class="empty">Nincs találat</div>';return;}
  list.innerHTML=items.map((it,i)=>'<div class="row'+(i===sel?' sel':'')+'" role="option" data-i="'+i+'"><span class="t">'+esc(it.title)+'</span>'+(it.subtitle?'<span class="s">'+esc(it.subtitle)+'</span>':'')+'</div>').join('');
  const el=list.querySelector('.sel');if(el)el.scrollIntoView({block:'nearest'});
}
async function refresh(){const my=++seq;const r=await window.hasznoPalette.search(q.value);if(my!==seq)return;items=Array.isArray(r)?r:[];sel=0;draw();}
function run(i){const it=items[i];if(it)window.hasznoPalette.run(it.id);}
q.addEventListener('input',refresh);
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.preventDefault();window.hasznoPalette.close();}
  else if(e.key==='ArrowDown'){e.preventDefault();if(items.length){sel=(sel+1)%items.length;draw();}}
  else if(e.key==='ArrowUp'){e.preventDefault();if(items.length){sel=(sel-1+items.length)%items.length;draw();}}
  else if(e.key==='Enter'){e.preventDefault();run(sel);}
});
list.addEventListener('click',e=>{const r=e.target.closest('.row');if(r)run(Number(r.dataset.i));});
list.addEventListener('mousemove',e=>{const r=e.target.closest('.row');if(r){const i=Number(r.dataset.i);if(i!==sel){sel=i;draw();}}});
document.getElementById('scrim').addEventListener('mousedown',e=>{if(e.target.id==='scrim')window.hasznoPalette.close();});
window.hasznoPalette.onOpen(()=>{q.value='';q.focus();refresh();});
</script></body></html>`

function builtinActions(ctx: AppContext): PaletteAction[] {
  const zoom = (dir: 1 | -1 | 0) => (): void => {
    const wc = ctx.getWindow()?.webContents
    if (wc) wc.setZoomLevel(nextZoomLevel(wc.getZoomLevel(), dir))
  }
  return [
    { id: 'app:reload', title: 'Újratöltés', subtitle: 'Az oldal újratöltése', keywords: ['frissites', 'reload', 'f5'], run: () => ctx.getWindow()?.webContents.reload() },
    { id: 'app:zoom-in', title: 'Nagyítás', keywords: ['zoom', 'nagyobb'], run: zoom(1) },
    { id: 'app:zoom-out', title: 'Kicsinyítés', keywords: ['zoom', 'kisebb'], run: zoom(-1) },
    { id: 'app:zoom-reset', title: 'Eredeti méret', keywords: ['zoom', 'alaphelyzet', '100'], run: zoom(0) },
    {
      id: 'app:fullscreen', title: 'Teljes képernyő', keywords: ['fullscreen', 'f11'],
      run: () => { const w = ctx.getWindow(); if (w) w.setFullScreen(!w.isFullScreen()) }
    }
  ]
}

export function installCommandPalette(ctx: AppContext, extraActions?: () => PaletteAction[]): { dispose: () => void } {
  const win0 = ctx.getWindow()
  if (!win0) {
    ctx.log('palette: no main window, not installed')
    return { dispose: () => {} }
  }
  const win: BrowserWindow = win0
  const mac = process.platform === 'darwin'

  const view = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'palette-preload.js')
    }
  })
  view.setBackgroundColor('#00000000')
  let open = false
  let ready = false
  let actions: PaletteAction[] = []

  const collect = (): PaletteAction[] => {
    let extra: PaletteAction[] = []
    try {
      extra = extraActions?.() ?? []
    } catch (err) {
      ctx.log('palette: extraActions failed', err)
    }
    // Planner actions first (most useful), then built-ins, then page navigation.
    return [...extra, ...builtinActions(ctx), ...navActions()]
  }

  const layout = (): void => {
    if (!open) return view.setBounds({ x: 0, y: 0, width: 0, height: 0 })
    const { width, height } = win.getContentBounds()
    view.setBounds({ x: 0, y: 0, width, height })
  }

  const close = (): void => {
    if (!open) return
    open = false
    layout()
    if (!win.isDestroyed()) win.webContents.focus()
  }

  const show = (): void => {
    if (open || win.isDestroyed()) return
    actions = collect()
    open = true
    // Re-add so the overlay is the top-most child (the update card may have been added later).
    win.contentView.addChildView(view)
    layout()
    view.webContents.focus()
    if (ready) view.webContents.send('palette:open')
  }

  const isOwn = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean => e.sender === view.webContents

  ipcMain.handle('palette:search', (e, query: unknown) => {
    if (!isOwn(e) || typeof query !== 'string') return []
    return filterActions(query.slice(0, 200), actions).slice(0, 100).map(toItem)
  })
  ipcMain.on('palette:run', (e, id: unknown) => {
    if (!isOwn(e) || typeof id !== 'string') return
    const action = actions.find((a) => a.id === id)
    close()
    if (!action) return
    try {
      action.run(ctx)
    } catch (err) {
      ctx.log(`palette: action ${id} failed`, err)
    }
  })
  ipcMain.on('palette:close', (e) => {
    if (isOwn(e)) close()
  })

  const onKey = (e: Electron.Event, input: Electron.Input): void => {
    if (input.type !== 'keyDown' || input.isAutoRepeat || input.alt || input.shift) return
    if (input.key.toLowerCase() !== 'j') return
    if (!(mac ? input.meta && !input.control : input.control && !input.meta)) return
    e.preventDefault()
    if (open) close()
    else show()
  }
  win.webContents.on('before-input-event', onKey)
  view.webContents.on('before-input-event', onKey)

  win.contentView.addChildView(view)
  win.on('resize', layout)
  view.webContents.on('did-finish-load', () => {
    ready = true
    if (open) view.webContents.send('palette:open')
  })
  view.webContents.on('will-navigate', (e) => e.preventDefault())
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  void view.webContents.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(PALETTE_HTML))
  layout()

  return {
    dispose(): void {
      ipcMain.removeHandler('palette:search')
      ipcMain.removeAllListeners('palette:run')
      ipcMain.removeAllListeners('palette:close')
      if (!win.isDestroyed()) {
        win.webContents.removeListener('before-input-event', onKey)
        win.removeListener('resize', layout)
        win.contentView.removeChildView(view)
      }
      view.webContents.close()
    }
  }
}
