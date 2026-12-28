// A workflow like in Claude: the phases under each other on a line, in each its agents with their state, their time and what they said.
import { useEffect, useState } from 'react'
import { Check, ChevronRight, Minus, Workflow as Sign, X } from 'lucide-react'
import type { BlueWorkflow, BlueWorkflowAgent, BlueWorkflowPhase } from '../../types'
import { cx } from '../shell/ui'
import { DrawnCheck, Btn } from './parts'
import { flowLine, lasted, phaseState, type PhaseState } from './workflowModel'

const WORD: Record<BlueWorkflowAgent['state'], string> = { waiting: 'Vár', working: 'Dolgozik', done: 'Kész', failed: 'Nem sikerült', stopped: 'Leállítva', skipped: 'Nem indult el' }

/** onStop: only for the one that belongs to the conversation of now. */
export function Workflow({ workflow: w, onStop }: { workflow: BlueWorkflow; onStop?: () => void }) {
  const running = w.state === 'running'
  const now = useNow(running)
  const [sure, setSure] = useState(false)
  useEffect(() => {
    if (!sure) return
    const timer = window.setTimeout(() => setSure(false), 4000)
    return () => window.clearTimeout(timer)
  }, [sure])
  const line = flowLine(w)
  return <section aria-label="Munkafolyamat" className="rounded-2xl bg-card p-4 ring-1 ring-border [overflow-wrap:anywhere]">
    <header className="flex items-center gap-3">
      <span aria-hidden className={cx('grid size-9 shrink-0 place-items-center rounded-xl [&_svg]:size-4.5', running ? 'bg-claude/15 text-claude' : w.state === 'done' ? 'bg-ok/15 text-ok' : w.state === 'failed' ? 'bg-destructive/15 text-destructive' : 'bg-secondary text-muted-foreground')}><Sign /></span>
      <div className="min-w-0 flex-1">
        <h2 dir="auto" className="text-base font-semibold">{w.title}</h2>
        <p className="text-sm text-muted-foreground"><span role="status">{line}</span> · <span className="tabular-nums">{lasted(w.startedAt, w.endedAt ?? now)}</span></p>
      </div>
      {running && onStop && <Btn quiet className={cx('-mr-2', sure && 'text-destructive!')} onClick={() => { if (sure) onStop(); setSure(!sure) }}>{sure ? 'Biztosan leállítod?' : 'Leállítás'}</Btn>}
    </header>
    <div aria-hidden className="mt-3 flex gap-1">{w.phases.map((p, i) => <span key={i} className="h-1 overflow-hidden rounded-full bg-input" style={{ flexGrow: p.agents.length }}>
      <span className={cx('block h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none', phaseState(p, w.state) === 'failed' ? 'bg-destructive' : 'bg-claude')} style={{ width: `${100 * p.agents.filter((a) => a.state !== 'waiting' && a.state !== 'working' && a.state !== 'skipped').length / p.agents.length}%` }} />
    </span>)}</div>
    <ol className="mt-4">{w.phases.map((p, i) => {
      const state = phaseState(p, w.state)
      return <li key={i} className="relative pl-9 not-last:pb-4">
        {i < w.phases.length - 1 && <span aria-hidden className={cx('absolute top-7 bottom-1 left-[11px] w-0.5 rounded-full', state === 'done' ? 'bg-claude' : 'bg-input')} />}
        <Node state={state} n={i + 1} />
        <h3 className="flex min-h-6 items-baseline gap-2"><span dir="auto" className={cx('min-w-0 text-read font-semibold', state === 'waiting' && 'text-muted-foreground')}>{p.title}</span>
          <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{p.agents.filter((a) => a.state === 'done').length}/{p.agents.length}</span></h3>
        <ul className="mt-1.5 divide-y divide-border overflow-hidden rounded-2xl bg-background ring-1 ring-border">{p.agents.map((a) => <Agent key={a.name} agent={a} now={now} />)}</ul>
      </li>
    })}</ol>
  </section>
}

function useNow(on: boolean): string {
  const [now, setNow] = useState(() => new Date().toISOString())
  useEffect(() => {
    if (!on) return
    const timer = window.setInterval(() => setNow(new Date().toISOString()), 1000)
    return () => window.clearInterval(timer)
  }, [on])
  return now
}

const Ring = ({ className }: { className?: string }) => <svg aria-hidden viewBox="0 0 24 24" fill="none" strokeWidth="3" strokeLinecap="round" className={cx('motion-safe:animate-spin', className)}><circle cx="12" cy="12" r="9" className="stroke-current opacity-25" /><path d="M12 3a9 9 0 0 1 9 9" className="stroke-current" /></svg>

