// "Gépem": every agent of the computer, live. The list by what each needs, the details of one beside or below it.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { ArrowLeft, ChevronDown, ChevronRight, SquareTerminal, Square, TriangleAlert, X } from 'lucide-react'
import type { BlueAnswer, BlueChoice, BlueCollision, BlueMachineRow, BlueMachineView, BlueState } from '../../types'
import { api } from '../api'
import { cx, errorText } from '../shell/ui'
import { COLUMN } from './Conversation'
import { GROUPS, PROGRAM, groupOf, metaOf, orderOf, search, signOf, stateDot, stateWord, titleOf, waitingNews } from './fleet'
import { Flip, fadeIn, grow } from './flip'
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
}

export function Machine({ state, onBack, ...props }: Props) {
  return <>
    <TopBar left={<div className="flex items-center gap-2"><Btn quiet onClick={onBack}><ArrowLeft aria-hidden />Vissza</Btn><h1 className="text-sm font-medium">Gépem</h1></div>}>
      <Flags state={state} onSettings={props.onSettings} />
    </TopBar>
    {/* The question itself is in the conversation, with what has to be read before a yes. */}
    {state.run && state.asks.length > 0 && <div className="flex flex-wrap items-center justify-center gap-x-3 border-b border-border bg-identity/15 px-4 py-1">
      <p role="status" className="text-identity-fg">BLUE a jóváhagyásodra vár.</p><Btn quiet onClick={onBack} className="text-foreground!">Megnézem</Btn></div>}
    {state.machine ? <Fleet answers={state.answers} {...props} />
      : <div className={cx(COLUMN, 'py-8')}>
        <p className="text-muted-foreground">Itt látod a gépeden futó ügynököket, ha a beállításokban bekapcsolod az „Egész gép” elérést.</p>
        <Btn primary className="mt-3" onClick={props.onSettings}>Beállítások megnyitása</Btn>
      </div>}
  </>
}

function Fleet({ answers, selected, onSelect, drafts, onError }: Omit<Props, 'state' | 'onBack' | 'onSettings'> & { answers: BlueAnswer[] }) {
  const [view, setView] = useState<BlueMachineView | null>(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  /** null: nothing was chosen, so a long group starts closed. */
  const [open, setOpen] = useState<boolean | null>(null)
  /** Agents that began to wait at the last look: their cards call once. */
  const [calling, setCalling] = useState<readonly string[]>([])
  const waited = useRef<Set<string> | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLElement>(null)
  /** Where the details are about to grow from; back: they are closing into this agent's card. */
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
    const heading = 'px-1 text-xs font-medium text-muted-foreground'
    items.push(<li key={group} data-flip={`h:${group}`} className="col-span-full">{folds
      ? <button type="button" aria-expanded={shown} onClick={() => setOpen(!shown)} className={cx(heading, 'mt-1 flex min-h-11 w-full items-center gap-2 rounded-lg text-left hover:bg-secondary [&_svg]:size-4')}>
        {shown ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}{label} ({of.length})</button>
      : <h2 className={cx(heading, 'pt-2')}>{label} ({of.length})</h2>}</li>)
    if (shown) for (const r of of) items.push(<Row key={r.id} row={r} current={r.id === selected} calling={calling.includes(r.id)} onOpen={(from) => openCard(r.id, from)} />)
  }
  const grid = 'grid grid-cols-1 gap-2 @xl:grid-cols-2'

  return <div className="@container flex min-h-0 flex-1 flex-col">
    <p role="status" className="sr-only">{view ? `${waiting ? `${waiting} ügynök vár rád.` : ''} ${view.collisions.length ? 'Van, ahol ketten dolgoznak ugyanazon.' : ''}` : ''}</p>
    <div className="flex min-h-0 flex-1 flex-col @3xl:flex-row">
      <div ref={list} className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
        <div className={cx(COLUMN, '@container py-3')}>
          {error && <p role="alert" className="mb-3 rounded-lg bg-destructive/15 px-3 py-2 text-destructive [overflow-wrap:anywhere]">{error}{view && ` Az alábbi lista ekkori: ${clock(view.at)}.`}</p>}
          {!view ? !error && <>
            <p role="status" className="sr-only">Körülnézek a gépeden…</p>
            <div aria-hidden className={grid}>{Array.from({ length: 6 }, (_, i) => <div key={i} className="flex gap-3 rounded-xl bg-card p-3 ring-1 ring-border">
              <Skeleton className="size-9 shrink-0 rounded-lg" />
              <div className="flex min-w-0 flex-1 flex-col gap-2 py-0.5"><Skeleton className="h-3.5 w-3/4" /><Skeleton className="h-3 w-full" /><Skeleton className="h-3 w-1/2" /></div>
            </div>)}</div>
          </> : <>
            <Warnings collisions={view.collisions} rows={rows} onOpen={openCard} />
            <Answers list={answers} />
            {rows.length >= 10 && <input type="search" aria-label="Keresés az ügynökök között" placeholder="Keresés: név, repó, ág" value={query} onChange={(e) => setQuery(e.target.value)}
              className="min-h-11 w-full rounded-lg bg-card px-3 ring-1 ring-input placeholder:text-muted-foreground" />}
            {!rows.length ? <p className="py-5 text-muted-foreground">Most egy ügynök sem fut. Indíts egyet a tmuxban a <code className="font-mono text-xs">claude</code> vagy a <code className="font-mono text-xs">codex</code> paranccsal, vagy kérd meg BLUE-t, és itt megjelenik.</p>
              : !searched.length ? <p role="status" className="py-5 text-muted-foreground">Nincs ilyen ügynök.</p>
                // Out of scroll anchoring: a card that moves must not take the scroll position with it.
                : <Flip order={orderOf(rows)}><ul className={cx(grid, '[overflow-anchor:none]')}>{items}</ul></Flip>}
          </>}
        </div>
      </div>
      {selected && view && <section ref={panel} aria-label="Az ügynök részletei" onKeyDown={(e) => { if (e.key === 'Escape') close() }}
        className="flex h-[64%] min-h-0 shrink-0 flex-col border-t border-border @3xl:h-auto @3xl:w-1/2 @3xl:border-t-0 @3xl:border-l">
        {row ? <Detail key={row.id} row={row} drafts={drafts} onClose={close} onError={onError} />
          : <div className="p-4"><p role="status" className="text-muted-foreground">Ez az ügynök már nincs a listán.</p><Btn autoFocus className="mt-3" onClick={close}>Bezárás</Btn></div>}
      </section>}
    </div>
  </div>
}

