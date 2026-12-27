// "Receptek" on the first screen: whole tasks to begin with. A click puts the words into the field and never sends them.
import { useRef, useState, type ReactNode } from 'react'
import { BadgePercent, Bookmark, Boxes, CalendarClock, ChevronDown, FileText, MessageSquareText, Moon, PackageX, Pencil, ShoppingCart, Tag, Trash2, TrendingDown, type LucideIcon } from 'lucide-react'
import type { BlueRecipe } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { Btn, IconBtn, type OnError } from './parts'
import { RECIPES, recipeTitle, type Picked, type ReadyRecipe, type RecipeIcon } from './ready-recipes'

const ICON: Record<RecipeIcon, LucideIcon> = { sale: BadgePercent, stuck: PackageX, evening: Moon, reply: MessageSquareText, stock: Boxes, price: Tag, drop: TrendingDown, buy: ShoppingCart, text: FileText }
/** So many stand there at once; the rest is one click away. */
const SHOWN = 5

export const RECIPE_ROW = 'flex min-h-11 w-full min-w-0 items-start gap-3 rounded-lg px-3 py-2.5 text-left text-sm text-muted-foreground hover:bg-secondary [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0'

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
  const list = useRef<HTMLUListElement>(null)
  const rows: (BlueRecipe | ReadyRecipe)[] = [...own, ...RECIPES]
  const shown = all || open ? rows : rows.slice(0, SHOWN)
  const rest = rows.length - shown.length
  return <ul ref={list} tabIndex={-1} aria-label="Receptek" className="outline-none!">
    {shown.map((r) => <Row key={r.id} recipe={r} disabled={disabled} onPick={onPick} onPlan={onPlan} onGone={() => list.current?.focus()} onError={onError} />)}
    {rest > 0 && <li><button type="button" onClick={() => { setOpen(true); requestAnimationFrame(() => list.current?.children[SHOWN]?.querySelector('button')?.focus()) }} className={cx(RECIPE_ROW, 'hover:text-foreground')}>
      <ChevronDown aria-hidden />Még {rest} recept</button></li>}
    {children}
  </ul>
}

function Row({ recipe: r, disabled, onPick, onPlan, onGone, onError }: { recipe: BlueRecipe | ReadyRecipe; disabled: boolean; onPick: Props['onPick']; onPlan: Props['onPlan']; onGone: () => void; onError: OnError }) {
  const [name, setName] = useState<string | null>(null)
  /** Of a loaded recipe: rewritten and saved, its words are the owner's. */
  const [task, setTask] = useState(r.task)
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const row = useRef<HTMLLIElement>(null)
  const ready = 'icon' in r, loaded = !ready && r.loaded === true
  const Icon = ready ? ICON[r.icon] : Bookmark
  const close = (): void => { setName(null); setSure(false); row.current?.focus() }
  const run = (call: Promise<void>, then: () => void): void => { setBusy(true); call.then(then, onError).finally(() => setBusy(false)) }

  return <li ref={row} tabIndex={-1} className="outline-none!">
    {name !== null ? <form aria-label={`${loaded ? 'Szerkesztés' : 'Átnevezés'}: ${r.title}`} className="flex flex-wrap items-center justify-end gap-2 px-3 py-2" onKeyDown={(e) => { if (e.key === 'Escape') close() }}
      onSubmit={(e) => { e.preventDefault(); if (name.trim() && !busy) run(loaded ? api.blue.recipeEdit(r.id, { title: name, task }) : api.blue.recipeRename(r.id, name), close) }}>
      <input autoFocus aria-label="A recept neve" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className="min-h-11 min-w-0 flex-1 basis-48 rounded-lg bg-card px-3 text-read ring-1 ring-input" />
      {loaded && <><textarea aria-label="A recept szövege" maxLength={2000} rows={6} value={task} onChange={(e) => setTask(e.target.value)} className="w-full min-w-0 basis-full resize-y rounded-lg bg-card px-3 py-2 text-read leading-6 ring-1 ring-input" />
        <p className="min-w-0 flex-1 basis-48 text-muted-foreground">Betöltött fájlból jött. Ha átírod a szövegét és elmented, a sajátod lesz.</p></>}
      <Btn onClick={close}>Mégse</Btn><Btn primary type="submit" disabled={busy || !name.trim() || loaded && !task.trim()}>Mentés</Btn>
    </form> : sure ? <div className="flex flex-wrap items-center justify-end gap-2 px-3 py-2">
      <span className="min-w-0 flex-1 basis-40 text-muted-foreground">Törlöd ezt a receptet: „<span dir="auto">{r.title}</span>”?</span>
      <Btn autoFocus onClick={close}>Mégse</Btn><Btn danger disabled={busy} onClick={() => run(api.blue.recipeRemove(r.id), onGone)}>Igen, törlöm</Btn>
    </div> : <div className={cx('flex items-start justify-end', !ready && 'max-sm:flex-wrap')}>
      <button type="button" disabled={disabled} onClick={() => onPick({ id: r.id, loaded, task: r.task })} className={cx(RECIPE_ROW, !ready && 'max-sm:basis-full')}>
        <Icon aria-hidden /><span className="min-w-0 flex-1"><span dir="auto" className="block text-foreground [overflow-wrap:anywhere]">{r.title}</span>{loaded && <span className="block text-xs font-semibold text-busy">Betöltött fájlból</span>}
          <span dir="auto" className={cx('mt-0.5 block', !ready && 'truncate')}>{ready ? r.about : r.task}</span></span></button>
      <Btn quiet aria-label={`Időzítés: ${r.title}`} title="Időzítés" onClick={() => onPlan(r)} className="flex min-w-11 shrink-0 items-center justify-center gap-2 [&_svg]:size-4"><CalendarClock aria-hidden /><span className="max-sm:hidden">Időzítés</span></Btn>
      {!ready && <><IconBtn label={`${loaded ? 'Szerkesztés' : 'Átnevezés'}: ${r.title}`} onClick={() => { setTask(r.task); setName(r.title) }}><Pencil /></IconBtn><IconBtn label={`Törlés: ${r.title}`} onClick={() => setSure(true)}><Trash2 /></IconBtn></>}
    </div>}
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
    <input autoFocus aria-label="A recept neve" placeholder="A recept neve" maxLength={80} value={name} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} className="min-h-11 min-w-0 flex-1 basis-48 rounded-lg bg-card px-3 text-read ring-1 ring-input" />
    <Btn onClick={close}>Mégse</Btn><Btn primary type="submit" disabled={busy || !name.trim()}>Mentés</Btn>
  </form>
}
