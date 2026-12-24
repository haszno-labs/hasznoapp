// What a run changed: the actions under the answer, the pictures before and after, and the way back.
import { useEffect, useState } from 'react'
import { ExternalLink, Images, Undo2 } from 'lucide-react'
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
          : <div className="grid gap-4 md:grid-cols-2">{([['Előtte', now.before], ['Utána', now.after]] as const).map(([label, p]) => <figure key={label} className="m-0 min-w-0">
            <figcaption className="mb-2 font-medium">{label}</figcaption>
            {p[size] ? <img src={`data:image/jpeg;base64,${p[size]}`} alt={`${pageName(page)}, ${label.toLowerCase()}`} className={cx('w-full rounded-lg ring-1 ring-border', size === 'phone' && 'mx-auto max-w-[375px]')} />
              : <p className="rounded-lg p-4 text-muted-foreground ring-1 ring-border">{label === 'Előtte' ? 'Ez az oldal korábban nem volt meg.' : 'Erről nincs kép.'}</p>}</figure>)}</div>}
    </div>
    <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border p-3">
      <p className="min-w-[200px] flex-1 text-muted-foreground">{!canUndo ? 'Amíg BLUE dolgozik a vázlaton, nem lehet visszavonni.' : sure ? 'Minden visszaáll a csapat indulása előttire, az is, amit közben te mentettél a vázlatba. Biztos?' : 'A visszavonás a vázlatot állítja vissza. Amit már közzétettél, azt nem változtatja meg.'}</p>
      {canUndo && sure ? <><Btn onClick={() => setSure(false)}>Mégse</Btn><Btn danger disabled={busy} onClick={undo}>Igen, visszavonom</Btn></>
        : <>{canUndo && <Btn onClick={() => setSure(true)}>Visszavonom</Btn>}<Btn primary onClick={() => { onClose?.(); void api.blue.openEditor().catch(onError) }}>Jó lett, megnyitom a szerkesztőben</Btn></>}
    </footer>
  </>
}
