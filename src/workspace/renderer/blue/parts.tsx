// Small pieces shared by BLUE's screens.
import { useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type KeyboardEvent, type ReactNode, type Ref, type RefObject } from 'react'
import { ArrowUp, Check, Copy, Eye, Hourglass, Monitor, Smartphone, Sunrise } from 'lucide-react'
import type { BlueCommand, BlueState } from '../../types'
import { Coin } from '../shell/PayerLogos'
import { Button, IconButton, cx } from '../shell/ui'
import { appendHeard, mayTakeFocus } from './notes'
import { PHONE_LINK } from './model'
import type { SectionId } from './settingsSections'
import { useSlashMenu } from './SlashMenu'
import { MicButton } from './Voice'

export type OnError = (err: unknown) => void

/** A Button with a full 44px target. primary: the one main action, in the colour of the text. quiet: no box until it is pointed at. */
export function Btn({ className, quiet, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean; danger?: boolean; quiet?: boolean }) {
  return <Button {...rest} className={cx('min-h-11 rounded-full! px-4', !rest.primary && !rest.danger && !quiet && 'bg-transparent! ring-1 ring-input ring-inset hover:bg-secondary!', quiet && 'bg-transparent! px-3! text-muted-foreground hover:bg-secondary! hover:text-foreground', className)} />
}

