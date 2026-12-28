// One setting, as on the phone: its icon, its name, one line about it, the switch at the end; under them what else has to be read
// before it is switched on.
import { useId, type ReactNode } from 'react'
import { CircleAlert } from 'lucide-react'
import { cx } from '../shell/ui'
import { Fold, Rows, Tile } from './marks'
import { Switch } from './parts'

/** lead: what this point is about. warn: it stands out. */
export interface Point { lead?: string; text: ReactNode; warn?: boolean }

/** more: folded away. Only what warns of nothing and tells of no right may go there. */
export function Setting({ icon, name, line, points = [], more, on, disabled, onChange, children }: {
  icon: ReactNode; name: string; line: ReactNode; points?: readonly (Point | string | false)[]; more?: ReactNode; on: boolean; disabled?: boolean; onChange: (on: boolean) => void; children?: ReactNode
}) {
  const id = useId()
  const said = points.filter((p) => p !== false).map((p): Point => typeof p === 'string' ? { text: p } : p)
  return <div className="px-4 py-3">
    <label className={cx('flex min-h-11 items-center gap-3', !disabled && 'cursor-pointer')}>
      <Tile className="self-start">{icon}</Tile>
      <span className="min-w-0 flex-1"><span id={`${id}n`} className="block text-read font-medium">{name}</span>
        <span id={`${id}l`} className="mt-0.5 block text-muted-foreground">{line}</span></span>
      <Switch className="mt-0!" checked={on} disabled={disabled} aria-labelledby={`${id}n`} aria-describedby={said.length ? `${id}l ${id}p` : `${id}l`} onChange={(e) => onChange(e.target.checked)} />
    </label>
    {(said.length > 0 || more || children) && <div className="pr-13 pl-12 max-[760px]:pr-0">
      {said.length > 0 && <ul id={`${id}p`} className="mt-2 flex flex-col gap-1.5 text-muted-foreground">{said.map((p, i) => <li key={i} className="flex gap-2">
        <span aria-hidden className="grid h-[1lh] w-3.5 shrink-0 place-items-center">{p.warn ? <CircleAlert className="size-3.5 text-busy" /> : <span className="size-1 rounded-full bg-current opacity-60" />}</span>
        <span className={cx('min-w-0', p.warn && 'text-foreground')}>{p.lead && <span className="font-medium text-foreground">{p.lead} </span>}{p.text}</span>
      </li>)}</ul>}
      {more && <Fold label="Részletek" className="-mb-2"><p className="pb-2 text-muted-foreground">{more}</p></Fold>}
      {children}
    </div>}
  </div>
}

/** Settings that belong together, in one box. */
export function Group({ title, note, className, children }: { title?: string; note?: ReactNode; className?: string; children: ReactNode }) {
  const id = useId()
  return <section aria-labelledby={title ? id : undefined} className={className}>
    {title && <h4 id={id} className="mb-2 px-1 text-sm font-medium text-muted-foreground">{title}</h4>}
    <Rows className="bg-background!">{children}</Rows>
    {note && <p className="mt-2 px-1 text-muted-foreground">{note}</p>}
  </section>
}

/** What can be done with a row: shown when it is pointed at or holds the keyboard, always where there is only a finger. */
export const ROW_TOOLS = 'flex shrink-0 items-center pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-within:opacity-100 motion-safe:transition-opacity'
