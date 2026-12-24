// What a run changed: the actions under the answer, the pictures before and after, and the way back.
import { useEffect, useState } from 'react'
import { ChevronsLeftRight, ExternalLink, Images, Undo2 } from 'lucide-react'
import type { BluePictures, BlueRun } from '../../types'
import { api } from '../api'
import { Modal, cx, errorText } from '../shell/ui'
import { changedPages, hasChanges, pageName } from './model'
import { Btn, type OnError } from './parts'

export const UNDONE = 'Visszavontad, a vázlat a korábbi állapotában van.'

/** An earlier run's "Mi változott?" button and its dialog. */
export function Changes({ run, canUndo, onError }: { run: BlueRun; canUndo: boolean; onError: OnError }) {
  const [open, setOpen] = useState(false)
  if (!hasChanges(run)) return null
  if (run.draft!.undone) return <p className="px-3 text-muted-foreground">{UNDONE}</p>
  return <>
    <Btn quiet onClick={() => setOpen(true)}><Images aria-hidden />Mi változott?</Btn>
    {open && <Modal label="Mi változott?" onClose={() => setOpen(false)} className="mt-[6vh]! w-[min(1240px,95vw)]">
      <div className="flex h-[84vh] flex-col"><Compare run={run} canUndo={canUndo} onClose={() => setOpen(false)} onError={onError} /></div></Modal>}
  </>
}

/** Under BLUE's final answer. */
export function ResultActions({ run, onLook, onError }: { run: BlueRun; onLook: (undo: boolean) => void; onError: OnError }) {
  if (!hasChanges(run)) return null
  if (run.draft!.undone) return <p className="w-full pl-3 text-muted-foreground">{UNDONE}</p>
  return <>
    <Btn quiet onClick={() => onLook(false)}><Images aria-hidden />Mi változott?</Btn>
    <Btn quiet onClick={() => onLook(true)}><Undo2 aria-hidden />Visszavonás…</Btn>
    <Btn primary onClick={() => void api.blue.openEditor().catch(onError)} className="ml-auto"><ExternalLink aria-hidden />Megnyitom a szerkesztőben</Btn>
  </>
}

