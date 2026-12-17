import { useLayoutEffect, useRef, useState } from 'react'
import { MousePointerClick, RefreshCw, Smartphone, X } from 'lucide-react'
import type { PickedElement, PreviewBounds, PreviewState } from '../../types'
import { Button, IconButton, cx } from '../shell/ui'
import { normalizeLocalUrl } from './model'

const FIELD = 'h-8 min-w-0 flex-1 rounded-md bg-background px-2.5 ring-1 ring-input outline-none placeholder:text-muted-foreground focus:ring-ring'

/** The page is a native view above this panel: only its place is drawn here. */
export function PreviewPanel({ url, suggestions, state, picked, canSend, hidden, onOpen, onReload, onPick, onSend, onCancelPick, onClose, onPlace }: {
  url: string | null; suggestions: readonly string[]; state: PreviewState | null; picked: PickedElement | null; canSend: boolean; hidden: boolean
  onOpen: (url: string) => void; onReload: () => void; onPick: (on: boolean) => void; onSend: (wish: string) => void
  onCancelPick: () => void; onClose: () => void; onPlace: (bounds: PreviewBounds | null) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [wish, setWish] = useState('')
  const [mobile, setMobile] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const area = useRef<HTMLDivElement>(null)
  const place = useRef(onPlace)
  place.current = onPlace
  const visible = !!url && !hidden && !state?.error

  useLayoutEffect(() => {
    const el = area.current
    if (!visible || !el) return place.current(null)
    const report = (): void => {
      const r = el.getBoundingClientRect()
      place.current({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) })
    }
    report()
    const observer = new ResizeObserver(report)
    observer.observe(el)
    window.addEventListener('resize', report)
    return () => { observer.disconnect(); window.removeEventListener('resize', report); place.current(null) }
  }, [visible, mobile])

  return <aside aria-label="Előnézet" className="flex w-[46%] min-w-[320px] shrink-0 flex-col border-l border-border bg-card">
    <form className="flex h-10 shrink-0 items-center gap-0.5 border-b border-border px-2" onSubmit={(e) => {
      e.preventDefault()
      const next = normalizeLocalUrl(draft ?? url ?? '')
      setInvalid(!next)
      if (next) { setDraft(null); onOpen(next) }
    }}>
      <input value={draft ?? (state?.url || url || '')} onChange={(e) => setDraft(e.target.value)} aria-label="Előnézet címe" placeholder="localhost:5173" spellCheck={false} className={cx(FIELD, 'mr-1 h-7')} />
      <IconButton label="Újratöltés" disabled={!url} onClick={onReload}><RefreshCw className={cx(state?.loading && 'animate-spin')} /></IconButton>
      <IconButton label="Mobilnézet" aria-pressed={mobile} active={mobile} onClick={() => setMobile(!mobile)}><Smartphone /></IconButton>
      <IconButton label="Elem kijelölése" aria-pressed={!!state?.picking} active={state?.picking} disabled={!visible} onClick={() => onPick(!state?.picking)}><MousePointerClick /></IconButton>
      <IconButton label="Előnézet bezárása" onClick={onClose}><X /></IconButton>
    </form>
    {invalid && <p role="alert" className="px-3 py-2 text-destructive">Csak a saját gépeden futó oldal nyitható meg.</p>}
    {url && state?.error && <p role="alert" className="px-3 py-2 text-destructive">{state.error}</p>}
    {url ? <div className="flex min-h-0 flex-1 justify-center bg-background"><div ref={area} className="h-full max-w-full" style={{ width: mobile ? 390 : '100%' }} /></div>
      : <div className="m-auto max-w-xs p-6 text-center">
        <p className="mb-4 text-muted-foreground">Indítsd el a fejlesztői szervert egy terminálban, és itt megjelenik az oldal.</p>
        <div className="flex flex-col gap-2">{suggestions.map((s) => <Button key={s} primary onClick={() => onOpen(s)}><span className="truncate">{s}</span></Button>)}</div>
      </div>}
    {picked && <form className="shrink-0 border-t border-border p-3" onSubmit={(e) => { e.preventDefault(); if (wish.trim() && canSend) { onSend(wish.trim()); setWish('') } }}>
      <p className="mb-2 truncate text-muted-foreground">Kijelölve: {picked.tag}{picked.text && ` „${picked.text}”`}</p>
      <div className="flex gap-2">
        <input autoFocus value={wish} onChange={(e) => setWish(e.target.value)} aria-label="Mi változzon?" placeholder="például: legyen nagyobb és zöld" className={FIELD} />
        <Button type="submit" primary disabled={!wish.trim() || !canSend}>Átadás az ügynöknek</Button>
        <Button onClick={onCancelPick}>Mégse</Button>
      </div>
      <p className="mt-2 text-2xs text-muted-foreground">{canSend ? 'A kérés bekerül az ügynök mezőjébe. Entert te nyomsz.' : 'Ehhez futó Claude Code vagy Codex kell, amely épp nem vár válaszra.'}</p>
    </form>}
  </aside>
}
