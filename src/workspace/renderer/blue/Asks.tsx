// What waits for the owner's yes, pinned above the composer: one card at a time, so the buttons always belong to what is read.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowRight, Bot, CirclePause, CircleStop, Cloud, FolderOpen, GitMerge, ListChecks, PanelTopClose, Reply, Send, SquareTerminal, Store, Tag, TriangleAlert, Workflow } from 'lucide-react'
import { afterYes, LOST, payerOf, WATCH } from '../../approvals'
import type { BlueAsk, BlueMachineAsk, BluePlanStep } from '../../types'
import { api } from '../api'
import { PayerLogo } from '../shell/PayerLogos'
import { cx } from '../shell/ui'
import { askRows } from './askRows'
import { Numbered, Tile } from './marks'
import { clock } from './model'
import { Btn, type OnError } from './parts'
import { flowWords } from './Plan'
import { approve, order } from './planLayout'
import { WorkflowPlan } from './Workflow'

/** The main process puts this into a plan's reason only while it is true; it is shown right above the buttons. */
const COVERS = 'Az igened arra is szól, hogy BLUE ezeknek az ügynököknek később üzenhessen.'

const SIGN: Record<BlueMachineAsk['action'], ReactNode> = {
  edit: <FolderOpen />, inspect: <FolderOpen />, start: <Bot />, interrupt: <CircleStop />, choose: <Reply />, plan: <ListChecks />, workflow: <Workflow />, cloud: <Cloud />, close: <PanelTopClose />, pause: <CirclePause />, merge: <GitMerge />, command: <SquareTerminal />
}
const signOf = (ask: BlueAsk): ReactNode => ask.kind === 'message' ? <Send /> : ask.kind === 'machine' ? SIGN[ask.action] : /pric/.test(ask.tool) ? <Tag /> : <Store />

/** Asks that have already called for attention: shown again (the card was hidden), they stay quiet. */
const called = new Set<string>()

export function Asks({ asks, onError }: { asks: BlueAsk[]; onError: OnError }) {
  const ask = asks[0]
  const box = useRef<HTMLDivElement>(null)
  const answered = useRef(false)
  // The card with the pressed button is gone: the keyboard stays here instead of falling back to the start of the page.
  useEffect(() => {
    if (answered.current) box.current?.focus()
    answered.current = false
  }, [ask?.id])
  return <div ref={box} tabIndex={-1} className="flex min-h-0 flex-col outline-none!">
    <p role="status" className="sr-only">{ask ? `Jóváhagyásra vár: ${ask.kind === 'message' ? `üzenet neki: ${ask.to}` : ask.title}` : ''}</p>
    {ask && <AskCard key={ask.id} ask={ask} more={asks.length - 1} onAnswer={() => { answered.current = true }} onError={onError} />}
  </div>
}