export function IconBtn({ className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return <IconButton {...rest} className={cx('size-11! rounded-full!', className)} />
}

/** The head of a page, 52 px: at the left who one talks to, in the middle the tabs, at the right the round signs. With little room the tabs get a line of their own;
 *  narrower still, the signs stay beside the name and a warning in words takes the last line. */
export function TopBar({ left, middle, children }: { left?: ReactNode; middle?: ReactNode; children?: ReactNode }) {
  // In em, from the size of the text the owner chose: larger words need more room before all of it fits in one line.
  return <div className="@container shrink-0 text-base"><header className={cx('flex min-h-13 flex-wrap items-center gap-x-3 border-b-[0.5px] border-border bg-head pr-1.5 pl-3 text-sm backdrop-blur-xl', !!middle && '@max-[480px]:gap-x-0 @max-[480px]:py-1 @[55em]:grid @[55em]:grid-cols-[minmax(max-content,1fr)_auto_minmax(max-content,1fr)]')}>
    <div className={cx('flex min-w-0 items-center', !!middle && '@max-[480px]:flex-1')}>{left}</div>
    {middle && <div className="order-last flex w-full justify-center @[55em]:order-none @[55em]:w-auto">{middle}</div>}
    <div className={cx('ml-auto flex min-w-0 flex-wrap items-center justify-end', !!middle && '@max-[480px]:contents')}>{children}</div>
  </header></div>
}

/** What is switched on and reaches beyond this window; a broken phone link and unasked messages stand out. */
export function Flags({ state, onSettings }: { state: BlueState; onSettings: (at?: SectionId) => void }) {
  const phoneDown = state.phone.on && state.phone.link !== 'connected'
  const free = state.machineAuto ? 'Automata mód' : state.machineFree ? 'Egész gép, kérdezés nélkül' : null
  // Quiet: a round grey sign. What matters is said in words, in an amber pill.
  const chip = 'flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full text-xs [&_svg]:size-4'
  const quiet = 'sign text-muted-foreground hover:text-foreground'
  const loud = 'px-1 text-busy @max-[480px]:order-last @max-[480px]:basis-full [&>span.pill]:flex [&>span.pill]:min-h-7.5 [&>span.pill]:items-center [&>span.pill]:gap-1.5 [&>span.pill]:rounded-full [&>span.pill]:bg-warn [&>span.pill]:px-2.5 [&>span.pill]:py-1 [&>span.pill]:font-medium'
  return <>
    {state.credits?.on && <button type="button" aria-label={state.credits.trouble ? 'Haszno-kredittel: gond van, beállítás' : 'Haszno-kredittel: beállítás'} title={state.credits.trouble?.text ?? 'BLUE Haszno-kredittel dolgozik'} onClick={() => onSettings('model')} className={cx(chip, quiet)}><span className="relative grid place-items-center"><Coin />{state.credits.trouble && <span aria-hidden className="absolute -top-1 -right-1 size-2 rounded-full bg-busy ring-2 ring-background" />}</span></button>}
    {state.daily && <button type="button" aria-label="Reggeli átnézés beállítása" title="Reggeli átnézés bekapcsolva" onClick={() => onSettings('daily')} className={cx(chip, quiet)}><Sunrise aria-hidden /></button>}
    {state.looksOnly && <button type="button" aria-label="Csak néz: beállítás" title="BLUE most csak néz: semmin nem változtat" onClick={() => onSettings('may')} className={cx(chip, loud)}><span className="pill"><Eye aria-hidden />Csak néz</span></button>}
    {state.machine && <button type="button" aria-label={free ? `${free}: beállítás` : 'Egész gép beállítása'} title={state.machineAuto ? 'Automata mód: amit az app ellenőrzött, az kérdezés nélkül megy' : state.machineFree ? 'Egész gép, kérdezés nélkül irányíthat' : 'Egész gép'} onClick={() => onSettings('machine')}
      className={cx(chip, free ? loud : quiet)}>{free ? <span className="pill text-left"><Monitor aria-hidden className="shrink-0" />{free}</span> : <Monitor aria-hidden />}</button>}
    {state.phone.on && <button type="button" aria-label={phoneDown ? 'Telefon: nincs kapcsolat, beállítás' : 'Telefonos elérés beállítása'} title={state.phone.note ?? PHONE_LINK[state.phone.link]} onClick={() => onSettings('phone')}
      className={cx(chip, phoneDown ? loud : quiet)}>{phoneDown ? <span className="pill text-left"><Smartphone aria-hidden className="shrink-0" />Telefon: nincs kapcsolat</span> : <Smartphone aria-hidden />}</button>}
  </>
}

/** The rounded box at the foot of the column: the text, what belongs to it, the microphone and the round send button. commands: what a slash at the beginning offers. */
export function Composer({ label, send, value, onChange, onSend, disabled, blocked, rows, placeholder, autoFocus, inputRef, commands, children }: {
  label: string; send: string; value: string; onChange: (v: string) => void; onSend: () => void; disabled: boolean; blocked: boolean; rows: number; placeholder: string; autoFocus?: boolean; inputRef?: RefObject<HTMLTextAreaElement | null>; commands?: () => Promise<BlueCommand[]>; children?: ReactNode
}) {
  const own = useRef<HTMLTextAreaElement>(null)
  const box = inputRef ?? own
  // The words arrive a while after the press: they go after what stands there by then.
  const latest = useRef(value)
  latest.current = value
  const [problem, setProblem] = useState('')
  const dictated = (text: string): void => {
    onChange(appendHeard(latest.current, text))
    // Writing it down takes a while: the keyboard stays where the owner has taken it since.
    requestAnimationFrame(() => {
      const el = box.current
      if (el && mayTakeFocus<Node>(document.activeElement, document.body, el.form)) el.focus()
    })
  }
  const slash = useSlashMenu({ value, load: commands, onPick: onChange })
  // One row: a single line with the buttons beside it. More rows: what belongs to the text sits under it.
  const line = rows === 1
  const extra = <div className={cx('flex min-w-0 items-center', line ? 'max-w-[35%] min-h-11 max-sm:hidden' : 'flex-1')}>{children}</div>
  const buttons = <>
    <div className="flex max-w-[45%] min-w-0 shrink-0 justify-end"><MicButton onText={dictated} disabled={disabled} onError={setProblem} /></div>
    <button type="submit" aria-label={send} title={send} disabled={blocked} className="group/send grid size-11 shrink-0 place-items-center text-white disabled:opacity-100 [&_svg]:size-5"><span className="grid size-9 place-items-center rounded-full bg-identity group-disabled/send:bg-off"><ArrowUp aria-hidden /></span></button>
  </>
  return <form onSubmit={(e) => { e.preventDefault(); setProblem(''); onSend() }} className={cx('shrink-0 rounded-[24px] bg-card p-1 shadow-[0_0_0_0.5px_var(--input),0_4px_16px_#0f172a14] focus-within:shadow-[0_0_0_2px_var(--identity),0_4px_16px_#0f172a14]', line && 'flex items-end gap-1', line && problem && 'flex-wrap', slash.open && '[anchor-name:--slash]')}>
    {slash.menu}
    <textarea ref={box} {...slash.box} autoFocus={autoFocus} aria-label={label} rows={rows} maxLength={4000} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (!slash.onKey(e)) onEnter(onSend)(e) }}
      placeholder={placeholder} className={cx('block resize-none bg-transparent px-3 text-base leading-6 outline-none! placeholder:text-muted-foreground', line ? 'field-sizing-content max-h-32 min-h-11 min-w-0 flex-1 py-2.5' : 'field-sizing-content max-h-[45vh] w-full pt-2 pb-1')} style={line ? undefined : { minHeight: rows * 24 + 12 }} />
    {line ? <>{extra}{buttons}</> : <div className="flex items-center gap-2">{extra}{buttons}</div>}
    <p role="status" className={problem ? 'order-last basis-full px-3 pt-1 pb-1 text-xs text-busy select-text [overflow-wrap:anywhere]' : 'sr-only'}>{problem}</p>
  </form>
}

