// "Idővonal": the days backwards, on each what happened in which conversation and who did it.
import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, ListChecks, MessageSquare, Save, Search, type LucideIcon } from 'lucide-react'
import type { BlueHistoryHit, BlueState } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { COLUMN } from './Conversation'
import { otherHits } from './notes'
import { clock, day } from './model'
import { Btn, Flags, TopBar } from './parts'
import { timeline, type Happening, type Talk } from './timelineDays'

const ICON: Record<Happening['kind'], LucideIcon> = { save: Save, message: MessageSquare, step: ListChecks }
const SHOWN = 4

interface Props { state: BlueState; query: string; setQuery: (q: string) => void; onCurrent: () => void; onPast: (id: string) => void; onSettings: () => void }

export function Timeline({ state, query, setQuery, onCurrent, onPast, onSettings }: Props) {
  const days = useMemo(() => timeline(state.run, state.past, query), [state.run, state.past, query])
  const history = useHistory(query)
  const more = otherHits(history, new Set(days.flatMap((d) => d.talks.map((t) => t.run.id))))
  const found = days.reduce((n, d) => n + d.talks.length, 0) + more.length
  /** A hit opens only while the app still holds that conversation. */
  const opens = (id: string): (() => void) | null => state.run?.id === id ? onCurrent : state.past.some((r) => r.id === id) ? () => onPast(id) : null
  const empty = !state.run && !state.past.length && !query.trim()
  return <>
    <TopBar><Flags state={state} onSettings={onSettings} /></TopBar>
    <div tabIndex={0} role="region" aria-label="Idővonal" className="min-h-0 flex-1 overflow-y-auto">
      <div className={cx(COLUMN, 'pb-10')}>
        <h1 className="text-2xl font-semibold tracking-tight">Idővonal</h1>
        {empty ? <p className="mt-3 text-muted-foreground">Még nincs mit mutatni. Az első beszélgetésed után itt látod napról napra, mi történt.</p> : <>
          <label className="mt-4 flex min-h-11 items-center gap-2 rounded-full bg-card px-4 ring-1 ring-input focus-within:ring-2 focus-within:ring-identity">
            <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Keresés az idővonalon" placeholder="Keresés a múltban" className="min-h-11 min-w-0 flex-1 bg-transparent text-[15px] text-ellipsis outline-none! placeholder:text-muted-foreground" />
          </label>
          <p role="status" className={found ? 'sr-only' : 'mt-4 text-muted-foreground [overflow-wrap:anywhere]'}>{!query.trim() ? '' : found ? `${found} találat` : `Nincs találat erre: ${query.trim()}`}</p>
          {days.map((d) => <section key={d.key} aria-labelledby={`day-${d.key}`} className="mt-6">
            <h2 id={`day-${d.key}`} className="sticky top-0 z-10 bg-background py-2 text-sm font-semibold first-letter:uppercase">{d.label}</h2>
            <ul className="ml-1.5 border-l border-input">{d.talks.map((t) => <TalkItem key={t.run.id} talk={t} searching={!!query.trim()} onOpen={() => t.current ? onCurrent() : onPast(t.run.id)} />)}</ul>
          </section>)}
          {more.length > 0 && <section aria-labelledby="history-hits" className="mt-6">
            <h2 id="history-hits" className="py-2 text-sm font-semibold">Korábbi beszélgetések</h2>
            <ul className="divide-y divide-border">{more.map((h) => <HistoryHit key={h.id} hit={h} onOpen={opens(h.id)} />)}</ul>
          </section>}
          <p className="mt-8 text-xs text-muted-foreground">A mostani és a legutóbbi 20 beszélgetés látszik; a keresés a régebbiekben is néz.</p>
        </>}
      </div>
    </div>
  </>
}

/** What the app's own history finds for the words. A failed look leaves what the timeline found itself. */
function useHistory(query: string): BlueHistoryHit[] {
  const words = query.trim()
  const [got, setGot] = useState<{ words: string; hits: BlueHistoryHit[] }>({ words: '', hits: [] })
  useEffect(() => {
    if (!words) return
    let current = true
    const timer = window.setTimeout(() => void api.blue.history(words).then((hits) => { if (current) setGot({ words, hits }) }, () => undefined), 350)
    return () => { current = false; window.clearTimeout(timer) }
  }, [words])
  return words && got.words === words ? got.hits : []
}

