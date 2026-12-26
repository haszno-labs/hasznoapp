// „Mi hiányzik?” window (Súgó menu and BLUE's first page): reads what is on this computer and shows needs-logic.ts.
// It looks and shows commands; it never runs an installer. The two buttons only open what the app has anyway.
import { clipboard, type BrowserWindow } from 'electron'
import { execFile } from 'node:child_process'
import * as path from 'node:path'
import { signInUrl } from '../auth-guard-logic'
import type { BlueState } from '../workspace/types'
import { detectAdapter, detectAds, findProgram } from './agent/detect'
import type { AppContext } from './context'
import { claudeSignedIn, describeNeeds, EGO_PAGE, ghSignedIn, managersFor, type NeedsView } from './needs-logic'
import { createOwnPage } from './own-page'

export interface NeedsDeps {
  /** Null while the workspace could not start. */
  blue(): Promise<BlueState | null>
  /** Asks for a key with write access; the answer is why haszno.com refused it, if it did. */
  connect(): Promise<string | null>
  isSignedIn(): Promise<boolean | null>
}

function ask(file: string, args: string[], env: NodeJS.ProcessEnv): Promise<{ code: number | null; out: string }> {
  return new Promise((done) => {
    // One that npm has installed needs the node beside it, which an app started from the Dock does not find.
    execFile(file, args, { env: { ...env, PATH: `${path.dirname(file)}${path.delimiter}${env.PATH ?? ''}` }, timeout: 10_000, windowsHide: true }, (err, out, errOut) => {
      done({ code: err ? typeof err.code === 'number' ? err.code : null : 0, out: `${out}${err ? errOut : ''}` })
    })
  })
}

export async function readNeeds(deps: Pick<NeedsDeps, 'blue' | 'isSignedIn'>): Promise<NeedsView | null> {
  const blue = await deps.blue()
  if (!blue) return null
  // The environment the team gets: without the keys in the app's own, a sign-in that only they hold does not count.
  const env = (await import('../workspace/main/blue')).teamEnv(process.env)
  const programs = async (): Promise<Pick<Parameters<typeof describeNeeds>[0], 'claude' | 'gh' | 'ego' | 'manager'>> => {
    const [claude, gh, ego, ...managers] = await Promise.all(['claude', 'gh', 'ego-browser', ...managersFor(process.platform)].map(findProgram))
    const [version, login, github] = await Promise.all([
      claude ? ask(claude, ['--version'], env) : null, claude ? ask(claude, ['auth', 'status', '--json'], env) : null, gh ? ask(gh, ['auth', 'status'], env) : null
    ])
    return {
      claude: { version: /^\d+\.\d+\.\d+/.exec(version?.out.trim() ?? '')?.[0] ?? null, signedIn: login && claudeSignedIn(login.out) },
      gh: { found: !!gh, signedIn: github && ghSignedIn(github.code, github.out) }, ego: !!ego,
      manager: managersFor(process.platform).find((_, i) => managers[i]) ?? null
    }
  }
  const [haszno, adapter, ads, found] = await Promise.all([deps.isSignedIn(), detectAdapter(), detectAds(), programs()])
  return describeNeeds({ platform: process.platform, blue, haszno, adapter, ads, ...found })
}

const BODY = `<div aria-live="polite"><h1 id="t">Megnézzük, mi van meg…</h1><p id="d" class="muted">Ez pár másodperc.</p></div>
<ul id="needed" class="list"></ul>
<section id="more" hidden><h2>Nem kötelező</h2><p class="muted">BLUE ezek nélkül is elindul, de többre képes velük.</p><ul id="extras" class="list"></ul></section>
<div class="bar"><button id="again" disabled>Újra megnézem</button><button class="sec" id="close">Bezárás</button></div>
<p id="msg" role="status" class="muted" style="margin-top:8px"></p>`

const SCRIPT = `
const WORD={ok:['✓','Rendben'],todo:['!','Hiányzik'],extra:['+','Javasolt'],unsure:['?','Nem biztos']};
const line=(r)=>{const [sign,word]=WORD[r.state];return el('li',{className:r.state},
  el('div',{className:'head'},el('span',{className:'sign','aria-hidden':'true',text:sign}),el('strong',{text:r.title}),el('span',{className:'word',text:word})),
  el('p',{text:r.text}),r.command&&command(r.command),
  r.action&&el('button',{type:'button',className:r.state==='todo'?'':'sec',text:r.action.label,on:{click:()=>say('do',r.action.id)}}));};
window.show=(v)=>{
  if(v.message!==undefined){$('msg').textContent=v.message;return;}
  $('again').disabled=!!v.busy;$('again').textContent=v.busy?'Nézem…':'Újra megnézem';
  if(v.busy)return;
  $('t').textContent=v.title;$('d').textContent=v.lead;$('msg').textContent='';
  $('needed').replaceChildren(...v.needed.map(line));$('extras').replaceChildren(...v.extras.map(line));$('more').hidden=!v.extras.length;
};
$('again').addEventListener('click',()=>say('look'));$('close').addEventListener('click',()=>say('close'));`

const CSS = `.head{display:flex;gap:8px;align-items:center}.head strong{flex:1;min-width:0}.word{font-size:13px;color:var(--muted);white-space:nowrap}
.sign{width:22px;height:22px;flex:none;border-radius:50%;display:grid;place-items:center;font-weight:700;font-size:13px;background:var(--code)}
.ok .sign{color:var(--ok)}.todo .sign{color:#fff;background:var(--bad)}.unsure .sign{color:var(--warn)}
@media (prefers-color-scheme:dark){.todo .sign{color:#1f2329}}
li p{margin:4px 0 0 30px;color:var(--muted)}li .cmd,li>button{margin-left:30px}li>button{margin-top:8px}`

export function installNeeds(ctx: AppContext, deps: NeedsDeps): { open(over?: BrowserWindow | null): void } {
  let looking = false
  const look = async (): Promise<void> => {
    if (looking) return
    looking = true
    page.show({ busy: true })
    const view = await readNeeds(deps).catch((err) => { ctx.log('needs', err); return null }).finally(() => { looking = false })
    page.show(view ?? { title: 'Most nem sikerült megnézni', lead: 'Próbáld újra. Ha így sem megy, indítsd újra a Hasznót.', needed: [], extras: [] })
  }
  const page = createOwnPage(ctx, {
    title: 'Mi hiányzik BLUE-hoz?', width: 600, height: 760, body: BODY, script: SCRIPT, style: CSS,
    ready: () => void look(),
    said(name, value) {
      if (name === 'look') void look()
      else if (name === 'copy' && typeof value === 'string') clipboard.writeText(value.slice(0, 500))
      else if (name === 'do' && value === 'ego') ctx.openExternal(EGO_PAGE)
      else if (name === 'do' && value === 'signIn') ctx.navigate(signInUrl(ctx.appOrigin, URL.parse(ctx.appUrl)))
      else if (name === 'do' && value === 'connect') {
        page.show({ message: 'Kérés folyamatban…' })
        void deps.connect().then(async (refused) => {
          await look()
          if (refused) page.show({ message: refused })
        }, (err) => {
          ctx.log('needs: connect', err)
          page.show({ message: 'Az összekötés nem sikerült. Próbáld újra.' })
        })
      }
    }
  })
  return { open: page.open }
}