function AskCard({ ask, more, onAnswer, onError }: { ask: BlueAsk; more: number; onAnswer: () => void; onError: OnError }) {
  // The next card appears where the last one was: a double click must not answer it unread.
  const [armed, setArmed] = useState(false)
  const [sent, setSent] = useState(false)
  const [cloudToday, setCloudToday] = useState(false)
  // Yes only to what was on the screen to its end.
  const [read, setRead] = useState(false)
  /** Something is under the lower edge right now. */
  const [below, setBelow] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const whyNot = useId()
  const [call, setCall] = useState(() => !called.has(ask.id))
  useEffect(() => { called.add(ask.id) }, [ask.id])
  useEffect(() => {
    const timer = window.setTimeout(() => setArmed(true), 600)
    return () => window.clearTimeout(timer)
  }, [])
  const look = (): void => {
    const b = body.current
    if (!b || b.clientHeight <= 0) return
    const end = b.scrollHeight - b.scrollTop - b.clientHeight < 8
    setBelow(!end)
    if (end) setRead(true)
  }
  // The button is gone at the end: the keyboard goes on in what it scrolled.
  const toEnd = (): void => {
    body.current?.focus({ preventScroll: true })
    body.current?.scrollTo({ top: body.current.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  useEffect(() => {
    if (!body.current) return
    look()
    const size = new ResizeObserver(look)
    size.observe(body.current)
    return () => size.disconnect()
  }, [])
  const answer = (yes: boolean): void => {
    setSent(true)
    onAnswer()
    if (yes && ask.kind === 'machine' && ask.action === 'plan') approve()
    api.blue.answer(ask.id, yes, yes && cloudToday).catch((err: unknown) => { setSent(false); onError(err) })
  }
  const steps = ask.kind === 'machine' && ask.action === 'plan' ? ask.steps ?? [] : null
  const phases = ask.kind === 'machine' && ask.action === 'workflow' ? ask.phases ?? [] : null
  const covers = !!steps && ask.kind === 'machine' && ask.why.includes(COVERS)
  const view = ask.kind === 'message' ? { title: `Üzenet küldése: ${ask.to}`, why: 'BLUE üzenne egy másik ügynöknek a gépeden.', details: [{ label: 'Üzenet', value: ask.text }], high: false, at: '' }
    : { title: ask.title, why: covers ? ask.why.replace(COVERS, '').trim() : ask.why, details: ask.details, high: ask.risk === 'high', at: ask.kind === 'haszno' ? clock(ask.at) : '' }
  // What the app itself found in a command stands out; on every other card these labels are only words.
  const command = ask.kind === 'machine' && ask.action === 'command' ? view.details[0] : undefined
  const found = command ? view.details.filter((d) => d.label === LOST || d.label === WATCH) : []
  const details = view.details.filter((d) => d !== command && !found.includes(d))

  return <article aria-label="Jóváhagyásra vár" onAnimationEnd={(e) => { if (e.target === e.currentTarget) setCall(false) }}
    className={cx('flex min-h-0 flex-col overflow-hidden rounded-2xl bg-card', call && 'motion-safe:animate-call', steps || phases ? 'max-h-[80vh]' : 'max-h-[60vh]', steps || phases || command ? 'max-sm:max-h-[56dvh]' : 'max-sm:max-h-[38dvh]', view.high ? 'ring-2 ring-destructive' : 'ring-1 ring-identity')}>
    <header className={cx('flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 text-sm', view.high ? 'bg-destructive/15 py-2' : 'pt-3 pb-2')}>
      {view.high ? <span className="flex items-center gap-1.5 font-semibold text-destructive"><TriangleAlert aria-hidden className="size-4" />Magas kockázat</span>
        : <span className="flex items-center gap-2 font-semibold text-identity-fg"><span aria-hidden className="size-2 rounded-full bg-identity" />Jóváhagyásra vár</span>}
      {view.at && <time className="text-muted-foreground max-sm:hidden">{view.at}</time>}
      {more > 0 && <span className="ml-auto text-muted-foreground">Utána még {more} kérés vár</span>}
    </header>
    <div className="relative flex min-h-0 flex-col">
      <div ref={body} onScroll={look} tabIndex={0} role="group" aria-label="A kérés részletei" className={cx('flex min-h-0 flex-col gap-3 overflow-y-auto px-4 pb-3 [overflow-wrap:anywhere] *:shrink-0', view.high ? 'pt-3' : 'pt-1')}>
        <div className="flex items-start gap-3">
          <Tile tone={view.high ? 'bad' : 'quiet'}>{signOf(ask)}</Tile>
          <div className="min-w-0 flex-1">
            <h2 dir="auto" className="pt-1 text-[calc(17px*var(--text-scale))] leading-6 font-semibold">{view.title}</h2>
            <p dir="auto" className="mt-1 text-sm">{afterYes(ask)}</p>
            <p dir="auto" className="mt-0.5 text-sm text-muted-foreground">{view.why}</p>
          </div>
        </div>
        {command && <pre dir="auto" aria-label={command.label} className="rounded-2xl bg-secondary px-4 py-3 font-mono text-sm leading-6 whitespace-pre-wrap text-foreground select-text">{command.value}</pre>}
        {found.length > 0 && <div className="flex items-start gap-2.5 rounded-2xl bg-destructive/15 px-4 py-3 text-sm leading-6 ring-1 ring-destructive/40 ring-inset select-text">
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-destructive" />
          <div className="min-w-0">{found.map((d) => <p key={d.label}><strong className="font-semibold text-destructive">{d.label}.</strong> {d.value}</p>)}</div>
        </div>}
        {details.length > 0 && <dl className="divide-y divide-border rounded-2xl bg-secondary text-sm select-text">
          {askRows(details).map((d, i) => <div key={i} className="flex flex-wrap gap-x-3 gap-y-0.5 px-4 py-2.5">
            <dt className="w-36 shrink-0 text-muted-foreground">{d.was && <>{d.was.label}<Arrow className="mx-1 size-3" /></>}{d.label}</dt>
            <dd dir="auto" className="m-0 min-w-[180px] flex-1 whitespace-pre-wrap">{d.was
              ? <span className="text-base leading-5"><span className="text-muted-foreground">{d.was.value}</span><Arrow className="mx-2 size-4" /><strong className="font-semibold">{d.value}</strong></span> : <><PayerLogo who={payerOf(ask, d)} className="mr-2 inline-block size-4 align-[-0.15em]" />{d.value}</>}</dd>
          </div>)}
        </dl>}
        {steps && steps.length > 0 && <PlanSteps steps={steps} />}
        {phases && <WorkflowPlan phases={phases} />}
      </div>
      {below && <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-card to-transparent" />}
      {below && !read && <Btn primary onClick={toEnd} className="absolute bottom-2 left-1/2 -translate-x-1/2 bg-accent! text-sm text-foreground! shadow-md hover:bg-secondary!"><ArrowDown aria-hidden />Görgess a végéig</Btn>}
    </div>
    <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-2 sm:py-3">
      {covers && <p className="w-full text-sm">{COVERS}</p>}
      {ask.kind === 'machine' && ask.cloudToday && <label className="flex w-full items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={cloudToday} disabled={sent || !armed || !read} onChange={(e) => setCloudToday(e.target.checked)} />
        <span>24 órán át újabb kérdés nélkül a Claude-felhőbe küldheti a teljes kérésemet, ha az első sor pontosan <strong>Felhő: {ask.cloudToday}</strong>, és alatta van a feladat. Telefonról is működik. Futásonként egy ügynök, 24 órán belül összesen három indításig. Ez nem pénzkeret. Csak kikapcsolt fizetős túllépéssel engedélyezd. Az Automata mód kikapcsolása vagy az app bezárása törli az engedélyt.</span>
      </label>}
      <p id={whyNot} className={cx('min-w-[180px] flex-1 text-sm', read && 'text-muted-foreground', read && !view.high && 'max-sm:sr-only')}>{!read ? steps || phases ? 'Görgesd végig a tervet, utána indíthatod.' : 'Görgesd végig a kérést, utána mondhatsz igent.' : ask.kind === 'machine' && ask.action === 'edit' ? 'Ellenőrizd az útvonalat és a teljes cserét.' : ask.kind === 'machine' && ask.action === 'inspect' ? 'Csak megbízható projektmappát engedélyezz.' : cloudToday ? 'Az igennel a következő feladatokat is engedélyezed.' : !view.high ? 'Pontosan ez fut le, és csak egyszer.' : ask.kind === 'machine' ? (ask.action === 'command' ? 'Csak akkor engedd, ha érted, mit csinál a parancs.' : 'Ezzel a másik ügynök parancsot futtathat a gépeden.') : 'Ez törölhet, pénzt, rendelést vagy közzétételt érinthet, vagy vásárlóknak küld.'}</p>
      <Btn disabled={sent || !armed} onClick={() => answer(false)} className="min-w-28 text-sm max-sm:flex-1">Nem</Btn>
      {/* Always primary: the box of the other kind would lie over the red. */}
      <Btn primary disabled={sent || !armed || !read} aria-describedby={whyNot} onClick={() => answer(true)} className={cx('min-w-28 text-sm max-sm:flex-1', view.high && 'bg-destructive! text-background! hover:bg-destructive/90!')}>{steps || phases ? 'Mehet mind' : 'Igen'}</Btn>
    </footer>
  </article>
}

const Arrow = ({ className }: { className: string }) => <><ArrowRight aria-hidden className={cx('inline align-[-0.125em] text-muted-foreground', className)} /><span className="sr-only">, utána </span></>

/** Every step with its whole task, and who waits for whom. */
function PlanSteps({ steps }: { steps: readonly BluePlanStep[] }) {
  const flow = order(steps)
  return <div className="rounded-2xl bg-secondary p-4 select-text">
    {flow.free && <p className="mb-3 text-sm text-muted-foreground">Egyszerre futhatnak</p>}
    <ol>{steps.map((s, i) => {
      const words = flowWords(flow, i)
      return <Numbered key={i} n={i + 1} last={flow.free || i === steps.length - 1}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h3 className="min-w-0 text-read font-semibold"><span className="sr-only">{i + 1}. lépés: </span><span dir="auto">{s.name}</span></h3>
          {words && <p className="text-xs text-muted-foreground">{words}</p>}
        </div>
        <p dir="auto" className="mt-0.5 text-sm whitespace-pre-wrap">{s.task}</p>
        <p className="mt-1 text-xs text-muted-foreground">{s.program === 'claude' ? 'Claude Code' : 'Codex'} · {s.account && <>fiók: <bdi>{s.account}</bdi> · </>}{s.panel ? <>már nyitott panel: <bdi>{s.panel}</bdi> · </> : 'új panel · '}<bdi>{s.folder}</bdi>
          {s.ownTree && ' · Külön munkamappát kap'}{s.inFolder && <span className="text-foreground"> · Közvetlenül a mappádban dolgozik</span>}</p>
      </Numbered>
    })}</ol>
  </div>
}
