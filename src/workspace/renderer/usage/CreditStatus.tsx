// The shop's Haszno credits in the status bar, and the card of haszno.com's menu above it.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { creditLines, creditNumber, usedPct, type CreditState } from '../../credits'
import { api } from '../api'
import { Button, cx } from '../shell/ui'

/** The coin that the creature keeps: the same drawing as on haszno.com (web/src/components/marks/CreditMark.tsx). */
const COIN = <><circle cx="16" cy="16" r="16" fill="#f59e0b" /><path d="M16 8v16" stroke="#fff" strokeWidth="5" strokeLinecap="round" /></>
const Coin = ({ className }: { className: string }) => <svg aria-hidden viewBox="0 0 32 32" fill="none" className={cx('shrink-0', className)}>{COIN}</svg>
const Creature = ({ className }: { className: string }) => <svg aria-hidden viewBox="0 0 64 64" fill="none" className={cx('shrink-0', className)}>
  <defs><linearGradient id="credit-body" x1="6" y1="58" x2="56" y2="16" gradientUnits="userSpaceOnUse"><stop stopColor="#0d9488" /><stop offset=".5" stopColor="#22c55e" /><stop offset="1" stopColor="#a3e635" /></linearGradient></defs>
  <path d="M7 3l14 9a27 27 0 0 1 22 0L57 3c2 8 1 14-2 19a24 24 0 0 1 4 13c0 15-12 26-27 26S5 50 5 35a24 24 0 0 1 4-13C6 17 5 11 7 3z" fill="url(#credit-body)" />
  <path d="M15.5 30a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0zM39.5 30a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0z" fill="#0f172a" />
  <path d="M20 28.5a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0zM44 28.5a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0z" fill="#fff" />
  <g transform="translate(21 37) scale(.6875)">{COIN}</g>
  <path d="M8 41c5 0 11 3 14 7M56 41c-5 0-11 3-14 7" stroke="currentColor" strokeWidth="7" strokeLinecap="round" />
</svg>

/** How much of 100% is used. The colour warns before the end; the words beside it say the same. */
function Ring({ used, plain, className }: { used: number; plain?: boolean; className: string }) {
  return <span aria-hidden className={cx('relative grid shrink-0 place-items-center', className)}>
    <svg viewBox="0 0 44 44" fill="none" strokeWidth={plain ? 7 : 4} className="absolute inset-0 size-full -rotate-90">
      <circle cx="22" cy="22" r="18" className="stroke-foreground/20" />
      {used > 0 && <circle cx="22" cy="22" r="18" stroke="currentColor" strokeLinecap={plain ? 'butt' : 'round'} pathLength={100} strokeDasharray={`${Math.max(2, used)} 100`}
        className={used >= 95 ? 'text-destructive' : used >= 80 ? 'text-busy' : 'text-identity-fg'} />}
    </svg>
    {!plain && <span className="relative text-xs font-semibold tabular-nums">{used}%</span>}
  </span>
}

/** version: a new number means that an agent has just stopped, so credits may have been spent. */
export function CreditStatus({ version }: { version: number }) {
  const [credits, setCredits] = useState<CreditState | null>(null)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const asked = useRef(0)

  const load = useCallback(async (refresh: boolean) => {
    const mine = ++asked.current
    // A side note: when it cannot be read, the last number stays.
    try { const now = await api.credits.get(refresh); if (mine === asked.current) setCredits(now) } catch { /* see above */ }
  }, [])
  useEffect(() => {
    void load(false)
    const timer = setInterval(() => { if (!document.hidden) void load(false) }, 300_000)
    return () => clearInterval(timer)
  }, [load, version])
  // Another account: its number is not known yet, and the old one is not its. Another page of the main window: perhaps another shop.
  useEffect(() => api.credits.onChange((other) => { if (other) { setCredits(null); setOpen(false) } void load(false) }), [load])
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent): void => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  if (!credits) return null
  const used = usedPct(credits), total = creditNumber(credits.total)
  return <div ref={box} className="relative flex h-full items-center" onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); button.current?.focus() } }}>
    <button ref={button} type="button" aria-expanded={open} aria-label={`Kredit: ${total}${used === null ? '' : `, ${used}% elfogyott`}`}
      onClick={() => { if (!open) void load(true); setOpen(!open) }} className="flex h-full items-center gap-1.5 px-2 text-foreground tabular-nums hover:bg-accent/50">
      <Coin className="size-3.5" />{total}{used !== null && <Ring used={used} plain className="size-4" />}
    </button>
    {/* In the corner of the window: over the button it would reach under the preview, which lies above every page. */}
    {open && <div role="dialog" aria-label="Kredit" className="fixed bottom-9 left-2 z-30 w-[320px] rounded-xl bg-popover p-3.5 text-[13px] text-foreground shadow-floating">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 font-semibold"><Creature className="-my-1 size-7" />Kredit</span>
            <span className="flex items-center gap-1.5 text-base font-bold tabular-nums"><Coin className="size-[1.125rem]" />{total}</span>
          </p>
          <div className="mt-1.5 text-xs leading-5 text-muted-foreground">{creditLines(credits).map((line) => <p key={line}>{line}</p>)}</div>
        </div>
        {used !== null && <Ring used={used} className="size-11" />}
      </div>
      <Button className="mt-3 w-full" onClick={() => { button.current?.focus(); setOpen(false); void api.credits.open().catch(() => undefined) }}>Kredit oldal megnyitása<ArrowUpRight aria-hidden /></Button>
    </div>}
  </div>
}
