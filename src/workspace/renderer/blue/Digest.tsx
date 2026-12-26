// "Reggeli összefoglaló": what got done, what waits for the owner and what comes next; each line opens what it is about.
import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import type { BlueDigestItem, BlueState } from '../../types'
import { api } from '../api'
import type { DigestPart } from './notes'
import { Btn, type OnError } from './parts'

export interface Open { onCurrent: () => void; onPast: (id: string) => void; onAgent: (id: string) => void; onKnowledge: () => void }

export function Digest({ state, parts, onCurrent, onPast, onAgent, onKnowledge, onError }: { state: BlueState; parts: DigestPart[]; onError: OnError } & Open) {
  const [sent, setSent] = useState(false)
  /** What a line leads to; null when there is nothing left to open. */
  const opens = ({ id, kind }: BlueDigestItem): (() => void) | null => {
    if (kind === 'run' || kind === 'draft' || kind === 'failed') return state.run?.id === id ? onCurrent : state.past.some((r) => r.id === id) ? () => onPast(id) : null
    if (kind === 'ask') return state.run ? onCurrent : null
    if (kind === 'agent') return state.machine ? () => onAgent(id) : null
    if (kind === 'schedule') return onKnowledge
    if (kind === 'orders') return () => void api.blue.openEditor().catch(onError)
    return null
  }
  const seen = (): void => { setSent(true); api.blue.digestSeen().catch((err: unknown) => { setSent(false); onError(err) }) }
  const line = 'flex min-h-11 w-full items-center gap-3 px-2 py-2 text-left text-sm'

  return <section aria-labelledby="digest" className="rounded-2xl bg-card p-3 ring-1 ring-border motion-safe:animate-rise [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center gap-x-3">
      <h2 id="digest" className="min-w-0 flex-1 px-2 text-base font-semibold">Reggeli összefoglaló</h2>
      <Btn quiet disabled={sent} onClick={seen}>Rendben</Btn>
    </div>
    {parts.map((part) => <div key={part.key} className="mt-2">
      <h3 className={part.key === 'waiting' ? 'px-2 text-xs font-semibold text-claude' : 'px-2 text-xs font-medium text-muted-foreground'}>{part.title}</h3>
      <ul>{part.items.map((item, i) => {
        const open = opens(item)
        return <li key={`${item.kind}-${item.id}-${i}`}>
          {open ? <button type="button" onClick={open} className={`group ${line} rounded-lg hover:bg-secondary`}>
            <span dir="auto" className="min-w-0 flex-1">{item.text}</span>
            <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
          </button> : <p dir="auto" className={line}>{item.text}</p>}
        </li>
      })}</ul>
    </div>)}
  </section>
}
