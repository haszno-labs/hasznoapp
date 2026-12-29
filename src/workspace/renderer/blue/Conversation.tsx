// The conversation: the owner's words in a bubble, BLUE's answer as formatted text, the team's own talk folded away.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Check, Copy } from 'lucide-react'
import { BLOG_SAVED, blogDrafts } from '../../timed-drafts'
import type { BlueAgent, BlueMessage, BlueRun, BlueState } from '../../types'
import { cx } from '../shell/ui'
import { Ideas } from './Ideas'
import { Workflow } from './Workflow'
import { Markdown } from './Markdown'
import { Fold, Pill, Turning } from './marks'
import { changedPages, clock, day, hasChanges, outcome, STATE_LABEL, whoName } from './model'
import { Btn, DrawnCheck, Flags, IconBtn, TopBar, type OnError } from './parts'
import { Changes } from './Result'
import { Shot, Shots } from './Shot'
import { Spent } from './Spent'
import { elapsed, nowOf, pageTitle } from './talk'
import { SpeakButton } from './Voice'

/** The reading column: one width for the messages, the ask and the composer. */
export const COLUMN = 'mx-auto w-full max-w-[760px] px-4'

/** The owner's words: the only ones in a bubble. */
export function Bubble({ children, meta, above }: { children: ReactNode; meta: ReactNode; above?: ReactNode }) {
  return <article className="msg ml-auto flex w-fit max-w-[85%] min-w-0 flex-col items-end gap-1">
    {above}
    <p dir="auto" className="rounded-[20px] rounded-br-[6px] bg-identity px-4 py-2.5 text-base leading-[1.55] whitespace-pre-wrap text-white select-text selection:bg-white/30 [overflow-wrap:anywhere]">{children}</p>
    <p className="px-1 text-xs text-muted-foreground">{meta}</p>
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

/** The first thing in a conversation: it marks when that was opened, also while there is nothing in it yet. */
export function Opened() {
  const [mark] = useArrived<HTMLSpanElement>()
  return <span ref={mark} hidden />
}

export function Answer({ children }: { children: string }): ReactNode {
  const [ref, arrived] = useArrived<HTMLDivElement>()
  return <div ref={ref} className="min-w-0"><Markdown text={children} appear={arrived} answer /></div>
}

/** The quiet line under an answer: copy it, hear it, and when it came. */
export function Under({ text, time, times = 1, last, children }: { text?: string | null; time: string; /** How often the same was said in a row; time is the last one's. */ times?: number; /** The last answer always shows its signs. */ last?: boolean; children?: ReactNode }) {
  const [done, setDone] = useState(false)
  const often = `${times} alkalommal, utoljára ${time}`
  return <div className="-mt-2 -ml-3.5 flex flex-wrap items-center">
    {times > 1 && <span title={often} className="ml-3.5 inline-flex min-h-6 items-center rounded-full bg-secondary px-2 text-xs font-semibold text-muted-foreground tabular-nums"><span aria-hidden>{times}× · {time}</span><span className="sr-only">{often}</span></span>}
    <span className={cx('flex flex-wrap items-center', !last && 'on-hover')}>
    {text && <IconBtn label={done ? 'Kimásolva' : 'Válasz másolása'} onClick={() => void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }, () => undefined)}>{done ? <Check /> : <Copy />}</IconBtn>}
    {text && <SpeakButton key={text} text={text} />}
    {time && times === 1 && <time className={cx('flex min-h-11 items-center pr-2 text-xs text-muted-foreground tabular-nums', text ? 'pl-1' : 'pl-3.5')}>{time}</time>}
    </span>
    {children}
  </div>
}

/** Its own clock, so that the conversation around it is not drawn again every second. Not read out. */
function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  return <span aria-hidden className="shrink-0 text-xs text-muted-foreground tabular-nums">{elapsed(now - Date.parse(since))}</span>
}

/** One of the team, with its state at the end of the row. */
function Member({ agent: { name, state } }: { agent: BlueAgent }) {
  const word = STATE_LABEL[state]
  return <li className="flex min-h-10 items-center gap-3 text-sm">
    <span dir="auto" className="min-w-0 flex-1 truncate font-medium">{name}</span>
    {state === 'waiting' || state === 'blocked' ? <Pill tone={state === 'waiting' ? 'wait' : 'bad'}>{word}</Pill>
      : <><span className="shrink-0 text-xs text-muted-foreground">{word}</span>{state === 'working' ? <Turning /> : state === 'done' && <DrawnCheck className="size-4.5 text-muted-foreground" />}</>}
  </li>
}

/** What is being done right now. sign: BLUE's mark. since: when it was asked for. note: what it may not do. */
export interface Now { sign: ReactNode; since: string; note: string }

/** What the team did and said between two answers, folded under „Hogyan?”; while BLUE works, in a card under what goes on now.
 *  It is one component in both, so steps the owner opened stay open when the work ends. */
