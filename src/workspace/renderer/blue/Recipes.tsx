// "Receptek" on the first screen: whole tasks to begin with. A click puts the words into the field and never sends them.
import { useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { ArrowRight, BadgePercent, Bookmark, Boxes, CalendarClock, ChevronDown, FileText, MessageSquareText, Moon, PackageX, Pencil, ShoppingCart, Tag, Trash2, TrendingDown, type LucideIcon } from 'lucide-react'
import type { BlueRecipe } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { Pill } from './marks'
import { Btn, IconBtn, type OnError } from './parts'
import { groupRecipes, RECIPES, recipeTitle, type Picked, type ReadyRecipe, type RecipeIcon } from './ready-recipes'

const ICON: Record<RecipeIcon, LucideIcon> = { sale: BadgePercent, stuck: PackageX, evening: Moon, reply: MessageSquareText, stock: Boxes, price: Tag, drop: TrendingDown, buy: ShoppingCart, text: FileText }
/** So many stand there at once; the rest is one click away. */
const SHOWN = 5

const ROW = 'group/pick flex min-h-13 w-full min-w-0 items-center gap-3.5 rounded-xl px-3 py-2.5 text-left hover:bg-card [&_svg]:size-4.5 [&_svg]:shrink-0'
/** Only at the row that is pointed at or holds the keyboard; always there where nothing can hover. */
const LATER = 'opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 motion-safe:transition-opacity pointer-coarse:opacity-100 [@media(hover:none)]:opacity-100'

/** A whole row that does one thing: its sign, what it is, a line about it, and the arrow. room: classes that keep the buttons over the row off the words. */
export function PickRow({ icon: Icon, title, about, note, room, cut, ...rest }: { icon: LucideIcon; title: string; about: ReactNode; note?: ReactNode; room?: string; /** The line is a stranger's length: only its beginning. */ cut?: boolean } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title' | 'className'>) {
  return <button type="button" {...rest} className={ROW}>
    <Icon aria-hidden className="text-muted-foreground" />
    <span className={cx('min-w-0 flex-1', room)}><span className="flex min-w-0 flex-wrap items-center gap-x-2 text-read leading-6 text-foreground"><span dir="auto" className="min-w-0 [overflow-wrap:anywhere]">{title}</span>{note}</span>
      <span dir="auto" className={cx('block text-muted-foreground', cut && 'truncate')}>{about}</span></span>
    <ArrowRight aria-hidden className="text-identity-fg motion-safe:transition-transform motion-safe:group-hover/pick:translate-x-0.5" />
  </button>
}

interface Props {
  own: BlueRecipe[]
  /** Everything at once, without "Még n recept". */
  all: boolean
  disabled: boolean
  onPick: (from: Picked) => void
  onPlan: (recipe: BlueRecipe | ReadyRecipe) => void
  onError: OnError
  /** One more row at the end. */
  children?: ReactNode
}
export function Recipes({ own, all, disabled, onPick, onPlan, onError, children }: Props) {
  const [open, setOpen] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const rest = all || open ? 0 : own.length + RECIPES.length - SHOWN
  return <div ref={list} role="group" tabIndex={-1} aria-label="Receptek" className="flex flex-col gap-4 outline-none!">
    {groupRecipes(own, rest > 0 ? SHOWN : undefined).map((g) => <section key={g.title} aria-label={g.title}>
      <h3 className="px-3 pb-1 text-xs font-medium text-muted-foreground">{g.title}</h3>
      <ul className="divide-y divide-border border-y border-border">{g.rows.map((r) => <Row key={r.id} recipe={r} disabled={disabled} onPick={onPick} onPlan={onPlan} onGone={() => list.current?.focus()} onError={onError} />)}</ul>
    </section>)}
    {rest > 0 && <Btn quiet className="-mt-2 self-start" onClick={() => { setOpen(true); requestAnimationFrame(() => list.current?.querySelectorAll('[data-recipe]')[SHOWN]?.querySelector('button')?.focus()) }}>
      <ChevronDown aria-hidden />Még {rest} recept</Btn>}
    {children}
  </div>
}

function Row({ recipe: r, disabled, onPick, onPlan, onGone, onError }: { recipe: BlueRecipe | ReadyRecipe; disabled: boolean; onPick: Props['onPick']; onPlan: Props['onPlan']; onGone: () => void; onError: OnError }) {
  const [name, setName] = useState<string | null>(null)
  /** Of a loaded recipe: rewritten and saved, its words are the owner's. */
  const [task, setTask] = useState(r.task)
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const row = useRef<HTMLLIElement>(null)
  const ready = 'icon' in r, loaded = !ready && r.loaded === true
  const close = (): void => { setName(null); setSure(false); row.current?.focus() }
  const run = (call: Promise<void>, then: () => void): void => { setBusy(true); call.then(then, onError).finally(() => setBusy(false)) }

  return <li ref={row} data-recipe tabIndex={-1} className="group/row relative py-0.5 outline-none!">
    {name !== null ? <form aria-label={`${loaded ? 'Szerkesztés' : 'Átnevezés'}: ${r.title}`} className="flex flex-wrap items-center justify-end gap-2 px-3 py-2" onKeyDown={(e) => { if (e.key === 'Escape') close() }}
      onSubmit={(e) => { e.preventDefault(); if (name.trim() && !busy) run(loaded ? api.blue.recipeEdit(r.id, { title: name, task }) : api.blue.recipeRename(r.id, name), close) }}>
      <input autoFocus aria-label="A recept neve" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className="min-h-11 min-w-0 flex-1 basis-48 rounded-xl bg-card px-3 text-read ring-1 ring-input" />
      {loaded && <><textarea aria-label="A recept szövege" maxLength={2000} rows={6} value={task} onChange={(e) => setTask(e.target.value)} className="w-full min-w-0 basis-full resize-y rounded-xl bg-card px-3 py-2 text-read leading-6 ring-1 ring-input" />
        <p className="min-w-0 flex-1 basis-48 text-muted-foreground">Betöltött fájlból jött. Ha átírod a szövegét és elmented, a sajátod lesz.</p></>}
      <Btn onClick={close}>Mégse</Btn><Btn primary type="submit" disabled={busy || !name.trim() || loaded && !task.trim()}>Mentés</Btn>
    </form> : sure ? <div className="flex flex-wrap items-center justify-end gap-2 px-3 py-2">
      <span className="min-w-0 flex-1 basis-40 text-muted-foreground">Törlöd ezt a receptet: „<span dir="auto">{r.title}</span>”?</span>
      <Btn autoFocus onClick={close}>Mégse</Btn><Btn danger disabled={busy} onClick={() => run(api.blue.recipeRemove(r.id), onGone)}>Igen, törlöm</Btn>
    </div> : <>
      <PickRow disabled={disabled} icon={ready ? ICON[r.icon] : Bookmark} title={r.title} about={ready ? r.about : r.task} cut={!ready} room={ready ? 'pr-12' : 'pr-34'}
        note={loaded && <Pill className="text-busy!">Betöltött fájlból</Pill>} onClick={() => onPick({ id: r.id, loaded, task: r.task })} />
      <div className={cx('absolute top-1/2 right-10 flex -translate-y-1/2', LATER)}>
        <IconBtn label={`Időzítés: ${r.title}`} title="Időzítés" onClick={() => onPlan(r)}><CalendarClock /></IconBtn>
        {!ready && <><IconBtn label={`${loaded ? 'Szerkesztés' : 'Átnevezés'}: ${r.title}`} onClick={() => { setTask(r.task); setName(r.title) }}><Pencil /></IconBtn><IconBtn label={`Törlés: ${r.title}`} onClick={() => setSure(true)}><Trash2 /></IconBtn></>}
      </div>
    </>}
  </li>
}

/** Under the field, while it holds words that are not a recipe yet. */
export function SaveRecipe({ task, picked, onSaved, onError }: { task: string; /** What the field was filled with. */ picked: Picked | null; onSaved: () => void; onError: OnError }) {
  const [name, setName] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  /** The form was closed without saving: the keyboard goes back to the button. */
  const [back, setBack] = useState(false)
  const close = (): void => { setName(null); setBack(true) }
  if (name === null) return <Btn quiet autoFocus={back} onClick={() => setName(recipeTitle(task))} className="flex items-center gap-2 [&_svg]:size-4"><Bookmark aria-hidden />Mentés receptként</Btn>
  return <form aria-label="Mentés receptként" className="flex w-full flex-wrap items-center justify-end gap-2 motion-safe:animate-rise" onKeyDown={(e) => { if (e.key === 'Escape') close() }}
    onSubmit={(e) => { e.preventDefault(); if (!name.trim() || busy) return; setBusy(true); api.blue.recipeAdd({ title: name, task, ...(picked?.loaded ? { from: picked.task } : {}) }).then(() => { setName(null); onSaved() }, onError).finally(() => setBusy(false)) }}>
    <input autoFocus aria-label="A recept neve" placeholder="A recept neve" maxLength={80} value={name} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} className="min-h-11 min-w-0 flex-1 basis-48 rounded-xl bg-card px-3 text-read ring-1 ring-input" />
    <Btn onClick={close}>Mégse</Btn><Btn primary type="submit" disabled={busy || !name.trim()}>Mentés</Btn>
  </form>
}
