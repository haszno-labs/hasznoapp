// „Beállítások mentése fájlba…” and „Beállítások betöltése…” (Beállítások menu): the system's own file dialogs, and a window
// that lists everything a file would change before any of it happens. What may be in the file is decided in transfer-logic.ts.
import { app, dialog, shell, type MessageBoxOptions } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { BlueState } from '../workspace/types'
import type { Look } from '../workspace/look'
import { UserError } from '../workspace/main/repos'
import type { AppContext } from './context'
import { createOwnPage } from './own-page'
import { buildTransfer, failedView, listed, personalItems, planTransfer, readTransfer, savedText, TRANSFER_MAX, transferFileName, type Fields, type Plan, type Recipe, type TransferView } from './transfer-logic'

export interface TransferDeps {
  look(): Look
  setLook(look: Look): void
  blue: {
    state(): Promise<BlueState>
    set(v: { mini?: boolean; awake?: boolean }): void
    /** Refuses when another account is active by now. Returns what could not be kept, and why. */
    take(account: string | null, v: { recipes: Recipe[]; schedules: Fields[]; goals?: string }): Promise<string[]>
  }
  /** For what does not follow the settings by itself: the update channel. */
  applied(): void
}

const BODY = `<div aria-live="polite"><h1 id="t">Beállítások betöltése</h1><p id="d" class="muted"></p></div>
<section id="cs" hidden><h2>Ez változik</h2><ul id="changes" class="list"></ul></section>
<section id="os" hidden><h2>Ez még rád vár</h2><p class="muted">Ami BLUE-nak több jogot ad, azt fájl nem kapcsolhatja be. Ezeket itt te hagyhatod jóvá:</p><ul id="off"></ul></section>
<section id="ls" hidden><h2>Ez kimarad</h2><ul id="left"></ul></section>
<p id="msg" role="status" style="margin-top:12px"></p>
<div class="bar"><button id="go" type="button" hidden>Betöltöm</button><button class="sec" id="close" type="button">Mégse</button></div>`

const CSS = `#off,#left{margin:4px 0 0;padding-left:20px}#off li,#left li{margin:4px 0}
.what{display:flex;flex-wrap:wrap;gap:4px 12px;justify-content:space-between}.what span{color:var(--muted)}
pre{margin:8px 0 0;padding:12px;border-radius:10px;background:var(--code);font:13px/1.5 Inter,system-ui,sans-serif;white-space:pre-wrap;overflow-wrap:anywhere}
.rest{margin-top:8px}`

const SCRIPT = `
const change=(c)=>el('li',{},el('div',{className:'what'},el('strong',{text:c.what}),(c.from||c.to)&&el('span',{text:c.from?c.from+' → '+c.to:c.to})),
  c.text&&el('pre',{text:c.text}),c.more&&rest(c));
const rest=(c)=>{const b=el('button',{type:'button',className:'sec rest',text:'Még '+(c.more.lines?c.more.lines+' sor, ':'')+c.more.chars+' karakter: megmutatom az egészet'});
  b.addEventListener('click',()=>{const p=b.previousElementSibling;p.textContent=c.full;p.tabIndex=-1;b.remove();p.focus();});return b;};
const fill=(box,id,items,make)=>{$(id).replaceChildren(...items.map(make));$(box).hidden=!items.length;};
window.show=(v)=>{
  if(v.title){$('t').textContent=v.title;$('d').textContent=v.lead;fill('cs','changes',v.changes,change);fill('os','off',v.off,(text)=>el('li',{text}));fill('ls','left',v.left,(text)=>el('li',{text}));$('go').hidden=!v.can;$('close').textContent=v.can?'Mégse':'Bezárás';}
  if(v.message!==undefined)$('msg').textContent=v.message;
  $('go').disabled=!!v.busy;
};
$('go').addEventListener('click',()=>{$('go').disabled=true;say('go');});$('close').addEventListener('click',()=>say('close'));`

