// Status-bar marks and the Usage popover. Design adapted from Orca (MIT): components/status-bar.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUpDown, ChevronRight, RefreshCw, TriangleAlert } from 'lucide-react'
import type { ProviderUsage, UsageWindow } from '../../types'
import { api } from '../api'
import { Pill, Rows } from '../blue/marks'
import { AgentMark } from '../shell/Sidebar'
import { IconButton, Segmented, cx } from '../shell/ui'
import { Ring } from './Ring'
import { LEVEL, SOURCE, STATE_TEXT, fullest, isOver, levelOf, limitName, shownPct, shownText, stateOf, whenText } from './format'

const NAME = { claude: 'Claude', codex: 'Codex' }
const capital = (s: string): string => s[0]!.toUpperCase() + s.slice(1)
type Mode = 'used' | 'left'

function Bar({ w, mode }: { w: UsageWindow; mode: Mode }) {
  return <span aria-hidden className="mt-2 block h-2 overflow-hidden rounded-full bg-accent">
    <span className={cx('block h-full rounded-full', LEVEL[levelOf(w.usedPct)].bar)} style={{ width: `${shownPct(w, mode)}%` }} />
  </span>
}

/** One limit as on the phone: its name and how much of it is used, the bar, when it renews. */
function Limit({ w, mode, now }: { w: UsageWindow; mode: Mode; now: number }) {
  const over = isOver(w, now), renews = whenText(w.resetsAt, now)
  return <div className="px-3.5 py-3">
    <p className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="text-sm font-medium">{limitName(w.label)}</span>{!over && <span className="text-muted-foreground tabular-nums">{shownText(w, mode)}</span>}</p>
    {over ? <p className="mt-1 text-xs text-muted-foreground">Azóta megújult. Az új érték a következő méréssel jön.</p>
      : <><Bar w={w} mode={mode} />{renews && <p className="mt-2 text-xs text-muted-foreground">Megújul: {renews}</p>}</>}
  </div>
}

function Account({ u, mode, open, now, onToggle }: { u: ProviderUsage; mode: Mode; open: boolean; now: number; /** Without it, it stands open. */ onToggle?: () => void }) {
  const w = fullest(u, now), state = stateOf(u, now)
  const head = <>
    <AgentMark kind={u.provider} large />
    <span className="min-w-0 truncate text-sm font-medium">{NAME[u.provider]}{u.plan && <span className="font-normal text-muted-foreground"> · {capital(u.plan)}</span>}</span>
    <span className="ml-auto flex shrink-0 items-center gap-1.5 text-muted-foreground tabular-nums">
      {open && state !== 'ok' && u.measuredAt && <span className="text-xs">Mérve: {whenText(u.measuredAt, now)}</span>}
      {state === 'limited' ? <Pill tone="bad" icon={<TriangleAlert aria-hidden />}>{STATE_TEXT.limited}</Pill> : state !== 'ok' ? <span className="text-xs">{STATE_TEXT[state]}</span>
        : open ? u.measuredAt && <span className="text-xs">Mérve: {whenText(u.measuredAt, now)}</span> : w && shownText(w, mode)}
      {onToggle && <ChevronRight aria-hidden className={cx('size-4 motion-safe:transition-transform', open && 'rotate-90')} />}
    </span>
  </>
  return <section className="px-3 pb-3">
    {onToggle ? <button type="button" aria-expanded={open} onClick={onToggle} className="block w-full rounded-xl px-1 py-2 text-left hover:bg-secondary">
      <span className="flex min-h-7 items-center gap-2.5">{head}</span>
      {!open && w && <><Bar w={w} mode={mode} /><span className="mt-2 block text-xs text-muted-foreground">{[limitName(w.label), w.resetsAt && `megújul: ${whenText(w.resetsAt, now)}`].filter(Boolean).join(' · ')}</span></>}
    </button> : <div className="flex min-h-11 items-center gap-2.5 px-1">{head}</div>}
    {open && <>
      {u.windows.length > 0 && <Rows className="bg-background!">{u.windows.map((x) => <Limit key={x.label} w={x} mode={mode} now={now} />)}</Rows>}
      <p className="mt-2 px-1 text-xs text-muted-foreground">{u.measuredAt ? SOURCE[u.provider].measured : SOURCE[u.provider].none}</p>
    </>}
  </section>
}

