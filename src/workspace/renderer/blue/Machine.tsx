// "Gépem": every agent of the computer, live. The list by what each needs, the details of one beside or below it.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ArrowLeft, ChevronDown, ChevronRight, SquareTerminal, Square, X } from 'lucide-react'
import type { BlueCollision, BlueMachineRow, BlueMachineView, BlueState } from '../../types'
import { api } from '../api'
import { cx, errorText } from '../shell/ui'
import { COLUMN } from './Conversation'
import { GROUPS, groupOf, metaOf, search, stateDot, stateWord, titleOf } from './fleet'
import { clock } from './model'
import { Btn, Composer, Flags, IconBtn, TopBar, type OnError } from './parts'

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
    {state.machine ? <Fleet {...props} />
      : <div className={cx(COLUMN, 'py-8')}>
        <p className="text-muted-foreground">Itt látod a gépeden futó ügynököket, ha a beállításokban bekapcsolod az „Egész gép” elérést.</p>
        <Btn primary className="mt-3" onClick={props.onSettings}>Beállítások megnyitása</Btn>
      </div>}
  </>
}

/** A look now and then every `ms`, only while the window can be seen, never two at once. `look` must not reject. */
function usePoll(look: () => Promise<void>, ms: number): void {
  const latest = useRef(look)
  latest.current = look
  useEffect(() => {
    let busy = false
    const load = (): void => {
      if (busy || document.hidden) return
      busy = true
      void latest.current().finally(() => { busy = false })
    }
    load()
    const timer = window.setInterval(load, ms)
    document.addEventListener('visibilitychange', load)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', load) }
  }, [ms])
}

