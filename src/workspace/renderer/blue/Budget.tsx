// The budget of one task: set before the start, and the question when it is used up. What it says comes from the app (main/blue/budget.ts).
import { useEffect, useId, useState } from 'react'
import type { BlueBudget, BlueBudgetOffer, BlueBudgetView } from '../../types'
import { api } from '../api'
import { Fold } from './marks'
import { Btn, type OnError } from './parts'

const FIELD = 'min-h-11 min-w-0 rounded-full bg-transparent px-4 ring-1 ring-input ring-inset'
const NAMES: Record<BlueBudget['unit'], string> = { credits: 'Haszno-kredit', tokens: 'token' }
/** What stands in the field. Empty: no budget. NaN goes to the app, which refuses it: a mistyped limit must not start without one. */
export const limitOf = (text: string): number | null => text.trim() ? Number(text.replace(/[\s.]/g, '')) : null

export interface Wish { unit: BlueBudget['unit'] | null; text: string }
export const NO_WISH: Wish = { unit: null, text: '' }
/** unit null: the first one offered. */
export function BudgetField({ wish, onWish, store, credits, onError }: { wish: Wish; onWish: (w: Wish) => void; store: boolean; /** Who pays: another payer has other units. */ credits: boolean; onError: OnError }) {
  const [offers, setOffers] = useState<BlueBudgetOffer[]>([])
  const id = useId()
  useEffect(() => { let on = true; void api.blue.budgetOffer(store).then((o) => { if (on) setOffers(o) }, onError); return () => { on = false } }, [store, credits])
  const offer = offers.find((o) => o.unit === wish.unit) ?? offers[0]
  if (!offer) return null
  const set = (w: Partial<Wish>): void => onWish({ unit: offer.unit, text: wish.text, ...w })
  return <Fold label={<span>{wish.text.trim() ? `Keret: legfeljebb ${wish.text.trim()} ${NAMES[offer.unit]}` : 'Keret ehhez a feladathoz: nincs'}</span>} className="mt-2 px-2 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={id}>Legfeljebb</label>
      <input id={id} inputMode="numeric" autoComplete="off" value={wish.text} onChange={(e) => set({ text: e.target.value })} aria-describedby={`${id}-about`} className={`${FIELD} w-40`} />
      {offers.length > 1 ? <select aria-label="Mértékegység" value={offer.unit} onChange={(e) => set({ unit: e.target.value as BlueBudget['unit'] })} className={FIELD}>{offers.map((o) => <option key={o.unit} value={o.unit} className="bg-popover">{NAMES[o.unit]}</option>)}</select> : <span>{NAMES[offer.unit]}</span>}
    </div>
    <p className="mt-2">{offer.estimate}</p>
    <p id={`${id}-about`} className="mt-1 text-xs text-muted-foreground">{offer.about} 80%-nál szólok, 100%-nál nem indítok újat, és megkérdezlek.</p>
  </Fold>
}

/** A quiet line while there is some left, a card when there is not. */
export function Budget({ budget, onStop, onError }: { budget: BlueBudgetView; onStop: () => void; onError: OnError }) {
  const [text, setText] = useState('')
  const [sent, setSent] = useState(false)
  const id = useId()
  const save = (): void => {
    setSent(true)
    api.blue.budgetRaise(limitOf(text) ?? NaN).then(() => setText(''), onError).finally(() => setSent(false))
  }
  const field = <form onSubmit={(e) => { e.preventDefault(); save() }} className="flex flex-wrap items-center gap-2">
    <label htmlFor={id}>Új keret: legfeljebb</label>
    <input id={id} inputMode="numeric" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} className={`${FIELD} w-40`} />
    <span>{NAMES[budget.unit]}</span>
    <Btn type="submit" primary={budget.ask} disabled={sent || !text.trim()}>{budget.ask ? 'Emelem a keretet' : 'Átírom a keretet'}</Btn>
    {budget.ask && <Btn type="button" onClick={onStop}>Leállok</Btn>}
  </form>
  if (!budget.ask) return <Fold label={<span className="min-w-0">{budget.line}</span>} className="text-xs text-muted-foreground"><div className="pb-2 text-sm">{field}<p className="mt-1 text-xs">{budget.about}</p></div></Fold>
  return <section role="alert" className="rounded-2xl bg-card p-4 text-sm ring-1 ring-border">
    <h2 className="text-base font-semibold">{budget.broken ? 'A feladat kerete nem olvasható' : 'Elfogyott a feladat kerete'}</h2>
    <p className="mt-1">{budget.line} Ami már fut, az befejeződik, és válaszolhatok is neki. Újat viszont nem indítok, és a pihenő ügynököknek sem adok új feladatot, amíg nem döntesz.</p>
    <div className="mt-3">{field}</div>
    <p className="mt-2 text-xs text-muted-foreground">{budget.about} A „Leállok” a teljes csapatot leállítja.</p>
  </section>
}