/** version: a new number means that an agent has just stopped, so there may be new numbers. */
export function UsageStatus({ version }: { version: number }) {
  const [list, setList] = useState<ProviderUsage[]>([])
  const [mode, setMode] = useState<Mode>('used')
  const [view, setView] = useState<'full' | 'compact'>('full')
  const [open, setOpen] = useState(false)
  const [opened, setOpened] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  const load = useCallback(async (refresh: boolean) => {
    setLoading(true)
    // Usage is a side note: when it cannot be read, the last numbers stay with the time they were measured.
    try { setList(await api.usage.get(refresh)) } catch { /* see above */ } finally { setLoading(false) }
  }, [])
  useEffect(() => {
    void load(false)
    const timer = setInterval(() => void load(false), 300_000)
    return () => clearInterval(timer)
  }, [load, version])
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent): void => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  const shown = list.filter((u) => u.state !== 'not-installed').sort((a, b) => b.windows.length - a.windows.length)
  if (!shown.length) return null
  // Fresh numbers are asked for every few minutes and draw this again, so the time needs no timer.
  const now = Date.now()
  const spoken = shown.map((u) => { const w = fullest(u, now); return `${NAME[u.provider]} ${w ? shownText(w, mode) : 'nincs friss adat'}${stateOf(u, now) === 'limited' ? ', elérte a keretet' : ''}` }).join(', ')
  return <div ref={box} className="relative flex h-full shrink-0 items-center" onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); button.current?.focus() } }}>
    <button ref={button} type="button" aria-expanded={open} aria-label={`Ügynökök használata: ${spoken}`} onClick={() => setOpen(!open)} className="flex h-full items-center gap-3 rounded-md px-2 hover:bg-accent/50">
      {mode === 'left' && <span>Maradt</span>}
      {shown.map((u) => {
        const w = fullest(u, now)
        return <span key={u.provider} className="flex items-center gap-1.5 text-foreground tabular-nums">
          {stateOf(u, now) === 'limited' && <TriangleAlert aria-hidden className="size-3.5 text-destructive" />}
          <AgentMark kind={u.provider} />{w ? <><Ring used={w.usedPct} shown={shownPct(w, mode)} plain className="size-4" />{shownPct(w, mode)}%</> : <span className="text-muted-foreground">–</span>}
        </span>
      })}
    </button>
    {open && <div role="dialog" aria-label="Használat" className="absolute bottom-full left-1 z-30 mb-2 max-h-[calc(100vh-6rem)] w-[340px] overflow-y-auto rounded-2xl bg-popover text-[13px] text-foreground shadow-floating motion-safe:animate-rise">
      <div className="flex items-center gap-1 pt-3 pr-2.5 pl-4">
        <h2 className="mr-1 text-base font-semibold">Használat</h2>
        <button type="button" onClick={() => setMode(mode === 'used' ? 'left' : 'used')} className="ml-auto flex h-8 items-center gap-1.5 rounded-full px-3 text-muted-foreground hover:bg-secondary hover:text-foreground">
          {mode === 'used' ? 'Használt' : 'Maradt'}<ArrowUpDown aria-hidden className="size-3.5" /></button>
        <IconButton label="Használat frissítése" disabled={loading} onClick={() => void load(true)} className="size-8! rounded-full!"><RefreshCw className={cx(loading && 'motion-safe:animate-spin')} /></IconButton>
      </div>
      <div className="px-4 pt-2 pb-2.5"><Segmented label="Nézet" value={view} onChange={setView} options={[['full', 'Részletes'], ['compact', 'Tömör']]} /></div>
      {shown.map((u) => <Account key={u.provider} u={u} mode={mode} now={now} open={view === 'full' || opened === u.provider} onToggle={view === 'full' ? undefined : () => setOpened(opened === u.provider ? null : u.provider)} />)}
    </div>}
  </div>
}