function Fleet({ selected, onSelect, drafts, onError }: Omit<Props, 'state' | 'onBack' | 'onSettings'>) {
  const [view, setView] = useState<BlueMachineView | null>(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  /** null: nothing was chosen, so a long group starts closed. */
  const [open, setOpen] = useState<boolean | null>(null)
  /** All collisions, not only the first ones. */
  const [more, setMore] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  usePoll(() => api.blue.machineView().then((v) => { setView(v); setError('') }, (err) => setError(errorText(err))), 5000)

  const rows = view?.rows ?? []
  const searched = rows.length >= 10 ? search(rows, query) : rows
  const searching = rows.length >= 10 && !!query.trim()
  const row = rows.find((r) => r.id === selected) ?? null
  const waiting = rows.filter((r) => groupOf(r.state) === 'waiting').length
  const close = (): void => {
    const back = [...list.current?.querySelectorAll<HTMLElement>('[data-agent]') ?? []].find((el) => el.dataset.agent === selected)
    onSelect(null)
    back?.focus()
  }

  // Headings and rows are siblings in one list: a row that changes its group moves, and keeps its focus.
  const items: ReactNode[] = []
  for (const [group, label] of GROUPS) {
    const of = searched.filter((r) => groupOf(r.state) === group)
    if (!of.length) continue
    const folds = group === 'rest' && of.length > 8 && !searching
    const shown = !folds || (open ?? of.some((r) => r.id === selected))
    const heading = 'px-3 text-xs font-medium text-muted-foreground'
    items.push(<li key={group}>{folds
      ? <button type="button" aria-expanded={shown} onClick={() => setOpen(!shown)} className={cx(heading, 'mt-3 flex min-h-11 w-full items-center gap-2 rounded-lg text-left hover:bg-secondary [&_svg]:size-4')}>
        {shown ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}{label} ({of.length})</button>
      : <h2 className={cx(heading, 'pt-4 pb-1')}>{label} ({of.length})</h2>}</li>)
    if (shown) for (const r of of) items.push(<Row key={r.id} row={r} current={r.id === selected} onOpen={() => onSelect(r.id)} />)
  }

  return <div className="@container flex min-h-0 flex-1 flex-col">
    <p role="status" className="sr-only">{view ? `${waiting ? `${waiting} ügynök vár rád.` : ''} ${view.collisions.length ? 'Van, ahol ketten dolgoznak ugyanazon.' : ''}` : ''}</p>
    <div className="flex min-h-0 flex-1 flex-col @3xl:flex-row">
      <div ref={list} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className={cx(COLUMN, 'py-3')}>
          {error && <p role="alert" className="mb-3 rounded-lg bg-destructive/15 px-3 py-2 text-destructive [overflow-wrap:anywhere]">{error}{view && ` Az alábbi lista ekkori: ${clock(view.at)}.`}</p>}
          {!view ? !error && <p role="status" className="text-muted-foreground">Körülnézek a gépeden…</p> : <>
            {(more ? view.collisions : view.collisions.slice(0, 3)).map((c) => <Warning key={`${c.a} ${c.b}`} collision={c} rows={rows} onOpen={onSelect} />)}
            {view.collisions.length > 3 && <Btn quiet aria-expanded={more} onClick={() => setMore(!more)} className="mb-2 -ml-3">{more ? 'Kevesebb ütközés' : `Még ${view.collisions.length - 3} ütközés`}</Btn>}
            {rows.length >= 10 && <input type="search" aria-label="Keresés az ügynökök között" placeholder="Keresés: név, repó, ág" value={query} onChange={(e) => setQuery(e.target.value)}
              className="min-h-11 w-full rounded-lg bg-card px-3 ring-1 ring-input placeholder:text-muted-foreground" />}
            {!rows.length ? <p className="py-5 text-muted-foreground">Most egy ügynök sem fut. Indíts egyet a tmuxban a <code className="font-mono text-xs">claude</code> vagy a <code className="font-mono text-xs">codex</code> paranccsal, vagy kérd meg BLUE-t, és itt megjelenik.</p>
              : !searched.length ? <p role="status" className="py-5 text-muted-foreground">Nincs ilyen ügynök.</p>
                : <ul>{items}</ul>}
          </>}
        </div>
      </div>
      {selected && view && <section aria-label="Az ügynök részletei" onKeyDown={(e) => { if (e.key === 'Escape') close() }}
        className="flex h-[64%] min-h-0 shrink-0 flex-col border-t border-border @3xl:h-auto @3xl:w-1/2 @3xl:border-t-0 @3xl:border-l">
        {row ? <Detail key={row.id} row={row} drafts={drafts} onClose={close} onError={onError} />
          : <div className="p-4"><p role="status" className="text-muted-foreground">Ez az ügynök már nincs a listán.</p><Btn autoFocus className="mt-3" onClick={close}>Bezárás</Btn></div>}
      </section>}
    </div>
  </div>
}

function Row({ row, current, onOpen }: { row: BlueMachineRow; current: boolean; onOpen: () => void }) {
  const title = titleOf(row)
  return <li>
    <button type="button" data-agent={row.id} aria-current={current || undefined} onClick={onOpen}
      className={cx('flex min-h-14 w-full items-start gap-3 rounded-lg px-3 py-2 text-left hover:bg-secondary', current && 'bg-secondary')}>
      <span aria-hidden className={cx('mt-1.5 size-2 shrink-0 rounded-full', stateDot(row.state))} />
      <span className="min-w-0 flex-1">
        <span dir="auto" title={title} className="block truncate text-sm">{title}</span>
        <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]"><span className={groupOf(row.state) === 'waiting' ? 'font-medium text-claude' : 'text-foreground'}>{stateWord(row.state)}</span> · {metaOf(row)}</span>
      </span>
    </button>
  </li>
}

