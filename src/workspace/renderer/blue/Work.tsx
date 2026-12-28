// "Munkamenetek": pieces of work that stand apart, each in a git work tree of its own. Start one, follow it, go on with it, clear it away.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ArrowLeft, ChevronDown, ExternalLink, LoaderCircle, SquareTerminal, Trash2 } from 'lucide-react'
import type { BlueState, BlueWork, BlueWorkView } from '../../types'
import { api } from '../api'
import { Modal, cx, errorText } from '../shell/ui'
import { COLUMN } from './Conversation'
import { Flip } from './flip'
import { clock } from './model'
import { Btn, Composer, Flags, Skeleton, TopBar, type OnError } from './parts'
import { usePoll } from './poll'
import { arrange, branchOf, countOf, filesOf, leftOver, linesOf, nameOf, pullUrl, pullWords, quietOf, startedAt, uncommittedOf } from './workRows'

interface Draft { project: string; kind: 'claude' | 'codex'; task: string }
interface Works {
  view: BlueWorkView | null
  /** In how many an agent is at work, for the sidebar. */
  working: number
  error: string
  /** Looks again now, after a change. */
  again: () => Promise<void>
  /** What is typed but not sent: the new one, and by id what a closed one should go on with. They outlive the screen. */
  draft: RefObject<Draft>
  tasks: RefObject<Record<string, string>>
}

/** The list for the screen. While that is not shown only the number for the sidebar is asked for: the list costs git's time. */
export function useWork(on: boolean, shown: boolean): Works {
  const [view, setView] = useState<BlueWorkView | null>(null)
  const [working, setWorking] = useState(0)
  const [error, setError] = useState('')
  const draft = useRef<Draft>({ project: '', kind: 'claude', task: '' })
  const tasks = useRef<Record<string, string>>({})
  const allowed = useRef(on)
  allowed.current = on
  const again = usePoll(() => api.blue.workView().then((v) => { if (allowed.current) { setView(v); setWorking(countOf(v.works, 'working')); setError('') } }, (err) => { if (allowed.current) setError(errorText(err)) }), on && shown ? 5000 : null)
  // The screen says what is wrong; a number that cannot be had is no news.
  usePoll(() => api.blue.workCount().then((n) => { if (allowed.current) setWorking(n) }, () => undefined), on && !shown ? 15_000 : null)
  useEffect(() => { if (!on) { setView(null); setWorking(0); setError('') } }, [on])
  return { view, working, error, again, draft, tasks }
}

export function Work({ state, work, onBack, onSettings, onError }: { state: BlueState; work: Works; onBack: () => void; onSettings: () => void; onError: OnError }) {
  return <>
    <TopBar left={<div className="flex items-center gap-2"><Btn quiet onClick={onBack}><ArrowLeft aria-hidden />Vissza</Btn><h1 className="text-sm font-medium">Munkamenetek</h1></div>}>
      <Flags state={state} onSettings={onSettings} />
    </TopBar>
    {state.machine ? <Sessions work={work} onError={onError} />
      : <div className={cx(COLUMN, 'py-8')}>
        <p className="text-muted-foreground">Itt több feladatot is elindíthatsz egymás mellett, mindegyiket a saját munkafájában, ha a beállításokban bekapcsolod az „Egész gép” elérést.</p>
        <Btn primary className="mt-3" onClick={onSettings}>Beállítások megnyitása</Btn>
      </div>}
  </>
}

