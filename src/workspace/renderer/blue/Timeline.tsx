// "Idővonal": the days backwards, on each what happened in which conversation and who did it.
import { useEffect, useMemo, useState } from 'react'
import { ChevronRight, ListChecks, MessageSquare, Save, Search, type LucideIcon } from 'lucide-react'
import { runTitle } from '../../timed-drafts'
import type { BlueHistoryHit, BlueState } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { StandPill, StandSign } from './Agents'
import { COLUMN } from './Conversation'
import { Rows } from './marks'
import { otherHits } from './notes'
import { clock, day, outcome } from './model'
import { Btn, Flags, TopBar } from './parts'
import { moodOf, type Mood } from './BlueMark'
import { currentStand, endedStand } from './stands'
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
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Keresés az idővonalon" placeholder="Keresés a múltban" className="min-h-11 min-w-0 flex-1 bg-transparent text-read text-ellipsis outline-none! placeholder:text-muted-foreground" />
          </label>
          <p role="status" className={found ? 'sr-only' : 'mt-4 text-muted-foreground [overflow-wrap:anywhere]'}>{!query.trim() ? '' : found ? `${found} találat` : `Nincs találat erre: ${query.trim()}`}</p>
          {days.map((d) => <section key={d.key} aria-labelledby={`day-${d.key}`} className="mt-6">
            <h2 id={`day-${d.key}`} className="sticky top-0 z-10 bg-background px-1 py-2 text-sm font-semibold text-muted-foreground first-letter:uppercase">{d.label}</h2>
            <Rows><ul className="divide-y divide-border">{d.talks.map((t) => <TalkItem key={t.run.id} talk={t} mood={moodOf(state)} searching={!!query.trim()} onOpen={() => t.current ? onCurrent() : onPast(t.run.id)} />)}</ul></Rows>
          </section>)}
          {more.length > 0 && <section aria-labelledby="history-hits" className="mt-6">
            <h2 id="history-hits" className="px-1 py-2 text-sm font-semibold text-muted-foreground">Korábbi beszélgetések</h2>
            <Rows><ul className="divide-y divide-border">{more.map((h) => <HistoryHit key={h.id} hit={h} onOpen={opens(h.id)} />)}</ul></Rows>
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

/** The first line of a row, the whole of which opens the conversation. */
const HEAD = 'flex min-h-13 w-full items-center gap-3 px-4 py-2.5 text-left'

function HistoryHit({ hit, onOpen }: { hit: BlueHistoryHit; onOpen: (() => void) | null }) {
  const head = <><span dir="auto" className="line-clamp-2 min-w-0 flex-1 text-read leading-5.5 font-medium">{hit.goal}</span>
    <time dateTime={hit.at} className="shrink-0 text-xs text-muted-foreground tabular-nums">{day(hit.at)}</time></>
  return <li className="[overflow-wrap:anywhere]">
    {onOpen ? <button type="button" onClick={onOpen} className={cx(HEAD, 'hover:bg-secondary/60')}>
      {head}<ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" /><span className="sr-only">Beszélgetés megnyitása</span>
    </button> : <div className={HEAD}>{head}</div>}
    {hit.extracts.length > 0 && <div className="flex flex-col gap-1 px-4 pb-3">{hit.extracts.map((text, i) => <p key={i} dir="auto" className="line-clamp-3 text-xs whitespace-pre-wrap text-muted-foreground select-text">{text}</p>)}</div>}
  </li>
}

function TalkItem({ talk, mood, searching, onOpen }: { talk: Talk; mood: Mood; searching: boolean; onOpen: () => void }) {
  const [all, setAll] = useState(false)
  const { run, events } = talk
  // While searching every hit is shown.
  const hidden = all || searching ? 0 : Math.max(0, events.length - SHOWN)
  const running = talk.current && run.state === 'running'
  const stand = running ? currentStand(run, mood) : endedStand(run)
  const summary = talk.last && run.summary
  return <li className="motion-safe:animate-rise">
    <button type="button" onClick={onOpen} className={cx(HEAD, 'hover:bg-secondary/60')}>
      <span className="min-w-0 flex-1">
        <span dir="auto" className="line-clamp-2 text-read leading-5.5 font-medium [overflow-wrap:anywhere]">{runTitle(run)}</span>
        {stand.tone ? <StandPill stand={stand} className="mt-0.5" /> : <span aria-hidden className="block text-xs text-muted-foreground">{running ? stand.sign === 'working' ? 'Most dolgozik' : stand.word : outcome(run)}</span>}
      </span>
      <time dateTime={talk.at} className="shrink-0 text-xs text-muted-foreground tabular-nums">{clock(talk.at)}</time>
      <StandSign stand={stand} /><span className="sr-only">Beszélgetés megnyitása</span>
    </button>
    {(summary || events.length > 0) && <div className="flex flex-col gap-2 px-4 pb-4">
      {summary && <p dir="auto" className="line-clamp-3 text-sm whitespace-pre-wrap select-text [overflow-wrap:anywhere]">{summary}</p>}
      {hidden > 0 && <Btn quiet onClick={() => setAll(true)} className="-ml-3 w-fit text-xs">Még {hidden} korábbi esemény</Btn>}
      {events.length > 0 && <ol className="flex flex-col gap-2.5 text-xs">{events.slice(hidden).map((e) => {
        const Icon = ICON[e.kind]
        return <li key={e.key} className="flex gap-2.5">
          <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <p className="flex gap-3"><span dir="auto" className="min-w-0 flex-1 truncate font-medium">{e.who}</span>{e.kind !== 'step' && <time dateTime={e.at} className="shrink-0 text-muted-foreground tabular-nums">{clock(e.at)}</time>}</p>
            <p dir="auto" className="mt-0.5 line-clamp-2 whitespace-pre-wrap text-muted-foreground select-text">{e.text}</p>
          </div>
        </li>
      })}</ol>}
    </div>}
  </li>
}
