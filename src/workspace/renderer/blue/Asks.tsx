// What waits for the owner's yes, pinned above the composer: one card at a time, so the buttons always belong to what is read.
import { useEffect, useRef, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { afterYes, LOST, WATCH } from '../../approvals'
import type { BlueAsk } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { clock } from './model'
import { Btn, type OnError } from './parts'
import { Picture } from './Plan'
import { approve } from './planLayout'
import { WorkflowPlan } from './Workflow'

/** The main process puts this into a plan's reason only while it is true; it is shown right above the buttons. */
const COVERS = 'Az igened arra is szól, hogy BLUE ezeknek az ügynököknek később üzenhessen.'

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
  // Yes only to what was on the screen to its end.
  const [read, setRead] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const [call, setCall] = useState(() => !called.has(ask.id))
  useEffect(() => { called.add(ask.id) }, [ask.id])
  useEffect(() => {
    const timer = window.setTimeout(() => setArmed(true), 600)
    return () => window.clearTimeout(timer)
  }, [])
  const look = (): void => {
    const b = body.current
    if (b && b.clientHeight > 0 && b.scrollHeight - b.scrollTop - b.clientHeight < 8) setRead(true)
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
    api.blue.answer(ask.id, yes).catch((err: unknown) => { setSent(false); onError(err) })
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
    className={cx('flex min-h-0 max-h-[52vh] flex-col overflow-hidden rounded-xl bg-card ring-2', call && 'motion-safe:animate-call', steps || phases || command ? 'max-sm:max-h-[56dvh]' : 'max-sm:max-h-[38dvh]', view.high ? 'ring-destructive' : 'ring-identity')}>
    <header className={cx('flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-xs', view.high ? 'bg-destructive/15' : 'bg-identity/15')}>
      {view.high ? <span className="flex items-center gap-1.5 font-semibold text-destructive"><TriangleAlert aria-hidden className="size-4" />Magas kockázat</span>
        : <span className="font-semibold text-identity-fg">Jóváhagyásra vár</span>}
      {view.at && <time className="text-muted-foreground max-sm:hidden">{view.at}</time>}
      {more > 0 && <span className="ml-auto text-muted-foreground">Utána még {more} kérés vár</span>}
    </header>
    <div ref={body} onScroll={look} tabIndex={0} role="group" aria-label="A kérés részletei" className="min-h-0 overflow-y-auto px-4 py-2 [overflow-wrap:anywhere] sm:py-3">
      <h2 dir="auto" className="text-base font-semibold">{view.title}</h2>
      {command && <pre dir="auto" aria-label={command.label} className="mt-2 rounded-lg bg-background px-3 py-2 font-mono leading-6 whitespace-pre-wrap text-foreground select-text">{command.value}</pre>}
      {found.length > 0 && <div className="mt-2 flex items-start gap-2 rounded-lg bg-destructive/15 px-3 py-2 leading-6 select-text">
        <TriangleAlert aria-hidden className="mt-1 size-4 shrink-0 text-destructive" />
        <div>{found.map((d) => <p key={d.label}><strong className="font-semibold text-destructive">{d.label}.</strong> {d.value}</p>)}</div>
      </div>}
      <p dir="auto" className="mt-1 text-read leading-6">{afterYes(ask)}</p>
      <p dir="auto" className="mt-1 text-muted-foreground">{view.why}</p>
      {details.length > 0 && <dl className="mt-3 divide-y divide-border rounded-lg bg-background px-3 select-text">
        {details.map((d, i) => <div key={i} className="flex flex-wrap gap-x-3 gap-y-0.5 py-1.5">
          <dt className="w-32 shrink-0 text-muted-foreground">{d.label}</dt>
          <dd dir="auto" className="m-0 min-w-[180px] flex-1 whitespace-pre-wrap">{d.value}</dd>
        </div>)}
      </dl>}
      {steps && steps.length > 0 && <div className="mt-3"><Picture steps={steps} small /></div>}
      {steps && <ol className="mt-3 flex flex-col gap-2 select-text">{steps.map((s, i) => <li key={i} className="rounded-lg bg-background px-3 py-2">
        <h3 dir="auto" className="font-semibold">{i + 1}. {s.name}</h3>
        <p className="text-xs text-muted-foreground">{s.program === 'claude' ? 'Claude Code' : 'Codex'} · {s.account && <>fiók: <bdi>{s.account}</bdi> · </>}{s.panel ? <>már nyitott panel: <bdi>{s.panel}</bdi> · </> : 'új panel · '}{s.folder}</p>
        <p dir="auto" className="mt-1 whitespace-pre-wrap">{s.task}</p>
      </li>)}</ol>}
      {phases && <WorkflowPlan phases={phases} />}
    </div>
    <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-2 sm:py-3">
      {covers && <p className="w-full text-xs">{COVERS}</p>}
      <p className={cx('min-w-[180px] flex-1 text-xs text-muted-foreground', read && !view.high && 'max-sm:sr-only')}>{!read ? steps || phases ? 'Görgesd végig a tervet, utána indíthatod.' : 'Görgesd végig a kérést, utána mondhatsz igent.' : !view.high ? 'Pontosan ez fut le, és csak egyszer.' : ask.kind === 'machine' ? (ask.action === 'command' ? 'Csak akkor engedd, ha érted, mit csinál a parancs.' : 'Ezzel a másik ügynök parancsot futtathat a gépeden.') : 'Ez törölhet, pénzt, rendelést vagy közzétételt érinthet, vagy vásárlóknak küld.'}</p>
      <Btn disabled={sent || !armed} onClick={() => answer(false)} className="min-w-24 max-sm:flex-1">Nem</Btn>
      <Btn primary={!view.high} disabled={sent || !armed || !read} onClick={() => answer(true)} className={cx('min-w-24 max-sm:flex-1', view.high && 'bg-destructive! text-background! hover:bg-destructive/90!')}>{steps || phases ? 'Mehet mind' : 'Igen'}</Btn>
    </footer>
  </article>
}
