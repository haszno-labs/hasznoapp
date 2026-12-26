// „Hiba jelentése” window: the owner's words and exactly what goes with them, into their conversation with the Haszno team.
import { app, clipboard, session } from 'electron'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { reportText, type DiagnosticsOptions } from './diagnostics'
import type { AppContext } from './context'
import { readAccount } from './accounts-logic'
import { createOwnPage } from './own-page'
import { FAILED, openPage, ownWords, readThread, roomFor, sendReport, shorten, SUPPORT_PATH, tellable, wholeReport, type Last, type Post, type Thread } from './problem-logic'

const TIMEOUT_MS = 20_000
/** Wide enough to read, small enough to look at in the window. */
const PICTURE_WIDTH = 1600

const BODY = `<h1>Hiba jelentése</h1><p class="muted">A Haszno csapata kapja meg, és az Üzenetek oldalon válaszol.</p>
<label for="words"><strong>Mi történt?</strong></label><textarea id="words" rows="6" placeholder="Mit csináltál, és mi lett belőle?"></textarea>
<p class="muted" id="left"></p>
<h2 id="dh">Ez megy vele</h2><p class="muted" id="who"></p><pre id="diag" tabindex="0" aria-labelledby="dh">Összegyűjtjük…</pre>
<label class="row"><span>Kép a Haszno ablakáról<small>Rendelések és vevők is látszhatnak rajta. Az üzenettel nem megy el: megnézed, elmented, és te csatolod egy e-mailhez.</small></span><input type="checkbox" id="pic"></label>
<div id="picture" hidden><img id="img" alt="A Haszno ablakának képe"><div class="bar" style="margin-top:8px"><button class="sec" type="button" id="save">Kép mentése a letöltések közé</button><button class="sec" type="button" id="mail">E-mail a support@haszno.com címre</button></div></div>
<p id="msg" role="status" style="margin-top:12px"></p>
<div class="bar"><button id="send" type="button" disabled>Küldés</button><button class="sec" type="button" id="copy" disabled>Szöveg másolása</button><button class="sec" type="button" id="page">Üzenetek megnyitása</button></div>`

const CSS = `textarea{display:block;width:100%;margin-top:6px;padding:12px;border:1px solid var(--border);border-radius:10px;background:var(--code);color:var(--fg);font:14px/1.5 Inter,system-ui,sans-serif;resize:vertical}
textarea::placeholder{color:var(--muted)}#left{margin:4px 0 0;text-align:right;min-height:20px}
pre{margin:4px 0 12px;padding:12px;max-height:220px;overflow:auto;border-radius:10px;background:var(--code);font:12px/1.5 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
#img{display:block;width:100%;border:1px solid var(--border);border-radius:8px}`

const SCRIPT = `
let room=0,busy=false,signedIn=false,sent=false;
const words=$('words');
const fit=()=>{const n=words.value.trim().length;$('send').disabled=busy||sent||!signedIn||!n||n>room;$('copy').disabled=busy||!room;$('left').textContent=room&&n>room-300?'Még '+(room-n)+' karakter fér bele':'';};
window.show=(v)=>{
  if(v.diag!==undefined){room=v.room;words.maxLength=room;signedIn=v.signedIn;$('diag').textContent=v.diag;$('who').textContent=v.who;}
  if(v.words!==undefined)words.value=v.words;
  if(v.picture!==undefined){$('picture').hidden=!v.picture;if(v.picture)$('img').src=v.picture;else $('img').removeAttribute('src');$('pic').checked=!!v.picture;}
  if(v.message!==undefined)$('msg').textContent=v.message;
  if(v.sent){sent=true;words.readOnly=true;}
  if(v.busy!==undefined){busy=v.busy;$('send').textContent=busy?'Küldés…':'Küldés';}
  fit();
};
words.addEventListener('input',()=>{if(signedIn)$('msg').textContent='';fit();});
$('send').addEventListener('click',()=>{busy=true;fit();say('send',words.value);});$('copy').addEventListener('click',()=>say('copy',words.value));
$('page').addEventListener('click',()=>say('page'));$('pic').addEventListener('change',(e)=>say('picture',e.target.checked));
$('save').addEventListener('click',()=>say('save'));$('mail').addEventListener('click',()=>say('mail'));words.focus();`

