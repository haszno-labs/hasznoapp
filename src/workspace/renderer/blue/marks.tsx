// The signs of BLUE on the phone, for every screen of this window: who waits, who works, what is done, what has changed.
import type { ReactNode } from 'react'
import { ChevronRight, CircleAlert, MessageCircle } from 'lucide-react'
import { creditNumber } from '../../credits'
import { cx } from '../shell/ui'
import { groupOf, stateWord } from './fleet'

type Tone = 'wait' | 'bad' | 'ok' | 'quiet'
const TONE: Record<Tone, string> = { wait: 'bg-pill text-identity-fg', bad: 'bg-pill-bad text-destructive', ok: 'bg-pill-ok text-pill-ok-fg', quiet: 'bg-secondary text-muted-foreground' }

/** A short word in a rounded box. Only where the owner has something to do with it, or it tells two alike rows apart. */
export function Pill({ tone = 'quiet', icon, className, children }: { tone?: Tone; icon?: ReactNode; className?: string; children: ReactNode }) {
  return <span data-pill className={cx('inline-flex min-h-5.5 max-w-full shrink-0 items-center gap-1 rounded-full px-2 text-xs font-semibold [&_svg]:size-3.5 [&_svg]:shrink-0', TONE[tone], className)}>{icon}<span className="min-w-0 truncate">{children}</span></span>
}

/** Failed, however the state calls it. */
export const isBad = (state: string): boolean => groupOf(state) === 'rest' && !['done', 'idle', 'stopped', 'unknown'].includes(state)

/** The state of an agent (fleet.ts), in its word. Nothing for one that works or rests: its sign at the end of the row says that. */
export function StatePill({ state, className }: { state: string; className?: string }) {
  if (groupOf(state) === 'waiting') return <Pill tone="wait" icon={<MessageCircle aria-hidden />} className={className}>{stateWord(state)}</Pill>
  return isBad(state) ? <Pill tone="bad" icon={<CircleAlert aria-hidden />} className={className}>{stateWord(state)}</Pill> : null
}

/** A ring that turns while something works. Decoration: the word stands beside it. */
export function Turning({ className }: { className?: string }) {
  return <svg aria-hidden viewBox="0 0 18 18" fill="none" strokeWidth="2" strokeLinecap="round" className={cx('shrink-0 motion-safe:animate-spin', className ?? 'size-4.5')}>
    <circle cx="9" cy="9" r="7" className="stroke-accent" /><path d="M9 2a7 7 0 0 1 7 7" className="stroke-muted-foreground" /></svg>
}

/** The one sign at the end of a row: a blue dot for who waits, a turning ring for who works, else what is given. */
export function RowSign({ state, children }: { state: string; children?: ReactNode }) {
  return <span className="grid size-5 shrink-0 place-items-center text-muted-foreground [&_svg]:size-4.5">
    {groupOf(state) === 'waiting' ? <span aria-hidden className="size-2.5 rounded-full bg-identity motion-safe:animate-pop" /> : groupOf(state) === 'working' && state !== 'queued' ? <Turning /> : children}</span>
}

/** Lines that came and went. */
export function PlusMinus({ added = 0, removed = 0, className }: { added?: number; removed?: number; className?: string }) {
  if (!added && !removed) return null
  return <span className={cx('shrink-0 font-mono text-xs tabular-nums', className)}>
    {added > 0 && <span className="text-ok"><span className="sr-only">új sor: </span>+{creditNumber(added)}</span>}{added > 0 && removed > 0 && ' '}
    {removed > 0 && <span className="text-destructive"><span className="sr-only">törölt sor: </span>−{creditNumber(removed)}</span>}</span>
}

/** A box of rows with hairlines between them: what belongs together stands in one box. */
export function Rows({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('divide-y divide-border overflow-hidden rounded-[14px] bg-card ring-1 ring-border', className)}>{children}</div>
}

/** The rounded square with the icon that begins a row or a card. */
export function Tile({ tone = 'quiet', className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return <span aria-hidden className={cx('grid size-9 shrink-0 place-items-center rounded-xl [&_svg]:size-4.5', TONE[tone], className)}>{children}</span>
}

/** One numbered step with a line to the next one. */
export function Numbered({ n, last, sign, children }: { n: number; last: boolean; /** Instead of the number. */ sign?: ReactNode; children: ReactNode }) {
  return <li className="relative flex gap-3 pb-4 last:pb-0">
    {!last && <span aria-hidden className="absolute top-8 bottom-1 left-[13px] w-0.5 rounded-full bg-pill" />}
    <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-pill text-xs font-semibold text-identity-fg [&_svg]:size-4">{sign ?? n}</span>
    <div className="min-w-0 flex-1 pt-0.5">{children}</div>
  </li>
}

/** What is folded away until it is asked for. */
export function Fold({ label, open, className, children }: { label: ReactNode; open?: boolean; className?: string; children: ReactNode }) {
  return <details open={open} className={cx('group', className)}>
    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-lg text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">{label}
      <ChevronRight aria-hidden className="size-4 shrink-0 group-open:rotate-90 motion-safe:transition-transform" /></summary>
    {children}
  </details>
}
