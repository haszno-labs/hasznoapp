// Whose Claude BLUE works with. Going over to Haszno credits costs money and sends letters and code through Haszno, so it is asked once.
import { useState } from 'react'
import { Check, Coins } from 'lucide-react'
import type { BlueState } from '../../types'
import { api } from '../api'
import { Modal } from '../shell/ui'
import { Tile } from './marks'
import { Btn, type OnError } from './parts'
import { Group } from './SettingRow'

const WAYS = [
  { id: 'own', name: 'A saját Claude-fiókom', about: 'A te Claude-előfizetésed keretéből megy.' },
  { id: 'credits', name: 'Haszno-kredit', about: 'A boltod kreditjéből megy, saját Claude-előfizetés nélkül.' }
] as const

export function PayerChoice({ state, onError }: { state: BlueState; onError: OnError }) {
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const now = state.credits?.on ? 'credits' : 'own'
  const set = (on: boolean): void => { setBusy(true); void api.blue.credits(on).catch(onError).finally(() => { setSure(false); setBusy(false) }) }
  return <>
    <Group title="Kinek a Claude-jával dolgozik" note="BLUE-ra, a csapatára és az általa indított Claude-ügynökökre vonatkozik. Amit te nyitsz meg, és az oldalsó panel mindig a saját fiókoddal megy. A következő indulástól él: ami már fut, az úgy dolgozik tovább, ahogy elindult.">
      {WAYS.map((w) => <label key={w.id} className="relative flex min-h-15 cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-secondary/50">
        <input type="radio" name="blue-payer" checked={w.id === now} disabled={busy || !state.account} onChange={() => w.id === 'credits' ? setSure(true) : set(false)} aria-label={w.name} aria-describedby={`payer-${w.id}`} className="absolute inset-0 m-0 cursor-pointer appearance-none rounded-2xl" />
        <span className="min-w-0 flex-1"><span className="block text-read font-medium">{w.name}</span>
          <span id={`payer-${w.id}`} className="mt-0.5 block text-muted-foreground">{w.about}</span></span>
        {w.id === now && <Check aria-hidden className="size-5 shrink-0 text-identity-fg motion-safe:animate-pop" />}
      </label>)}
    </Group>
    {sure && <Modal label="Haszno-kredittel dolgozzon BLUE?" onClose={() => setSure(false)} className="w-[min(460px,92vw)]"><div className="p-5">
      <h2 className="text-base font-semibold">Haszno-kredittel dolgozzon BLUE?</h2>
      <ul className="mt-3 flex list-disc flex-col gap-2 pl-5 text-muted-foreground">
        <li>BLUE és az általa indított Claude-ügynökök minden válasza kreditbe kerül. A kredit a főablakban megnyitott boltodé.</li>
        <li>Amit közben olvasnak, például a levelek és a kód, a Haszno fiókján keresztül jut el az Anthropichoz.</li>
        <li>Itt bármikor visszaválthatsz a saját Claude-fiókodra.</li>
      </ul>
      <div className="mt-5 flex flex-wrap justify-end gap-2"><Btn autoFocus onClick={() => setSure(false)}>Mégse</Btn><Btn primary disabled={busy} onClick={() => set(true)}>{busy ? 'Kérem a kulcsot…' : 'Igen, kredittel dolgozzon'}</Btn></div>
    </div></Modal>}
  </>
}

/** Credits are on and do not go: Haszno's own sentence, and the two ways on. */
export function CreditTrouble({ state, onError }: { state: BlueState; onError: OnError }) {
  const trouble = state.credits?.trouble
  if (!trouble) return null
  return <div role="alert" className="rounded-2xl bg-card px-4 py-3 ring-1 ring-border motion-safe:animate-rise">
    <div className="flex items-center gap-3"><Tile tone="bad" className="self-start"><Coins /></Tile>
      <p dir="auto" className="min-w-0 flex-1 text-read [overflow-wrap:anywhere]">{trouble.text}</p></div>
    <div className="mt-3 flex flex-wrap justify-end gap-2">
      <Btn onClick={() => void api.blue.credits(false).catch(onError)}>Vissza a saját Claude-fiókomra</Btn>
      <Btn primary={trouble.empty} onClick={() => void api.credits.open().catch(onError)}>Kredit oldal megnyitása</Btn>
    </div>
  </div>
}
