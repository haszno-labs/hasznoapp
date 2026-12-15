// Presentational unified-diff view: everything comes through props, no API imports.
import { cx } from '../shell/ui'
import type { FileDiff } from '../../types'

export function DiffView({ diff }: { diff: FileDiff }) {
  const box = 'min-h-0 flex-1 overflow-auto font-mono text-xs leading-5 select-text'
  const numbers = 'w-12 shrink-0 text-right pr-2 text-muted-foreground/60 select-none'

  if (diff.binary) {
    return (
      <div className={box}>
        <p className="p-4 text-muted-foreground">Ez nem szöveges fájl, ezért nem látszik a különbség.</p>
      </div>
    )
  }
  if (diff.hunks.length === 0) {
    return (
      <div className={box}>
        <p className="p-4 text-muted-foreground">Ebben a fájlban nincs szöveges változás.</p>
      </div>
    )
  }
  return (
    <div className={box}>
      {diff.hunks.map((hunk, h) => (
        <div key={h}>
          <div className="text-muted-foreground bg-card px-3 py-1">{hunk.header}</div>
          {hunk.lines.map((line, l) => {
            const added = line.kind === 'add'
            const removed = line.kind === 'del'
            return (
              <div key={l} className={cx('flex items-start gap-1', added && 'bg-ok/10', removed && 'bg-destructive/10')}>
                <span className={numbers} aria-hidden="true">{line.oldNo ?? ''}</span>
                <span className={numbers} aria-hidden="true">{line.newNo ?? ''}</span>
                <span className={cx('shrink-0 w-4 text-right', added && 'text-ok', removed && 'text-destructive', !added && !removed && 'text-muted-foreground')}>
                  {added ? '+' : removed ? '−' : ' '}
                </span>
                <span className="whitespace-pre">{line.text}</span>
              </div>
            )
          })}
        </div>
      ))}
      {diff.truncated && <p className="px-3 pb-2 text-muted-foreground">A különbség hosszú, csak az eleje látszik.</p>}
    </div>
  )
}