export function Steps({ run, steps, now }: { run: BlueRun; steps: BlueMessage[]; now?: Now | null }) {
  const doing = now && nowOf(run, steps)
  const crew = now ? run.agents.filter((a) => a.id !== 'blue' && a.state !== 'stopped') : []
  return <div role={now ? 'group' : undefined} aria-label={now ? 'Ezen dolgozik BLUE' : undefined} className={now ? 'rounded-[22px] bg-card px-4 pt-3.5 pb-1.5 ring-1 ring-border motion-safe:animate-rise' : '-my-2'}>
    {now && doing && <div key="now" className="flex gap-3 pb-2">
      <span className="mt-px shrink-0">{now.sign}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-3"><p dir="auto" className="min-w-0 flex-1 text-read leading-6 font-semibold [overflow-wrap:anywhere]">{doing.title}</p><Elapsed since={now.since} /></div>
        {doing.text && <p dir="auto" className="line-clamp-2 text-sm leading-[1.5] text-muted-foreground [overflow-wrap:anywhere]">{doing.text}</p>}
        {now.note && <p className="mt-1 text-xs text-muted-foreground">{now.note}</p>}
      </div>
    </div>}
    {crew.length > 0 && <ul key="crew" aria-label="A csapat" className="border-t border-border py-1">{crew.map((a) => <Member key={a.id} agent={a} />)}</ul>}
    {steps.length > 0 && <Fold key="how" label={<span className="text-sm">Hogyan? · {steps.length} lépés</span>} className={now ? 'border-t border-border' : undefined}>
      <ol aria-label="Lépések" className="pt-1 pb-3">{steps.map((m, i) => <Step key={`${m.at}-${i}`} run={run} step={m} last={i === steps.length - 1} live={!!now && i === steps.length - 1} />)}</ol>
    </Fold>}
  </div>
}

/** A dot on the line, who to whom, and the words. */
function Step({ run, step: m, last, live }: { run: BlueRun; step: BlueMessage; last: boolean; live: boolean }) {
  return <li className="relative flex gap-3.5 pb-4 last:pb-0">
    {!last && <span aria-hidden className="absolute top-5 bottom-0 left-1 w-0.5 rounded-full bg-secondary" />}
    <span aria-hidden className={cx('mt-1.5 size-2.5 shrink-0 rounded-full', live ? 'bg-live motion-safe:animate-pulse' : 'bg-ring')} />
    <div className="min-w-0 flex-1">
      <p className="flex items-baseline gap-1.5 text-sm"><span dir="auto" className="max-w-[60%] shrink-0 truncate font-medium">{whoName(run, m.from)}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{m.kind === 'save' ? `vázlatot mentett${m.from === 'blue' ? `: ${pageTitle(run, m.text)}` : ''}` : `→ ${whoName(run, m.to)}`}</span>
        <time className="shrink-0 pl-3 text-xs text-muted-foreground tabular-nums">{clock(m.at)}</time></p>
      {m.kind !== 'save' && <p dir="auto" className="mt-0.5 line-clamp-4 text-sm leading-[1.5] whitespace-pre-wrap text-muted-foreground select-text [overflow-wrap:anywhere]" title={m.text}>{m.text}</p>}
    </div>
  </li>
}

/** An earlier run, read only: what was asked, what came of it and what it changed. */
export function Past({ run, state, onBack, onSettings, onError, inTeam }: { run: BlueRun; state: BlueState; onBack: () => void; onSettings: () => void; onError: OnError; /** The team's page has its own top bar. */ inTeam?: boolean }) {
  return <>
    {!inTeam && <TopBar left={<Btn quiet onClick={onBack}><ArrowLeft aria-hidden />Vissza</Btn>}><Flags state={state} onSettings={onSettings} /></TopBar>}
    <div tabIndex={0} role="region" aria-label="Korábbi beszélgetés" className="relative min-h-0 flex-1 overflow-y-auto"><PastBody run={run} canUndo={!state.starting && state.run?.state !== 'running'} onError={onError} /></div>
  </>
}

function PastBody({ run, canUndo, onError }: { run: BlueRun; canUndo: boolean; onError: OnError }) {
  const how = outcome(run), changed = hasChanges(run) && `módosult: ${changedPages(run).map((p) => pageTitle(run, p)).join(', ')}`
  return <div className={cx(COLUMN, 'flex flex-col gap-6 py-8')}>
    <Bubble meta={`${day(run.createdAt)} ${clock(run.createdAt)}`}>{run.goal}</Bubble>
    <div className="flex flex-col gap-4">
      {run.summary ? <Answer>{run.summary}</Answer> : <p className="text-base text-muted-foreground">Ehhez a beszélgetéshez nincs összefoglaló.</p>}
      {blogDrafts(run).length > 0 && <p>{blogDrafts(run).map((title) => <span key={title} dir="auto" className="block">{BLOG_SAVED}{title}</span>)}</p>}
      {run.ideas && <Ideas ideas={run.ideas} />}
      {run.workflow && <Workflow workflow={run.workflow} />}
      {run.messages.map((m) => m.picture && (m.pictures?.length ? <Shots key={m.picture} runId={run.id} ids={[m.picture, ...m.pictures]} /> : <Shot key={m.picture} runId={run.id} id={m.picture} caption={m.from === 'owner' ? 'A képed' : m.text} video={m.video} />))}
      <Under text={run.summary} time="" last><Changes run={run} canUndo={canUndo} onError={onError} /></Under>
      <div className="-mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-muted-foreground">
        {how.endsWith('nézd át') ? <Pill tone="wait">{how}</Pill> : <span>{how}</span>}{changed && <><span aria-hidden>·</span><span dir="auto" className="min-w-0 [overflow-wrap:anywhere]">{changed}</span></>}
      </div>
      <div className="-mt-3"><Spent spent={run.spent} credits={run.credits} /></div>
    </div>
    <p className="border-t border-border pt-3 text-xs text-muted-foreground">Ez egy korábbi beszélgetés, csak olvasható.</p>
  </div>
}
