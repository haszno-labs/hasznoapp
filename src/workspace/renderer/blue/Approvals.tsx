// "Mire mondtál igent?": what BLUE has asked, what the owner said and what became of it. What went without a question is a quiet line.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Check, ChevronRight, CircleAlert, FastForward, MessageCircle, Minus, X } from 'lucide-react'
import { ANSWER_WORD, FILTER_WORD, fits, FROM_WORD, OUTCOME_WORD, payerOf, type ApprovalFilter, type ApprovalOutcome, type BlueApproval, type BlueApprovals } from '../../approvals'
import type { BlueState } from '../../types'
import { api } from '../api'
import { PayerLogo } from '../shell/PayerLogos'
import { cx } from '../shell/ui'
import { COLUMN } from './Conversation'
import { Pill, RowSign, Rows } from './marks'
import { clock, day } from './model'
import { Btn, Flags, TopBar, type OnError } from './parts'

const FILTERS = Object.keys(FILTER_WORD) as ApprovalFilter[]
const PAGE = 60
const BAD: readonly ApprovalOutcome[] = ['failed', 'unsure', 'unknown']
/** „a gépnél, 14:02-kor” without a suffix to get wrong. */
const answered = (a: BlueApproval): string => [ANSWER_WORD[a.answer], a.answer === 'free' ? null : a.from && FROM_WORD[a.from], a.answeredAt && clock(a.answeredAt)].filter(Boolean).join(' · ')

export function Approvals({ state, onCurrent, onPast, onSettings, onError }: { state: BlueState; onCurrent: () => void; onPast: (id: string) => void; onSettings: () => void; onError: OnError }) {
  const [log, setLog] = useState<BlueApprovals | null>(null)
  const [filter, setFilter] = useState<ApprovalFilter>('all')
  const [shown, setShown] = useState(PAGE)
  const [sure, setSure] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const load = (): Promise<void> => api.blue.approvals().then(setLog, onError)
  // An answer or its outcome comes with a new state of BLUE's, and those come thick while it works.
  useEffect(() => { const id = setTimeout(() => void load(), log ? 400 : 0); return () => clearTimeout(id) }, [state])
  const clear = (): void => void api.blue.approvalsClear().then(load, onError).then(() => { setSure(false); heading.current?.focus() })
  const list = log?.list.filter((a) => fits(a, filter)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) ?? []
  // One box for each day. The log itself is not in order of time: what was asked again stands where it was first asked.
  const days = new Map<string, BlueApproval[]>()
  for (const a of list.slice(0, shown)) days.set(day(a.at), [...days.get(day(a.at)) ?? [], a])
  const talk = (run: string | null): (() => void) | null => run === null ? null : state.run?.id === run ? onCurrent : state.past.some((r) => r.id === run) ? () => onPast(run) : null

  return <>
    <TopBar><Flags state={state} onSettings={onSettings} /></TopBar>
    <div tabIndex={0} role="region" aria-label="Mire mondtál igent?" className="min-h-0 flex-1 overflow-y-auto">
      <div className={cx(COLUMN, 'pb-12 [overflow-wrap:anywhere]')}>
        <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none!">Mire mondtál igent?</h1>
        <p className="mt-2 text-muted-foreground">Minden, amit BLUE megkérdezett tőled, és ami egy kapcsolód vagy engedélyed miatt kérdés nélkül ment. Csak ezen a gépen van meg: az utolsó 90 nap, legfeljebb 500 bejegyzés és 2 MB. A kulcsnak látszó részeket az app kitakarja, BLUE pedig nem látja ezt az oldalt.</p>
        {log?.trouble && <p role="alert" className="mt-4 rounded-lg bg-destructive/15 px-3 py-2 text-destructive">A naplót most nem sikerül írni, lehet, hogy megtelt a lemez. Amire igent mondasz, az elindul, de az app bezárása után nem lesz nyoma. Ami eddig kérdés nélkül ment, arra BLUE most rákérdez.</p>}
        <fieldset className="m-0 mt-5 min-w-0 border-0 p-0"><legend className="sr-only">Szűrés a válasz szerint</legend>
          <div className="flex flex-wrap gap-2">{FILTERS.map((f) => <label key={f} className="relative cursor-pointer">
            <input type="radio" name="approvals" checked={f === filter} onChange={() => { setFilter(f); setShown(PAGE) }} className="peer absolute inset-0 m-0 cursor-pointer appearance-none rounded-full" />
            <span className="pointer-events-none flex min-h-11 items-center rounded-full px-4 text-sm text-muted-foreground ring-1 ring-border peer-checked:bg-secondary peer-checked:font-medium peer-checked:text-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-ring">{FILTER_WORD[f]}</span>
          </label>)}</div>
        </fieldset>
        <p role="status" className="sr-only">{log ? `${list.length} bejegyzés` : 'Betöltés…'}</p>
        {log && !list.length && <p className="mt-6 text-muted-foreground">{log.list.length ? 'Ilyen válaszod nincs a naplóban.' : 'Még üres. Ha BLUE kérdez tőled valamit, itt marad nyoma.'}</p>}
        {[...days].map(([name, d]) => <section key={name} className="mt-6">
          <h2 className="px-1 pb-2 text-sm font-semibold text-muted-foreground">{name}</h2>
          <Rows><ol className="divide-y divide-border">{d.map((a) => <li key={a.id}><Entry a={a} open={talk(a.run)} /></li>)}</ol></Rows>
        </section>)}
        {list.length > shown && <Btn quiet className="mt-2 -ml-3" onClick={() => setShown((n) => n + PAGE)}>Régebbiek ({list.length - shown})</Btn>}
        {!!log?.list.length && <div className="mt-8 flex flex-wrap items-center gap-2 border-t border-border pt-4">
          {sure ? <><span className="min-w-0 flex-1 text-muted-foreground">Az egész naplót törlöd, vissza nem hozható. Csak az marad, ami még a válaszodra vár vagy épp fut.</span>
            <Btn autoFocus onClick={() => setSure(false)}>Mégse</Btn><Btn danger onClick={clear}>Igen, törlöm</Btn></>
            : <Btn onClick={() => setSure(true)}>Napló törlése</Btn>}
        </div>}
      </div>
    </div>
  </>
}

