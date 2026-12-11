// „Újdonságok” card: after an update, shows the GitHub release notes of the running version once.
// Adapted from stablyai/orca (MIT, Copyright (c) 2026 Lovecast Inc.) nudges / feature tips, and the overlay
// pattern of src/update-card.ts. The card is a data: URL page in its own sandboxed WebContentsView WITHOUT a
// preload: it talks to the main process only through console.log('haszno-card:…') lines, which are accepted
// only from that view's own webContents.
import { app, net, WebContentsView } from 'electron'
import type { AppContext } from './context'
import {
  escapeHtml,
  extractFirstImage,
  parseReleaseBody,
  releaseApiUrl,
  renderMarkdown,
  safeHttpsUrl,
  shouldShowWhatsNew
} from './whats-new-logic'

const CARD_WIDTH = 380
const MARGIN = 16

const STYLE = `
:root{--surface:#fff;--fg:#111827;--muted:#6b7280;--border:color-mix(in srgb,#111827 14%,transparent);--primary:#0f766e;--code:#f3f4f6}
@media (prefers-color-scheme:dark){:root{--surface:#1f2329;--fg:#f3f4f6;--muted:#9ca3af;--border:color-mix(in srgb,#f3f4f6 20%,transparent);--code:#2a2f37}}
*{box-sizing:border-box}html,body{margin:0;background:transparent;font:14px/1.45 Inter,system-ui,sans-serif;color:var(--fg)}
.card{margin:8px;border:1px solid var(--border);border-radius:12px;background:var(--surface);box-shadow:0 8px 28px rgba(0,0,0,.16);padding:14px;display:flex;flex-direction:column;gap:10px}
h3{margin:0;font-size:14px;font-weight:600}
.notes{max-height:260px;overflow:auto;font-size:13px}.notes p{margin:0 0 6px}.notes ul{margin:0 0 6px;padding-left:18px}
.notes h4,.notes h5,.notes h6{margin:8px 0 4px;font-size:13px}.notes a{color:var(--primary)}
.notes code{background:var(--code);border-radius:4px;padding:0 4px;font:12px ui-monospace,monospace}
img{max-width:100%;border-radius:8px;border:1px solid var(--border)}
.btn{width:100%;height:34px;border:0;border-radius:8px;background:var(--primary);color:#fff;font:600 13px Inter,system-ui,sans-serif;cursor:pointer}
.btn:hover{filter:brightness(1.08)}`

const SCRIPT = `
const card=document.getElementById('card');
const send=m=>console.log('haszno-card:'+m);
const fit=()=>send('resize:'+(Math.ceil(card.getBoundingClientRect().height)+16));
document.addEventListener('click',e=>{
  const a=e.target.closest('a[data-ext]');
  if(a){e.preventDefault();send('open:'+a.getAttribute('href'));return;}
  if(e.target.closest('[data-ok]'))send('ok');
});
document.querySelectorAll('img').forEach(i=>{i.addEventListener('load',fit);i.addEventListener('error',()=>{i.remove();fit();});});
requestAnimationFrame(fit);`

export function buildCardHtml(version: string, notesHtml: string, imageUrl: string | null): string {
  const img = imageUrl ? `<img src="${escapeHtml(imageUrl)}" alt="">` : ''
  return `<!doctype html><html lang="hu"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src https://github.com https://raw.githubusercontent.com https://*.githubusercontent.com">
<style>${STYLE}</style></head><body><div class="card" id="card">
<h3>Újdonságok a Haszno ${escapeHtml(version)} verzióban</h3>${img}<div class="notes">${notesHtml}</div>
<button class="btn" data-ok="1">Rendben</button></div><script>${SCRIPT}</script></body></html>`
}

async function fetchNotes(version: string): Promise<string | null> {
  const url = releaseApiUrl(version)
  if (!url) return null
  const res = await net.fetch(url, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Haszno-desktop' },
    signal: AbortSignal.timeout(5000)
  })
  if (!res.ok) return null
  return parseReleaseBody(await res.json())
}

export function installWhatsNew(ctx: AppContext): { open(): void } {
  const version = app.getVersion()
  let view: WebContentsView | null = null
  let removeResize: (() => void) | null = null

  const close = (): void => {
    const win = ctx.getWindow()
    if (view && win) {
      try {
        win.contentView.removeChildView(view)
      } catch {
        /* already removed */
      }
    }
    if (view && !view.webContents.isDestroyed()) view.webContents.close()
    view = null
    removeResize?.()
    removeResize = null
  }

  const show = (notes: string): void => {
    const win = ctx.getWindow()
    if (!win || view) return
    const v = new WebContentsView({ webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } })
    view = v
    v.setBackgroundColor('#00000000')
    let height = 0
    const layout = (): void => {
      if (win.isDestroyed()) return
      const { width, height: winH } = win.getContentBounds()
      v.setBounds({ x: width - CARD_WIDTH - MARGIN + 8, y: winH - height - MARGIN + 8, width: CARD_WIDTH, height })
    }
    v.setBounds({ x: 0, y: 0, width: 0, height: 0 })
    win.contentView.addChildView(v)
    win.on('resize', layout)
    removeResize = () => win.removeListener('resize', layout)
    v.webContents.on('console-message', (...args: unknown[]) => {
      // Electron ≥35 passes one event object with .message; older versions pass (event, level, message).
      const first = args[0] as { message?: string } | undefined
      const msg = typeof first?.message === 'string' ? first.message : String(args[2] ?? '')
      if (!msg.startsWith('haszno-card:')) return
      const cmd = msg.slice('haszno-card:'.length)
      if (cmd === 'ok') close()
      else if (cmd.startsWith('resize:')) {
        const h = Number(cmd.slice(7))
        if (Number.isFinite(h)) {
          height = Math.max(0, Math.min(520, Math.round(h)))
          layout()
        }
      } else if (cmd.startsWith('open:')) {
        const u = safeHttpsUrl(cmd.slice(5))
        if (u) ctx.openExternal(u)
      }
    })
    v.webContents.on('will-navigate', (e) => e.preventDefault())
    v.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    const html = buildCardHtml(version, renderMarkdown(notes), extractFirstImage(notes))
    void v.webContents.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
  }

  const check = async (): Promise<void> => {
    const last = ctx.settings.get().lastSeenVersion
    if (last === version) return
    const wanted = shouldShowWhatsNew(last, version)
    ctx.settings.set({ lastSeenVersion: version })
    if (!wanted) return
    try {
      const notes = await fetchNotes(version)
      if (notes) show(notes)
    } catch (err) {
      ctx.log('whats-new: release notes unavailable', err) // network error → skip silently
    }
  }

  void check()

  return {
    /** Menu „Újdonságok”: re-fetch and show the notes of the running version. */
    open(): void {
      void fetchNotes(version)
        .then((n) => (n ? show(n) : undefined))
        .catch((err) => ctx.log('whats-new: open failed', err))
    }
  }
}
