// „Bemutató”: three short steps in a small window of the app, once after the first sign-in and from the Súgó menu. Its
// switches are the ones of the „Beállítások” menu and work at once, so closing it at any point leaves nothing half done.
import type { BlueState } from '../workspace/types'
import { keepsOpen } from './auto-restart'
import type { AppContext } from './context'
import { FORM_OPEN, introPatch, introView, mayCome, type Printer } from './intro-logic'
import { createOwnPage } from './own-page'
import { listPrinters } from './printing'
import { hasTray } from './tray'

export interface IntroDeps {
  blue(): Promise<BlueState | null>
  isSignedIn(): Promise<boolean | null>
  openNeeds(): void
  openBlue(): void
}
/** So long after a page has arrived: it draws itself first, and a form may be on it. */
const SETTLED_MS = 2500

const BODY = `<p class="muted" id="count" aria-live="polite"></p>
<section id="notify" tabindex="-1"><h1>Értesítések és indulás</h1><p class="muted">Szólunk, ha új rendelésed vagy üzeneted jön, akkor is, ha az ablak be van zárva.</p>
<label class="row"><span>Értesítések</span><input type="checkbox" role="switch" data-key="notifications"></label>
<label class="row" id="quietrow"><span>Csendes órák<small>Ilyenkor nem szólunk, utána egy összefoglalót kapsz.</small></span><select data-key="quietHours" style="width:auto"></select></label>
<label class="row"><span>Indítás bejelentkezéskor<small>A Haszno a géppel együtt indul, a háttérben.</small></span><input type="checkbox" role="switch" data-key="launchAtLogin"></label>
<label class="row" id="trayrow"><span>Futtatás a háttérben<small>Ha bezárod az ablakot, a Haszno a tálcán fut tovább.</small></span><input type="checkbox" role="switch" data-key="runInBackground"></label></section>
<section id="label" tabindex="-1" hidden><h1>Címkenyomtató</h1><p class="muted">A szállítási címke mentés nélkül, egyenesen a nyomtatóra mehet.</p><fieldset style="border:0;margin:0;padding:0"><legend class="muted">Hová menjen a címke?</legend><div id="printers"></div></fieldset></section>
<section id="blue" tabindex="-1" hidden><h1>BLUE, a Haszno ügynöke</h1><p id="blueText" class="muted"></p><ul id="blueNeeds" class="list"></ul>
<div class="bar" style="margin-top:8px"><button class="sec" type="button" id="needs">Mi hiányzik?</button><button class="sec" type="button" id="team">BLUE megnyitása</button></div>
<div id="phone" hidden><h2>Telefonról is</h2><p class="muted">Előbb kapcsold be BLUE beállításaiban a „Telefonról is elérhető” kapcsolót. Aztán olvasd be a telefonoddal, és lépj be ugyanazzal a fiókkal:</p><div id="qr"></div><p class="muted" id="address"></p></div></section>
<p class="muted" id="kept" style="margin-top:16px">Amit itt átállítasz, azonnal érvényes. Később a Beállítások menüben találod.</p>
<div class="bar foot"><button id="next" type="button">Tovább</button><button class="sec" type="button" id="back">Vissza</button><button class="sec" type="button" id="skip">Kihagyom a többit</button></div>`

