// BLUE's sidebar: a new conversation, the team, what waits, earlier runs and the settings. Narrow windows get icons that open it.
import { useState, type ReactNode } from 'react'
import { BookOpen, CalendarClock, ClipboardCheck, FolderGit2, History, Inbox, MessageCircle, Monitor, Plus, Settings as Gear, Users, X, type LucideIcon } from 'lucide-react'
import { runTitle } from '../../timed-drafts'
import type { BlueState, BlueWaiting } from '../../types'
import { Modal, cx } from '../shell/ui'
import { AgentRow, TalkRow, zoomOf } from './Agents'
import { BlueMark, moodOf } from './BlueMark'
import type { Screen } from './BluePage'
import { clothesOf } from './buddies'
import { Waiting } from './Inbox'
import { IconBtn, type OnError } from './parts'
import { currentStand, endedStand } from './stands'

interface Props {
  state: BlueState
  pastId: string | null
  onNew: () => void
  screen: Screen
  waiting: BlueWaiting[]
  /** The running conversation, or the start screen when there is none. */
  onChat: () => void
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

/** Blue: that many wait for the owner. Grey: only how many. */
const WAITS = 'bg-identity text-white'
const COUNTS = 'bg-accent text-foreground'

/** A place of the menu. count: what waits or works there, said: its words. */
function Place({ icon: Icon, label, onClick, active = false, count = 0, said, tone = WAITS }: { icon: LucideIcon; label: string; onClick: () => void; active?: boolean; count?: number; said?: string; tone?: string }) {
  return <button type="button" onClick={onClick} aria-current={active ? 'page' : undefined} className={cx('flex min-h-11 w-full items-center gap-3 px-3 text-left text-read font-medium -outline-offset-2', active ? 'chosen' : 'hover:bg-hover')}>
    <Icon aria-hidden className="size-4.5 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 truncate">{label}</span>
    {count > 0 && <span data-count className={cx('min-w-5 rounded-full px-1.5 text-center text-2xs leading-5 font-semibold', tone)}>{count}<span className="sr-only"> {said}</span></span>}
  </button>
}

export function Side(props: Props) {
  const [open, setOpen] = useState(false)
  const { state, waiting } = props
  // From the drawer, every choice also puts it away.
  const away = <A extends unknown[]>(fn: (...a: A) => void) => (...a: A): void => { setOpen(false); fn(...a) }
  const proposed = state.memories.filter((m) => m.state === 'proposed').length
  const team = state.run?.agents.filter((a) => a.state !== 'stopped').length ?? 0
  const rail = (label: string, icon: ReactNode, onClick: () => void, count = 0, active = false, tone = WAITS): ReactNode =>
    <span className="relative"><IconBtn label={count ? `${label} (${count})` : label} onClick={onClick} active={active} aria-current={active ? 'page' : undefined} className={active ? 'chosen' : undefined}>{icon}</IconBtn>
      {count > 0 && <span aria-hidden className={cx('pointer-events-none absolute top-0.5 right-0.5 min-w-4 rounded-full px-1 text-center text-2xs leading-4 font-semibold', tone)}>{count}</span>}</span>

  return <>
    <aside aria-label="BLUE menü" className="hidden w-[280px] shrink-0 flex-col border-r-[0.5px] border-border bg-sidebar lg:flex">
      <Full {...props} />
    </aside>
    <nav aria-label="BLUE menü" className="flex w-14 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r-[0.5px] border-border bg-sidebar py-2 lg:hidden">
      <IconBtn label="BLUE menü megnyitása" onClick={() => setOpen(true)}><BlueMark className="size-6! text-foreground" /></IconBtn>
      {rail('Új beszélgetés', <Plus />, props.onNew)}
      {rail('Chat', <MessageCircle />, props.onChat, 0, props.screen === 'talk')}
      {rail('Gépem', <Monitor />, props.onMachine, waiting.length, props.screen === 'machine')}
      {rail('Munkamenetek', <FolderGit2 />, props.onWork, props.working, props.screen === 'work', cx(props.screen === 'work' ? 'bg-background' : 'bg-accent', 'text-foreground'))}
      {rail('Idővonal', <CalendarClock />, props.onTimeline, 0, props.screen === 'timeline')}
      {rail('Tudástár', <BookOpen />, props.onKnowledge, proposed, props.screen === 'knowledge')}
      {rail('Mire mondtál igent?', <ClipboardCheck />, props.onApprovals, 0, props.screen === 'approvals')}
      {state.run && rail('Csapat', <Users />, () => setOpen(true), team, false, COUNTS)}
      {waiting.length > 0 && rail('Rád vár', <Inbox />, () => setOpen(true), waiting.length)}
      {state.past.length > 0 && rail('Korábbiak', <History />, () => setOpen(true))}
      <span className="mt-auto">{rail('Beállítások', <Gear />, props.onSettings)}</span>
    </nav>
    {open && <Modal label="BLUE menü" onClose={() => setOpen(false)} className="m-0! h-dvh max-h-dvh! w-[min(290px,86vw)] rounded-none! bg-sidebar!">
      <div className="flex h-full flex-col">
        <Full {...props} onNew={away(props.onNew)} onChat={away(props.onChat)} onMachine={away(props.onMachine)} onWork={away(props.onWork)} onTimeline={away(props.onTimeline)} onKnowledge={away(props.onKnowledge)} onApprovals={away(props.onApprovals)} onCurrent={away(props.onCurrent)} onPast={away(props.onPast)} onShow={away(props.onShow)} onSettings={away(props.onSettings)}
          close={<IconBtn label="Menü bezárása" onClick={() => setOpen(false)}><X /></IconBtn>} />
      </div>
    </Modal>}
  </>
}

function Full({ state, pastId, onNew, screen, onChat, onMachine, onWork, working, onTimeline, onKnowledge, onApprovals, onCurrent, onPast, onShow, onSettings, onError, waiting, close }: Props & { close?: ReactNode }) {
  const run = state.run
  const proposed = state.memories.filter((m) => m.state === 'proposed').length
  const talk = screen === 'talk'
  // BLUE itself is the conversation: its panel opens from that row. The clothes go by the whole team, so they stay when one leaves.
  const blue = run?.agents.find((a) => a.id === 'blue')
  const members = run?.agents.filter((a) => a.id !== 'blue') ?? []
  const clothes = clothesOf(members.map((a) => a.name))
  const closed = members.filter((a) => a.state === 'stopped').length
  const mood = moodOf(state)
  return <>
    <header className="flex shrink-0 items-center gap-2.5 py-1 pr-2 pl-5">
      <BlueMark className="size-6 shrink-0" />
      <span className="min-w-0 flex-1 text-[calc(17px*var(--text-scale))] leading-11 font-semibold tracking-tight">BLUE</span>
      <button type="button" aria-label="Új beszélgetés" title="Új beszélgetés" onClick={onNew} className="group/new grid size-11 shrink-0 place-items-center rounded-full">
        <span className="grid size-8 place-items-center rounded-full bg-identity text-white group-hover/new:bg-identity/90"><Plus aria-hidden className="size-4.5" /></span></button>
      {close}
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 text-sm">
      <div className="ios-list [--inset:42px]">
        {/* One chosen row: with a conversation open it is that one, below. */}
        <Place icon={MessageCircle} label="Chat" onClick={onChat} active={talk && !run && !pastId} />
        <Place icon={Monitor} label="Gépem" onClick={onMachine} active={screen === 'machine'} count={waiting.length} said="ügynök vár rád" />
        <Place icon={FolderGit2} label="Munkamenetek" onClick={onWork} active={screen === 'work'} count={working} said="dolgozik" tone={COUNTS} />
        <Place icon={CalendarClock} label="Idővonal" onClick={onTimeline} active={screen === 'timeline'} />
        <Place icon={BookOpen} label="Tudástár" onClick={onKnowledge} active={screen === 'knowledge'} count={proposed} said="jegyzet vár rád" />
        <Place icon={ClipboardCheck} label="Mire mondtál igent?" onClick={onApprovals} active={screen === 'approvals'} />
      </div>
      {waiting.length > 0 && <section aria-label="Rád vár" className="mt-3"><Waiting list={waiting} onError={onError} /></section>}
      {run && <section aria-label="Mostani beszélgetés" className="mt-3">
        <div className="ios-list [--inset:46px]">
          <TalkRow mark={<BlueMark className="size-5.5" mood={mood} />} title={runTitle(run)} hint={run.goal} stand={currentStand(run, mood)} active={talk && !pastId} onClick={onCurrent} zoom={blue && zoomOf(blue, (zoom) => onShow('blue', zoom))} />
          {members.length > closed && <ul aria-label="BLUE csapata">{members.map((a, i) => a.state !== 'stopped' && <AgentRow key={a.id} agent={a} wears={clothes[i]!} onShow={(zoom) => onShow(a.id, zoom)} />)}</ul>}
          {closed > 0 && <p className="px-3 py-2 text-xs text-muted-foreground">{closed} ügynök már végzett</p>}
        </div>
      </section>}
      {state.past.length > 0 && <section aria-label="Korábbiak"><h2 className="px-3 pt-4 pb-1.5 text-[calc(13px*var(--text-scale))] font-medium text-muted-foreground">Korábbiak</h2>
        <ul className="ios-list">{[...state.past].reverse().map((r) => <li key={r.id}><TalkRow title={runTitle(r)} hint={r.goal} stand={endedStand(r)} active={talk && r.id === pastId} onClick={() => onPast(r.id)}
          end={r.scheduled ? <CalendarClock aria-hidden /> : <BlueMark className="opacity-60 grayscale" />} /></li>)}</ul>
      </section>}
    </div>
    <div className="shrink-0 px-3 py-2"><div className="ios-list"><Place icon={Gear} label="Beállítások" onClick={onSettings} /></div></div>
  </>
}
