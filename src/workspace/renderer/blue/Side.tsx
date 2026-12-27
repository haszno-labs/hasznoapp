// BLUE's sidebar: a new conversation, the team, what waits, earlier runs and the settings. Narrow windows get icons that open it.
import { useState, type ReactNode } from 'react'
import { BookOpen, CalendarClock, ClipboardCheck, FolderGit2, History, Inbox, Monitor, Plus, Settings as Gear, Users, X } from 'lucide-react'
import { runTitle } from '../../timed-drafts'
import type { BlueState, BlueWaiting } from '../../types'
import { Modal, cx } from '../shell/ui'
import { AgentRow } from './Agents'
import { BlueMark } from './BlueMark'
import type { Screen } from './BluePage'
import { Waiting } from './Inbox'
import { IconBtn, type OnError } from './parts'

interface Props {
  state: BlueState
  pastId: string | null
  onNew: () => void
  screen: Screen
  waiting: BlueWaiting[]
  onMachine: () => void
  onWork: () => void
  /** Work sessions with an agent at work. */
  working: number
  onTimeline: () => void
  onKnowledge: () => void
  onApprovals: () => void
  onCurrent: () => void
  onPast: (id: string) => void
  onShow: (agentId: string, zoom: boolean) => void
  onSettings: () => void
  onError: OnError
}

const row = 'flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left hover:bg-secondary [&_svg]:size-4 [&_svg]:shrink-0'

export function Side(props: Props) {
  const [open, setOpen] = useState(false)
  const { state, waiting } = props
  // From the drawer, every choice also puts it away.
  const away = <A extends unknown[]>(fn: (...a: A) => void) => (...a: A): void => { setOpen(false); fn(...a) }
  const proposed = state.memories.filter((m) => m.state === 'proposed').length
  const team = state.run?.agents.filter((a) => a.state !== 'stopped').length ?? 0
  const rail = (label: string, icon: ReactNode, onClick: () => void, count = 0, active = false, tone = 'bg-claude text-background'): ReactNode =>
    <span className="relative"><IconBtn label={count ? `${label} (${count})` : label} onClick={onClick} active={active} aria-current={active ? 'page' : undefined}>{icon}</IconBtn>
      {count > 0 && <span aria-hidden className={cx('pointer-events-none absolute top-0.5 right-0.5 min-w-4 rounded-full px-1 text-center text-2xs leading-4 font-semibold', tone)}>{count}</span>}</span>

  return <>
    <aside aria-label="BLUE menü" className="hidden w-[270px] shrink-0 flex-col border-r border-border lg:flex">
      <Full {...props} />
    </aside>
    <nav aria-label="BLUE menü" className="flex w-14 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-border py-2 lg:hidden">
      <IconBtn label="BLUE menü megnyitása" onClick={() => setOpen(true)}><BlueMark className="size-6! text-foreground" /></IconBtn>
      {rail('Új beszélgetés', <Plus />, props.onNew)}
      {rail('Gépem', <Monitor />, props.onMachine, waiting.length, props.screen === 'machine')}
      {rail('Munkamenetek', <FolderGit2 />, props.onWork, props.working, props.screen === 'work', cx(props.screen === 'work' ? 'bg-background' : 'bg-accent', 'text-foreground'))}
      {rail('Idővonal', <CalendarClock />, props.onTimeline, 0, props.screen === 'timeline')}
      {rail('Tudástár', <BookOpen />, props.onKnowledge, proposed, props.screen === 'knowledge')}
      {rail('Mire mondtál igent?', <ClipboardCheck />, props.onApprovals, 0, props.screen === 'approvals')}
      {state.run && rail('Csapat', <Users />, () => setOpen(true), team)}
      {waiting.length > 0 && rail('Rád vár', <Inbox />, () => setOpen(true), waiting.length)}
      {state.past.length > 0 && rail('Korábbiak', <History />, () => setOpen(true))}
      <span className="mt-auto">{rail('Beállítások', <Gear />, props.onSettings)}</span>
    </nav>
    {open && <Modal label="BLUE menü" onClose={() => setOpen(false)} className="m-0! h-dvh max-h-dvh! w-[min(290px,86vw)] rounded-none!">
      <div className="flex h-full flex-col">
        <Full {...props} onNew={away(props.onNew)} onMachine={away(props.onMachine)} onWork={away(props.onWork)} onTimeline={away(props.onTimeline)} onKnowledge={away(props.onKnowledge)} onApprovals={away(props.onApprovals)} onCurrent={away(props.onCurrent)} onPast={away(props.onPast)} onShow={away(props.onShow)} onSettings={away(props.onSettings)}
          close={<IconBtn label="Menü bezárása" onClick={() => setOpen(false)}><X /></IconBtn>} />
      </div>
    </Modal>}
  </>
}