const SCRIPT = `
let at=0,steps=['notify','blue'],drawn=false;
const go=(to,focus)=>{at=Math.max(0,Math.min(to,steps.length-1));
  for(const id of ['notify','label','blue'])$(id).hidden=steps[at]!==id;
  $('count').textContent=(at+1)+' / '+steps.length;$('back').hidden=at===0;const last=at===steps.length-1;
  $('next').textContent=last?'Kész':'Tovább';$('skip').hidden=last;$('kept').hidden=steps[at]==='blue';if(focus){$(steps[at]).focus();scrollTo(0,0);}};
const set=(key,value)=>say('set',{key,value});
window.show=(v)=>{
  const now=steps[at];steps=v.label?['notify','label','blue']:['notify','blue'];
  const n=v.notify,box=(key,on)=>{document.querySelector('[data-key='+key+']').checked=on;};
  box('notifications',n.notifications);box('launchAtLogin',n.launch);box('runInBackground',n.background===true);$('trayrow').hidden=n.background===null;
  const q=document.querySelector('[data-key=quietHours]');q.replaceChildren(...n.choices.map(([value,text])=>el('option',{value,text})));q.value=n.quiet;q.disabled=!n.notifications;
  if(v.label){const keep=document.activeElement&&document.activeElement.name==='printer';
    $('printers').replaceChildren(...[['','Maradjon a mentés, kérdezzen'],...v.label.printers].map(([value,text])=>el('label',{className:'row'},el('span',{text}),el('input',{type:'radio',name:'printer',value,checked:value===v.label.chosen,on:{change:()=>set('label',value)}}))));
    if(keep){const c=document.querySelector('[name=printer]:checked');if(c)c.focus();}}
  if(v.blue){const b=v.blue;
    $('blueText').textContent=b.supported?(b.needs.every((x)=>x[1])?'A saját Claude-előfizetéseddel vagy Haszno-kredittel dolgozik a boltodon. Minden megvan hozzá.':'A saját Claude-előfizetéseddel vagy Haszno-kredittel dolgozik a boltodon. Ez kell hozzá:'):'BLUE csapatához Linux vagy macOS kell. Windowson az oldalsó panelje használható: Súgó, majd BLUE.';
    $('blueNeeds').replaceChildren(...b.needs.map(([text,ok])=>el('li',{style:'padding:8px 0'},(ok?'✓ ':'')+text,ok?null:el('span',{className:'muted',text:' – még hiányzik'}))));
    $('team').hidden=!b.supported;$('phone').hidden=!b.phone;if(b.phone&&!drawn){drawn=true;$('qr').append(qr(b.phone));$('address').textContent=b.phone.address;}
  }else $('blueText').textContent='Megnézzük, mi van meg…';
  go(Math.max(0,steps.indexOf(now)));
};
document.addEventListener('change',(e)=>{const k=e.target.dataset&&e.target.dataset.key;if(k)set(k,e.target.type==='checkbox'?e.target.checked:e.target.value);});
$('next').addEventListener('click',()=>at===steps.length-1?say('close'):go(at+1,true));$('back').addEventListener('click',()=>go(at-1,true));$('skip').addEventListener('click',()=>say('close'));
$('needs').addEventListener('click',()=>say('needs'));$('team').addEventListener('click',()=>say('team'));`

export function installIntro(ctx: AppContext, deps: IntroDeps): { open(): void; dispose(): void } {
  let printers: Printer[] = []
  let blue: BlueState | null = null
  const show = (): void => page.show(introView(ctx.settings.get(), { tray: hasTray(), printers, blue, origin: ctx.appOrigin }))
  const page = createOwnPage(ctx, {
    title: 'Bemutató', width: 520, height: 700, body: BODY, script: SCRIPT, style: 'section:focus{outline:none}.foot{position:sticky;bottom:0;margin:8px 0 -20px;padding:12px 0 20px;background:var(--bg)}',
    ready: () => void (async () => {
      printers = await listPrinters(ctx)
      show()
      blue = await deps.blue().catch(() => null)
      show()
    })(),
    said(name, value) {
      if (name === 'needs') deps.openNeeds()
      else if (name === 'team') deps.openBlue()
      else if (name === 'set' && typeof value === 'object' && value !== null) {
        const { key, value: to } = value as { key?: unknown; value?: unknown }
        const patch = introPatch(key, to, printers)
        if (patch) ctx.settings.set(patch)
        show()
      }
    }
  })
  const open = (): void => {
    if (ctx.settings.get().introDue) ctx.settings.set({ introDue: false })
    page.open()
  }

  // By itself, once: after the sign-in, on a page where nobody is writing. Whatever is in the way, a later page is tried.
  const win = ctx.getWindow()
  if (!ctx.settings.get().introDue || !win) return { open, dispose: () => undefined }
  const wc = win.webContents
  let timer: ReturnType<typeof setTimeout> | null = null
  const moment = (): boolean => !win.isDestroyed() && mayCome({ due: ctx.settings.get().introDue, url: wc.getURL(), origin: ctx.appOrigin, inFront: win.isVisible() && win.isFocused() })
  const formOpen = (): Promise<boolean> => Promise.race([
    wc.executeJavaScript(FORM_OPEN).then((v) => v !== false, () => true), new Promise<boolean>((r) => setTimeout(() => r(true), 3000))
  ])
  const attempt = async (): Promise<void> => {
    if (!moment() || await deps.isSignedIn() !== true || await formOpen() || await keepsOpen(wc)) return
    // Asked of this page, and nobody has gone on since.
    if (moment() && !wc.isLoadingMainFrame()) {
      dispose()
      open()
    }
  }
  const soon = (): void => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void attempt().catch((err) => ctx.log('intro', err)), SETTLED_MS)
  }
  const dispose = (): void => {
    if (timer) clearTimeout(timer)
    if (win.isDestroyed()) return
    wc.removeListener('did-finish-load', soon)
    wc.removeListener('did-navigate-in-page', soon)
    win.removeListener('focus', soon)
  }
  wc.on('did-finish-load', soon)
  wc.on('did-navigate-in-page', soon)
  win.on('focus', soon)
  win.once('closed', dispose)
  soon()
  return { open, dispose }
}
