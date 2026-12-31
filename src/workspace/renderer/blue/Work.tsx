// "Munkamenetek": pieces of work that stand apart, each in a git work tree of its own. Start one, follow it, go on with it, clear it away.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ArrowLeft, Check, ChevronDown, CircleAlert, ExternalLink, GitBranch, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, MessageCircle, SquareTerminal, Trash2 } from 'lucide-react'
import type { BlueState, BlueWork, BlueWorkPull, BlueWorkView } from '../../types'
import { api } from '../api'
import { Modal, cx, errorText } from '../shell/ui'
import { COLUMN } from './Conversation'
import { Flip } from './flip'
import { Pill, PlusMinus, RowSign, Rows } from './marks'
import { clock } from './model'
import { Btn, Composer, Flags, Skeleton, TopBar, type OnError } from './parts'
import { usePoll } from './poll'
import { Races, RaceStart } from './Race'
import { STATE, arrange, branchOf, checksOf, countOf, filesOf, leftOver, nameOf, pullUrl, pullWords, quietOf, startedAt, uncommittedOf } from './workRows'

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
    {state.machine ? <Sessions credits={state.credits?.on === true} work={work} onError={onError} />
      : <div className={cx(COLUMN, 'py-8')}>
        <p className="text-muted-foreground">Itt több feladatot is elindíthatsz egymás mellett, mindegyiket a saját munkafájában, ha a beállításokban bekapcsolod az „Egész gép” elérést.</p>
        <Btn primary className="mt-3" onClick={onSettings}>Beállítások megnyitása</Btn>
      </div>}
  </>
}

function Sessions({ credits, work, onError }: { credits: boolean; work: Works; onError: OnError }) {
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
        <New credits={credits} view={view} draft={work.draft} onStarted={() => { setOpen(null); setSaid(null); void again() }} onError={onError} />
        <Races onChanged={() => void again()} onError={onError} />
        <h2 ref={heading} tabIndex={-1} className={view && !works.length ? 'sr-only' : 'mt-7 text-xs font-medium text-muted-foreground outline-none!'}>{works.length ? `${works.length} munkamenet` : 'Munkamenetek'}</h2>
        <p role="status" className={said && !said.id ? 'mt-2 [overflow-wrap:anywhere]' : 'sr-only'}>{said && !said.id ? said.text : ''}</p>
        {!view ? error ? <p role="alert" className="mt-3 rounded-2xl bg-pill-bad px-4 py-3 text-destructive [overflow-wrap:anywhere]">{error}</p> : <>
          <p role="status" className="sr-only">Megnézem a munkameneteket…</p>
          <div aria-hidden className="mt-2"><Rows>{['w-1/2', 'w-2/3', 'w-2/5', 'w-3/5'].map((width) => <div key={width} className="flex h-17 flex-col justify-center gap-2.5 pr-4 pl-12"><Skeleton className={cx('h-3.5', width)} /><Skeleton className="h-3 w-1/3" /></div>)}</Rows></div>
        </>
          : !works.length ? view.projects.length > 0 && <p className="mt-7 text-muted-foreground">Még nincs munkamenet. Írd le fent, mit szeretnél, és egy ügynök nekilát a saját munkafájában.</p>
            : <div ref={list} onFocus={(e) => { focused.current = e.target.closest<HTMLElement>('[data-flip]')?.dataset.flip ?? null }} onBlur={() => { focused.current = null }}>
              {/* While a row is open the scroll position holds on to it; otherwise a row that moves must not take it along. */}
              <Flip order={JSON.stringify(order.current)}><Rows className="mt-2"><ul className={cx('divide-y divide-border', !open && '[overflow-anchor:none]')}>{works.map((w) => <Row key={w.id} work={w} open={w.id === open} onToggle={() => toggle(w.id)}>
                <Details credits={credits} work={w} tasks={work.tasks} said={said?.id === w.id ? said.text : ''} onRemove={() => { setSaid(null); setAsking(w) }}
                  onStarted={() => { setSaid({ id: w.id, text: 'Elindult, mindjárt dolgozik.' }); void again() }} onClose={() => { focusRow(w.id); toggle(w.id) }} onError={onError} />
              </Row>)}</ul></Rows></Flip>
            </div>}
      </div>
    </div>
    {/* Under the list, not over it: nothing moves when it comes or goes. */}
    {view && error && <p role="alert" className="shrink-0 border-t border-border bg-pill-bad px-4 py-2 text-center text-destructive [overflow-wrap:anywhere]">{error} A lista ekkori: {clock(view.at)}.</p>}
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
  return <Modal label="Munkafa törlése" onClose={onClose} className="w-[min(420px,92vw)] rounded-2xl!"><div className="p-5">
    <h2 className="text-base font-semibold">{kept ? 'Ezekkel együtt törlöd?' : 'Törlöd a munkafát?'}</h2>
    <p dir="auto" className="mt-2 line-clamp-2 font-medium [overflow-wrap:anywhere]">{nameOf(work)}</p>
    <p role="status" className="mt-1 text-muted-foreground">{kept ? `Ezek csak ebben a munkafában vannak meg, mert a git nem követi őket${kept.names.length > 1 ? ` (összesen ${kept.names.length})` : ''}. Ha vele együtt törlöd őket, nem hozhatók vissza.` : 'A mappája eltűnik a gépről, az ág megmarad. Ha olyan munka van benne, ami elveszne, nem törlöm.'}</p>
    {/* All that the yes covers; with the keyboard it scrolls too. */}
    {kept && <ul key={kept.lost} tabIndex={0} aria-label="Ami vele együtt törlődne" className="mt-3 max-h-[28vh] overflow-y-auto rounded-xl border border-border px-3 py-2 font-mono text-xs [overflow-wrap:anywhere]">
      {kept.names.map((name, i) => <li key={i} dir="auto" className="py-0.5">{name}</li>)}
    </ul>}
    <div ref={buttons} className="mt-5 flex flex-wrap justify-end gap-2"><Btn autoFocus onClick={onClose}>Mégse</Btn>
      <Btn danger disabled={busy || !armed} onClick={() => void remove()}>{busy ? 'Törlöm…' : kept ? 'Törlés ezekkel együtt' : 'Törlés'}</Btn></div>
  </div></Modal>
}