function Sessions({ work, onError }: { work: Works; onError: OnError }) {
  const { view, error, again } = work
  const [open, setOpen] = useState<string | null>(null)
  const [asking, setAsking] = useState<BlueWork | null>(null)
  /** Removed here; a look that began before still lists them. */
  const [gone, setGone] = useState<readonly string[]>([])
  /** What came of the last thing asked for: at the row with this id, or over the list. */
  const [said, setSaid] = useState<{ id: string | null; text: string } | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const list = useRef<HTMLDivElement>(null)
  /** The order on the screen, and the row the focus is in. */
  const order = useRef<readonly string[]>([])
  const focused = useRef<string | null>(null)

  const here = (view?.works ?? []).filter((w) => !gone.includes(w.id))
  const works = arrange(here, here.some((w) => w.id === open) ? order.current : null)
  order.current = works.map((w) => w.id)
  const waiting = countOf(works, 'waiting')
  const rowOf = (id: string): HTMLElement | undefined => [...list.current?.querySelectorAll<HTMLElement>('[data-flip]') ?? []].find((el) => el.dataset.flip === id)
  const focusRow = (id: string): void => (rowOf(id)?.querySelector('button') ?? heading.current)?.focus()

  // A look can take away what held the focus (a button that is no longer for this state, or the whole row): it stays nearby.
  useLayoutEffect(() => { if (focused.current && document.activeElement === document.body) focusRow(focused.current) }, [view])
  useLayoutEffect(() => { if (open) rowOf(open)?.scrollIntoView({ block: 'nearest' }) }, [open])
  useEffect(() => { if (said && !said.id) heading.current?.focus() }, [said])

  const toggle = (id: string): void => { setOpen(open === id ? null : id); setSaid(null) }
  const asked = (w: BlueWork, removed: boolean, text: string): void => {
    setAsking(null)
    if (removed) setGone((ids) => [...ids, w.id])
    setSaid({ id: removed ? null : w.id, text })
    void again()
  }

  return <>
    <p role="status" className="sr-only">{waiting ? `${waiting} munkamenet vár rád.` : ''}</p>
    <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
      <div className={cx(COLUMN, '@container pt-5 pb-10')}>
        <New view={view} draft={work.draft} onStarted={() => { setOpen(null); setSaid(null); void again() }} onError={onError} />
        <h2 ref={heading} tabIndex={-1} className={view && !works.length ? 'sr-only' : 'mt-7 text-xs font-medium text-muted-foreground outline-none!'}>{works.length ? `${works.length} munkamenet` : 'Munkamenetek'}</h2>
        <p role="status" className={said && !said.id ? 'mt-2 [overflow-wrap:anywhere]' : 'sr-only'}>{said && !said.id ? said.text : ''}</p>
        {!view ? error ? <p role="alert" className="mt-3 rounded-lg bg-destructive/15 px-3 py-2 text-destructive [overflow-wrap:anywhere]">{error}</p> : <>
          <p role="status" className="sr-only">Megnézem a munkameneteket…</p>
          <div aria-hidden className="mt-1">{['w-1/2', 'w-2/3', 'w-2/5', 'w-3/5'].map((width) => <div key={width} className="flex h-16 flex-col justify-center gap-2.5"><Skeleton className={cx('h-3.5', width)} /><Skeleton className="h-3 w-1/3" /></div>)}</div>
        </>
          : !works.length ? view.projects.length > 0 && <p className="mt-7 text-muted-foreground">Még nincs munkamenet. Írd le fent, mit szeretnél, és egy ügynök nekilát a saját munkafájában.</p>
            : <div ref={list} onFocus={(e) => { focused.current = e.target.closest<HTMLElement>('[data-flip]')?.dataset.flip ?? null }} onBlur={() => { focused.current = null }}>
              {/* While a row is open the scroll position holds on to it; otherwise a row that moves must not take it along. */}
              <Flip order={JSON.stringify(order.current)}><ul className={cx('mt-1 flex flex-col gap-0.5', !open && '[overflow-anchor:none]')}>{works.map((w) => <Row key={w.id} work={w} open={w.id === open} onToggle={() => toggle(w.id)}>
                <Details work={w} tasks={work.tasks} said={said?.id === w.id ? said.text : ''} onRemove={() => { setSaid(null); setAsking(w) }}
                  onStarted={() => { setSaid({ id: w.id, text: 'Elindult, mindjárt dolgozik.' }); void again() }} onClose={() => { focusRow(w.id); toggle(w.id) }} onError={onError} />
              </Row>)}</ul></Flip>
            </div>}
      </div>
    </div>
    {/* Under the list, not over it: nothing moves when it comes or goes. */}
    {view && error && <p role="alert" className="shrink-0 border-t border-border bg-destructive/15 px-4 py-2 text-center text-destructive [overflow-wrap:anywhere]">{error} A lista ekkori: {clock(view.at)}.</p>}
    {asking && <Removing key={asking.id} work={asking} onClose={() => setAsking(null)} onDone={(removed, text) => asked(asking, removed, text)} />}
  </>
}

