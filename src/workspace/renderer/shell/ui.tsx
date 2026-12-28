import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'

export const cx = (...c: (string | false | null | undefined)[]): string => c.filter(Boolean).join(' ')
export const errorText = (err: unknown): string => err instanceof Error ? err.message : 'Ismeretlen hiba.'

export function IconButton({ label, active, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return <button type="button" aria-label={label} title={label} {...rest}
    className={cx('grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent/60 hover:text-foreground [&_svg]:size-4',
      active && 'bg-accent text-foreground', className)} />
}

export function Button({ primary, danger, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean; danger?: boolean }) {
  return <button type="button" {...rest} className={cx('inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-3 font-medium [&_svg]:size-4',
    primary ? 'bg-primary text-primary-foreground hover:bg-primary/90' : danger ? 'bg-destructive/20 text-destructive hover:bg-destructive/30' : 'bg-secondary hover:bg-accent', className)} />
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return <div role="group" aria-label={label} className="flex rounded-lg bg-background/60 p-0.5 ring-1 ring-border">
    {options.map(([id, text]) => <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}
      className={cx('h-6 flex-1 rounded-md px-2.5 pointer-coarse:h-11 whitespace-nowrap text-muted-foreground', id === value && 'bg-accent font-medium text-foreground')}>{text}</button>)}
  </div>
}

/** A modal on the native <dialog>: focus stays inside, Escape closes it, focus returns afterwards. */
export function Modal({ label, onClose, className, children }: { label: string; onClose: () => void; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    ref.current?.showModal()
    return () => before?.focus?.()
  }, [])
  return <dialog ref={ref} aria-label={label} onCancel={(e) => { e.preventDefault(); onClose() }}
    onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    className={cx('mx-auto mt-[14vh] mb-auto rounded-xl bg-popover p-0 text-foreground shadow-floating backdrop:bg-black/60 backdrop:backdrop-blur-sm', className)}>{children}</dialog>
}
