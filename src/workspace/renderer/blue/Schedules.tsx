// "Időzített feladatok": tasks at a time. The whole task is shown before the switch that lets it run.
import { useEffect, useRef, useState } from 'react'
import { CalendarClock, Pencil, Plus, Trash2 } from 'lucide-react'
import { spentLine } from '../../spent'
import type { BlueRecipe, BlueRun, BlueSchedule, BlueScheduleInput, BlueShop } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { Pill, Rows, Tile } from './marks'
import { nextRun, nextRunText } from './nextRun'
import { allowDrafts, NEW_SCHEDULE, WEEK, daysText, editSchedule, scheduleInput, scheduleShop, toggleDay } from './notes'
import { clock, day } from './model'
import { Btn, IconBtn, Part, Switch, type OnError } from './parts'
import { isLoaded, planOf, RECIPES } from './ready-recipes'
import { ROW_TOOLS } from './SettingRow'
import { lastRunOf } from './Spent'

export function Schedules({ list, own, plan, shops, runs, onError }: { list: BlueSchedule[]; runs: BlueRun[]; own: BlueRecipe[]; /** Filled in already: „Időzítés” at a recipe. */ plan: BlueScheduleInput | null; shops: BlueShop[]; onError: OnError }) {
  const heading = useRef<HTMLHeadingElement>(null)
  /** What the form of a new one begins with, while it is open. */
  const [adding, setAdding] = useState(plan)
  // The form stands far down on the page: its owner came for it alone.
  useEffect(() => { if (plan) heading.current?.scrollIntoView() }, [plan])
  return <Part id="schedules" headingRef={heading} title="Időzített feladatok" note="Ilyenkor nem ülsz a gépnél, ezért BLUE csak körülnéz és javasol. Amelyik feladatnál megengeded, ott vázlatot is készíthet. Akkor fut, ha az app be van kapcsolva.">
    {!list.length && !adding && <p className="mt-3 text-muted-foreground">Még nincs időzített feladat.</p>}
    <Rows className="mt-3">
      {list.length > 0 && <ul className="divide-y divide-border">{list.map((s) => <Schedule key={s.id} schedule={s} last={lastRunOf(s, runs)} own={own} shops={shops} onGone={() => heading.current?.focus()} onError={onError} />)}</ul>}
      {adding ? <Form label="Új időzített feladat" send="Hozzáadás" shops={shops} from={adding} own={own} fresh save={(input) => api.blue.scheduleAdd(input)} onClose={() => { setAdding(null); heading.current?.focus() }} onError={onError} />
        : <button type="button" onClick={() => setAdding(NEW_SCHEDULE)} className="flex min-h-15 w-full items-center gap-3 px-4 py-2.5 text-left text-read font-medium hover:bg-secondary/50"><Tile><Plus /></Tile>Új feladat</button>}
    </Rows>
  </Part>
}