/** What the owner starts here is theirs: the credits are for what BLUE starts. */
const OWN_CLAUDE = 'Ez a saját Claude-fiókoddal indul, nem Haszno-kreditből.'

/** A new one: where, who, and what. */
function New({ credits, view, draft, onStarted, onError }: { credits: boolean; view: BlueWorkView | null; draft: Works['draft']; onStarted: () => void; onError: OnError }) {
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
    <RaceStart project={project} task={form.task} credits={credits} onStarted={(task) => { set({ task: leftOver(draft.current.task, task) }); onStarted() }} onError={onError} />
    <p role="status" className="mt-2 px-3 text-xs text-muted-foreground">{busy ? 'Készül a munkafa, ez eltarthat pár másodpercig…' : done ? 'Elindult, mindjárt ott lesz a listában.' : 'Saját munkafát kap a projekt utolsó commitjából, így nem zavarja sem a többit, sem a te mappádat.'}{credits && !busy && !done && form.kind === 'claude' && ` ${OWN_CLAUDE}`}</p>
  </section>
}

/** The pull request as GitHub draws it, in the colour of its state; the words beside it say the same. Without one, the branch. */
const PULL: Record<BlueWorkPull['state'], { Icon: typeof GitBranch; color: string }> = {
  open: { Icon: GitPullRequest, color: 'text-ok' }, draft: { Icon: GitPullRequestDraft, color: 'text-muted-foreground' },
  // The violet of the code: the window has no other.
  merged: { Icon: GitMerge, color: 'text-code-kw' }, closed: { Icon: GitPullRequestClosed, color: 'text-destructive' }
}

/** What the checks say: loud only when one failed. */
function Checks({ pull }: { pull: BlueWorkPull }) {
  const checks = checksOf(pull)
  if (!checks) return null
  if (checks.state === 'failed') return <Pill tone="bad" icon={<CircleAlert aria-hidden />}>{checks.text}</Pill>
  return <span className="flex items-center gap-1.5">{checks.state === 'passed' ? <Check aria-hidden className="size-3.5 text-ok" /> : <span aria-hidden className="mx-0.5 size-2 rounded-full bg-busy" />}{checks.text}</span>
}

