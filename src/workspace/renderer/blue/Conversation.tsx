// The conversation: the owner's words in a bubble, BLUE's answer as formatted text, the team's own talk folded away.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Check, ChevronRight, Copy, Save } from 'lucide-react'
import { BLOG_SAVED, blogDrafts } from '../../timed-drafts'
import type { BlueMessage, BlueRun, BlueState } from '../../types'
import { cx } from '../shell/ui'
import { Ideas } from './Ideas'
import { Workflow } from './Workflow'
import { Markdown } from './Markdown'
import { changedPages, clock, day, hasChanges, outcome, pageName, whoName } from './model'
import { Btn, Flags, IconBtn, TopBar, type OnError } from './parts'
import { Changes } from './Result'
import { Shot, Shots } from './Shot'
import { Spent } from './Spent'
import { SpeakButton } from './Voice'

/** The reading column: one width for the messages, the ask and the composer. */
export const COLUMN = 'mx-auto w-full max-w-[752px] px-4'

export function Bubble({ children, meta, above }: { children: ReactNode; meta: ReactNode; /** Between the two. */ above?: ReactNode }) {
  return <article className="ml-auto flex w-fit max-w-[85%] min-w-0 flex-col items-end gap-1">
    <p className="text-xs text-muted-foreground">{meta}</p>
    {above}
    <p dir="auto" className="rounded-3xl bg-secondary px-4 py-3 text-read leading-6 whitespace-pre-wrap select-text [overflow-wrap:anywhere]">{children}</p>
  </article>
}

/** When each conversation on the screen first showed something. What comes into it later has just arrived; what was there with it has not. */
const opened = new WeakMap<Element, number>()

function useArrived<T extends Element>(): [(node: T | null) => void, boolean] {
  const node = useRef<T | null>(null)
  const [arrived, setArrived] = useState(false)
  useLayoutEffect(() => {
    // Only the live conversation is a log: an earlier one, opened from history, is there at once.
    const log = node.current?.closest('[role="log"]')
    if (!log) return
    const since = opened.get(log)
    if (since === undefined) opened.set(log, performance.now())
    else if (performance.now() - since > 500) setArrived(true)
  }, [])
  // Once only: a screen that was hidden and shown again must not play it again.
  useEffect(() => {
    if (!arrived) return
    const timer = window.setTimeout(() => setArrived(false), 700)
    return () => window.clearTimeout(timer)
  }, [arrived])
  return [(el) => { node.current = el }, arrived]
}

export function Answer({ children }: { children: string }): ReactNode {
  const [ref, arrived] = useArrived<HTMLDivElement>()
  return <div ref={ref} className="min-w-0"><Markdown text={children} appear={arrived} answer /></div>
}

/** Under an answer: copy it, or hear it. */
export function CopyAnswer({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return <>
    <IconBtn label={done ? 'Kimásolva' : 'Válasz másolása'} onClick={() => void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }, () => undefined)}>{done ? <Check /> : <Copy />}</IconBtn>
    <SpeakButton key={text} text={text} />
  </>
}

