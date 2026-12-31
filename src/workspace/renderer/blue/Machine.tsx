// "Gépem": every agent of the computer, live. The list by what each needs, the conversation of one beside it.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ArrowLeft, ChevronDown, ChevronRight, SquareTerminal, Square, TriangleAlert, X } from 'lucide-react'
import type { BlueAnswer, BlueChoice, BlueCollision, BlueMachineRow, BlueMachineView, BlueState } from '../../types'
import { api } from '../api'
import { Bot, Check } from 'lucide-react'
import codexLogo from '../assets/codex.png'
import { Segmented, cx, errorText } from '../shell/ui'
import { useOpened } from './AgentSteps'
import { AgentTalk, useTalk } from './AgentTalk'
import { Consents } from './Consents'
import { COLUMN } from './Conversation'
import { GROUPS, PROGRAM, groupOf, metaOf, orderOf, search, stateDot, stateWord, titleOf, waitingNews } from './fleet'
import { Flip, fadeIn, grow } from './flip'
import { RowSign, StatePill, isBad } from './marks'
import { clock } from './model'
import { Btn, Composer, Flags, IconBtn, Skeleton, TopBar, type OnError } from './parts'
import { Permission } from './Permission'
import { usePoll } from './poll'

interface Props {
  state: BlueState
  selected: string | null
  onSelect: (id: string | null) => void
  /** Unsent messages by agent; they outlive this screen. */
  drafts: RefObject<Record<string, string>>
  onBack: () => void
  onSettings: () => void
  onError: OnError
  /** Claude Code in a terminal of the app, for each of these projects. */
  onClaude: (projectIds: string[]) => void
}

export function Machine({ state, onBack, onClaude, ...props }: Props) {
  const open = !!state.machine && !!props.selected
  // The container: the list and one agent stand side by side only when both have room (980px).
  return <div className="group/machine @container flex min-h-0 flex-1 flex-col">
    {/* Over a list that is a column at the left edge, the way back stands there too. */}
    {/* With the agent alone on the screen its own "Vissza" is the one, back to the list. */}
    <div className={cx('contents', open && '[&>header]:pl-2')}><TopBar left={<div className="flex items-center gap-2"><span className="contents group-has-data-agent/machine:@max-[980px]:hidden"><Btn quiet onClick={onBack}><ArrowLeft aria-hidden />Vissza</Btn></span><h1 className={cx('text-sm font-medium', open && '@max-[980px]:pl-2')}>Gépem</h1></div>}>
      <Flags state={state} onSettings={props.onSettings} />
    </TopBar></div>
    {/* The question itself is in the conversation, with what has to be read before a yes. */}
    {state.run && state.asks.length > 0 && <div className="flex flex-wrap items-center justify-center gap-x-3 border-b border-border bg-identity/15 px-4 py-1">
      <p role="status" className="text-identity-fg">BLUE a jóváhagyásodra vár.</p><Btn quiet onClick={onBack} className="text-foreground!">Megnézem</Btn></div>}
    {/* With one agent open the screen is its own. */}
    {!open && <Consents onOpen={onClaude} />}
    {state.machine ? <Fleet answers={state.answers} {...props} />
      : <div className={cx(COLUMN, 'py-8')}>
        <p className="text-muted-foreground">Itt látod a gépeden futó ügynököket, ha a beállításokban bekapcsolod az „Egész gép” elérést.</p>
        <Btn primary className="mt-3" onClick={props.onSettings}>Beállítások megnyitása</Btn>
      </div>}
  </div>
}