/** The project at a glance, and on its corner the colour of the state; the words beside it say both. */
function Sign({ row }: { row: BlueMachineRow }) {
  const { letters, hue } = signOf(row.repo ?? PROGRAM[row.kind])
  return <span aria-hidden className="relative shrink-0">
    {/* A dark ground with light letters of the same hue reads on any theme. */}
    <span style={{ '--sign': hue } as CSSProperties} className={cx('grid size-9 place-items-center rounded-lg text-xs font-semibold', row.repo ? 'bg-[oklch(0.45_0.09_var(--sign))] text-[oklch(0.97_0.02_var(--sign))]' : 'bg-accent text-foreground')}>{letters}</span>
    <span className={cx('absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-card', stateDot(row.state))} />
  </span>
}

function Stuck({ text, className }: { text: string; className?: string }) {
  return <span className={cx('flex items-start gap-1.5 text-xs text-busy', className)}>
    <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
    <span dir="auto" className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]"><span className="sr-only">Elakadás: </span>{text}</span>
  </span>
}

function Row({ row, current, calling, onOpen }: { row: BlueMachineRow; current: boolean; calling: boolean; onOpen: (from: DOMRect) => void }) {
  const title = titleOf(row)
  const waits = groupOf(row.state) === 'waiting'
  return <li data-flip={row.id} className="min-w-0">
    <button type="button" data-agent={row.id} aria-current={current || undefined} onClick={(e) => onOpen(e.currentTarget.getBoundingClientRect())}
      className={cx('flex h-full min-h-14 w-full items-start gap-3 rounded-xl p-3 text-left ring-1 hover:bg-secondary', current ? 'bg-secondary ring-ring' : cx('bg-card', waits ? 'ring-claude/50' : 'ring-border'), calling && 'motion-safe:animate-call')}>
      <Sign row={row} />
      <span className="min-w-0 flex-1">
        <span dir="auto" title={title} className="block truncate text-sm font-medium">{title}</span>
        <span className="line-clamp-2 text-xs text-muted-foreground [overflow-wrap:anywhere]"><span className={waits ? 'font-medium text-claude' : 'text-foreground'}>{stateWord(row.state)}</span> · {metaOf(row)}</span>
        {row.last && <span dir="auto" title={row.last} className="mt-1 block truncate text-xs text-foreground/80">{row.last}</span>}
        {row.stuck && <Stuck text={row.stuck} className="mt-1" />}
      </span>
    </button>
  </li>
}