/** The answer at a glance; the words beside it say the same. */
const ANSWERED: Record<Exclude<BlueApproval['answer'], 'waiting'>, ReactNode> = { yes: <Check />, no: <X />, expired: <Minus />, gone: <Minus />, free: <FastForward /> }

function Entry({ a, open }: { a: BlueApproval; /** Null: that conversation is gone. */ open: (() => void) | null }) {
  const free = a.answer === 'free'
  const bad = a.outcome && BAD.includes(a.outcome)
  // The other two of BAD are whole sentences, too long for a pill.
  const outcome = a.outcome && (a.outcome === 'failed' ? <Pill tone="bad" icon={<CircleAlert aria-hidden />}>{OUTCOME_WORD.failed}</Pill> : <span className={bad ? 'text-destructive' : undefined}>{OUTCOME_WORD[a.outcome]}</span>)
  const said = free ? [`${ANSWER_WORD.free}${a.times ? ` (${a.times}×)` : ''}`, a.from && FROM_WORD[a.from]].filter(Boolean).join(' · ') : answered(a)
  return <details className="group">
    <summary className="flex min-h-13 cursor-pointer list-none items-center gap-3 px-4 py-2.5 hover:bg-secondary/60 [&::-webkit-details-marker]:hidden">
      <span aria-hidden className="flex"><RowSign state={a.answer === 'waiting' ? 'question' : 'done'}>{a.answer !== 'waiting' && ANSWERED[a.answer]}</RowSign></span>
      <span className="min-w-0 flex-1">
        <span dir="auto" className={cx('block text-read leading-5.5', free ? 'text-muted-foreground' : 'font-medium')}>{a.title}</span>
        {a.answer === 'waiting' ? <Pill tone="wait" icon={<MessageCircle aria-hidden />} className="mt-0.5">{ANSWER_WORD.waiting}</Pill>
          : <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">{a.outcome === 'failed' ? <><span>{said}</span>{outcome}</> : <span>{said}{outcome && <> · {outcome}</>}</span>}</span>}
      </span>
      <time dateTime={a.at} className="shrink-0 text-xs text-muted-foreground tabular-nums">{clock(a.at)}</time>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground group-open:rotate-90 motion-safe:transition-transform" />
    </summary>
    <div className="flex flex-col gap-2 pr-4 pb-4 pl-12 text-sm text-muted-foreground select-text max-sm:pl-4">
      {a.why && <p dir="auto" className="whitespace-pre-wrap">{a.why}</p>}
      {a.details.length > 0 && <dl className="flex flex-col gap-2">{a.details.map((d, i) => <div key={i}><dt className="text-xs">{d.label}</dt><dd dir="auto" className="m-0 max-h-72 overflow-y-auto whitespace-pre-wrap text-foreground"><PayerLogo who={payerOf(d)} className="mr-2 inline-block size-4 align-[-0.15em]" />{d.value}</dd></div>)}</dl>}
      {a.after && <p>{a.after}</p>}
      {open ? <Btn quiet className="-ml-3 w-fit" onClick={open}>A beszélgetés megnyitása<ArrowRight aria-hidden /></Btn> : a.run && <p className="text-xs">Ez a beszélgetés már nincs meg az appban.</p>}
    </div>
  </details>
}
