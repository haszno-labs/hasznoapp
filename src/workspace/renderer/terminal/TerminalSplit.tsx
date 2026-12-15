// Adapted from Orca (MIT): components/terminal-pane (split layout).
import { useRef, useState, type ReactNode } from 'react'
import { cx } from '../shell/ui'

const clamp = (n: number): number => Math.min(0.85, Math.max(0.15, n))

/** One pane, or two with a divider. The first pane stays mounted when the second one comes or goes. */
export function TerminalSplit({ direction, first, second }: { direction: 'row' | 'column'; first: ReactNode; second: ReactNode | null }) {
  const [ratio, setRatio] = useState(0.5)
  const box = useRef<HTMLDivElement>(null)
  const row = direction === 'row'
  return <div ref={box} className={cx('flex size-full', !row && 'flex-col')}>
    <div className="min-h-0 min-w-0" style={{ flex: second ? `${ratio} 1 0%` : '1 1 0%' }}>{first}</div>
    {second && <>
      <div role="separator" tabIndex={0} aria-label="Osztás mérete" aria-orientation={row ? 'vertical' : 'horizontal'} aria-valuenow={Math.round(ratio * 100)} aria-valuemin={15} aria-valuemax={85}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const r = box.current!.getBoundingClientRect()
          setRatio(clamp(row ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height))
        }}
        onKeyDown={(e) => {
          const step = ({ ArrowLeft: -0.05, ArrowUp: -0.05, ArrowRight: 0.05, ArrowDown: 0.05 } as Record<string, number>)[e.key]
          if (step) { e.preventDefault(); setRatio(clamp(ratio + step)) }
        }}
        className={cx('shrink-0 bg-accent hover:bg-ring', row ? 'w-1 cursor-col-resize' : 'h-1 cursor-row-resize')} />
      <div className="min-h-0 min-w-0" style={{ flex: `${1 - ratio} 1 0%` }}>{second}</div>
    </>}
  </div>
}