function Warning({ collision: c, rows, onOpen }: { collision: BlueCollision; rows: BlueMachineRow[]; onOpen: (id: string) => void }) {
  const [all, setAll] = useState(false)
  const name = (id: string): string => { const r = rows.find((x) => x.id === id); return r ? titleOf(r) : 'egy ügynök' }
  return <section aria-label="Ütközés" className="mb-3 rounded-xl px-3 py-2 ring-1 ring-busy/50 [overflow-wrap:anywhere]">
    <h2 dir="auto" className="font-semibold">Ketten dolgoznak ugyanazon: {name(c.a)} és {name(c.b)}</h2>
    <p className="mt-0.5 text-xs text-muted-foreground">{c.repo} · {c.kind === 'folder' ? 'ugyanabban a mappában' : 'ugyanazok a fájlok két munkafában'}</p>
    {c.files.length > 0 && <ul className="mt-1 font-mono text-xs select-text">{(all ? c.files : c.files.slice(0, 3)).map((f) => <li key={f}>{f}</li>)}</ul>}
    {c.files.length > 3 && <Btn quiet aria-expanded={all} onClick={() => setAll(!all)} className="-ml-3">{all ? 'Kevesebb' : `Még ${c.files.length - 3} fájl`}</Btn>}
    <div className="flex flex-wrap gap-2 py-1">{[c.a, c.b].map((id) => <Btn key={id} title={name(id)} onClick={() => onOpen(id)} className="max-w-full"><span className="min-w-0 max-w-[220px] truncate">Megnyitás: {name(id)}</span></Btn>)}</div>
  </section>
}

function Detail({ row, drafts, onClose, onError }: { row: BlueMachineRow; drafts: Props['drafts']; onClose: () => void; onError: OnError }) {
  const [lines, setLines] = useState<string | null>(null)
  const [readError, setReadError] = useState('')
  const [text, setTextState] = useState(() => drafts.current[row.id] ?? '')
  const [sending, setSending] = useState(false)
  const [note, setNote] = useState('')
  const [stopping, setStopping] = useState(false)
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
    <header className="flex shrink-0 items-start gap-2">
      <div className="min-w-0 flex-1 pl-1">
        <h2 ref={heading} tabIndex={-1} dir="auto" title={title} className="truncate text-base font-semibold outline-none!">{title}</h2>
        <p className="flex items-start gap-2 text-xs text-muted-foreground [overflow-wrap:anywhere]"><span aria-hidden className={cx('mt-1 size-2 shrink-0 rounded-full', stateDot(row.state))} /><span className="min-w-0"><span className="text-foreground">{stateWord(row.state)}</span> · {metaOf(row)}</span></p>
      </div>
      <IconBtn label="Részletek bezárása" onClick={onClose}><X /></IconBtn>
    </header>
    <pre ref={screen} tabIndex={0} aria-label="Az utolsó sorok" onScroll={(e) => { const el = e.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8 }}
      className="m-0 min-h-28 flex-1 overflow-auto rounded-lg bg-card p-3 font-mono text-xs leading-5 whitespace-pre-wrap ring-1 ring-border select-text [overflow-wrap:anywhere]">{lines ?? (readError ? '' : 'Olvasom…')}</pre>
    {readError && <p role="alert" className="shrink-0 text-xs text-destructive">{readError}</p>}
    {permission && <p className="shrink-0 rounded-lg px-3 py-2 ring-1 ring-busy/50">{panel ? 'Engedélyt kér. Erre csak a saját paneljében lehet válaszolni: nyisd meg, és ott dönts.' : 'Engedélyt kér.'}</p>}
    {(panel || row.state === 'working') && <div className="flex shrink-0 flex-wrap gap-2">
      {panel && show}
      {panel && row.state === 'working' && <Btn danger disabled={stopping} onClick={stop}><Square aria-hidden />Megállítás</Btn>}
    </div>}
    {!panel && <p className="shrink-0 text-xs text-muted-foreground">Ez egy raj egyik munkása, nincs saját panelje.</p>}
    <p role="status" className={cx('shrink-0 px-1 text-xs text-muted-foreground', !note && 'sr-only')}>{note}</p>
    {writable && <Composer label="Üzenj neki" send="Küldés" value={text} onChange={setText} onSend={send} disabled={false} blocked={sending || !text.trim()} rows={1} placeholder="Üzenj neki" />}
  </div>
}
