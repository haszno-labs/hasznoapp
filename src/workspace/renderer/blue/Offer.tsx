// "Stop asking?": a quiet card after three yeses to the same narrow thing. Only the owner's click makes a rule.
import { useEffect, useRef, useState } from 'react'
import type { BlueRuleOffer } from '../../types'
import { api } from '../api'
import { MESSAGE_FREE, ruleText } from './notes'
import { Btn, type OnError } from './parts'

/** One at a time. It must not be shown while an ask is: the caller leaves it out then. */
export function Offers({ offers, onError }: { offers: BlueRuleOffer[]; onError: OnError }) {
  const offer = offers[0]
  const box = useRef<HTMLDivElement>(null)
  const answered = useRef(false)
  useEffect(() => {
    if (answered.current) box.current?.focus()
    answered.current = false
  }, [offer?.id])
  return <div ref={box} tabIndex={-1} className="outline-none!">
    <p role="status" className="sr-only">{offer ? 'BLUE kérdezi, hogy egy műveletet ezentúl kérdés nélkül végezhet-e.' : ''}</p>
    {offer && <Card key={offer.id} offer={offer} onAnswer={() => { answered.current = true }} onError={onError} />}
  </div>
}

function Card({ offer, onAnswer, onError }: { offer: BlueRuleOffer; onAnswer: () => void; onError: OnError }) {
  // It can appear where "Igen" was a moment ago: a double click must not accept it unread.
  const [armed, setArmed] = useState(false)
  const [sent, setSent] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setArmed(true), 700)
    return () => window.clearTimeout(timer)
  }, [])
  const answer = (yes: boolean): void => {
    setSent(true)
    onAnswer()
    api.blue.ruleAnswer(offer.id, yes).catch((err: unknown) => { setSent(false); onError(err) })
  }
  return <section aria-label="Többé ne kérdezzen?" className="max-h-[38dvh] overflow-y-auto rounded-[22px] bg-card px-4 py-3.5 ring-1 ring-border motion-safe:animate-rise [overflow-wrap:anywhere]">
    <p className="text-read leading-6">Háromszor igent mondtál erre: <strong className="font-semibold">{ruleText(offer)}</strong>, itt: <span dir="auto" className="font-mono text-xs">{offer.folder}</span>.</p>
    <p className="mt-1 text-read leading-6">Ezt többé ne kérdezze 30 napig?</p>
    <p className="mt-1 text-xs text-muted-foreground">Csak addig szól, amíg BLUE az adott munkában kizárólag a te szavaidat olvasta. Ha közben más szöveget is látott, például egy másik ügynök képernyőjét, továbbra is kérdez.</p>
    {offer.action === 'message' && <p className="mt-1 text-busy">{MESSAGE_FREE}</p>}
    <div className="mt-2 flex flex-wrap justify-end gap-2">
      <Btn disabled={sent || !armed} onClick={() => answer(false)} className="max-sm:w-full">Továbbra is kérdezzen</Btn>
      <Btn disabled={sent || !armed} onClick={() => answer(true)} className="max-sm:w-full">Igen, ne kérdezze</Btn>
    </div>
  </section>
}
