import { Save } from 'lucide-react'
import type { BlueMessage, BlueRun } from '../../types'
import { cx } from '../shell/ui'
import { clock, pageName, whoName } from './model'

export function Message({ run, m }: { run: BlueRun; m: BlueMessage }) {
  if (m.kind === 'save') return <p className="flex items-center gap-2 text-xs text-muted-foreground"><Save aria-hidden className="size-3.5 shrink-0 text-brand" />
    <span className="min-w-0 truncate">{whoName(run, m.from)}: vázlat mentve{m.from === 'blue' && ` (${pageName(m.text)})`}</span><time className="ml-auto shrink-0">{clock(m.at)}</time></p>
  const mine = m.from === 'owner', forMe = m.to === 'owner'
  // The team's own talk is history: smaller and set back, so the owner's conversation stands out.
  return <article className={mine ? 'ml-auto w-fit max-w-[85%] min-w-40 rounded-xl bg-identity/20 px-4 py-2.5' : forMe ? 'rounded-xl bg-card px-4 py-2.5 ring-1 ring-border' : 'border-l-2 border-input pl-3 text-xs'}>
    <p className="flex gap-1.5 text-xs text-muted-foreground"><span className={cx('font-medium', forMe ? 'text-identity-fg' : 'text-foreground')}>{whoName(run, m.from)}</span>{!mine && !forMe && <span className="min-w-0 truncate">→ {whoName(run, m.to)}</span>}<time className="ml-auto shrink-0 pl-3">{clock(m.at)}</time></p>
    <p dir="auto" className={cx('mt-1 whitespace-pre-wrap select-text [overflow-wrap:anywhere]', !mine && !forMe && 'line-clamp-3 text-muted-foreground')} title={!mine && !forMe ? m.text : undefined}>{m.text}</p>
  </article>
}
