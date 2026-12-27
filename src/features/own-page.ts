// A small window of the app with a page of its own: a data: URL without preload, as in release-window.ts. The page tells
// the main process something with say(name, value), a console line that is read only from this window's own page, and
// gets its state with show(view). Everything the page puts on the screen goes in as text, never as markup.
import { BrowserWindow } from 'electron'
import type { AppContext } from './context'
import { readSaid, SAY } from './own-page-logic'

const STYLE = `
:root{color-scheme:light dark;--bg:#fff;--fg:#111827;--muted:#5b6472;--border:#d9dde3;--primary:#0f766e;--link:#0f766e;--code:#f3f4f6;--ok:#15803d;--warn:#b45309;--bad:#b91c1c}
@media (prefers-color-scheme:dark){:root{--bg:#1f2329;--fg:#f3f4f6;--muted:#a7aeba;--border:#3d444e;--link:#5eead4;--code:#2a2f37;--ok:#4ade80;--warn:#fbbf24;--bad:#f87171}}
*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;padding:20px;background:var(--bg);color:var(--fg);font:14px/1.5 Inter,system-ui,sans-serif;overflow-wrap:anywhere}
h1{font-size:18px;line-height:1.3;margin:0 0 4px}h2{font-size:14px;margin:20px 0 4px}p{margin:0 0 8px}.muted,small{color:var(--muted);font-size:13px}
button,select{min-height:44px;padding:0 16px;border:0;border-radius:10px;font:600 14px Inter,system-ui,sans-serif}
button{background:var(--primary);color:#fff;cursor:pointer}button:hover{filter:brightness(1.08)}
button.sec{background:var(--code);color:var(--fg)}button:disabled{background:var(--code);color:var(--muted);cursor:default;filter:none}
select{width:100%;background:var(--code);color:var(--fg);border:1px solid var(--border);font-weight:400}
:focus-visible{outline:2px solid var(--link);outline-offset:2px}
.bar{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
label.row{display:flex;gap:12px;align-items:center;min-height:44px;padding:8px 0;border-top:1px solid var(--border);cursor:pointer}
label.row span{flex:1;min-width:0}label.row small{display:block}
input[type=checkbox],input[type=radio]{width:20px;height:20px;margin:0 2px;flex:none;accent-color:var(--primary)}
.cmd{display:flex;gap:8px;align-items:center;margin-top:8px}.cmd code{flex:1;min-width:0;padding:10px 12px;border-radius:8px;background:var(--code);font:13px ui-monospace,monospace;user-select:all}
ul.list{margin:8px 0 0;padding:0;list-style:none}ul.list>li{padding:12px 0;border-top:1px solid var(--border)}
.qr{display:block;width:176px;height:176px;background:#fff;border-radius:8px;margin:8px 0}
`

/** Escape closes, but never over words that are not sent yet. say(name, value): to the main process. el(tag, {…}, …children): an element whose strings are text. */
const SCRIPT = `
const $=(id)=>document.getElementById(id);
const say=(name,value)=>console.log(${JSON.stringify(SAY)}+JSON.stringify([name,value===undefined?null:value]));
const el=(tag,props,...kids)=>{const e=document.createElement(tag);for(const [k,v] of Object.entries(props||{})){if(v===undefined||v===null||v===false)continue;if(k==='on')for(const [n,f] of Object.entries(v))e.addEventListener(n,f);else if(k==='text')e.textContent=v;else if(k in e&&k!=='list')e[k]=v;else e.setAttribute(k,v===true?'':v);}e.append(...kids.filter((x)=>x!==null&&x!==undefined&&x!==false));return e;};
const command=(text)=>{const b=el('button',{className:'sec',type:'button',text:'Másolás'});b.setAttribute('aria-label','Másolás: '+text);b.addEventListener('click',()=>{say('copy',text);b.textContent='Kimásolva';setTimeout(()=>{b.textContent='Másolás';},1500);});return el('div',{className:'cmd'},el('code',{text}),b);};
const qr=(q)=>{const s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.setAttribute('viewBox','0 0 '+q.size+' '+q.size);s.setAttribute('class','qr');s.setAttribute('role','img');s.setAttribute('aria-label','QR-kód: '+q.address);const p=document.createElementNS('http://www.w3.org/2000/svg','path');p.setAttribute('d',q.path);p.setAttribute('fill','#000');p.setAttribute('shape-rendering','crispEdges');s.append(p);return s;};
document.addEventListener('keydown',(e)=>{if(e.key==='Escape'&&![...document.querySelectorAll('textarea:not([readonly])')].some((t)=>t.value.trim()))say('close');});
`

export interface OwnPageOptions {
  title: string
  width: number
  height: number
  /** Static markup of the page, without anything from outside in it. */
  body: string
  /** Defines window.show(view). $, say, el, command and qr are there. */
  script: string
  style?: string
  /** The page is there and can be shown something. */
  ready(): void
  said(name: string, value: unknown): void
  closed?(): void
}
export interface OwnPage {
  /** Opens it, or brings the open one to the front. over: the window it belongs to, else the main one. */
  open(over?: BrowserWindow | null): void
  /** Nothing happens while it is closed. */
  show(view: unknown): void
  window(): BrowserWindow | null
  close(): void
}

export function createOwnPage(ctx: AppContext, o: OwnPageOptions): OwnPage {
  let win: BrowserWindow | null = null
  const live = (): BrowserWindow | null => win && !win.isDestroyed() ? win : null
  const page: OwnPage = {
    open(over) {
      const there = live()
      if (there) {
        there.show()
        there.focus()
        return
      }
      // A window under a hidden one would stay hidden with it.
      const parent = over ?? ctx.getWindow()
      const w = win = new BrowserWindow({
        width: o.width, height: o.height, minWidth: 375, minHeight: 420, title: `Haszno — ${o.title}`,
        parent: parent?.isVisible() ? parent : undefined, autoHideMenuBar: true, minimizable: false,
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
      })
      w.removeMenu()
      w.webContents.on('will-navigate', (e) => e.preventDefault())
      w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      w.webContents.on('console-message', (e) => {
        const said = readSaid(e.message)
        if (!said) return
        if (said.name === 'close') return page.close()
        o.said(said.name, said.value)
      })
      w.webContents.on('did-finish-load', o.ready)
      w.on('closed', () => {
        if (win === w) win = null
        o.closed?.()
      })
      void w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html><html lang="hu"><head><meta charset="utf-8"><title>${o.title}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:">
<style>${STYLE}${o.style ?? ''}</style></head><body>${o.body}<script>${SCRIPT}${o.script}</script></body></html>`))
    },
    show(view) {
      void live()?.webContents.executeJavaScript(`show(${JSON.stringify(view)})`).catch((err) => ctx.log(`window ${o.title}`, err))
    },
    window: live,
    close: () => live()?.close()
  }
  return page
}