function Fleet({ answers, selected, onSelect, drafts, onError }: Omit<Props, 'state' | 'onBack' | 'onSettings' | 'onClaude'> & { answers: BlueAnswer[] }) {
  const [view, setView] = useState<BlueMachineView | null>(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  /** null: nothing was chosen, so a long group starts closed. */
  const [open, setOpen] = useState<boolean | null>(null)
  /** Agents that began to wait at the last look: their rows call once. */
  const [calling, setCalling] = useState<readonly string[]>([])
  const waited = useRef<Set<string> | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLElement>(null)
  /** Where the details are about to grow from; back: they are closing into this agent's row. */
  const moving = useRef<{ from: DOMRect; back?: string } | null>(null)
  usePoll(() => api.blue.machineView().then((v) => {
    const { waiting: now, news } = waitingNews(waited.current, v.rows)
    waited.current = now
    setCalling((c) => news.length || c.length ? news : c)
    setView(v); setError('')
  }, (err) => setError(errorText(err))), 5000)

  const rows = view?.rows ?? []
  const searched = rows.length >= 10 ? search(rows, query) : rows
  const searching = rows.length >= 10 && !!query.trim()
  const row = rows.find((r) => r.id === selected) ?? null
  const waiting = rows.filter((r) => groupOf(r.state) === 'waiting').length
  const cardOf = (id: string | null): HTMLElement | undefined => [...list.current?.querySelectorAll<HTMLElement>('[data-agent]') ?? []].find((el) => el.dataset.agent === id)
  const openCard = (id: string, from?: DOMRect): void => {
    const start = from ?? cardOf(id)?.getBoundingClientRect()
    if (start && id !== selected) moving.current = { from: start }
    onSelect(id)
  }
  const close = (): void => {
    if (panel.current && selected) moving.current = { from: panel.current.getBoundingClientRect(), back: selected }
    onSelect(null)
  }
  // After the layout has changed: the list has its new width, and the card its new place.
  useLayoutEffect(() => {
    const move = moving.current
    moving.current = null
    if (!move) return
    if (move.back !== undefined) {
      const card = cardOf(move.back)
      card?.focus()
      return card && grow(move.from, card.getBoundingClientRect())
    }
    const el = panel.current
    if (!el) return
    cardOf(selected)?.scrollIntoView({ block: 'nearest' })
    fadeIn(el)
    return grow(move.from, el.getBoundingClientRect())
  }, [selected])

  // Headings and rows are siblings in one list: a row that changes its group moves, and keeps its focus.
  const items: ReactNode[] = []
  for (const [group, label] of GROUPS) {
    const of = searched.filter((r) => groupOf(r.state) === group)
    if (!of.length) continue
    const folds = group === 'rest' && of.length > 8 && !searching
    const shown = !folds || (open ?? of.some((r) => r.id === selected))
    const heading = 'px-3 text-xs font-semibold text-muted-foreground'
    items.push(<li key={group} data-flip={`h:${group}`}>{folds
      ? <button type="button" aria-expanded={shown} onClick={() => setOpen(!shown)} className={cx(heading, 'mt-2 flex min-h-11 w-full items-center gap-1.5 rounded-xl text-left hover:bg-secondary [&_svg]:size-4')}>
        {label} ({of.length}){shown ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}</button>
      : <h2 className={cx(heading, 'pt-4 pb-1')}>{label} ({of.length})</h2>}</li>)
    if (shown) for (const r of of) items.push(<Row key={r.id} row={r} current={r.id === selected} calling={calling.includes(r.id)} onOpen={(from) => openCard(r.id, from)} />)
  }

  const trouble = error && <p role="alert" className={cx('rounded-lg bg-destructive/15 px-3 py-2 text-destructive [overflow-wrap:anywhere]', selected && view ? 'm-2 shrink-0' : 'mb-3')}>{error}{view && ` A lista ekkori: ${clock(view.at)}.`}</p>
  return <div className="flex min-h-0 flex-1 flex-col">
    {selected && view && trouble}
    <p role="status" className="sr-only">{view ? `${waiting ? `${waiting} ügynök vár rád.` : ''} ${view.collisions.length ? 'Van, ahol ketten dolgoznak ugyanazon.' : ''}` : ''}</p>
    <div className="flex min-h-0 flex-1 flex-col @min-[980px]:flex-row">
      {/* Beside an open conversation a narrow column; where there is no room for both, the conversation alone. */}
      <div ref={list} className={cx('min-h-0 min-w-0 overflow-x-hidden overflow-y-auto', selected && view ? 'hidden w-72 shrink-0 border-r border-border @min-[980px]:block @min-[1024px]:w-80' : 'flex-1')}>
        <div className={cx(COLUMN, '@container py-3', selected && 'px-2!')}>
          {!(selected && view) && trouble}
          {!view ? !error && <>
            <p role="status" className="sr-only">Körülnézek a gépeden…</p>
            <div aria-hidden>{Array.from({ length: 6 }, (_, i) => <div key={i} className="flex min-h-16 items-center gap-3 px-3">
              <Skeleton className="size-5 shrink-0" />
              <div className="flex min-w-0 flex-1 flex-col gap-2"><Skeleton className="h-3.5 w-1/3" /><Skeleton className="h-3 w-2/3" /></div>
            </div>)}</div>
          </> : <>
            <Warnings collisions={view.collisions} rows={rows} onOpen={openCard} />
            <Answers list={answers} />
            {rows.length >= 10 && <input type="search" aria-label="Keresés az ügynökök között" placeholder="Keresés: név, repó, ág" value={query} onChange={(e) => setQuery(e.target.value)}
              className="min-h-11 w-full rounded-full bg-card px-4 ring-1 ring-input placeholder:text-muted-foreground" />}
            {!rows.length ? <p className="py-5 text-muted-foreground">Most egy ügynök sem fut. Indíts egyet a tmuxban a <code className="font-mono text-xs">claude</code> vagy a <code className="font-mono text-xs">codex</code> paranccsal, vagy kérd meg BLUE-t, és itt megjelenik.</p>
              : !searched.length ? <p role="status" className="py-5 text-muted-foreground">Nincs ilyen ügynök.</p>
                // Out of scroll anchoring: a row that moves must not take the scroll position with it.
                : <Flip order={orderOf(rows)}><ul className="flex flex-col gap-0.5 [overflow-anchor:none]">{items}</ul></Flip>}
          </>}
        </div>
      </div>
      {selected && view && <section ref={panel} aria-label="Az ügynök részletei" onKeyDown={(e) => { if (e.key === 'Escape') close() }}
        className="flex min-h-0 min-w-0 flex-1 flex-col">
        {row ? <Detail key={row.id} row={row} drafts={drafts} onClose={close} onError={onError} />
          : <div className="p-4"><p role="status" className="text-muted-foreground">Ez az ügynök már nincs a listán.</p><Btn autoFocus className="mt-3" onClick={close}>Bezárás</Btn></div>}
      </section>}
    </div>
  </div>
}

/** Claude or Codex at a glance, with the marks Markdown.tsx uses; the words beside it say the same. */
function Program({ kind, className }: { kind: BlueMachineRow['kind']; className?: string }) {
  return <span aria-hidden className={cx('grid size-5 shrink-0 place-items-center text-muted-foreground [&>*]:size-5', className)}>
    {kind === 'codex' ? <img src={codexLogo} alt="" draggable={false} /> : kind === 'worker' ? <Bot />
      : <svg viewBox="0 0 24 24"><path fill="#D97757" d="M21 10.5h3v3h-3v3h-1.5v3H18v-3h-1.5v3H15v-3H9v3H7.5v-3H6v3H4.5v-3H3v-3H0v-3h3v-6h18Zm-15 0h1.5v-3H6Zm10.5 0H18v-3h-1.5z" /></svg>}
  </span>
}

function Stuck({ text, className }: { text: string; className?: string }) {
  return <span className={cx('flex items-start gap-1.5 text-xs text-busy', className)}>
    <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
    <span dir="auto" className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]"><span className="sr-only">Elakadás: </span>{text}</span>
  </span>
}

