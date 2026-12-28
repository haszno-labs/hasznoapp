// Which project a website is repaired in („Javítás BLUE-val”). The owner confirmed each on a card, and takes it back here.
import { useRef } from 'react'
import { Globe, Trash2 } from 'lucide-react'
import type { BlueSite } from '../../types'
import { api } from '../api'
import { Rows, Tile } from './marks'
import { IconBtn, type OnError } from './parts'

export function FixSites({ list, onError }: { list: BlueSite[]; onError: OnError }) {
  const heading = useRef<HTMLHeadingElement>(null)
  if (!list.length) return null
  return <section aria-labelledby="fix-sites">
    <h4 id="fix-sites" ref={heading} tabIndex={-1} className="px-1 text-sm font-medium text-muted-foreground outline-none!">Weboldalak projektjei</h4>
    <Rows className="mt-2 bg-background!"><ul className="divide-y divide-border">{list.map((s) => <li key={s.domain} className="flex items-center gap-3 px-4 py-3 [overflow-wrap:anywhere]">
      <Tile className="self-start"><Globe /></Tile>
      <div className="min-w-0 flex-1">
        <p className="text-read font-medium">{s.domain}</p>
        <p dir="auto" className="mt-0.5 text-muted-foreground select-text">{s.name} · {s.repo}</p>
        <p dir="auto" className="mt-0.5 font-mono text-xs text-muted-foreground select-text">{s.folder}</p>
      </div>
      <IconBtn label={`Törlés: ${s.domain}, ${s.name}`} onClick={() => void api.blue.siteRemove(s.domain).then(() => heading.current?.focus(), onError)}><Trash2 /></IconBtn>
    </li>)}</ul></Rows>
    <p className="mt-2 px-1 text-muted-foreground">A „Javítás BLUE-val” ezekben a projektekben indíthat ügynököt. Az egyszerű linkjavítást zöld ellenőrzések után magától beolvasztja, minden másnál megkérdez. Ha törlöd, legközelebb újra megkérdez.</p>
  </section>
}