/** "Delete?", and when only ignored files keep it, a second question that names them: they go only with a yes of their own. */
function Removing({ work, onClose, onDone }: { work: BlueWork; onClose: () => void; onDone: (removed: boolean, text: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [kept, setKept] = useState<{ lost: string; names: string[] } | null>(null)
  // The second button comes where the first one was: a double click must not press it unread.
  const [armed, setArmed] = useState(true)
  const buttons = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!kept) return
    buttons.current?.querySelector('button')?.focus()
    const timer = window.setTimeout(() => setArmed(true), 700)
    return () => window.clearTimeout(timer)
  }, [kept])
  const remove = async (): Promise<void> => {
    setBusy(true)
    const { removed, text, lost, names = [] } = await api.blue.workRemove(work.id, kept?.lost).catch((err: unknown) => ({ removed: false, text: errorText(err), lost: undefined, names: undefined }))
    setBusy(false)
    if (removed || !lost) return onDone(removed, text)
    setArmed(false)
    setKept({ lost, names })
  }
  return <Modal label="Munkafa törlése" onClose={onClose} className="w-[min(420px,92vw)]"><div className="p-5">
    <h2 className="text-base font-semibold">{kept ? 'Ezekkel együtt törlöd?' : 'Törlöd a munkafát?'}</h2>
    <p dir="auto" className="mt-2 line-clamp-2 font-medium [overflow-wrap:anywhere]">{nameOf(work)}</p>
    <p role="status" className="mt-1 text-muted-foreground">{kept ? `Ezek csak ebben a munkafában vannak meg, mert a git nem követi őket${kept.names.length > 1 ? ` (összesen ${kept.names.length})` : ''}. Ha vele együtt törlöd őket, nem hozhatók vissza.` : 'A mappája eltűnik a gépről, az ág megmarad. Ha olyan munka van benne, ami elveszne, nem törlöm.'}</p>
    {/* All that the yes covers; with the keyboard it scrolls too. */}
    {kept && <ul key={kept.lost} tabIndex={0} aria-label="Ami vele együtt törlődne" className="mt-3 max-h-[28vh] overflow-y-auto rounded-lg border border-border px-3 py-2 font-mono text-xs [overflow-wrap:anywhere]">
      {kept.names.map((name, i) => <li key={i} dir="auto" className="py-0.5">{name}</li>)}
    </ul>}
    <div ref={buttons} className="mt-5 flex flex-wrap justify-end gap-2"><Btn autoFocus onClick={onClose}>Mégse</Btn>
      <Btn danger disabled={busy || !armed} onClick={() => void remove()}>{busy ? 'Törlöm…' : kept ? 'Törlés ezekkel együtt' : 'Törlés'}</Btn></div>
  </div></Modal>
}

