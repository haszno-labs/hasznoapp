// Small pieces shared by BLUE's screens.
import { useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'
import { Button, IconButton, cx } from '../shell/ui'
import { BlueMark } from './BlueMark'

export type OnError = (err: unknown) => void

/** A Button with a full 44px target. */
export function Btn({ className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean; danger?: boolean }) {
  return <Button {...rest} className={cx('min-h-11 px-4', rest.primary && 'bg-brand! text-background! hover:bg-brand/90!', className)} />
}

export function IconBtn({ className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return <IconButton {...rest} className={cx('size-11!', className)} />
}

export const Face = ({ className }: { className?: string }): ReactNode =>
  <span aria-hidden className={cx('grid shrink-0 place-items-center rounded-lg bg-identity/20 text-foreground ring-1 ring-identity/60', className ?? 'size-9 [&_svg]:size-5')}><BlueMark /></span>

export function CopyLine({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return <div className="flex min-w-0 items-center gap-2 rounded-md bg-background pl-3 font-mono text-xs ring-1 ring-border">
    <span className="min-w-0 flex-1 truncate select-text" title={text}>{text}</span>
    <IconBtn label={done ? 'Kimásolva' : 'Másolás'} onClick={() => void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }, () => undefined)}>{done ? <Check /> : <Copy />}</IconBtn>
  </div>
}

/** A native checkbox drawn as a switch. */
export function Switch({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input type="checkbox" role="switch" {...rest} className={cx(
    'relative mt-0.5 h-6 w-10 shrink-0 cursor-pointer appearance-none rounded-full bg-accent checked:bg-brand disabled:cursor-default disabled:opacity-50',
    "before:absolute before:top-0.5 before:left-0.5 before:size-5 before:rounded-full before:bg-foreground before:content-[''] checked:before:translate-x-4 checked:before:bg-background motion-safe:before:transition-transform", className)} />
}

/** Enter sends, Shift+Enter breaks the line. */
export const onEnter = (send: () => void) => (e: KeyboardEvent<HTMLTextAreaElement>): void => {
  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() }
}
