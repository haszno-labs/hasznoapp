// What waits for the owner outside the current conversation: other agents' questions and BLUE's suggestions.
import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import type { BlueState, BlueWaiting } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { pageName } from './model'
import { Btn, IconBtn, type OnError } from './parts'

/** Every open question of the owner's other agents in one place; the answer is given in the agent's own window. */
export function Waiting({ on, compact, onError }: { on: boolean; compact?: boolean; onError: OnError }) {
  const [list, setList] = useState<BlueWaiting[]>([])
  useEffect(() => {
    if (!on) { setList([]); return }
    let mounted = true
    // A failed look keeps the last list; the next one comes in ten seconds.
    const load = (): void => { if (!document.hidden) void api.blue.waiting().then((l) => { if (mounted) setList(l) }, () => undefined) }
    load()
    const timer = window.setInterval(load, 10_000)
    document.addEventListener('visibilitychange', load)
    return () => { mounted = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', load) }
  }, [on])
  if (!list.length) return null
  return <section aria-label="Rád vár" className={compact ? 'w-full border-t border-border pt-3' : undefined}>
    <h2 className="font-semibold">Rád vár ({list.length})</h2>
    <ul className="mt-2 flex flex-col gap-2">{list.map((w) => <li key={w.id} className="rounded-xl bg-card p-3 ring-1 ring-border">
      <div className={cx('flex items-start gap-3', compact ? 'flex-col' : 'flex-wrap')}>
        <div className="min-w-0 flex-1 [overflow-wrap:anywhere]"><p dir="auto" className="font-medium">{w.title}</p>
          <p className="text-xs text-muted-foreground">{w.kind === 'permission' ? 'Engedélyt kér' : 'Kérdez'} · {w.where}</p></div>
        <Btn title="A terminálodban előtérbe hozza ezt a panelt" onClick={() => void api.blue.showWaiting(w.id).catch(onError)}>Odaugrom</Btn>
      </div>
      <p dir="auto" className={cx('mt-1.5 whitespace-pre-wrap select-text [overflow-wrap:anywhere]', compact && 'line-clamp-4 text-muted-foreground')}>{w.text}</p>
    </li>)}</ul></section>
}

export function Suggestions({ state, disabled, onError }: { state: BlueState; disabled: boolean; onError: OnError }) {
  if (!state.suggestions.length) return null
  const act = (id: string, take: boolean): void => void api.blue.suggestion(id, take).catch(onError)
  return <section aria-label="BLUE javaslatai"><h2 className="font-semibold">BLUE javaslatai</h2>
    <ul className="mt-2 flex flex-col gap-2">{state.suggestions.map((s) => <li key={s.id} className="rounded-xl bg-card p-4 ring-1 ring-border">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-[220px] flex-1 [overflow-wrap:anywhere]"><p dir="auto" className="font-medium">{s.title}</p>
          <p dir="auto" className="mt-1 text-muted-foreground">{s.why}</p>
          <details open className="mt-1.5 text-xs text-muted-foreground"><summary className="cursor-pointer py-1">{[s.shop, s.page && pageName(s.page)].filter(Boolean).join(' · ') || 'Egész webshop'} · pontos feladat</summary>
            <p dir="auto" className="mt-1 whitespace-pre-wrap select-text">{s.task}</p></details></div>
        <div className="ml-auto flex gap-1"><Btn disabled={disabled} onClick={() => act(s.id, true)}>Csináld meg</Btn>
          <IconBtn label="Nem kell" onClick={() => act(s.id, false)}><X /></IconBtn></div>
      </div></li>)}</ul></section>
}