function Schedule({ schedule: s, last, own, shops, onGone, onError }: { schedule: BlueSchedule; last: BlueRun | undefined; own: BlueRecipe[]; shops: BlueShop[]; onGone: () => void; onError: OnError }) {
  const [editing, setEditing] = useState(false)
  const [sure, setSure] = useState(false)
  const row = useRef<HTMLLIElement>(null)
  const close = (): void => { setEditing(false); setSure(false); row.current?.focus() }
  const shop = scheduleShop(s.shop, shops)

  const now = new Date(), next = nextRun(s, now)
  /** Off until the owner says yes to it. */
  const offered = !s.on && (s.by === 'blue' || !!s.loaded)

  return <li ref={row} tabIndex={-1} className="group relative outline-none!">
    {editing ? <Form label={`Szerkesztés: ${s.title}`} send="Mentés" shops={shops} from={scheduleInput(s)} own={own} theirs={s.loaded} save={(input) => api.blue.scheduleEdit(s.id, input)} onClose={close} onError={onError} /> : <div className="px-4 py-3">
      <div className="flex items-start gap-3">
        <Tile tone={offered ? 'wait' : 'quiet'}><CalendarClock /></Tile>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><h3 dir="auto" className="min-w-0 text-read font-medium">{s.title}</h3>
            {s.by === 'blue' && <Pill tone={offered ? 'wait' : 'quiet'}>BLUE javaslata</Pill>}{s.loaded && <span className="text-xs font-semibold text-busy">Betöltött fájlból</span>}</div>
          <p className="mt-0.5 text-muted-foreground">{next ? <><span className="sr-only">Következő: </span><span className="font-medium text-foreground">{nextRunText(next, now)}</span> · {s.days.length === 1 ? 'hetente' : daysText(s.days)}</> : `${daysText(s.days)}, ${s.time}`}{offered && ' · bekapcsolásig nem fut'}{shop && <> · <span dir="auto">{shop}</span></>}{s.drafts && ' · vázlatot is készíthet'}</p>
        </div>
        {!sure && <div className={cx(ROW_TOOLS, '-mt-1')}><IconBtn label={`Szerkesztés: ${s.title}`} onClick={() => setEditing(true)}><Pencil /></IconBtn><IconBtn label={`Törlés: ${s.title}`} onClick={() => setSure(true)}><Trash2 /></IconBtn></div>}
        <label className="-m-2 grid size-14 shrink-0 cursor-pointer place-items-center p-2"><Switch className="mt-0!" checked={s.on} aria-label={`Bekapcsolva: ${s.title}`} onChange={(e) => void api.blue.scheduleTurn(s.id, e.target.checked).catch(onError)} /></label>
      </div>
      <div className="mt-1.5 pl-12">
        <p dir="auto" className="text-sm leading-6 whitespace-pre-wrap select-text">{s.task}</p>
        {s.lastAt && <p className="mt-1 text-xs text-muted-foreground">Legutóbb: {day(s.lastAt)} {clock(s.lastAt)}{last && ` · ${spentLine(last.spent)}`}</p>}
      </div>
      {sure && <div className="mt-2 flex flex-wrap items-center justify-end gap-2"><span className="min-w-0 flex-1 pl-12 text-muted-foreground">Biztosan törlöd?</span><Btn autoFocus onClick={close}>Mégse</Btn><Btn danger onClick={() => void api.blue.scheduleRemove(s.id).then(onGone, onError)}>Igen, törlöm</Btn></div>}
    </div>}
  </li>
}