function Full({ state, pastId, onNew, screen, onMachine, onWork, working, onTimeline, onKnowledge, onApprovals, onCurrent, onPast, onShow, onSettings, onError, waiting, close }: Props & { close?: ReactNode }) {
  const run = state.run
  const proposed = state.memories.filter((m) => m.state === 'proposed').length
  const talk = screen === 'talk'
  const shown = run?.agents.filter((a) => a.state !== 'stopped' || a.id === 'blue') ?? []
  const closed = (run?.agents.length ?? 0) - shown.length
  const title = 'px-3 pt-5 pb-1 text-xs font-medium text-muted-foreground'
  return <>
    <header className="flex shrink-0 items-center gap-2.5 py-2 pr-2 pl-5">
      <BlueMark className="size-6 shrink-0" />
      <span className="min-w-0 flex-1 text-lg leading-11 font-semibold tracking-tight">BLUE</span>
      {close}
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 text-sm">
      <button type="button" onClick={onNew} className={row}><Plus aria-hidden />Új beszélgetés</button>
      <button type="button" onClick={onMachine} aria-current={screen === 'machine' ? 'page' : undefined} className={cx(row, screen === 'machine' && 'bg-secondary')}><Monitor aria-hidden /><span className="min-w-0 flex-1">Gépem</span>
        {waiting.length > 0 && <span className="min-w-5 rounded-full bg-claude px-1.5 text-center text-2xs leading-5 font-semibold text-background">{waiting.length}<span className="sr-only"> ügynök vár rád</span></span>}</button>
      <button type="button" onClick={onWork} aria-current={screen === 'work' ? 'page' : undefined} className={cx(row, screen === 'work' && 'bg-secondary')}><FolderGit2 aria-hidden /><span className="min-w-0 flex-1">Munkamenetek</span>
        {working > 0 && <span className="min-w-5 rounded-full bg-accent px-1.5 text-center text-2xs leading-5 font-semibold">{working}<span className="sr-only"> dolgozik</span></span>}</button>
      <button type="button" onClick={onTimeline} aria-current={screen === 'timeline' ? 'page' : undefined} className={cx(row, screen === 'timeline' && 'bg-secondary')}><CalendarClock aria-hidden />Idővonal</button>
      <button type="button" onClick={onKnowledge} aria-current={screen === 'knowledge' ? 'page' : undefined} className={cx(row, screen === 'knowledge' && 'bg-secondary')}><BookOpen aria-hidden /><span className="min-w-0 flex-1">Tudástár</span>
        {proposed > 0 && <span className="min-w-5 rounded-full bg-identity px-1.5 text-center text-2xs leading-5 font-semibold text-foreground">{proposed}<span className="sr-only"> jegyzet vár rád</span></span>}</button>
      <button type="button" onClick={onApprovals} aria-current={screen === 'approvals' ? 'page' : undefined} className={cx(row, screen === 'approvals' && 'bg-secondary')}><ClipboardCheck aria-hidden />Mire mondtál igent?</button>
      {waiting.length > 0 && <section aria-label="Rád vár" className="mt-3 rounded-lg ring-1 ring-claude/50"><h2 className="px-3 pt-2 text-xs font-semibold text-claude">Rád vár ({waiting.length})</h2><Waiting list={waiting} onError={onError} /></section>}
      {run && <button type="button" onClick={onCurrent} aria-current={talk && !pastId ? 'page' : undefined} title={run.goal}
        className={cx(row, 'mt-3', talk && !pastId && 'bg-secondary')}><span aria-hidden className={cx('mx-1 size-2 shrink-0 rounded-full', run.state === 'running' ? 'bg-identity' : 'bg-ok')} /><span className="sr-only">{run.state === 'running' ? 'Folyamatban: ' : 'Kész: '}</span><span dir="auto" className="min-w-0 truncate">{runTitle(run)}</span></button>}
      {shown.length > 0 && <section aria-label="BLUE csapata"><h2 className={title}>Csapat</h2>
        <ul>{shown.map((a) => <AgentRow key={a.id} agent={a} onShow={(zoom) => onShow(a.id, zoom)} />)}</ul>
        {closed > 0 && <p className="px-3 py-1 text-xs text-muted-foreground">{closed} ügynök már végzett</p>}
      </section>}
      {state.past.length > 0 && <section aria-label="Korábbiak"><h2 className={title}>Korábbiak</h2>
        <ul>{[...state.past].reverse().map((r) => <li key={r.id}>
          <button type="button" onClick={() => onPast(r.id)} aria-current={talk && r.id === pastId ? 'page' : undefined} title={r.goal}
            className={cx(row, talk && r.id === pastId ? 'bg-secondary' : 'text-muted-foreground hover:text-foreground')}><span dir="auto" className="min-w-0 truncate">{runTitle(r)}</span></button>
        </li>)}</ul>
      </section>}
    </div>
    <div className="shrink-0 border-t border-border p-2 text-sm">
      <button type="button" onClick={onSettings} className={row}><Gear aria-hidden />Beállítások</button>
    </div>
  </>
}
