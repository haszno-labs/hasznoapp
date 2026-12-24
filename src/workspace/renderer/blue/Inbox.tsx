// What waits for the owner outside the current conversation: other agents' questions and BLUE's suggestions.
import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import type { BlueState, BlueWaiting } from '../../types'
import { api } from '../api'
import { pageName } from './model'
import { Btn, IconBtn, type OnError } from './parts'

/** The open questions of the owner's other agents; empty while the whole-computer switch is off. */
export function useWaiting(on: boolean): BlueWaiting[] {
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
  return list
}

/** The answer is given in the agent's own window. */
export function Waiting({ list, onError }: { list: BlueWaiting[]; onError: OnError }) {
  return <ul className="divide-y divide-border">{list.map((w) => <li key={w.id} className="px-3 py-2 [overflow-wrap:anywhere]">
    <p dir="auto" className="font-medium">{w.title}</p>
    <p className="text-xs text-muted-foreground">{w.kind === 'permission' ? 'Engedélyt kér' : 'Kérdez'} · {w.where}</p>
    <p dir="auto" className="mt-1 line-clamp-4 text-xs whitespace-pre-wrap text-muted-foreground select-text">{w.text}</p>
    <Btn title="A terminálodban előtérbe hozza ezt a panelt" onClick={() => void api.blue.showWaiting(w.id).catch(onError)} quiet className="mt-1 -ml-3 text-identity-fg!">Odaugrom</Btn>
  </li>)}</ul>
}

export function Suggestions({ state, disabled, onError }: { state: BlueState; disabled: boolean; onError: OnError }) {
  if (!state.suggestions.length) return null
  const act = (id: string, take: boolean): void => void api.blue.suggestion(id, take).catch(onError)
  return <section aria-label="BLUE javaslatai"><h2 className="text-xs font-medium text-muted-foreground">BLUE javaslatai</h2>
    <ul className="mt-1 divide-y divide-border">{state.suggestions.map((s) => <li key={s.id} className="py-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-[200px] flex-1 text-sm [overflow-wrap:anywhere]"><p dir="auto" className="font-medium">{s.title}</p>
          <p dir="auto" className="mt-1 text-muted-foreground">{s.why}</p>
          <details open className="mt-1 text-xs text-muted-foreground"><summary className="min-h-11 cursor-pointer content-center">{[s.shop, s.page && pageName(s.page)].filter(Boolean).join(' · ') || 'Egész webshop'} · pontos feladat</summary>
            <p dir="auto" className="whitespace-pre-wrap select-text">{s.task}</p></details></div>
        <div className="ml-auto flex gap-1"><Btn disabled={disabled} onClick={() => act(s.id, true)}>Csináld meg</Btn>
          <IconBtn label="Nem kell" onClick={() => act(s.id, false)}><X /></IconBtn></div>
      </div></li>)}</ul></section>
}