function Form({ label, send, shops, from, own, fresh = false, theirs = false, save, onClose, onError }: { label: string; send: string; shops: BlueShop[]; from: BlueScheduleInput; own: BlueRecipe[]; /** A new one: it can begin with a recipe. */ fresh?: boolean; /** It came from a settings file as it is. */ theirs?: boolean; save: (input: BlueScheduleInput) => Promise<void>; onClose: () => void; onError: OnError }) {
  const [input, setInput] = useState(from)
  /** The yes to drafts went away with the text it was for. */
  const [taken, setTaken] = useState(false)
  const [busy, setBusy] = useState(false)
  const set = (change: Partial<BlueScheduleInput>): void => {
    const next = change.drafts ? allowDrafts(input, shops) : editSchedule(input, change)
    if (change.drafts !== undefined) setTaken(false)
    else if (input.drafts && !next.drafts) setTaken(true)
    setInput(next)
  }
  const recipes = [...own, ...RECIPES]
  /** Kept off and without drafts, whatever is ticked here (main/blue/owner.ts). */
  const loaded = !theirs && isLoaded(input.task, own, input.recipe, !!input.recipe)
  /** Allowed, but not said yet in which webshop. */
  const where = !loaded && input.drafts && !input.shop
  const ready = !!input.title.trim() && !!input.task.trim() && input.days.length > 0 && !!input.time && !where
  const field = 'mt-1.5 block min-h-11 w-full min-w-0 rounded-xl bg-background px-3 text-read font-normal ring-1 ring-input'
  const name = 'text-sm font-medium'
  // A shop that is not on the list any more stays choosable, so saving does not move the task elsewhere.
  const gone = input.shop && !shops.some((x) => x.slug === input.shop) ? input.shop : null

  return <form aria-label={label} onKeyDown={(e) => { if (e.key === 'Escape') onClose() }} className="flex flex-col gap-4 px-4 py-4 motion-safe:animate-rise"
    onSubmit={(e) => { e.preventDefault(); if (!ready || busy) return; setBusy(true); save(input).then(onClose, onError).finally(() => setBusy(false)) }}>
    {theirs && <p className="text-busy">Betöltött fájlból jött. Olvasd el, mielőtt bekapcsolod: BLUE átírva is úgy kezeli, mint amit más írt.</p>}
    {fresh && <label className={name}>Recept<select value={recipes.find((r) => r.task === input.task)?.id ?? ''} onChange={(e) => { const r = recipes.find((x) => x.id === e.target.value); if (r) set({ recipe: undefined, ...planOf(r, input.shop) }) }} className={field}>
      <option value="">Saját feladat</option>
      {recipes.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
    </select></label>}
    <label className={name}>Cím<input autoFocus maxLength={80} value={input.title} onChange={(e) => set({ title: e.target.value })} className={field} /></label>
    <label className={name}>Feladat<textarea maxLength={2000} rows={4} value={input.task} onChange={(e) => set({ task: e.target.value })} className={cx(field, 'resize-y py-2 leading-6')} /></label>
    {(shops.length > 1 || gone) && <label className={name}>Webshop<select value={input.shop ?? ''} aria-invalid={where} aria-describedby={where ? 'drafts-shop' : undefined} onChange={(e) => set({ shop: e.target.value || null })} className={field}>
      <option value="">{where ? 'Válassz webshopot' : 'Alapértelmezett webshop'}</option>
      {gone && <option value={gone}>{gone}</option>}
      {shops.map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}
    </select></label>}
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className={cx(name, 'mb-1.5 p-0')}>Napok</legend>
      <div className="grid grid-cols-4 gap-1 sm:grid-cols-7">{WEEK.map((w) => {
        const on = input.days.includes(w.day)
        return <button key={w.day} type="button" aria-label={w.name} aria-pressed={on} onClick={() => set({ days: toggleDay(input.days, w.day) })}
          className={cx('flex min-h-11 min-w-0 items-center justify-center rounded-full text-sm', on ? 'bg-primary font-semibold text-primary-foreground' : 'text-muted-foreground ring-1 ring-input ring-inset hover:bg-secondary')}>{w.short}</button>
      })}</div>
    </fieldset>
    <label className={cx(name, 'w-40')}>Időpont<input type="time" required value={input.time} onChange={(e) => set({ time: e.target.value })} className={field} /></label>
    {loaded ? <p role="status" className="text-busy">Ez a szöveg betöltött fájlból jött. Kikapcsolva és a vázlatkészítés engedélye nélkül kerül a listába: olvasd el, és ott kapcsold be.</p> : <div>
      <label className="flex cursor-pointer items-center gap-4">
        <span className="min-w-0 flex-1"><span className="text-read font-medium">Vázlatot is készíthet</span>
          <span id="drafts-note" className="mt-1 block text-muted-foreground">A weboldal vázlatába írhat, és új blogvázlatot menthet. Nem töröl, nem tesz közzé, és mást nem változtat. Az engedély csak {input.drafts && input.shop ? <>erre a szövegre és erre a webshopra szól: <strong dir="auto">{shops.find((s) => s.slug === input.shop)?.name ?? input.shop}</strong>.</> : 'erre a szövegre és egy webshopra szól.'}</span></span>
        <Switch checked={input.drafts} disabled={!input.drafts && !input.shop && !shops.length} aria-label="Vázlatot is készíthet" aria-describedby="drafts-note" onChange={(e) => set({ drafts: e.target.checked })} />
      </label>
      <p id="drafts-shop" role="status" className={taken || where ? 'text-busy' : 'sr-only'}>{where ? 'Válaszd ki fent, melyik webshop vázlatába írhat.' : taken && 'Megváltozott a feladat vagy a webshop, ezért a vázlatkészítést kikapcsoltam. Ha így is megengeded, kapcsold be újra.'}</p>
    </div>}
    <div className="flex flex-wrap justify-end gap-2"><Btn onClick={onClose}>Mégse</Btn><Btn primary type="submit" disabled={!ready || busy}>{send}</Btn></div>
  </form>
}
