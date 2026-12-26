// Which project a website is repaired in („Javítás BLUE-val”). The owner confirmed each on a card, and takes it back here.
import { useRef } from 'react'
import type { BlueSite } from '../../types'
import { api } from '../api'
import { Btn, type OnError } from './parts'

export function FixSites({ list, onError }: { list: BlueSite[]; onError: OnError }) {
  const heading = useRef<HTMLHeadingElement>(null)
  if (!list.length) return null
  return <section aria-labelledby="fix-sites" className="py-4">
    <h3 id="fix-sites" ref={heading} tabIndex={-1} className="font-medium outline-none!">Weboldalak projektjei</h3>
    <p className="mt-1 text-muted-foreground">A „Javítás BLUE-val” ezekben a projektekben indíthat ügynököt. Az egyszerű linkjavítást zöld ellenőrzések után magától beolvasztja, minden másnál megkérdez. Ha törlöd, legközelebb újra megkérdez.</p>
    <ul className="mt-2 divide-y divide-border">{list.map((s) => <li key={s.domain} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 [overflow-wrap:anywhere]">
      <div className="min-w-[180px] flex-1">
        <p className="font-medium">{s.domain}</p>
        <p dir="auto" className="mt-0.5 text-xs text-muted-foreground select-text">{s.name} · {s.repo}</p>
        <p dir="auto" className="mt-0.5 font-mono text-xs text-muted-foreground select-text">{s.folder}</p>
      </div>
      <Btn aria-label={`Törlés: ${s.domain}, ${s.name}`} onClick={() => void api.blue.siteRemove(s.domain).then(() => heading.current?.focus(), onError)} className="ml-auto">Törlés</Btn>
    </li>)}</ul>
  </section>
}
