// "Reggeli összefoglaló": what got done, what waits for the owner and what comes next; each line opens what it is about.
import { useState } from 'react'
import { Bot, CalendarClock, Check, ChevronRight, CircleAlert, FilePen, Lightbulb, MessageCircle, Package, type LucideIcon } from 'lucide-react'
import type { BlueDigestItem, BlueDigestKind, BlueState } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { Pill } from './marks'
import type { DigestPart } from './notes'
import { Btn, type OnError } from './parts'

const ICON: Record<BlueDigestKind, LucideIcon> = { orders: Package, run: Check, draft: FilePen, failed: CircleAlert, ask: MessageCircle, agent: Bot, schedule: CalendarClock, suggestion: Lightbulb }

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
  const line = 'flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left text-read'
  // What needs the owner stands first.
  const order = [...parts].sort((a, b) => Number(b.key === 'waiting') - Number(a.key === 'waiting'))

  return <section aria-labelledby="digest" className="overflow-hidden rounded-2xl bg-card ring-1 ring-border motion-safe:animate-rise [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center gap-x-3 py-1 pr-1.5 pl-4">
      <h2 id="digest" className="min-w-0 flex-1 text-read font-semibold">Reggeli összefoglaló</h2>
      <Btn quiet disabled={sent} onClick={seen}>Rendben</Btn>
    </div>
    {order.map((part) => <div key={part.key}>
      <h3 className="sr-only">{part.title}</h3>
      <ul>{part.items.map((item, i) => {
        const open = opens(item), Icon = ICON[item.kind], waits = part.key === 'waiting'
        const row = <><Icon aria-hidden className={cx('size-4.5 shrink-0', item.kind === 'failed' ? 'text-destructive' : waits ? 'text-identity-fg' : 'text-muted-foreground')} />
          <span dir="auto" className="min-w-0 flex-1">{item.text}</span>{waits && <Pill tone={item.kind === 'failed' ? 'bad' : 'wait'}>{part.title}</Pill>}</>
        return <li key={`${item.kind}-${item.id}-${i}`} className="border-t border-border">
          {open ? <button type="button" onClick={open} className={`group ${line} hover:bg-secondary`}>{row}
            <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
          </button> : <div className={line}>{row}</div>}
        </li>
      })}</ul>
    </div>)}
  </section>
}
