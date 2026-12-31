// The rows of the sidebar's conversations and team: a sign of its own, the name, how it stands. A click opens it or brings its panel forward; the arrows show the panel alone.
import type { ReactNode } from 'react'
import { Check, CircleAlert, CircleStop, Maximize2, MessageCircle } from 'lucide-react'
import type { BlueAgent } from '../../types'
import { cx } from '../shell/ui'
import { BlueArt } from './BlueArt'
import { BACKGROUNDS } from './buddies'
import { Pill, RowSign } from './marks'
import { pageName } from './model'
import { IconBtn } from './parts'
import { memberStand, type Stand } from './stands'

/** A member of the team: the robot on its own colour. It dims and keeps still at rest, and bobs while it works.
 *  The square picture fits wholly inside the circle, so a ring of the colour stays around any picture. */
export function Buddy({ wears, asleep, working }: { wears: number; asleep: boolean; working: boolean }) {
  return <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full" style={{ background: BACKGROUNDS[wears] }}>
    <BlueArt picture="robot-96" size={22} className={cx('size-5.5 object-contain', asleep && 'opacity-70', working && 'motion-safe:animate-mark-work')} />
  </span>
}

export const StandPill = ({ stand, className }: { stand: Stand; className?: string }): ReactNode => stand.tone
  ? <Pill tone={stand.tone} icon={stand.tone === 'wait' ? <MessageCircle aria-hidden /> : <CircleAlert aria-hidden />} className={className}>{stand.word}</Pill> : null

/** The sign at the end, with its word for who does not see it. children: the sign of what is over, if it has a kind of its own. */
export const StandSign = ({ stand, children }: { stand: Stand; children?: ReactNode }): ReactNode => <>
  <RowSign state={stand.sign}>{stand.sign === 'stopped' ? <CircleStop aria-hidden /> : stand.sign === 'done' ? children ?? <Check aria-hidden /> : null}</RowSign>
  {!stand.tone && <span className="sr-only">{stand.word}</span>}
</>

interface RowProps {
  mark?: ReactNode; title: string; note?: string; hint?: string; stand: Stand; end?: ReactNode; active?: boolean; disabled?: boolean; onClick: () => void
  /** Its panel alone. */ zoom?: { label: string; onClick: () => void }
}

export function TalkRow({ mark, title, note, hint, stand, end, active, disabled, onClick, zoom }: RowProps) {
  return <div className={cx('group relative', active && 'chosen')}>
    <button type="button" disabled={disabled} onClick={onClick} aria-current={active ? 'page' : undefined} title={hint}
      className={cx('flex min-h-11 w-full items-center gap-2.5 px-3 py-1 text-left -outline-offset-2', !active && 'group-hover:bg-hover')}>
      {mark && <span aria-hidden data-mark className="-ml-1 grid size-7 shrink-0 place-items-center">{mark}</span>}
      <span className="min-w-0 flex-1">
        <span dir="auto" className="block truncate text-read leading-5 font-medium">{title}</span>
        {stand.tone ? <StandPill stand={stand} className="mt-0.5" /> : note && <span dir="auto" className="block truncate text-xs leading-4 text-muted-foreground">{note}</span>}
      </span>
      {/* Without a mouse there is nothing to point with: both stand there. */}
      <span className={cx('flex', zoom && 'group-hover:opacity-0 group-has-[[data-zoom]:focus-visible]:opacity-0 [@media(hover:none)]:mr-9 [@media(hover:none)]:opacity-100!')}><StandSign stand={stand}>{end}</StandSign></span>
    </button>
    {zoom && <IconBtn data-zoom label={zoom.label} onClick={zoom.onClick} className="absolute top-1/2 right-0 -translate-y-1/2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"><Maximize2 /></IconBtn>}
  </div>
}

export const zoomOf = (agent: BlueAgent, onShow: (zoom: boolean) => void): RowProps['zoom'] =>
  agent.state === 'stopped' ? undefined : { label: `${agent.name} paneljének nagyítása`, onClick: () => onShow(true) }

/** A member of BLUE's team. */
export function AgentRow({ agent, wears, onShow }: { agent: BlueAgent; wears: number; onShow: (zoom: boolean) => void }) {
  const page = agent.page ? pageName(agent.page) : ''
  const stand = memberStand(agent.state)
  return <li><TalkRow mark={<Buddy wears={wears} asleep={agent.state !== 'working' && agent.state !== 'waiting'} working={agent.state === 'working'} />} title={agent.name} stand={stand}
    // „Főoldal” twice tells nothing.
    note={page.toLowerCase() === agent.name.toLowerCase() ? undefined : page} hint={[agent.name, stand.word, page].filter(Boolean).join(' · ')}
    disabled={agent.state === 'stopped'} onClick={() => onShow(false)} zoom={zoomOf(agent, onShow)} /></li>
}