/** A new one: where, who, and what. */
function New({ view, draft, onStarted, onError }: { view: BlueWorkView | null; draft: Works['draft']; onStarted: () => void; onError: OnError }) {
  const [form, setForm] = useState(() => draft.current)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const set = (change: Partial<Draft>): void => { setForm(draft.current = { ...draft.current, ...change }); setDone(false) }
  const projects = view?.projects ?? []
  // The first project is chosen once: a later look with another order must not move the task elsewhere.
  const first = projects[0]?.id
  useEffect(() => { if (first && !draft.current.project) set({ project: first }) }, [first]) // eslint-disable-line react-hooks/exhaustive-deps
  const project = projects.some((p) => p.id === form.project) ? form.project : ''
  const blocked = busy || !project || !form.task.trim()
  const start = (): void => {
    if (blocked) return
    const { kind, task } = form
    // The send button goes dead now and would drop the focus.
    box.current?.focus()
    setBusy(true)
    api.blue.workStart({ project, task, kind }).then(() => {
      // What was written since the press is the next one.
      set({ task: leftOver(draft.current.task, task) })
      setDone(true)
      onStarted()
    }, onError).finally(() => setBusy(false))
  }
  const choice = 'min-h-11 max-w-full min-w-0 rounded-full bg-transparent px-2 text-muted-foreground hover:bg-secondary'

  // What is already written stays in its field, whatever a look says.
  if (view && !projects.length && !form.task) return <p className="text-muted-foreground">Még nincs projekt, amelyben indíthatnál. Adj hozzá egyet a munkaterületen, és itt választhatsz belőlük.</p>
  return <section aria-label="Új munkamenet">
    <Composer inputRef={box} label="Mit csináljon?" send="Indítás" value={form.task} onChange={(task) => set({ task })} onSend={start} disabled={false} blocked={blocked} rows={2} placeholder="Mit csináljon?">
      <div className="flex min-w-0 flex-wrap items-center gap-x-1">
        <select aria-label="Projekt" value={project} onChange={(e) => set({ project: e.target.value })} className={choice}>
          {!project && <option value="" disabled className="bg-popover">{view ? 'Válassz projektet' : 'Projektek…'}</option>}
          {projects.map((p) => <option key={p.id} value={p.id} className="bg-popover">{p.name}</option>)}</select>
        <select aria-label="Ügynök" value={form.kind} onChange={(e) => set({ kind: e.target.value === 'codex' ? 'codex' : 'claude' })} className={choice}>
          <option value="claude" className="bg-popover">Claude</option><option value="codex" className="bg-popover">Codex</option></select>
      </div>
    </Composer>
    <p role="status" className="mt-2 px-3 text-xs text-muted-foreground">{busy ? 'Készül a munkafa, ez eltarthat pár másodpercig…' : done ? 'Elindult, mindjárt ott lesz a listában.' : 'Saját munkafát kap a projekt utolsó commitjából, így nem zavarja sem a többit, sem a te mappádat.'}</p>
  </section>
}

function Row({ work: w, open, onToggle, children }: { work: BlueWork; open: boolean; onToggle: () => void; children: ReactNode }) {
  const name = nameOf(w)
  const lines = linesOf(w)
  const uncommitted = uncommittedOf(w)
  return <li data-flip={w.id} className={cx('-mx-3 min-w-0 scroll-my-4 rounded-xl', open && 'bg-card ring-1 ring-border')}>
    <button type="button" aria-expanded={open} aria-controls={open ? `work-${w.id}` : undefined} onClick={onToggle} className={cx('flex min-h-16 w-full items-center gap-4 rounded-xl px-3 py-2.5 text-left', !open && 'hover:bg-secondary')}>
      <span className="min-w-0 flex-1">
        <span dir="auto" title={name} className="block truncate text-read font-medium">{name}</span>
        <span className="mt-0.5 flex min-w-0 flex-col text-xs text-muted-foreground @lg:flex-row">
          <span className="flex min-w-0"><span dir="auto" className="min-w-0 truncate">{w.pull ? pullWords(w.pull) : branchOf(w)}</span>
            {lines && <span className="shrink-0 whitespace-pre tabular-nums"><span className="sr-only">, {lines.spoken}</span><span aria-hidden> · <span className="text-ok">{lines.added}</span> <span className="text-destructive">{lines.removed}</span></span></span>}</span>
          {uncommitted && <span className="shrink-0 whitespace-pre tabular-nums"><span className="hidden @lg:inline"> · </span>{uncommitted}</span>}
        </span>
      </span>
      <State state={w.state} />
      <ChevronDown aria-hidden className={cx('hidden size-4 shrink-0 text-muted-foreground @lg:block motion-safe:transition-transform', open && 'rotate-180')} />
    </button>
    {open && children}
  </li>
}

