// BLUE or one of its workers could not begin: what Claude Code asks, or that it shows no sign of life, and what the owner can do.
import { useEffect, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import type { BlueStart } from '../../types'
import { api } from '../api'
import { Tile } from './marks'
import { Btn, type OnError } from './parts'

function words(s: BlueStart): { title: string; text: string } {
  const who = s.agent === 'blue' ? 'BLUE' : `„${s.name}”`
  const then = 'Ha utána nem indul el magától, nyomd meg a „Próbáld újra” gombot.'
  switch (s.kind) {
    case 'trust': return {
      title: s.home ? 'Megbízol a teljes saját mappádban?' : 'Megbízol ebben a mappában?',
      text: `${who} még nem indult el: a Claude Code előbb ezt kérdezi. ${s.home ? 'A kérdés nem csak BLUE munkamappájáról szól, hanem a teljes saját mappádról. ' : ''}Ha megbízol benne, az ott lévő fájlok kérdés nélkül futtathatnak kódot.`
    }
    case 'login': return { title: 'Jelentkezz be a Claude Code-ba', text: `${who} addig nem tud elindulni. Nyisd meg a panelt, és jelentkezz be ott. ${then}` }
    case 'limit': return { title: 'Elfogyott a Claude-kereted', text: `${who} most nem tud dolgozni. Várd meg, míg a kereted megújul, vagy a panelben válts másik fiókra, utána nyomd meg a „Próbáld újra” gombot.` }
    case 'question': return { title: 'A Claude Code kérdez valamit', text: `${who} addig nem tud elindulni, és erre csak te válaszolhatsz. Nyisd meg a panelt, és válaszolj ott. ${then}` }
    case 'tools': return { title: `${who} nem indult el`, text: `${who} nem kapta meg az eszközeit a Haszno apptól, ezért a feladatot sem adtam át neki. Nyomd meg a „Próbáld újra” gombot: ugyanazzal a feladattal indul újra.` }
    case 'none': return { title: `${who} nem indult el`, text: `A Claude Code nem kezdett hozzá a feladathoz. ${s.text ? 'Ezek a panel utolsó sorai:' : 'A panelje üres.'}` }
  }
}

export function StartCard({ start, onPanel, onError }: { start: BlueStart; onPanel: () => void; onError: OnError }) {
  // It appears by itself: a click meant for what stood here must not answer it.
  const [armed, setArmed] = useState(false)
  const [sent, setSent] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setArmed(true), 600)
    return () => window.clearTimeout(timer)
  }, [])
  const answer = (what: 'trust' | 'retry' | 'stop'): void => {
    setSent(true)
    api.blue.startAnswer(start.id, what).catch(onError).finally(() => setSent(false))
  }
  const { title, text } = words(start)
  const off = sent || !armed
  return <article aria-label={title} className="flex max-h-[52vh] min-h-0 flex-col overflow-hidden rounded-[22px] bg-card ring-1 ring-identity motion-safe:animate-rise">
    <div role="alert" className="flex min-h-0 gap-3 overflow-y-auto px-4 pt-4 pb-3 [overflow-wrap:anywhere]">
      <Tile tone={start.kind === 'none' || start.kind === 'tools' ? 'bad' : 'wait'}><TriangleAlert /></Tile>
      <div className="min-w-0 flex-1">
        <h2 dir="auto" className="text-base font-semibold">{title}</h2>
        <p dir="auto" className="mt-1 text-read leading-6 text-muted-foreground">{text}</p>
        {start.folder && <p className="mt-2">Mappa: <span className="font-mono text-xs select-text">{start.folder}</span></p>}
        {start.text && <pre aria-label="A panelen ez áll" className="mt-2 rounded-xl bg-background px-3 py-2 font-mono text-xs whitespace-pre-wrap text-muted-foreground select-text">{start.text}</pre>}
      </div>
    </div>
    <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 px-4 pt-1 pb-3">
      <Btn quiet onClick={onPanel}>Panel megnyitása</Btn>
      <Btn disabled={off} onClick={() => answer('stop')}>Leállítom</Btn>
      {start.kind === 'trust' ? <Btn primary disabled={off} onClick={() => answer('trust')}>Megbízom, indulhat</Btn>
        : <Btn primary disabled={off} onClick={() => answer('retry')}>Próbáld újra</Btn>}
    </footer>
  </article>
}
