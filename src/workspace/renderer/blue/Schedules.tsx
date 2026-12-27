// "Időzített feladatok": tasks at a time. The whole task is shown before the switch that lets it run.
import { useEffect, useRef, useState } from 'react'
import { Check, Plus } from 'lucide-react'
import { spentLine } from '../../spent'
import type { BlueRecipe, BlueRun, BlueSchedule, BlueScheduleInput, BlueShop } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { allowDrafts, NEW_SCHEDULE, WEEK, daysText, editSchedule, scheduleInput, scheduleShop, toggleDay } from './notes'
import { clock, day } from './model'
import { Btn, Part, Switch, type OnError } from './parts'
import { isLoaded, planOf, RECIPES } from './ready-recipes'
import { lastRunOf } from './Spent'

export function Schedules({ list, own, plan, shops, runs, onError }: { list: BlueSchedule[]; runs: BlueRun[]; own: BlueRecipe[]; /** Filled in already: „Időzítés” at a recipe. */ plan: BlueScheduleInput | null; shops: BlueShop[]; onError: OnError }) {
  const heading = useRef<HTMLHeadingElement>(null)
  /** What the form of a new one begins with, while it is open. */
  const [adding, setAdding] = useState(plan)
  // The form stands far down on the page: its owner came for it alone.
  useEffect(() => { if (plan) heading.current?.scrollIntoView() }, [plan])
  return <Part id="schedules" headingRef={heading} title="Időzített feladatok" note="Ilyenkor nem ülsz a gépnél, ezért BLUE csak körülnéz és javasol. Amelyik feladatnál megengeded, ott vázlatot is készíthet. Akkor fut, ha az app be van kapcsolva.">
    {list.length > 0 ? <ul className="mt-2 divide-y divide-border">{list.map((s) => <Schedule key={s.id} schedule={s} last={lastRunOf(s, runs)} own={own} shops={shops} onGone={() => heading.current?.focus()} onError={onError} />)}</ul>
      : !adding && <p className="mt-3 text-muted-foreground">Még nincs időzített feladat.</p>}
    {adding ? <Form label="Új időzített feladat" send="Hozzáadás" shops={shops} from={adding} own={own} fresh save={(input) => api.blue.scheduleAdd(input)} onClose={() => { setAdding(null); heading.current?.focus() }} onError={onError} />
      : <Btn onClick={() => setAdding(NEW_SCHEDULE)} className="mt-3"><Plus aria-hidden />Új feladat</Btn>}
  </Part>
}