function HistoryHit({ hit, onOpen }: { hit: BlueHistoryHit; onOpen: (() => void) | null }) {
  const head = <span className="min-w-0 flex-1"><span dir="auto" className="line-clamp-2 text-[15px] leading-6 font-medium">{hit.goal}</span>
    <span className="block text-xs text-muted-foreground">{day(hit.at)}</span></span>
  return <li className="py-2 [overflow-wrap:anywhere]">
    {onOpen ? <button type="button" onClick={onOpen} className="group -mx-2 flex min-h-11 w-[calc(100%+1rem)] items-start gap-3 rounded-lg px-2 py-1 text-left hover:bg-secondary">
      {head}<ArrowRight aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground group-hover:text-foreground" /><span className="sr-only">Beszélgetés megnyitása</span>
    </button> : <div className="flex min-h-11 items-start py-1">{head}</div>}
    {hit.extracts.map((text, i) => <p key={i} dir="auto" className="mt-1 line-clamp-3 text-xs whitespace-pre-wrap text-muted-foreground select-text">{text}</p>)}
  </li>
}

function TalkItem({ talk, searching, onOpen }: { talk: Talk; searching: boolean; onOpen: () => void }) {
  const [all, setAll] = useState(false)
  const { run, events } = talk
  // While searching every hit is shown.
  const hidden = all || searching ? 0 : Math.max(0, events.length - SHOWN)
  const running = talk.current && run.state === 'running'
  return <li className="relative pb-5 pl-5 motion-safe:animate-rise">
    <span aria-hidden className={cx('absolute top-[18px] -left-[4.5px] size-2 rounded-full', running ? 'bg-identity motion-safe:animate-pulse' : run.state === 'finished' ? 'bg-ok' : 'bg-muted-foreground')} />
    <button type="button" onClick={onOpen} className="group -mx-2 flex min-h-11 w-[calc(100%+1rem)] items-start gap-3 rounded-lg px-2 py-2 text-left hover:bg-secondary">
      <span className="min-w-0 flex-1">
        <span dir="auto" className="line-clamp-2 text-[15px] leading-6 font-medium [overflow-wrap:anywhere]">{run.survey ? 'Webshop átnézése' : run.goal}</span>
        <span className="block text-xs text-muted-foreground">{clock(talk.at)} · {running ? 'Most dolgozik' : run.state === 'stopped' ? 'Leállítva' : 'Kész'}</span>
      </span>
      <ArrowRight aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground group-hover:text-foreground" /><span className="sr-only">Beszélgetés megnyitása</span>
    </button>
    {talk.last && run.summary && <p dir="auto" className="mt-1 line-clamp-3 text-sm whitespace-pre-wrap select-text [overflow-wrap:anywhere]">{run.summary}</p>}
    {hidden > 0 && <Btn quiet onClick={() => setAll(true)} className="-ml-3 text-xs">Még {hidden} korábbi esemény</Btn>}
    {events.length > 0 && <ol className="mt-2 flex flex-col gap-2 text-xs">{events.slice(hidden).map((e) => {
      const Icon = ICON[e.kind]
      return <li key={e.key} className="flex gap-2.5">
        <Icon aria-hidden className={cx('mt-0.5 size-3.5 shrink-0', e.kind === 'save' ? 'text-brand' : 'text-muted-foreground')} />
        <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <p className="flex gap-3"><span dir="auto" className="min-w-0 flex-1 truncate font-medium">{e.who}</span>{e.kind !== 'step' && <time dateTime={e.at} className="shrink-0 text-muted-foreground">{clock(e.at)}</time>}</p>
          <p dir="auto" className="mt-0.5 line-clamp-2 whitespace-pre-wrap text-muted-foreground select-text">{e.text}</p>
        </div>
      </li>
    })}</ol>}
  </li>
}
