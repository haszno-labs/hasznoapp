// The test command of each project, which proves the steps of a plan. The owner allowed each on a card, and takes it back here.
import { useRef } from 'react'
import { FlaskConical, Trash2 } from 'lucide-react'
import type { BlueProof } from '../../types'
import { api } from '../api'
import { Rows, Tile } from './marks'
import { IconBtn, type OnError } from './parts'

export function ProofList({ list, onError }: { list: BlueProof[]; onError: OnError }) {
  const heading = useRef<HTMLHeadingElement>(null)
  if (!list.length) return null
  return <section aria-labelledby="proof-list">
    <h4 id="proof-list" ref={heading} tabIndex={-1} className="px-1 text-sm font-medium text-muted-foreground outline-none!">Projektek tesztjei</h4>
    <Rows className="mt-2 bg-background!"><ul className="divide-y divide-border">{list.map((p) => <li key={p.project} className="flex items-center gap-3 px-4 py-3 [overflow-wrap:anywhere]">
      <Tile className="self-start"><FlaskConical /></Tile>
      <div className="min-w-0 flex-1">
        <p dir="auto" className="font-mono text-read select-text">{p.command}</p>
        <p dir="auto" className="mt-0.5 font-mono text-xs text-muted-foreground select-text">{p.folder}</p>
      </div>
      <IconBtn label={`Törlés: ${p.command}, ${p.folder}`} onClick={() => void api.blue.proofRemove(p.project).then(() => heading.current?.focus(), onError)}><Trash2 /></IconBtn>
    </li>)}</ul></Rows>
    <p className="mt-2 px-1 text-muted-foreground">Egy tervlépés csak akkor számít késznek, ha a projekt tesztje is átment. Ha törlöd, az app csak a gitet és a GitHubot nézi.</p>
  </section>
}