function Node({ state, n }: { state: PhaseState; n: number }) {
  return <span aria-hidden className={cx('absolute top-0 left-0 grid size-6 place-items-center rounded-full text-xs font-semibold [&_svg]:size-3.5',
    state === 'done' ? 'bg-claude text-background' : state === 'failed' ? 'bg-destructive text-background' : state === 'working' ? 'text-claude' : 'text-muted-foreground ring-2 ring-input ring-inset')}>
    {state === 'done' ? <Check strokeWidth={3} /> : state === 'failed' ? <X strokeWidth={3} /> : state === 'working' ? <Ring className="size-6!" /> : n}
  </span>
}

/** onBox: it stands on the colour that is its own elsewhere. */
const Model = ({ free, onBox }: { free: boolean; onBox?: boolean }) => <span className={cx('shrink-0 rounded-full px-2 py-0.5 text-xs', free ? onBox ? 'bg-card text-muted-foreground' : 'bg-secondary text-muted-foreground' : 'bg-claude/15 text-claude')}>{free ? 'Ingyenes' : 'Claude'}</span>

function Agent({ agent: a, now }: { agent: BlueWorkflowAgent; now: string }) {
  const [open, setOpen] = useState(false)
  // Drawn only when it finishes before the owner's eyes.
  const [was] = useState(a.state)
  const more = !!a.said || !!a.tree
  const body = <>
    <span aria-hidden className={cx('grid size-5 shrink-0 place-items-center [&_svg]:size-4', a.state === 'done' ? 'text-ok' : a.state === 'failed' ? 'text-destructive' : a.state === 'working' ? 'text-claude' : 'text-muted-foreground')}>
      {a.state === 'done' ? was === 'done' ? <Check /> : <DrawnCheck /> : a.state === 'failed' ? <X /> : a.state === 'working' ? <Ring /> : a.state === 'waiting' ? <span className="size-2 rounded-full bg-input" /> : <Minus />}
    </span>
    <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2.5">
      <span dir="auto" className={cx('min-w-0 text-read', a.state === 'skipped' && 'text-muted-foreground')}>{a.name}</span>
      <span className="flex items-center gap-2 text-xs">
        <span className={cx(a.state === 'failed' ? 'text-destructive' : 'text-muted-foreground', a.state !== 'failed' && a.state !== 'stopped' && 'sr-only')}>{WORD[a.state]}</span>
        <Model free={a.free} />
      </span>
    </span>
    <span className="w-18 shrink-0 text-right text-sm text-muted-foreground tabular-nums">{a.startedAt ? lasted(a.startedAt, a.endedAt ?? now) : ''}</span>
    <ChevronRight aria-hidden className={cx('size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', open && 'rotate-90', !more && 'invisible')} />
  </>
  const row = 'flex min-h-11 w-full items-center gap-2.5 px-3 py-1.5 text-left'
  return <li>
    {more ? <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cx(row, 'hover:bg-secondary')}>{body}</button> : <div className={row}>{body}</div>}
    {open && more && <div className="pr-3 pb-3 pl-10.5 text-sm text-muted-foreground select-text">
      {a.said && <p dir="auto" className="whitespace-pre-wrap">{a.said}</p>}
      {a.tree && <p className="mt-1 text-xs">Munkafa: {a.tree}</p>}
    </div>}
  </li>
}

/** Before the yes: every agent with its whole task. */
export function WorkflowPlan({ phases }: { phases: readonly BlueWorkflowPhase[] }) {
  return <ol className="select-text">{phases.map((p, i) => <li key={i} className="relative pl-9 not-last:pb-4">
    {i < phases.length - 1 && <span aria-hidden className="absolute top-7 bottom-1 left-[11px] w-0.5 rounded-full bg-input" />}
    <Node state="waiting" n={i + 1} />
    <h3 dir="auto" className="min-h-6 text-read font-semibold"><span className="sr-only">{i + 1}. fázis: </span>{p.title}</h3>
    <ul className="mt-1.5 divide-y divide-border rounded-2xl bg-secondary">{p.agents.map((a) => <li key={a.name} className="px-4 py-2.5">
      <p className="flex items-start gap-2"><span dir="auto" className="min-w-0 flex-1 text-sm font-semibold">{a.name}</span>
        <Model free={a.free} onBox /></p>
      <p dir="auto" className="mt-0.5 text-sm whitespace-pre-wrap">{a.task}</p>
      <p className="mt-1 text-xs text-muted-foreground">{a.write ? 'Írhat' : 'Csak olvas'} · {a.on ? <>ennek a munkafájában: <bdi>{a.on}</bdi></> : <>{a.folder}{a.write && ' · saját munkafát kap'}</>}</p>
    </li>)}</ul>
  </li>)}</ol>
}