function Schedule({ schedule: s, last, own, shops, onGone, onError }: { schedule: BlueSchedule; last: BlueRun | undefined; own: BlueRecipe[]; shops: BlueShop[]; onGone: () => void; onError: OnError }) {
  const [editing, setEditing] = useState(false)
  const [sure, setSure] = useState(false)
  const row = useRef<HTMLLIElement>(null)
  const close = (): void => { setEditing(false); setSure(false); row.current?.focus() }
  const shop = scheduleShop(s.shop, shops)

  return <li ref={row} tabIndex={-1} className={cx('py-3 outline-none!', s.by === 'blue' && !s.on && 'border-l-2 border-identity pl-3')}>
    {editing ? <Form label={`Szerkesztés: ${s.title}`} send="Mentés" shops={shops} from={scheduleInput(s)} own={own} theirs={s.loaded} save={(input) => api.blue.scheduleEdit(s.id, input)} onClose={close} onError={onError} /> : <>
      {s.by === 'blue' && <p className="text-xs font-semibold text-identity-fg">BLUE javaslata{!s.on && ' · bekapcsolásig nem fut'}</p>}
      {s.loaded && <p className="text-xs font-semibold text-busy">Betöltött fájlból{!s.on && ' · bekapcsolásig nem fut'}</p>}
      <h3 dir="auto" className="font-medium">{s.title}</h3>
      <p className="text-xs text-muted-foreground">{daysText(s.days)}, {s.time}{shop && <> · <span dir="auto">{shop}</span></>}{s.drafts && ' · vázlatot is készíthet'}{s.lastAt && ` · legutóbb: ${day(s.lastAt)} ${clock(s.lastAt)}`}{last && ` · ${spentLine(last.spent)}`}</p>
      <p dir="auto" className="mt-1 whitespace-pre-wrap text-muted-foreground select-text">{s.task}</p>
      <div className="mt-1 flex flex-wrap items-center justify-end gap-2">
        <label className="mr-auto flex min-h-11 cursor-pointer items-center gap-3">
          <Switch className="mt-0!" checked={s.on} aria-label={`Bekapcsolva: ${s.title}`} onChange={(e) => void api.blue.scheduleTurn(s.id, e.target.checked).catch(onError)} />
          <span aria-hidden>{s.on ? 'Bekapcsolva' : 'Kikapcsolva'}</span>
        </label>
        {sure ? <><span className="text-muted-foreground">Biztosan törlöd?</span><Btn autoFocus onClick={close}>Mégse</Btn><Btn danger onClick={() => void api.blue.scheduleRemove(s.id).then(onGone, onError)}>Igen, törlöm</Btn></>
          : <span className="flex gap-1"><Btn quiet onClick={() => setEditing(true)}>Szerkesztés</Btn><Btn quiet onClick={() => setSure(true)}>Törlés</Btn></span>}
      </div>
    </>}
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
  const field = 'mt-1 block min-h-11 w-full min-w-0 rounded-lg bg-card px-3 text-read ring-1 ring-input'
  // A shop that is not on the list any more stays choosable, so saving does not move the task elsewhere.
  const gone = input.shop && !shops.some((x) => x.slug === input.shop) ? input.shop : null

  return <form aria-label={label} onKeyDown={(e) => { if (e.key === 'Escape') onClose() }} className="mt-3 flex flex-col gap-3 motion-safe:animate-rise"
    onSubmit={(e) => { e.preventDefault(); if (!ready || busy) return; setBusy(true); save(input).then(onClose, onError).finally(() => setBusy(false)) }}>
    {theirs && <p className="text-busy">Betöltött fájlból jött. Olvasd el, mielőtt bekapcsolod: BLUE átírva is úgy kezeli, mint amit más írt.</p>}
    {fresh && <label>Recept<select value={recipes.find((r) => r.task === input.task)?.id ?? ''} onChange={(e) => { const r = recipes.find((x) => x.id === e.target.value); if (r) set({ recipe: undefined, ...planOf(r, input.shop) }) }} className={field}>
      <option value="">Saját feladat</option>
      {recipes.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
    </select></label>}
    <label>Cím<input autoFocus maxLength={80} value={input.title} onChange={(e) => set({ title: e.target.value })} className={field} /></label>
    <label>Feladat<textarea maxLength={2000} rows={4} value={input.task} onChange={(e) => set({ task: e.target.value })} className={cx(field, 'resize-y py-2 leading-6')} /></label>
    {(shops.length > 1 || gone) && <label>Webshop<select value={input.shop ?? ''} aria-invalid={where} aria-describedby={where ? 'drafts-shop' : undefined} onChange={(e) => set({ shop: e.target.value || null })} className={field}>
      <option value="">{where ? 'Válassz webshopot' : 'Alapértelmezett webshop'}</option>
      {gone && <option value={gone}>{gone}</option>}
      {shops.map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}
    </select></label>}
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-1 p-0">Napok</legend>
      <div className="grid grid-cols-4 gap-1 sm:grid-cols-7">{WEEK.map((w) => {
        const on = input.days.includes(w.day)
        return <button key={w.day} type="button" aria-label={w.name} aria-pressed={on} onClick={() => set({ days: toggleDay(input.days, w.day) })}
          className={cx('flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-md ring-1', on ? 'bg-accent font-semibold ring-foreground/40' : 'text-muted-foreground ring-input hover:bg-secondary')}>{on && <Check aria-hidden className="size-3.5 shrink-0" />}{w.short}</button>
      })}</div>
    </fieldset>
    <label className="w-40">Időpont<input type="time" required value={input.time} onChange={(e) => set({ time: e.target.value })} className={field} /></label>
    {loaded ? <p role="status" className="text-busy">Ez a szöveg betöltött fájlból jött. Kikapcsolva és a vázlatkészítés engedélye nélkül kerül a listába: olvasd el, és ott kapcsold be.</p> : <div>
      <label className="flex cursor-pointer items-start gap-4 py-2">
        <span className="min-w-0 flex-1"><span className="font-medium">Vázlatot is készíthet</span>
          <span id="drafts-note" className="mt-1 block text-muted-foreground">A weboldal vázlatába írhat, és új blogvázlatot menthet. Nem töröl, nem tesz közzé, és mást nem változtat. Az engedély csak {input.drafts && input.shop ? <>erre a szövegre és erre a webshopra szól: <strong dir="auto">{shops.find((s) => s.slug === input.shop)?.name ?? input.shop}</strong>.</> : 'erre a szövegre és egy webshopra szól.'}</span></span>
        <Switch checked={input.drafts} disabled={!input.drafts && !input.shop && !shops.length} aria-label="Vázlatot is készíthet" aria-describedby="drafts-note" onChange={(e) => set({ drafts: e.target.checked })} />
      </label>
      <p id="drafts-shop" role="status" className={taken || where ? 'text-busy' : 'sr-only'}>{where ? 'Válaszd ki fent, melyik webshop vázlatába írhat.' : taken && 'Megváltozott a feladat vagy a webshop, ezért a vázlatkészítést kikapcsoltam. Ha így is megengeded, kapcsold be újra.'}</p>
    </div>}
    <div className="flex flex-wrap justify-end gap-2"><Btn onClick={onClose}>Mégse</Btn><Btn primary type="submit" disabled={!ready || busy}>{send}</Btn></div>
  </form>
}
