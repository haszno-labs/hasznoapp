// Status-bar marks and the Usage popover. Design adapted from Orca (MIT): components/status-bar.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUpDown, ChevronRight, RefreshCw, TriangleAlert } from 'lucide-react'
import type { ProviderUsage, UsageWindow } from '../../types'
import { api } from '../api'
import { AgentMark } from '../shell/Sidebar'
import { IconButton, Segmented, cx } from '../shell/ui'
import { STATE_TEXT, fullest, shownPct, untilText } from './format'

const NAME = { claude: 'Claude', codex: 'Codex' }
const capital = (s: string): string => s[0]!.toUpperCase() + s.slice(1)

function Bar({ w, mode, wide }: { w: UsageWindow; mode: 'used' | 'left'; wide?: boolean }) {
  return <span aria-hidden className={cx('block h-1.5 overflow-hidden rounded-full bg-accent', wide ? 'w-full' : 'w-11')}>
    <span className={cx('block h-full rounded-full', w.usedPct >= 100 ? 'bg-destructive' : w.usedPct >= 80 ? 'bg-busy' : 'bg-foreground/60')} style={{ width: `${shownPct(w, mode)}%` }} />
  </span>
}

/** version: a new number means that an agent has just stopped, so there may be new numbers. */
export function UsageStatus({ version }: { version: number }) {
  const [list, setList] = useState<ProviderUsage[]>([])
  const [mode, setMode] = useState<'used' | 'left'>('used')
  const [view, setView] = useState<'full' | 'compact'>('compact')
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
  return <div ref={box} className="relative flex h-full items-center" onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); button.current?.focus() } }}>
    <button ref={button} type="button" aria-expanded={open} aria-label="Ügynökök használata" onClick={() => setOpen(!open)} className="flex h-full items-center gap-3 px-2 hover:bg-accent/50">
      <span>{mode === 'used' ? 'Használt' : 'Maradt'}</span><span aria-hidden className="h-3 w-px bg-input" />
      {shown.map((u) => {
        const w = fullest(u)
        return <span key={u.provider} className="flex items-center gap-1.5 text-foreground">
          {u.state === 'limited' && <TriangleAlert aria-label={STATE_TEXT.limited} className="size-3.5 text-busy" />}
          <AgentMark kind={u.provider} />{w ? `${shownPct(w, mode)}%` : <span className="text-muted-foreground">–</span>}
        </span>
      })}
    </button>
    {open && <div role="dialog" aria-label="Használat" className="absolute bottom-full left-1 z-30 mb-2 w-[340px] rounded-xl bg-popover text-[13px] text-foreground shadow-floating">
      <div className="flex items-center gap-1.5 px-3.5 pt-3">
        <h2 className="font-semibold">Használat</h2><span className="text-xs text-muted-foreground">· minden ügynök</span>
        <IconButton label="Használat frissítése" disabled={loading} onClick={() => void load(true)}><RefreshCw className={cx(loading && 'animate-spin')} /></IconButton>
        <button type="button" onClick={() => setMode(mode === 'used' ? 'left' : 'used')} className="ml-auto flex h-7 items-center gap-1.5 rounded-md px-2 text-muted-foreground hover:bg-accent hover:text-foreground">
          {mode === 'used' ? 'Használt' : 'Maradt'}<ArrowUpDown className="size-3.5" /></button>
      </div>
      <div className="border-b border-border px-3.5 pt-2 pb-3"><Segmented label="Nézet" value={view} onChange={setView} options={[['full', 'Részletes'], ['compact', 'Tömör']]} /></div>
      {shown.map((u) => {
        const w = fullest(u)
        const expanded = view === 'full' || opened === u.provider
        return <section key={u.provider} className="border-b border-border last:border-0">
          <button type="button" aria-expanded={expanded} onClick={() => setOpened(opened === u.provider ? null : u.provider)} className="flex h-12 w-full items-center gap-2.5 px-3.5 text-left hover:bg-accent/40">
            <AgentMark kind={u.provider} large /><span className="font-medium">{NAME[u.provider]}{u.plan && <span className="font-normal text-muted-foreground"> · {capital(u.plan)}</span>}</span>
            <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
              {u.state !== 'ok' && STATE_TEXT[u.state]}
              {w && <>{u.state === 'ok' && untilText(w.resetsAt)}<Bar w={w} mode={mode} /><span className="w-9 text-right font-medium text-foreground tabular-nums">{shownPct(w, mode)}%</span></>}
              <ChevronRight className={cx('size-3.5 transition-transform', expanded && 'rotate-90')} />
            </span>
          </button>
          {expanded && <div className="space-y-2.5 px-3.5 pb-3.5 text-xs text-muted-foreground">
            {u.windows.map((x) => <div key={x.label}><p className="mb-1 flex justify-between"><span>{x.label}</span>
              <span>{shownPct(x, mode)}%{untilText(x.resetsAt) && ` · megújul: ${untilText(x.resetsAt)} múlva`}</span></p><Bar w={x} mode={mode} wide /></div>)}
            {u.measuredAt ? <p>Utolsó mérés: {new Date(u.measuredAt).toLocaleString('hu-HU', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}, a Codex helyi naplójából.</p>
              : u.provider === 'claude' ? <p>A Claude Code nem tárolja helyben a keretet. Egy Claude-terminálban a <code>/usage</code> parancs mutatja meg.</p>
                : <p>Még nincs mérés. A Codex első futása után jelenik meg.</p>}
          </div>}
        </section>
      })}
    </div>}
  </div>
}