export function installTransfer(ctx: AppContext, deps: TransferDeps): { save(): void; load(): void } {
  let plan: Plan | null = null
  let view: TransferView | null = null
  let busy = false

  const tell = (o: MessageBoxOptions): Promise<{ response: number }> => {
    const w = ctx.getWindow()
    return w?.isVisible() ? dialog.showMessageBox(w, o) : dialog.showMessageBox(o)
  }
  /** One dialog at a time, and an error is always told. */
  const once = (what: string, failed: string, job: () => Promise<void>) => (): void => {
    if (busy) return
    busy = true
    void job().catch(async (err) => {
      ctx.log(what, err)
      await tell({ type: 'warning', title: 'Beállítások', message: failed, buttons: ['Rendben'] })
    }).finally(() => { busy = false })
  }
  // Without BLUE the app's own settings can still be saved and loaded.
  const blueNow = (): Promise<BlueState | null> => deps.blue.state().catch((err) => { ctx.log('settings file: BLUE', err); return null })

  const save = once('settings file: save', 'A beállításokat nem sikerült elmenteni.', async () => {
    const d = new Date(), two = (n: number): string => String(n).padStart(2, '0')
    const day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
    const blue = await blueNow(), found = personalItems(blue)
    let personal: 'mask' | 'leave' = 'mask'
    if (found.length) {
      const { response } = await tell({
        type: 'question', title: 'Beállítások', message: 'Mások adatai is lehetnek ezekben a szövegekben.',
        detail: `${found.map((x) => `• ${x.name} (${x.kinds.join(', ')})`).join('\n')}\n\nA fájlból elrejthetjük ezeket a részeket, vagy kihagyhatjuk az egész tételt. Itt a gépen semmi nem változik. Neveket az app nem ismer fel: mielőtt továbbadod a fájlt, nézd át.`,
        buttons: ['Elrejtem ezeket a részeket', 'Kihagyom ezeket a tételeket', 'Mégse'], defaultId: 0, cancelId: 2
      })
      if (response !== 0 && response !== 1) return
      personal = response === 0 ? 'mask' : 'leave'
    }
    const made = buildTransfer(ctx.settings.get(), deps.look(), blue, day, personal)
    const w = ctx.getWindow(), o = { title: 'Beállítások mentése fájlba', defaultPath: path.join(app.getPath('documents'), transferFileName(day)), filters: [{ name: 'Haszno-beállítások', extensions: ['json'] }] }
    const { canceled, filePath } = await (w?.isVisible() ? dialog.showSaveDialog(w, o) : dialog.showSaveDialog(o))
    if (canceled || !filePath) return
    // The owner's own words are in it: for their eyes only, until they pass it on.
    fs.writeFileSync(filePath, `${JSON.stringify(made.file, null, 2)}\n`, { mode: 0o600 })
    const { response } = await tell({ type: 'info', title: 'Beállítások', message: 'Elmentettük a beállításaidat.', detail: savedText(made), buttons: ['Rendben', 'Megnyitom a mappáját'], defaultId: 0, cancelId: 0 })
    if (response === 1) shell.showItemInFolder(filePath)
  })

  const load = once('settings file: load', 'A fájlt nem sikerült beolvasni.', async () => {
    const w = ctx.getWindow(), o = { title: 'Beállítások betöltése', properties: ['openFile' as const], filters: [{ name: 'Haszno-beállítások', extensions: ['json'] }] }
    const { canceled, filePaths } = await (w?.isVisible() ? dialog.showOpenDialog(w, o) : dialog.showOpenDialog(o))
    if (canceled || !filePaths[0]) return
    const { size } = fs.statSync(filePaths[0])
    const read = readTransfer(size > TRANSFER_MAX * 2 ? '' : fs.readFileSync(filePaths[0], 'utf8'))
    if (!read.ok) return void await tell({ type: 'warning', title: 'Beállítások', message: 'Ezt a fájlt nem lehet betölteni.', detail: read.error, buttons: ['Rendben'] })
    plan = planTransfer(read.file, { settings: ctx.settings.get(), look: deps.look(), blue: await blueNow() }, read.dropped)
    const { changes, off, left } = plan
    view = {
      title: changes.length ? 'Ezt változtatja meg a fájl' : 'Nincs mit betölteni',
      lead: `${path.basename(filePaths[0])}${read.file.savedAt ? `, mentve: ${read.file.savedAt}` : ''}. ${changes.length ? 'Még semmi nem történt: nézd át, és csak olyan fájlt tölts be, amelyet te mentettél.' : 'Ez a gép már így van beállítva.'}`,
      changes: changes.map(listed), off, left, can: changes.length > 0, message: ''
    }
    if (page.window()) page.show(view)
    page.open()
  })

  async function apply(p: Plan): Promise<void> {
    // First what can be refused: another account may have become the active one since the list was shown.
    const refused = p.recipes.length || p.schedules.length || p.goals !== undefined ? await deps.blue.take(p.account, p) : []
    if (Object.keys(p.settings).length) ctx.settings.set(p.settings)
    deps.applied()
    if (p.look) deps.setLook(p.look)
    if (p.mini !== undefined || p.awake !== undefined) deps.blue.set({ ...(p.mini !== undefined ? { mini: p.mini } : {}), ...(p.awake !== undefined ? { awake: p.awake } : {}) })
    view = { title: 'Betöltve', lead: p.off.length ? 'A többi már érvényes. Ez a lista csak itt látszik, bezárás előtt nézd végig.' : 'A beállításaid érvényesek.', changes: [], off: p.off, left: [...p.left, ...refused], can: false, message: '' }
    page.show(view)
  }

  const page = createOwnPage(ctx, {
    title: 'Beállítások betöltése', width: 600, height: 720, body: BODY, script: SCRIPT, style: CSS,
    ready: () => page.show(view),
    closed: () => { plan = null; view = null },
    said(name) {
      if (name !== 'go' || !plan) return
      const p = plan
      // Once only, whatever comes of it: a second click must not add everything again.
      plan = null
      void apply(p).catch((err) => {
        ctx.log('settings file: apply', err)
        page.show(view = failedView(err instanceof UserError ? err.message : null))
      })
    }
  })
  return { save, load }
}
