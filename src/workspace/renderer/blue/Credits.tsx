// Whose Claude BLUE works with. Going over to Haszno credits costs money and sends letters and code through Haszno, so it is asked once.
import { useState } from 'react'
import { Check, Coins } from 'lucide-react'
import type { BlueState } from '../../types'
import { api } from '../api'
import { Modal } from '../shell/ui'
import { Btn, type OnError } from './parts'

const WAYS = ['own', 'credits'] as const
const WORD = { own: 'A saját Claude-fiókom', credits: 'Haszno-kredit' }

export function PayerChoice({ state, onError }: { state: BlueState; onError: OnError }) {
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const now = state.credits?.on ? 'credits' : 'own'
  const set = (on: boolean): void => { setBusy(true); void api.blue.credits(on).then(() => setSure(false), (err) => { setSure(false); onError(err) }).finally(() => setBusy(false)) }
  return <section aria-labelledby="blue-payer" className="flex flex-col gap-3 py-4">
    <div>
      <h3 id="blue-payer" className="font-medium">Kinek a Claude-jával dolgozik</h3>
      <p className="mt-1 text-muted-foreground">BLUE-ra, a csapatára és az általa indított Claude-ügynökökre vonatkozik. Amit te nyitottál meg, és az oldalsó panel mindig a saját fiókoddal megy. A választásod a következő indulástól él: ami már fut, úgy megy végig, ahogy elindult.</p>
    </div>
    <fieldset className="m-0 min-w-0 border-0 p-0" disabled={busy || !state.account}>
      <legend className="sr-only">Kinek a Claude-jával dolgozik</legend>
      <div className="flex gap-1 rounded-lg bg-background p-1 ring-1 ring-border">{WAYS.map((w) => <label key={w} className="relative min-w-0 flex-1 cursor-pointer">
        <input type="radio" name="blue-payer" checked={w === now} onChange={() => w === 'credits' ? setSure(true) : set(false)} className="peer absolute inset-0 m-0 cursor-pointer appearance-none rounded-md" />
        <span className="pointer-events-none flex min-h-11 items-center justify-center gap-1.5 rounded-md px-2 text-center text-muted-foreground peer-checked:bg-accent peer-checked:font-medium peer-checked:text-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-ring">{w === now && <Check aria-hidden className="size-4 shrink-0" />}{WORD[w]}</span>
      </label>)}</div>
    </fieldset>
    {sure && <Modal label="Haszno-kredittel dolgozzon BLUE?" onClose={() => setSure(false)} className="w-[min(460px,92vw)]"><div className="p-5">
      <h2 className="text-base font-semibold">Haszno-kredittel dolgozzon BLUE?</h2>
      <ul className="mt-3 flex list-disc flex-col gap-2 pl-5 text-muted-foreground">
        <li>BLUE és az általa indított Claude-ügynökök minden válasza kreditbe kerül. A kredit a főablakban megnyitott boltodé.</li>
        <li>Amit közben olvasnak, például a levelek és a kód, a Haszno fiókján keresztül jut el az Anthropichoz.</li>
        <li>Itt bármikor visszaválthatsz a saját Claude-fiókodra.</li>
      </ul>
      <div className="mt-5 flex flex-wrap justify-end gap-2"><Btn autoFocus onClick={() => setSure(false)}>Mégse</Btn><Btn primary disabled={busy} onClick={() => set(true)}>{busy ? 'Kérem a kulcsot…' : 'Igen, kredittel dolgozzon'}</Btn></div>
    </div></Modal>}
  </section>
}

/** Credits are on and do not go: Haszno's own sentence, and the two ways on. */
export function CreditTrouble({ state, onError }: { state: BlueState; onError: OnError }) {
  const trouble = state.credits?.trouble
  if (!trouble) return null
  return <div role="alert" className="rounded-xl bg-card px-4 py-3 ring-1 ring-busy/50">
    <p dir="auto" className="flex items-start gap-2 [overflow-wrap:anywhere]"><Coins aria-hidden className="mt-0.5 size-4 shrink-0 text-busy" /><span className="min-w-0">{trouble.text}</span></p>
    <div className="mt-3 flex flex-wrap justify-end gap-2">
      <Btn onClick={() => void api.blue.credits(false).catch(onError)}>Vissza a saját Claude-fiókomra</Btn>
      <Btn primary={trouble.empty} onClick={() => void api.credits.open().catch(onError)}>Kredit oldal megnyitása</Btn>
    </div>
  </div>
}