/** What BLUE told the agents that asked, and what it left to the owner; the newest first. */
function Answers({ list }: { list: BlueAnswer[] }) {
  const [open, setOpen] = useState(false)
  if (!list.length) return null
  return <section aria-label="BLUE válaszai az ügynököknek" className="mb-2">
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-1 text-left font-medium ring-1 ring-border hover:bg-secondary [&_svg]:size-4 [&_svg]:shrink-0">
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
  return <button type="button" aria-expanded={open} onClick={onClick} className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-1 text-left font-medium ring-1 ring-busy/50 hover:bg-secondary">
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
  const panel = row.kind !== 'worker'
  const permission = row.state === 'permission'
  const writable = !permission && (panel || row.state === 'running')
  const title = titleOf(row)

  useEffect(() => { heading.current?.focus() }, [])
  usePoll(() => api.blue.machineRead(row.id).then((s) => { setLines(s); setReadError('') }, (err) => setReadError(errorText(err))), 3000)
  usePoll(() => api.blue.machineChoice(row.id).then(setChoice, () => setChoice(null)), panel && permission ? 2000 : null)
  useEffect(() => { if (!permission) setChoice(undefined) }, [permission])
  useLayoutEffect(() => {
    const el = screen.current
    if (el && follow.current) el.scrollTop = el.scrollHeight
  }, [lines])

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

  return <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
    <header className="flex shrink-0 items-start gap-3">
      <Sign row={row} />
      <div className="min-w-0 flex-1">
        <h2 ref={heading} tabIndex={-1} dir="auto" title={title} className="truncate text-base font-semibold outline-none!">{title}</h2>
        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]"><span className="text-foreground">{stateWord(row.state)}</span> · {metaOf(row)}</p>
      </div>
      <IconBtn label="Részletek bezárása" onClick={onClose}><X /></IconBtn>
    </header>
    {row.stuck && <Stuck text={row.stuck} className="shrink-0 px-1" />}
    <pre ref={screen} tabIndex={0} aria-label="Az utolsó sorok" onScroll={(e) => { const el = e.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8 }}
      className="m-0 min-h-28 flex-1 overflow-auto rounded-lg bg-card p-3 font-mono text-xs leading-5 whitespace-pre-wrap ring-1 ring-border select-text [overflow-wrap:anywhere]">{lines ?? (readError ? '' : 'Olvasom…')}</pre>
    {readError && <p role="alert" className="shrink-0 text-xs text-destructive">{readError}</p>}
    {permission && (choice ? <section aria-label="Engedélyt kér" className="shrink-0 rounded-lg px-3 py-2 ring-1 ring-busy/50"><Permission key={choice.id} agent={row.id} choice={choice} onError={onError} /></section>
      : <p className="shrink-0 rounded-lg px-3 py-2 ring-1 ring-busy/50">{!panel || choice === undefined ? 'Engedélyt kér.' : 'Engedélyt kér, de a teljes kérdés innen nem olvasható biztosan. Nyisd meg a terminálban, és ott dönts.'}</p>)}
    {(panel || row.state === 'working') && <div className="flex shrink-0 flex-wrap gap-2">
      {panel && show}
      {panel && row.state === 'working' && <Btn danger disabled={stopping} onClick={stop}><Square aria-hidden />Megállítás</Btn>}
    </div>}
    {!panel && <p className="shrink-0 text-xs text-muted-foreground">Ez egy raj egyik munkása, nincs saját panelje.</p>}
    <p role="status" className={cx('shrink-0 px-1 text-xs text-muted-foreground', !note && 'sr-only')}>{note}</p>
    {writable && <Composer label="Üzenj neki" send="Küldés" value={text} onChange={setText} onSend={send} disabled={false} blocked={sending || !text.trim()} rows={1} placeholder="Üzenj neki" commands={row.kind === 'claude' ? () => api.blue.commands(row.id) : undefined} />}
  </div>
}