export function installProblemReport(ctx: AppContext, opts: DiagnosticsOptions): { open(): void } {
  // A user without an entry in the system's list has no name to hide.
  const userName = (): string => { try { return os.userInfo().username } catch { return '' } }
  const who = { home: os.homedir(), user: userName(), host: os.hostname() }
  let diag = ''
  let account: { id: number; email: string } | null = null
  let picture: Electron.NativeImage | null = null
  /** Each opening is its own: what comes late for the one before is dropped. */
  let turn = 0

  const main = (): Electron.WebContents | null => {
    const wc = ctx.getWindow()?.webContents
    return wc && !wc.isDestroyed() && URL.parse(wc.getURL())?.origin === ctx.appOrigin ? wc : null
  }
  /** The page of haszno.com keeps the conversation of an account in its own storage; the answer shows there only if it is noted there. */
  const keyOf = (what: 'thread' | 'last', id: number): string => JSON.stringify(`haszno.support.${what}.${id}`)
  const savedThread = async (id: number): Promise<Thread | null> => {
    const raw: unknown = await main()?.executeJavaScript(`localStorage.getItem(${keyOf('thread', id)})`).catch(() => null)
    try { return typeof raw === 'string' ? readThread(JSON.parse(raw)) : null } catch { return null }
  }
  const keepThread = async (id: number, thread: Thread, last: Last | null): Promise<boolean> => {
    const put = (what: 'thread' | 'last', v: unknown): string => `localStorage.setItem(${keyOf(what, id)},${JSON.stringify(JSON.stringify(v))})`
    return await main()?.executeJavaScript(`${put('thread', thread)};${last ? put('last', last) : ''};true`).catch(() => false) === true
  }
  const signedIn = async (): Promise<{ id: number; email: string } | null> => {
    try {
      const res = await session.defaultSession.fetch(`${ctx.appOrigin}/api/auth/me`, { headers: { accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(6000) })
      return readAccount(res.status, await res.json().catch(() => null)) || null
    } catch { return null }
  }
  const post: Post = async (to, body, headers) => {
    try {
      const res = await session.defaultSession.fetch(ctx.appOrigin + to, {
        method: 'POST', credentials: 'include', redirect: 'error', body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS),
        // Same-origin marker for haszno.com's CSRF check on cookie-authenticated writes.
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', Origin: ctx.appOrigin, ...headers }
      })
      return { status: res.status, json: await res.json().catch(() => null) as unknown }
    } catch (err) {
      ctx.log('problem report', err instanceof Error ? err.name : err)
      return { status: 0, json: null }
    }
  }

  async function begin(): Promise<void> {
    const mine = ++turn
    const url = main()?.getURL()
    const [text, me] = await Promise.all([reportText(ctx, opts), signedIn()])
    if (mine !== turn) return
    account = me
    diag = shorten(tellable(`${url ? `Megnyitott oldal: ${openPage(url)}\n\n` : ''}${text}`, who))
    page.show({
      diag, room: roomFor(diag), signedIn: !!me,
      who: me ? `A fiókoddal együtt (${me.email}), hogy tudjunk válaszolni. Kulcs, jelszó, a gép és a felhasználó neve nincs benne.` : 'Kulcs, jelszó, a gép és a felhasználó neve nincs benne.',
      ...(me ? {} : { message: FAILED.signedOut })
    })
  }
  async function send(text: string): Promise<void> {
    const words = ownWords(text)
    // What goes is what was on the screen: something hidden is shown first.
    if (words !== text.replace(/\r\n?/g, '\n').trim()) return page.show({ busy: false, words, message: 'Kulcsnak vagy jelszónak látszó rész volt benne, ezt elrejtettük. Nézd át, és küldd el újra.' })
    if (!words || words.length > roomFor(diag)) return page.show({ busy: false })
    const mine = turn, from = account, now = await signedIn()
    // Another account since the window was opened: its owner has not seen this.
    if (!from || now?.id !== from.id) return page.show({ busy: false, message: FAILED.signedOut })
    const result = await sendReport(post, { thread: await savedThread(from.id), body: wholeReport(words, diag), email: from.email || null })
    const kept = result.ok && await keepThread(from.id, result.thread, result.last)
    if (mine !== turn) return
    page.show(result.ok
      ? { busy: false, sent: true, message: kept ? 'Elküldtük, köszönjük. A választ az Üzenetek oldalon találod.' : 'Elküldtük, köszönjük. A választ e-mailben kapod.' }
      : { busy: false, message: FAILED[result.why] })
  }
  async function showPicture(on: boolean): Promise<void> {
    picture = null
    if (on) {
      const shot = await ctx.getWindow()?.webContents.capturePage().catch(() => null)
      if (shot && !shot.isEmpty()) picture = shot.getSize().width > PICTURE_WIDTH ? shot.resize({ width: PICTURE_WIDTH }) : shot
    }
    page.show({ picture: picture?.toDataURL() ?? '', message: on && !picture ? 'A Haszno ablakáról most nem készült kép. Nyisd meg az ablakot, és próbáld újra.' : '' })
  }
  function savePicture(): void {
    if (!picture) return
    const d = new Date(), two = (n: number): string => String(n).padStart(2, '0')
    const file = path.join(app.getPath('downloads'), `haszno-kep-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.png`)
    try {
      fs.writeFileSync(file, picture.toPNG(), { mode: 0o600 })
      page.show({ message: `Elmentve a letöltések közé: ${path.basename(file)}` })
    } catch (err) {
      ctx.log('problem report: picture', err)
      page.show({ message: 'A képet nem sikerült elmenteni.' })
    }
  }

  const page = createOwnPage(ctx, {
    title: 'Hiba jelentése', width: 580, height: 760, body: BODY, script: SCRIPT, style: CSS,
    ready: () => void begin().catch((err) => {
      ctx.log('problem report', err)
      page.show({ message: 'Az app adatait nem sikerült összegyűjteni. Nyisd meg újra ezt az ablakot.' })
    }),
    closed: () => { turn++; diag = ''; account = null; picture = null },
    said(name, value) {
      if (name === 'send' && typeof value === 'string') void send(value).catch((err) => { ctx.log('problem report', err); page.show({ busy: false, message: FAILED.refused }) })
      else if (name === 'copy' && typeof value === 'string') {
        clipboard.writeText(wholeReport(ownWords(value), diag))
        page.show({ message: 'Kimásolva: a szöveged és az app adatai.' })
      } else if (name === 'page') ctx.navigate(ctx.appOrigin + SUPPORT_PATH)
      else if (name === 'mail') ctx.openExternal('mailto:support@haszno.com')
      else if (name === 'picture') void showPicture(value === true)
      else if (name === 'save') savePicture()
    }
  })
  return { open: () => page.open() }
}