function Row({ work: w, open, onToggle, children }: { work: BlueWork; open: boolean; onToggle: () => void; children: ReactNode }) {
  const name = nameOf(w)
  const uncommitted = uncommittedOf(w)
  const { word, sign } = STATE[w.state]
  const { Icon, color } = w.pull ? PULL[w.pull.state] : { Icon: GitBranch, color: 'text-muted-foreground' }
  return <li data-flip={w.id} className="min-w-0 scroll-my-4">
    <button type="button" aria-expanded={open} aria-controls={open ? `work-${w.id}` : undefined} onClick={onToggle} className="flex min-h-17 w-full items-center gap-3 px-4 py-3 text-left hover:bg-secondary">
      <Icon aria-hidden className={cx('mt-0.5 size-5 shrink-0 self-start', color)} />
      <span className="min-w-0 flex-1 text-[13px] text-muted-foreground">
        <span dir="auto" title={name} className="block truncate text-read font-medium text-foreground">{name}</span>
        <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2">
          <span dir="auto" className="min-w-0 truncate">{branchOf(w)}</span>
          <PlusMinus added={w.added} removed={w.removed} />
          {uncommitted && <span className="shrink-0 tabular-nums">{uncommitted}</span>}
        </span>
        {w.pull && <span className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1"><span className="tabular-nums">{pullWords(w.pull)}</span><Checks pull={w.pull} /></span>}
      </span>
      {w.state === 'waiting' ? <Pill tone="wait" icon={<MessageCircle aria-hidden />}>{word}</Pill> : <span className="shrink-0 text-xs text-muted-foreground">{word}</span>}
      <RowSign state={sign}><ChevronDown aria-hidden className={cx('motion-safe:transition-transform', open && 'rotate-180')} /></RowSign>
    </button>
    {open && children}
  </li>
}

function Details({ credits, work: w, tasks, said, onRemove, onStarted, onClose, onError }: { credits: boolean; work: BlueWork; tasks: Works['tasks']; said: string; onRemove: () => void; onStarted: () => void; onClose: () => void; onError: OnError }) {
  const [text, setTextState] = useState(() => tasks.current[w.id] ?? '')
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const closed = w.state === 'closed'
  const { agent } = w
  const url = w.pull && pullUrl(w.pull)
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
    ['Változás', w.added || w.removed ? <span className="flex flex-wrap items-center gap-x-2">{filesOf(w)}<PlusMinus added={w.added} removed={w.removed} />{uncommittedOf(w)}</span> : quietOf(w)]
  ]
  return <div id={`work-${w.id}`} role="group" aria-label="A munkamenet részletei" onKeyDown={(e) => { if (e.key === 'Escape') onClose() }} className="flex flex-col gap-3 px-4 pt-1 pb-4 @lg:pl-12">
    <dl className="m-0 divide-y divide-border rounded-2xl bg-secondary px-4 text-[13px]">{facts.map(([label, value]) => value && <div key={label} className="flex gap-4 py-2.5">
      <dt className="w-18 shrink-0 text-muted-foreground">{label}</dt><dd dir="auto" className="m-0 min-w-0 flex-1 tabular-nums select-text [overflow-wrap:anywhere]">{value}</dd></div>)}</dl>
    {(agent || url || closed) && <div className="flex flex-wrap gap-2">
      {agent && <Btn primary className="h-auto! py-1.5" onClick={() => void api.blue.machineShow(agent).catch(onError)}><SquareTerminal aria-hidden />Megnyitás a terminálban</Btn>}
      {url && <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-4 font-medium ring-1 ring-input ring-inset hover:bg-secondary [&_svg]:size-4"><ExternalLink aria-hidden />#{w.pull!.number} a GitHubon</a>}
      {closed && <Btn quiet onClick={onRemove}><Trash2 aria-hidden />Munkafa törlése</Btn>}
    </div>}
    <p role="status" className={said ? 'text-xs [overflow-wrap:anywhere]' : 'sr-only'}>{said}</p>
    {(closed || text) && <div>
      <p className="mb-2 text-xs text-muted-foreground">{closed ? `Folytatás ugyanebben a munkafában${credits ? '. Ha Claude dolgozik benne, a saját Claude-fiókoddal indul, nem Haszno-kreditből.' : ''}` : 'Már dolgozik benne egy ügynök, neki a terminálban írhatsz.'}</p>
      <Composer inputRef={box} label="Mit csináljon tovább?" send="Folytatás" value={text} onChange={setText} onSend={go} disabled={false} blocked={!closed || busy || !text.trim()} rows={1} placeholder="Mi jöjjön?" />
    </div>}
  </div>
}
