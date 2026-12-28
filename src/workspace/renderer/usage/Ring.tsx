import { cx } from '../shell/ui'
import { LEVEL, levelOf } from './format'

/** How much of 100% is used. The colour warns before the end; the words beside it say the same. warn, bad: from how many percent. shown: how long the arc is, when that is not what is used. */
export function Ring({ used, shown = used, warn, bad, plain, className }: { used: number; shown?: number; warn?: number; bad?: number; plain?: boolean; className: string }) {
  return <span aria-hidden className={cx('relative grid shrink-0 place-items-center', className)}>
    <svg viewBox="0 0 44 44" fill="none" strokeWidth={plain ? 7 : 4} className="absolute inset-0 size-full -rotate-90">
      <circle cx="22" cy="22" r="18" className="stroke-foreground/20" />
      {shown > 0 && <circle cx="22" cy="22" r="18" stroke="currentColor" strokeLinecap={plain ? 'butt' : 'round'} pathLength={100} strokeDasharray={`${Math.max(2, shown)} 100`} className={LEVEL[levelOf(used, warn, bad)].ring} />}
    </svg>
    {!plain && <span className="relative text-xs font-semibold tabular-nums">{shown}%</span>}
  </span>
}