/** Loud only where the owner is needed. */
function State({ state }: { state: BlueWork['state'] }) {
  const quiet = 'shrink-0 text-xs text-muted-foreground'
  if (state === 'waiting') return <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-claude"><span aria-hidden className="size-2 rounded-full bg-claude" />Rád vár</span>
  // A ring that stands still says nothing: with less motion the word is there instead.
  if (state === 'working') return <span className={quiet}><LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:hidden" /><span className="sr-only motion-reduce:not-sr-only">Dolgozik</span></span>
  return state === 'idle' ? <span className={quiet}>Tétlen</span> : <span className="sr-only">Lezárva</span>
}

function Details({ work: w, tasks, said, onRemove, onStarted, onClose, onError }: { work: BlueWork; tasks: Works['tasks']; said: string; onRemove: () => void; onStarted: () => void; onClose: () => void; onError: OnError }) {
  const [text, setTextState] = useState(() => tasks.current[w.id] ?? '')
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const closed = w.state === 'closed'
  const { agent } = w
  const url = w.pull && pullUrl(w.pull)
  const lines = linesOf(w)
  const started = startedAt(w.madeAt, new Date())
  const setText = (v: string): void => { tasks.current[w.id] = v; setTextState(v) }
  const go = (): void => {
    if (!closed || busy || !text.trim()) return
    box.current?.focus()
    setBusy(true)
    api.blue.workContinue(w.id, text).then(() => { setText(leftOver(tasks.current[w.id] ?? '', text)); onStarted() }, onError).finally(() => setBusy(false))
  }
  const facts: [string, ReactNode][] = [
    ['Mappa', <span className="font-mono">{w.path}</span>],
    ['Ág', branchOf(w)],
    ['Elindítva', started],
    ['Kiindulópont', w.oldStart],
    ['Változás', lines ? <>{[filesOf(w), lines.added].filter(Boolean).join(', ')} {lines.removed}{uncommittedOf(w) && `, ${uncommittedOf(w)}`}</> : quietOf(w)]
  ]
  return <div id={`work-${w.id}`} role="group" aria-label="A munkamenet részletei" onKeyDown={(e) => { if (e.key === 'Escape') onClose() }} className="flex flex-col gap-3 px-3 pt-1 pb-3">
    <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-xs">{facts.map(([label, value]) => value && <div key={label} className="contents">
      <dt className="text-muted-foreground">{label}</dt><dd dir="auto" className="m-0 tabular-nums select-text [overflow-wrap:anywhere]">{value}</dd></div>)}</dl>
    {(agent || url || closed) && <div className="flex flex-wrap gap-2">
      {agent && <Btn className="h-auto! py-1.5" onClick={() => void api.blue.machineShow(agent).catch(onError)}><SquareTerminal aria-hidden />Megnyitás a terminálban</Btn>}
      {url && <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md bg-secondary px-4 font-medium hover:bg-accent [&_svg]:size-4"><ExternalLink aria-hidden />#{w.pull!.number} a GitHubon</a>}
      {closed && <Btn quiet onClick={onRemove} className="first:-ml-3"><Trash2 aria-hidden />Munkafa törlése</Btn>}
    </div>}
    <p role="status" className={said ? 'text-xs [overflow-wrap:anywhere]' : 'sr-only'}>{said}</p>
    {(closed || text) && <div>
      <p className="mb-2 text-xs text-muted-foreground">{closed ? 'Folytatás ugyanebben a munkafában' : 'Már dolgozik benne egy ügynök, neki a terminálban írhatsz.'}</p>
      <Composer inputRef={box} label="Mit csináljon tovább?" send="Folytatás" value={text} onChange={setText} onSend={go} disabled={false} blocked={!closed || busy || !text.trim()} rows={1} placeholder="Mi jöjjön?" />
    </div>}
  </div>
}