function Row({ row, current, calling, onOpen }: { row: BlueMachineRow; current: boolean; calling: boolean; onOpen: (from: DOMRect) => void }) {
  const title = titleOf(row), pill = groupOf(row.state) === 'waiting' || isBad(row.state)
  return <li data-flip={row.id} className="min-w-0">
    <button type="button" data-agent={row.id} aria-current={current || undefined} title={`${title}\n${metaOf(row)}`} onClick={(e) => onOpen(e.currentTarget.getBoundingClientRect())}
      className={cx('relative flex min-h-14 w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-secondary', current && 'bg-secondary', calling && 'motion-safe:animate-call')}>
      <Program kind={row.kind} className="mt-0.5 self-start" />
      <span className="min-w-0 flex-1">
        <span dir="auto" className="block truncate text-read font-medium">{title}</span>
        {/* In the narrow column the mark alone says the program. The branch tells two agents of a project apart, so the project gives way first. */}
        <span className="flex min-w-0 text-xs text-muted-foreground"><span className="shrink-0 whitespace-pre @max-md:sr-only">{PROGRAM[row.kind]}{row.account && ` (${row.account})`} · </span>
          {row.repo ? <><span className="min-w-0 truncate">{row.repo}</span>{row.branch && <><span className="shrink-0 whitespace-pre"> / </span><span className="max-w-[75%] shrink-0 truncate">{row.branch}</span></>}</> : <span className="min-w-0 truncate">{row.where}</span>}</span>
        {row.last && <span dir="auto" className="block truncate text-xs text-foreground/80 @max-md:hidden">{row.last}</span>}
        {row.stuck && <Stuck text={row.stuck} className="mt-0.5" />}
        <StatePill state={row.state} className="mt-1 @md:hidden" />
      </span>
      <StatePill state={row.state} className="@max-md:hidden" />
      {!pill && <span className="sr-only">{stateWord(row.state)}</span>}
      <RowSign state={row.state}>{row.state === 'done' && <Check aria-hidden />}</RowSign>
    </button>
  </li>
}