/** "Kész ›": one quiet line that opens what the team did and said. */
export function Steps({ run, steps, label, live }: { run: BlueRun; steps: BlueMessage[]; label: string; live?: boolean }) {
  // The first thing a conversation shows: it marks when the conversation was opened.
  const [mark] = useArrived<HTMLSpanElement>()
  const dot = live && <span aria-hidden className="size-2 shrink-0 rounded-full bg-identity motion-safe:animate-pulse" />
  if (!steps.length) return <p className="flex min-h-8 items-center gap-2 text-muted-foreground"><span ref={mark} hidden />{dot}{label}</p>
  return <details className="group text-muted-foreground">
    <summary className="-mx-2 flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-md px-2 hover:text-foreground [&::-webkit-details-marker]:hidden">
      <span ref={mark} hidden />{dot}<span>{label} · {steps.length} lépés</span><ChevronRight aria-hidden className="size-4 group-open:rotate-90 motion-safe:transition-transform" />
    </summary>
    <ol className="mt-1 mb-2 flex flex-col gap-3 border-l border-input pl-4 text-xs">{steps.map((m, i) => <li key={`${m.at}-${i}`}>
      {m.kind === 'save' ? <p className="flex items-center gap-2"><Save aria-hidden className="size-3.5 shrink-0 text-brand" />
        <span className="min-w-0 flex-1 truncate">{whoName(run, m.from)}: vázlat mentve{m.from === 'blue' && ` (${pageName(m.text)})`}</span><time>{clock(m.at)}</time></p>
        : <><p className="flex gap-1.5"><span className="font-medium text-foreground">{whoName(run, m.from)}</span><span className="min-w-0 truncate">→ {whoName(run, m.to)}</span><time className="ml-auto shrink-0 pl-3">{clock(m.at)}</time></p>
          <p dir="auto" className="mt-1 line-clamp-4 whitespace-pre-wrap select-text [overflow-wrap:anywhere]" title={m.text}>{m.text}</p></>}
    </li>)}</ol>
  </details>
}

/** An earlier run, read only: what was asked, what came of it and what it changed. */
export function Past({ run, state, onBack, onSettings, onError, inTeam }: { run: BlueRun; state: BlueState; onBack: () => void; onSettings: () => void; onError: OnError; /** The team's page has its own top bar. */ inTeam?: boolean }) {
  return <>
    {!inTeam && <TopBar left={<Btn quiet onClick={onBack}><ArrowLeft aria-hidden />Vissza</Btn>}><Flags state={state} onSettings={onSettings} /></TopBar>}
    <div tabIndex={0} role="region" aria-label="Korábbi beszélgetés" className="min-h-0 flex-1 overflow-y-auto"><PastBody run={run} canUndo={!state.starting && state.run?.state !== 'running'} onError={onError} /></div>
  </>
}

function PastBody({ run, canUndo, onError }: { run: BlueRun; canUndo: boolean; onError: OnError }) {
  return <div className={cx(COLUMN, 'flex flex-col gap-4 py-8')}>
    <Bubble meta={`${day(run.createdAt)} ${clock(run.createdAt)}`}>{run.goal}</Bubble>
    <div>
      <p className="flex min-h-8 items-center text-muted-foreground">{outcome(run)}{hasChanges(run) && ` · módosult: ${changedPages(run).map(pageName).join(', ')}`}</p>
      {run.summary ? <Answer>{run.summary}</Answer> : <p className="text-muted-foreground">Ehhez a beszélgetéshez nincs összefoglaló.</p>}
      {blogDrafts(run).length > 0 && <p className="mt-3">{blogDrafts(run).map((title) => <span key={title} dir="auto" className="block">{BLOG_SAVED}{title}</span>)}</p>}
      {run.ideas && <div className="mt-4"><Ideas ideas={run.ideas} /></div>}
      {run.workflow && <div className="mt-4"><Workflow workflow={run.workflow} /></div>}
      {run.messages.some((m) => m.picture) && <div className="mt-4 flex flex-col gap-4">{run.messages.map((m) => m.picture && (m.pictures?.length ? <Shots key={m.picture} runId={run.id} ids={[m.picture, ...m.pictures]} /> : <Shot key={m.picture} runId={run.id} id={m.picture} caption={m.from === 'owner' ? 'A képed' : m.text} video={m.video} />))}</div>}
      <div className="mt-2 -ml-3 flex flex-wrap items-center gap-1">{run.summary && <CopyAnswer text={run.summary} />}<Changes run={run} canUndo={canUndo} onError={onError} /></div>
      <Spent spent={run.spent} credits={run.credits} />
    </div>
    <p className="border-t border-border pt-3 text-xs text-muted-foreground">Ez egy korábbi beszélgetés, csak olvasható.</p>
  </div>
}
