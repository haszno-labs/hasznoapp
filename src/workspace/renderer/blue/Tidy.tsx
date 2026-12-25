// Browser spaces whose agent is gone: the owner marks what may be closed. Nothing is closed without the button.
import { useEffect, useState } from 'react'
import { AppWindow, TriangleAlert } from 'lucide-react'
import type { BlueTidy, BlueTidyItem } from '../../types'
import { api } from '../api'
import { ageOf } from './tidyText'
import { Btn, type OnError } from './parts'

/** The list leaves the screen while an ask is up, and the owner's marks must still stand when it is back. */
let left: { first: Set<string>; clicked: Record<string, boolean> } | null = null

export function Tidy({ tidy, onError }: { tidy: BlueTidy; onError: OnError }) {
  const { items, unknown, result } = tidy
  /** One that arrives later is not chosen: it could slip in right before the click. */
  const [before] = useState(() => left && items.some((x) => left!.first.has(x.id) || x.id in left!.clicked) ? left : { first: new Set(items.map((x) => x.id)), clicked: {} })
  const { first } = before
  /** What the owner has clicked; the rest stands as proposed: chosen only without a mark. */
  const [clicked, setClicked] = useState(before.clicked)
  useEffect(() => { left = { first, clicked } }, [first, clicked])
  const [busy, setBusy] = useState(false)
  const chosen = (x: BlueTidyItem): boolean => clicked[x.id] ?? (first.has(x.id) && x.marks.length === 0)
  const ids = items.filter(chosen).map((x) => x.id)
  const act = (work: Promise<void>): void => { setBusy(true); void work.catch(onError).finally(() => setBusy(false)) }

  return <section aria-labelledby="tidy-title" className="flex max-h-[48vh] min-h-0 shrink-0 flex-col rounded-xl bg-card ring-1 ring-border [overflow-wrap:anywhere]">
    <header className="flex shrink-0 items-start gap-3 px-4 pt-3 pb-2">
      <AppWindow aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <h2 id="tidy-title" className="font-semibold">{items.length ? `${items.length} böngészőfelület maradt gazda nélkül` : 'Böngészőfelületek'}</h2>
        {items.length > 0 && <p className="text-xs text-muted-foreground">Az ügynökük már nem fut. A nyitott lapok memóriát foglalnak.</p>}
      </div>
    </header>
    <div className="min-h-0 overflow-y-auto px-4">
      {result && <div role="status" className="mb-2 flex items-start gap-3 rounded-lg bg-background px-3 py-2">
        <div className="min-w-0 flex-1 self-center">
          {result.closed.length > 0 && <p>Bezárva: {result.closed.join(', ')}</p>}
          {result.kept.map((k, i) => <p key={i} className="text-busy">Nyitva maradt: {k.name}, {k.why}.</p>)}
        </div>
        <Btn quiet onClick={() => act(api.blue.tidySeen())}>Rendben</Btn>
      </div>}
      {items.length > 0 && <ul className="divide-y divide-border">{items.map((x) => <li key={x.id}>
        <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2.5">
          <input type="checkbox" checked={chosen(x)} disabled={busy} onChange={(e) => { const on = e.target.checked; setClicked((c) => ({ ...c, [x.id]: on })) }} className="mt-0.5 size-5 shrink-0 accent-brand" />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3"><bdi className="font-medium">{x.name}</bdi><span className="text-xs text-muted-foreground">{ageOf(x.since, Date.now())}</span></span>
            <span className="block text-sm"><bdi>{x.page}</bdi>{x.title && <span className="text-muted-foreground"> · <bdi>{x.title}</bdi></span>}{x.tabs > 1 && <span className="text-muted-foreground"> · {x.tabs} lap</span>}</span>
            <span className="block text-xs text-muted-foreground">{x.why}</span>
            {x.marks.length > 0 && <span className="mt-1 flex items-start gap-1.5 text-xs text-busy"><TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" />{x.marks.join(' · ')}</span>}
          </span>
        </label>
      </li>)}</ul>}
      {items.length > 0 && unknown.length > 0 && <details className="border-t border-border text-xs text-muted-foreground">
        <summary className="flex min-h-11 cursor-pointer items-center">{unknown.length} másiknál nem tudni, kié, ezért nyitva marad</summary>
        <ul className="flex flex-col gap-2 pb-3">{unknown.map((x, i) => <li key={i}><bdi className="text-foreground">{x.name}</bdi> · {x.page}<br />{x.why}</li>)}</ul>
      </details>}
    </div>
    {items.length > 0 && <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-2">
      <p className="min-w-[160px] flex-1 text-xs text-muted-foreground">Csak az záródik be, amit kijelölsz.</p>
      <Btn disabled={busy} title="Egy napig nem kérdezem újra" onClick={() => act(api.blue.tidyDismiss(items.map((x) => x.id)))}>Maradjon mind</Btn>
      <Btn primary disabled={busy || !ids.length} onClick={() => act(api.blue.tidyClose(ids))}>{busy ? 'Egy pillanat…' : `Bezárás (${ids.length})`}</Btn>
    </footer>}
  </section>
}