/** What BLUE told the agents that asked, and what it left to the owner; the newest first. */
function Answers({ list }: { list: BlueAnswer[] }) {
  const [open, setOpen] = useState(false)
  if (!list.length) return null
  return <section aria-label="BLUE válaszai az ügynököknek" className="mb-2">
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-1 text-left font-medium hover:bg-secondary [&_svg]:size-4 [&_svg]:shrink-0">
      <span className="min-w-0 flex-1">BLUE válaszai az ügynököknek ({list.length})</span>{open ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}</button>
    {open && <ul className="mt-1 divide-y divide-border motion-safe:animate-rise">{[...list].reverse().map((a) => <li key={a.id} className="px-3 py-2 select-text [overflow-wrap:anywhere]">
      <p className="text-xs text-muted-foreground"><bdi className="font-medium text-foreground">{a.title}</bdi> · {clock(a.at)}</p>
      <p dir="auto" className="mt-1 line-clamp-4 text-xs whitespace-pre-wrap text-muted-foreground">{a.question}</p>
      {a.answer === null ? <p className="mt-1 text-claude">Rád hagyta: {a.why}</p> : <p dir="auto" className="mt-1 whitespace-pre-wrap"><span className="font-medium text-identity-fg">BLUE: </span>{a.answer}</p>}
    </li>)}</ul>}
  </section>
}

type OpenAgent = (id: string) => void

/** One line however many there are; the files and the buttons are a click away. */
function Warnings({ collisions, rows, onOpen }: { collisions: BlueCollision[]; rows: BlueMachineRow[]; onOpen: OpenAgent }) {
  const [all, setAll] = useState(false)
  if (!collisions.length) return null
  const each = collisions.map((c) => <Warning key={`${c.a} ${c.b}`} collision={c} rows={rows} onOpen={onOpen} />)
  const many = collisions.length > 1
  // The list keeps its place, so a warning that is open stays open when a second one arrives.
  return <div className="mb-2">
    {many && <FoldLine open={all} onClick={() => setAll(!all)}><span className="min-w-0 flex-1">{collisions.length} ütközés: többen dolgoznak ugyanazon</span></FoldLine>}
    <div hidden={many && !all} className={many ? cx('mt-2 flex-col gap-2 motion-safe:animate-rise', all && 'flex') : undefined}>{each}</div>
  </div>
}