export function Compare({ run, askUndo = false, canUndo, onClose, onError }: { run: BlueRun; askUndo?: boolean; canUndo: boolean; onClose?: () => void; onError: OnError }) {
  const pages = changedPages(run)
  const [page, setPage] = useState(pages[0])
  const [size, setSize] = useState<keyof BluePictures>('desktop')
  const [view, setView] = useState<'slider' | 'sides'>('slider')
  const [shots, setShots] = useState<Record<string, { before: BluePictures; after: BluePictures } | string>>({})
  const [sure, setSure] = useState(askUndo)
  const [busy, setBusy] = useState(false)
  const now = shots[page]
  useEffect(() => {
    if (now) return
    let mounted = true
    const keep = (v: { before: BluePictures; after: BluePictures } | string): void => { if (mounted) setShots((s) => ({ ...s, [page]: v })) }
    api.blue.pictures(run.id, page).then(keep, (err: unknown) => keep(errorText(err)))
    return () => { mounted = false }
  }, [page]) // eslint-disable-line react-hooks/exhaustive-deps
  const undo = (): void => { setBusy(true); api.blue.undo(run.id).then(onClose, onError).finally(() => setBusy(false)) }
  const tab = (on: boolean): string => cx('min-h-11 min-w-11 rounded-md px-3', on ? 'bg-secondary font-medium' : 'text-muted-foreground hover:text-foreground')
  const pair = typeof now === 'object' && now.before[size] && now.after[size] ? { before: now.before[size]!, after: now.after[size]! } : null
  return <>
    <header className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border p-2">
      <h2 className="mx-2 font-semibold">Mi változott?</h2>
      {pages.map((p) => <button key={p} type="button" aria-pressed={p === page} onClick={() => setPage(p)} className={tab(p === page)}>{pageName(p)}</button>)}
      <span className="ml-auto flex flex-wrap gap-1">{([['desktop', 'Asztali'], ['phone', 'Telefon']] as const).map(([k, label]) => <button key={k} type="button" aria-pressed={k === size} onClick={() => setSize(k)} className={tab(k === size)}>{label}</button>)}
        {onClose && <Btn onClick={onClose}>Bezárás</Btn>}</span>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      {now === undefined ? <p role="status" className="text-muted-foreground">Készülnek a képek…</p>
        : typeof now === 'string' ? <p className="text-muted-foreground">Most nem sikerült képet készíteni. Lépj be az appban a webshop fiókjával, vagy nézd meg a szerkesztőben.</p>
          : <>
            {pair && <div role="group" aria-label="Összehasonlítás módja" className="mb-3 flex flex-wrap justify-center gap-1">{([['slider', 'Csúszka'], ['sides', 'Egymás mellett']] as const).map(([k, label]) => <button key={k} type="button" aria-pressed={k === view} onClick={() => setView(k)} className={tab(k === view)}>{label}</button>)}</div>}
            {pair && view === 'slider' ? <Slider key={`${page}-${size}`} before={pair.before} after={pair.after} name={pageName(page)} phone={size === 'phone'} />
              : <div className="grid gap-4 md:grid-cols-2">{([['Előtte', now.before], ['Utána', now.after]] as const).map(([label, p]) => <figure key={label} className="m-0 min-w-0">
                <figcaption className="mb-2 font-medium">{label}</figcaption>
                {p[size] ? <img src={`data:image/jpeg;base64,${p[size]}`} alt={`${pageName(page)}, ${label.toLowerCase()}`} className={cx('w-full rounded-lg ring-1 ring-border', size === 'phone' && 'mx-auto max-w-[375px]')} />
                  : <p className="rounded-lg p-4 text-muted-foreground ring-1 ring-border">{label === 'Előtte' ? 'Ez az oldal korábban nem volt meg.' : 'Erről nincs kép.'}</p>}</figure>)}</div>}
          </>}
    </div>
    <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border p-3">
      <p className="min-w-[200px] flex-1 text-muted-foreground">{!canUndo ? 'Amíg BLUE dolgozik a vázlaton, nem lehet visszavonni.' : sure ? 'Minden visszaáll a csapat indulása előttire, az is, amit közben te mentettél a vázlatba. Biztos?' : 'A visszavonás a vázlatot állítja vissza. Amit már közzétettél, azt nem változtatja meg.'}</p>
      {canUndo && sure ? <><Btn onClick={() => setSure(false)}>Mégse</Btn><Btn danger disabled={busy} onClick={undo}>Igen, visszavonom</Btn></>
        : <>{canUndo && <Btn onClick={() => setSure(true)}>Visszavonom</Btn>}<Btn primary onClick={() => { onClose?.(); void api.blue.openEditor().catch(onError) }}>Jó lett, megnyitom a szerkesztőben</Btn></>}
    </footer>
  </>
}

/** Both pictures in one place: left of the line is how it was, right of it how it is. A native range does the pointer, touch and keys. */
function Slider({ before, after, name, phone }: { before: string; after: string; name: string; phone: boolean }) {
  const [at, setAt] = useState(50)
  const picture = 'col-start-1 row-start-1 w-full self-start'
  const label = 'pointer-events-none absolute top-2 rounded-md bg-background/85 px-2 py-1 text-xs font-medium'
  return <div className={cx('relative mx-auto grid overflow-clip rounded-lg ring-1 ring-border', phone && 'max-w-[375px]')}>
    <img src={`data:image/jpeg;base64,${after}`} alt={`${name}, utána`} className={picture} />
    {/* As tall as the taller picture, so nothing of the new page shows through under a shorter old one. */}
    <div className="col-start-1 row-start-1 bg-background" style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }}><img src={`data:image/jpeg;base64,${before}`} alt={`${name}, előtte`} className="block w-full" /></div>
    <span aria-hidden className={cx(label, 'left-2')}>Előtte</span><span aria-hidden className={cx(label, 'right-2')}>Utána</span>
    <input type="range" min={0} max={100} step={2} value={at} onChange={(e) => setAt(Number(e.target.value))} aria-label={`Előtte és utána: ${name}`} aria-valuetext={`Előtte ${at}%, utána ${100 - at}%`}
      className="peer absolute inset-0 size-full cursor-ew-resize touch-pan-y appearance-none opacity-0 [&::-webkit-slider-thumb]:h-11 [&::-webkit-slider-thumb]:w-px [&::-webkit-slider-thumb]:appearance-none" />
    <div aria-hidden className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground peer-focus-visible:bg-identity-fg peer-focus-visible:[&>span]:ring-4" style={{ left: `${at}%` }}>
      {/* Stays in sight while a tall picture is scrolled. */}
      <span className="sticky top-24 mt-16 -ml-[21px] grid size-11 place-items-center rounded-full bg-foreground text-background shadow-floating ring-identity-fg"><ChevronsLeftRight className="size-5" /></span>
    </div>
  </div>
}
