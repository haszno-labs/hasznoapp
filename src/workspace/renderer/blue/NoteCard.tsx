import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, ChevronDown, TriangleAlert } from 'lucide-react'
import { cx } from '../shell/ui'
import { canFold, copyQuote, type NoteRow } from './markdownTree'

const signs = {
  important: 'bg-warn text-busy [[data-theme=light]_&]:text-[#b45309]',
  warning: 'bg-pill-bad text-destructive',
  next: 'bg-pill-ok text-pill-ok-fg [[data-theme=light]_&]:bg-[#d1fae5] [[data-theme=light]_&]:text-[#047857]'
}

function CopyQuote({ text }: { text: string }) {
  const [result, setResult] = useState('')
  useEffect(() => {
    if (!result) return
    const timer = window.setTimeout(() => setResult(''), 2000)
    return () => window.clearTimeout(timer)
  }, [result])
  async function copy() {
    setResult(await copyQuote(text, value => navigator.clipboard.writeText(value)))
  }
  return <button type="button" className="flex min-h-11 min-w-11 max-w-[42%] items-center justify-center rounded-full text-xs font-semibold" onClick={copy}>
    <span className="grid min-w-0 rounded-full bg-[#04786f] px-3 py-1.5 text-white">
      <span className="invisible col-start-1 row-start-1" aria-hidden>Kimásolva</span>
      <span className="col-start-1 row-start-1" aria-live="polite">{result || 'Másolás'}</span>
    </span>
  </button>
}

type RenderRow = (row: NoteRow, preview: boolean) => ReactNode

function Row({ row, render }: { row: NoteRow; render: RenderRow }) {
  const id = useId()
  const column = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [overflow, setOverflow] = useState(false)
  const warning = row.kind === 'warning'
  const toggle = canFold(row, overflow)
  const collapsed = toggle && !open

  useLayoutEffect(() => {
    if (warning || canFold(row, false)) return
    const el = row.list ? body.current?.querySelector('p') : body.current
    if (!el) return
    // Measure with the same width whether open or closed. The chevron sits outside this column.
    function measure() {
      const box = column.current
      if (!el || !box || !el.clientWidth) return
      box.style.paddingRight = '0px'
      el.style.whiteSpace = 'nowrap'
      const clipped = el.scrollWidth > el.clientWidth
      el.style.whiteSpace = ''
      box.style.paddingRight = ''
      setOverflow(clipped)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    document.fonts.addEventListener('loadingdone', measure)
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', measure)
    }
  }, [row, warning, collapsed])

  return <div className="flex min-h-12 min-w-0 items-center gap-2 px-3 text-sm leading-[1.35]">
    <div className="relative flex min-h-12 min-w-0 flex-1 items-start gap-2.5 py-1.5">
      <span aria-hidden className={cx('mt-1 grid size-[25px] shrink-0 place-items-center rounded-full text-base font-bold', signs[row.kind])}>
        {warning ? <TriangleAlert size={16} strokeWidth={2.5} /> : row.kind === 'next' ? <ArrowRight size={16} /> : '!'}
      </span>
      <div ref={column} className={cx('min-w-0 flex-1', !row.quote && toggle && 'pr-5')}>
        <div dir="auto" className="font-bold">{row.label.replace(/\s*[:：]$/, '')}</div>
        <div id={id} ref={body} dir="auto" inert={collapsed}
          className={cx('min-w-0 [&_.whitespace-nowrap]:whitespace-normal', !collapsed && '[&_a]:relative [&_a]:z-10', !warning && 'text-muted-foreground',
            collapsed ? 'truncate [&_p]:truncate' : 'whitespace-pre-wrap')}>{render(row, collapsed && canFold(row, false))}</div>
      </div>
      {toggle && <button type="button" aria-label={row.label} aria-controls={id} aria-expanded={open}
        className={cx('absolute inset-x-0 top-0 flex min-h-11 min-w-11 items-center justify-end rounded-lg', collapsed && 'bottom-0')}
        onClick={() => setOpen(value => !value)}>
        {!row.quote && <ChevronDown aria-hidden size={16} className={cx('text-muted-foreground [[data-theme=light]_&]:text-[#64748b] motion-safe:transition-transform', open && 'rotate-180')} />}
      </button>}
    </div>
    {row.quote && <CopyQuote key={row.quote} text={row.quote} />}
  </div>
}

export function NoteCard({ rows, render, delay }: { rows: NoteRow[]; render: RenderRow; /** As for the other blocks of an answer that just arrived. */ delay?: number }) {
  return <div style={delay === undefined ? undefined : { animationDelay: `${delay}ms` }} className={cx(delay !== undefined && 'motion-safe:animate-rise [animation-fill-mode:backwards]', 'min-w-0 divide-y divide-border rounded-2xl border border-border bg-card shadow-sm [[data-theme=light]_&]:divide-[#e2e8f0] [[data-theme=light]_&]:border-[#e2e8f0]')}>
    {rows.map((row, i) => <Row key={i} row={row} render={render} />)}
  </div>
}