function FoldLine({ open, onClick, children }: { open: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" aria-expanded={open} onClick={onClick} className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-1 text-left font-medium hover:bg-secondary">
    <TriangleAlert aria-hidden className="size-4 shrink-0 text-busy" />
    {children}
    {open ? <ChevronDown aria-hidden className="size-4 shrink-0" /> : <ChevronRight aria-hidden className="size-4 shrink-0" />}
  </button>
}

function Warning({ collision: c, rows, onOpen }: { collision: BlueCollision; rows: BlueMachineRow[]; onOpen: OpenAgent }) {
  const [open, setOpen] = useState(false)
  const name = (id: string): string => { const r = rows.find((x) => x.id === id); return r ? titleOf(r) : 'egy ügynök' }
  return <section aria-label="Ütközés" className="[overflow-wrap:anywhere]">
    <FoldLine open={open} onClick={() => setOpen(!open)}>
      <span className="line-clamp-2 min-w-0 flex-1 @xl:line-clamp-1">Ketten dolgoznak ugyanazon: <bdi>{name(c.a)}</bdi> és <bdi>{name(c.b)}</bdi></span>
      {c.files.length > 0 && <span className="shrink-0 text-xs text-muted-foreground"><span aria-hidden>· </span>{c.files.length} fájl</span>}
    </FoldLine>
    {open && <div className="px-3 pt-2 motion-safe:animate-rise">
      <p className="text-xs text-muted-foreground">{c.repo} · {c.kind === 'folder' ? 'ugyanabban a mappában' : 'ugyanazok a fájlok két munkafában'}</p>
      {c.files.length > 0 && <ul tabIndex={0} aria-label="Közös fájlok" className="mt-1 max-h-40 overflow-y-auto font-mono text-xs select-text">{c.files.map((f) => <li key={f}>{f}</li>)}</ul>}
      <div className="flex flex-wrap gap-2 py-2">{[c.a, c.b].map((id) => <Btn key={id} title={name(id)} onClick={() => onOpen(id)} className="max-w-full"><span className="min-w-0 max-w-[220px] truncate">Megnyitás: {name(id)}</span></Btn>)}</div>
    </div>}
  </section>
}

const VIEWS = [['talk', 'Beszélgetés'], ['screen', 'Terminál']] as const

function Detail({ row, drafts, onClose, onError }: { row: BlueMachineRow; drafts: Props['drafts']; onClose: () => void; onError: OnError }) {
  const [lines, setLines] = useState<string | null>(null)
  const [readError, setReadError] = useState('')
  const [text, setTextState] = useState(() => drafts.current[row.id] ?? '')
  const [sending, setSending] = useState(false)
  const [note, setNote] = useState('')
  const [stopping, setStopping] = useState(false)
  /** undefined: not looked yet. null: not all of the question can be read here. */
  const [choice, setChoice] = useState<BlueChoice | null>()
  const heading = useRef<HTMLHeadingElement>(null)
  const screen = useRef<HTMLPreElement>(null)
  /** The newest lines are followed until the owner scrolls up. */
  const follow = useRef(true)
  const panel = row.kind !== 'worker' && !row.cloud
  const permission = row.state === 'permission'
  /** It has ended with a question in its own words: that is answered with a message. A list to choose from is a 'permission', and there an Enter would be the answer. */
  const question = row.state === 'question'
  const writable = !permission && !row.cloud && (panel || row.state === 'running')
  const title = titleOf(row)
  const talk = useTalk(row)
  /** What is open in the conversation; it stays while the terminal is looked at. */
  const opened = useOpened()
  const [terminal, setTerminal] = useState(false)
  const raw = terminal || talk.chat === null

  useEffect(() => { heading.current?.focus() }, [])
  usePoll(() => api.blue.machineRead(row.id).then((s) => { setLines(s); setReadError('') }, (err) => setReadError(errorText(err))), 3000)
  usePoll(() => api.blue.machineChoice(row.id).then(setChoice, () => setChoice(null)), panel && permission ? 2000 : null)
  useEffect(() => { if (!permission) setChoice(undefined) }, [permission])
  useLayoutEffect(() => {
    const el = screen.current
    if (el && follow.current) el.scrollTop = el.scrollHeight
  }, [lines, raw])

  const setText = (v: string): void => { drafts.current[row.id] = v; setTextState(v); setNote('') }
  const send = (): void => {
    if (!text.trim() || sending || !writable) return
    setSending(true)
    api.blue.machineSay(row.id, text).then((how) => {
      drafts.current[row.id] = ''
      setTextState('')
      setNote(how === 'queued' ? 'Foglalt, amint lehet, megkapja.' : 'Elküldve.')
    }, onError).finally(() => setSending(false))
  }
  const stop = (): void => {
    setStopping(true)
    api.blue.machineInterrupt(row.id).then(() => setNote('Megállítottam.'), onError).finally(() => setStopping(false))
  }
  const show = <Btn onClick={() => void api.blue.machineShow(row.id).catch(onError)}><SquareTerminal aria-hidden />Megnyitás a terminálban</Btn>

  const foot = <>
    {readError && <p role="alert" className="shrink-0 text-xs text-destructive">{readError}</p>}
    {permission && (choice ? <section aria-label="Engedélyt kér" className="shrink-0 rounded-2xl bg-card px-3 py-3 ring-1 ring-identity/60"><Permission key={choice.id} agent={row.id} choice={choice} onError={onError} /></section>
      : <p className="shrink-0 rounded-2xl bg-card px-4 py-3 ring-1 ring-identity/60">{!panel || choice === undefined ? 'Engedélyt kér.' : 'Engedélyt kér, de a teljes kérdés innen nem olvasható biztosan. Nyisd meg a terminálban, és ott dönts.'}</p>)}
    {!row.cloud && (panel || row.state === 'working') && <div className="flex shrink-0 flex-wrap gap-2">
      {panel && show}
      {panel && row.state === 'working' && <Btn disabled={stopping} onClick={stop}><Square aria-hidden />Megállítás</Btn>}
    </div>}
    {row.cloud && <div className="flex shrink-0 flex-wrap items-center gap-2">
      {(row.state === 'working' || row.state === 'queued') && <Btn disabled={stopping} onClick={stop}><Square aria-hidden />Megállítás</Btn>}
      {row.cloud.link && <a href={row.cloud.link} target="_blank" rel="noreferrer" className="text-identity-fg underline underline-offset-2">Megnyitás a claude.ai-on</a>}
    </div>}
    {row.kind === 'worker' && <p className="shrink-0 text-xs text-muted-foreground">Ez egy raj egyik munkása, nincs saját panelje.</p>}
    <p role="status" className={cx('shrink-0 px-1 text-xs text-muted-foreground', !note && 'sr-only')}>{note}</p>
    {writable && <Composer label="Üzenj neki" send="Küldés" value={text} onChange={setText} onSend={send} disabled={false} blocked={sending || !text.trim()} rows={1} placeholder={question ? 'Válaszolj neki' : 'Üzenj neki'} commands={row.kind === 'claude' ? () => api.blue.commands(row.id) : undefined} />}
  </>
  return <div data-agent className="flex min-h-0 flex-1 flex-col overflow-y-auto">
    <header className="flex min-h-15 shrink-0 flex-wrap items-center gap-x-3 border-b border-border py-1.5 pr-2 pl-4">
      <span className="contents @min-[980px]:hidden"><Btn quiet aria-label="Vissza a listához" onClick={onClose}><ArrowLeft aria-hidden />Vissza</Btn></span>
      <Program kind={row.kind} />
      <div className="min-w-40 flex-1">
        <h2 ref={heading} tabIndex={-1} dir="auto" title={title} className="truncate text-base font-semibold outline-none!">{title}</h2>
        <p title={metaOf(row)} className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"><span aria-hidden className={cx('size-2 shrink-0 rounded-full', stateDot(row.state))} /><span className="min-w-0 truncate"><span className="text-foreground">{stateWord(row.state)}</span> · {metaOf(row)}</span></p>
      </div>
      {talk.chat && <Segmented label="Mit mutasson" value={terminal ? 'screen' : 'talk'} options={VIEWS} onChange={(v) => setTerminal(v === 'screen')} />}
      <span className="hidden @min-[980px]:contents"><IconBtn label="Részletek bezárása" onClick={onClose}><X /></IconBtn></span>
    </header>
    {row.stuck && <div className={cx(COLUMN, 'shrink-0 pt-3')}><Stuck text={row.stuck} /></div>}
    {raw ? <div className={cx(COLUMN, 'flex min-h-28 flex-1 flex-col pt-3')}>
      <pre ref={screen} tabIndex={0} aria-label="Az utolsó sorok" onScroll={(e) => { const el = e.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8 }}
        className="m-0 min-h-0 flex-1 overflow-auto rounded-2xl bg-card p-4 font-mono text-xs leading-5 whitespace-pre-wrap ring-1 ring-border select-text [overflow-wrap:anywhere]">{lines ?? (readError ? '' : 'Olvasom…')}</pre>
    </div> : talk.chat ? <AgentTalk {...talk} chat={talk.chat} state={row.state} opened={opened} />
      : <div className={cx(COLUMN, 'flex min-h-28 flex-1 flex-col gap-4 py-5')}><p role="status" className="sr-only">Olvasom…</p><Skeleton className="h-11 w-1/2 self-end rounded-3xl" /><Skeleton className="h-4 w-3/4" /><Skeleton className="h-4 w-1/2" /></div>}
    <div className={cx(COLUMN, 'flex shrink-0 flex-col gap-2 pt-2 pb-3')}>{foot}</div>
  </div>
}
