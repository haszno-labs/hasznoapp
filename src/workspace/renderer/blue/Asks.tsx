// What waits for the owner's yes, pinned above the composer: one card at a time, so the buttons always belong to what is read.
import { useEffect, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import type { BlueAsk } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { clock } from './model'
import { Btn, type OnError } from './parts'

export function Asks({ asks, onError }: { asks: BlueAsk[]; onError: OnError }) {
  const ask = asks[0]
  return <div aria-live="polite" className="flex min-h-0 flex-col">
    {ask && <AskCard key={ask.id} ask={ask} more={asks.length - 1} onError={onError} />}
  </div>
}

function AskCard({ ask, more, onError }: { ask: BlueAsk; more: number; onError: OnError }) {
  // The next card appears where the last one was: a double click must not answer it unread.
  const [armed, setArmed] = useState(false)
  const [sent, setSent] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setArmed(true), 600)
    return () => window.clearTimeout(timer)
  }, [])
  const answer = (yes: boolean): void => {
    setSent(true)
    api.blue.answer(ask.id, yes).catch((err: unknown) => { setSent(false); onError(err) })
  }
  const view = ask.kind === 'haszno' ? { title: ask.title, why: ask.why, details: ask.details, high: ask.risk === 'high', at: clock(ask.at) }
    : { title: `Üzenet küldése: ${ask.to}`, why: 'BLUE üzenne egy másik ügynöknek a gépeden.', details: [{ label: 'Üzenet', value: ask.text }], high: false, at: '' }

  return <article aria-label="Jóváhagyásra vár" className={cx('flex min-h-0 max-h-[52vh] max-sm:max-h-[38dvh] flex-col overflow-hidden rounded-xl bg-card ring-2 motion-safe:animate-rise', view.high ? 'ring-destructive' : 'ring-identity')}>
    <header className={cx('flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-xs', view.high ? 'bg-destructive/15' : 'bg-identity/15')}>
      {view.high ? <span className="flex items-center gap-1.5 font-semibold text-destructive"><TriangleAlert aria-hidden className="size-4" />Magas kockázat</span>
        : <span className="font-semibold text-identity-fg">Jóváhagyásra vár</span>}
      {view.at && <time className="text-muted-foreground max-sm:hidden">{view.at}</time>}
      {more > 0 && <span className="ml-auto text-muted-foreground">Utána még {more} kérés vár</span>}
    </header>
    <div tabIndex={0} role="group" aria-label="A kérés részletei" className="min-h-0 overflow-y-auto px-4 py-2 [overflow-wrap:anywhere] sm:py-3">
      <h2 dir="auto" className="text-base font-semibold">{view.title}</h2>
      <p dir="auto" className="mt-1 text-muted-foreground">{view.why}</p>
      {view.details.length > 0 && <dl className="mt-3 divide-y divide-border rounded-lg bg-background px-3 select-text">
        {view.details.map((d, i) => <div key={i} className="flex flex-wrap gap-x-3 gap-y-0.5 py-1.5">
          <dt className="w-32 shrink-0 text-muted-foreground">{d.label}</dt>
          <dd dir="auto" className="m-0 min-w-[180px] flex-1 whitespace-pre-wrap">{d.value}</dd>
        </div>)}
      </dl>}
    </div>
    <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-2 sm:py-3">
      <p className={cx('min-w-[180px] flex-1 text-xs text-muted-foreground', !view.high && 'max-sm:sr-only')}>{view.high ? 'Ez törölhet, pénzt, rendelést vagy közzétételt érinthet, vagy vásárlóknak küld. Olvasd végig.' : 'Pontosan ez fut le, és csak egyszer.'}</p>
      <Btn disabled={sent} onClick={() => answer(false)} className="min-w-24 max-sm:flex-1">Nem</Btn>
      <Btn primary={!view.high} disabled={sent || !armed} onClick={() => answer(true)} className={cx('min-w-24 max-sm:flex-1', view.high && 'bg-destructive! text-background! hover:bg-destructive/90!')}>Igen</Btn>
    </footer>
  </article>
}
