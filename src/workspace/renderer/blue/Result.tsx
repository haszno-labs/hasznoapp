// What a run changed: the result card, the pictures before and after, and the way back.
import { useEffect, useState } from 'react'
import { Check, ExternalLink, Images, Undo2 } from 'lucide-react'
import type { BluePictures, BlueRun } from '../../types'
import { api } from '../api'
import { Modal, cx, errorText } from '../shell/ui'
import { changedPages, pageName } from './model'
import { Btn, type OnError } from './parts'

const hasChanges = (run: BlueRun): boolean => !!run.draft?.after && run.draft.after !== run.draft.before
const UNDONE = 'Visszavontad, a vázlat a korábbi állapotában van.'

/** The "Mi változott?" button and its dialog; with undo, also a shortcut straight to the question. */
export function Changes({ run, undo, onError, className }: { run: BlueRun; undo?: boolean; onError: OnError; className?: string }) {
  const [open, setOpen] = useState<'look' | 'undo' | null>(null)
  if (!hasChanges(run)) return null
  if (run.draft!.undone) return <p className={cx('text-muted-foreground', className)}>{UNDONE}</p>
  return <div className={cx('flex flex-wrap gap-2', className)}>
    <Btn onClick={() => setOpen('look')}><Images aria-hidden />Mi változott?</Btn>
    {undo && <Btn onClick={() => setOpen('undo')}><Undo2 aria-hidden />Visszavonás…</Btn>}
    {open && <Modal label="Mi változott?" onClose={() => setOpen(null)} className="mt-[6vh]! w-[min(1240px,95vw)]">
      <div className="flex h-[84vh] flex-col"><Compare run={run} askUndo={open === 'undo'} onClose={() => setOpen(null)} onError={onError} /></div></Modal>}
  </div>
}

export function ResultCard({ run, onError }: { run: BlueRun; onError: OnError }) {
  const changed = hasChanges(run) && !run.draft!.undone
  return <section aria-label="Eredmény" className="rounded-xl bg-card p-4 ring-1 ring-ok/40 motion-safe:animate-rise">
    <h2 className="flex items-center gap-2 text-base font-semibold"><Check aria-hidden className="size-5 text-ok" />{run.survey ? 'Átnézte a webshopod' : 'Elkészült'}</h2>
    {run.summary && <p dir="auto" className="mt-2 whitespace-pre-wrap select-text [overflow-wrap:anywhere]">{run.summary}</p>}
    {changed && <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
      <span className="mr-1 text-muted-foreground">A vázlatban módosult:</span>
      {changedPages(run).map((p) => <span key={p} className="rounded-md bg-secondary px-2 py-0.5">{pageName(p)}</span>)}
    </div>}
    <Changes run={run} undo onError={onError} className="mt-3" />
    {changed && <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
      <Btn primary onClick={() => void api.blue.openEditor().catch(onError)}><ExternalLink aria-hidden />Megnyitom a szerkesztőben</Btn>
      <p className="text-xs text-muted-foreground">Ez még csak vázlat.</p>
    </div>}
  </section>
}

function Compare({ run, askUndo, onClose, onError }: { run: BlueRun; askUndo: boolean; onClose: () => void; onError: OnError }) {
  const pages = changedPages(run)
  const [page, setPage] = useState(pages[0])
  const [size, setSize] = useState<keyof BluePictures>('desktop')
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
  const tab = (on: boolean): string => cx('min-h-11 rounded-md px-3', on ? 'bg-secondary font-medium' : 'text-muted-foreground hover:text-foreground')
  return <>
    <header className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border p-2">
      <h2 className="mx-2 font-semibold">Mi változott?</h2>
      {pages.map((p) => <button key={p} type="button" aria-pressed={p === page} onClick={() => setPage(p)} className={tab(p === page)}>{pageName(p)}</button>)}
      <span className="ml-auto flex gap-1">{([['desktop', 'Asztali'], ['phone', 'Telefon']] as const).map(([k, label]) => <button key={k} type="button" aria-pressed={k === size} onClick={() => setSize(k)} className={tab(k === size)}>{label}</button>)}
        <Btn onClick={onClose}>Bezárás</Btn></span>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      {now === undefined ? <p role="status" className="text-muted-foreground">Készülnek a képek…</p>
        : typeof now === 'string' ? <p className="text-muted-foreground">Most nem sikerült képet készíteni. Lépj be az appban a webshop fiókjával, vagy nézd meg a szerkesztőben.</p>
          : <div className="grid gap-4 sm:grid-cols-2">{([['Előtte', now.before], ['Utána', now.after]] as const).map(([label, p]) => <figure key={label} className="m-0 min-w-0">
            <figcaption className="mb-2 font-medium">{label}</figcaption>
            {p[size] ? <img src={`data:image/jpeg;base64,${p[size]}`} alt={`${pageName(page)}, ${label.toLowerCase()}`} className={cx('w-full rounded-lg ring-1 ring-border', size === 'phone' && 'mx-auto max-w-[375px]')} />
              : <p className="rounded-lg bg-card p-4 text-muted-foreground ring-1 ring-border">{label === 'Előtte' ? 'Ez az oldal korábban nem volt meg.' : 'Erről nincs kép.'}</p>}</figure>)}</div>}
    </div>
    <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border p-3">
      <p className="min-w-[200px] flex-1 text-muted-foreground">{sure ? 'Minden visszaáll a csapat indulása előttire, az is, amit közben te mentettél a vázlatba. Biztos?' : 'A visszavonás a vázlatot állítja vissza. Amit már közzétettél, azt nem változtatja meg.'}</p>
      {sure ? <><Btn onClick={() => setSure(false)}>Mégse</Btn><Btn danger disabled={busy} onClick={undo}>Igen, visszavonom</Btn></>
        : <><Btn onClick={() => setSure(true)}>Visszavonom</Btn><Btn primary onClick={() => { onClose(); void api.blue.openEditor().catch(onError) }}>Jó lett, megnyitom a szerkesztőben</Btn></>}
    </footer>
  </>
}