export function CopyLine({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return <div className="flex min-w-0 items-center gap-2 rounded-md bg-background pl-3 font-mono text-xs ring-1 ring-border">
    <span className="min-w-0 flex-1 truncate select-text" title={text}>{text}</span>
    <IconBtn label={done ? 'Kimásolva' : 'Másolás'} onClick={() => void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }, () => undefined)}>{done ? <Check /> : <Copy />}</IconBtn>
  </div>
}

/** The shape of something that is still loading. Size it with classes; the words belong to a role="status" beside it. */
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cx('block rounded-md bg-muted motion-safe:animate-shimmer', className ?? 'h-4 w-full')} />
}

/** A check mark that draws itself when it appears. Without a label it is decoration: say the state in words beside it. */
export function DrawnCheck({ className, label }: { className?: string; label?: string }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
    role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} className={cx('shrink-0', className ?? 'size-4')}>
    <path d="M5 12.5 9.5 17 19 7.5" pathLength={1} className="motion-safe:animate-draw" />
  </svg>
}

/** What holds back new agents right now, in one quiet line. */
export function Limit({ text }: { text: string | null }) {
  return <p role="status" className={text ? 'flex items-center justify-center gap-2 text-center text-xs text-busy [overflow-wrap:anywhere]' : 'sr-only'}>{text && <><Hourglass aria-hidden className="size-3.5 shrink-0" /><span dir="auto" className="min-w-0">{text}</span></>}</p>
}

/** How full BLUE's conversation is, and that it is being summarized right now. The app sends it only when it matters; the figure is not read out at each change. */
export function ContextLine({ context }: { context: BlueState['context'] }) {
  const busy = context?.compacting === true
  return <>
    <p role="status" className={busy ? 'flex items-center justify-center gap-2 text-center text-xs text-muted-foreground' : 'sr-only'}>{busy && <><span aria-hidden className="size-2 shrink-0 rounded-full bg-identity motion-safe:animate-pulse" />BLUE most összefoglalja a beszélgetést. Írhatsz neki, utána válaszol.</>}</p>
    {context && !busy && <p className="text-center text-xs text-muted-foreground">A beszélgetés {context.used}%-ban megtelt. Ha betelik, BLUE összefoglalja, és onnan folytatja.</p>}
  </>
}

/** One part of a page. The heading takes the focus when a row it held is gone. */
export function Part({ id, title, note, headingRef, children }: { id: string; title: string; note: string; headingRef?: Ref<HTMLHeadingElement>; children: ReactNode }) {
  return <section aria-labelledby={id}>
    <h2 id={id} ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none!">{title}</h2>
    <p className="mt-1 text-muted-foreground">{note}</p>
    {children}
  </section>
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
