// The rows of the sidebar's conversations and team: a sign of its own, the name, how it stands. A click opens it or brings its panel forward; the arrows show the panel alone.
import type { ReactNode } from 'react'
import { Check, CircleAlert, CircleStop, Maximize2, MessageCircle } from 'lucide-react'
import type { BlueAgent } from '../../types'
import { cx } from '../shell/ui'
import { BODY_PATHS, WORN_PATHS } from './buddies'
import { Pill, RowSign } from './marks'
import { pageName } from './model'
import { IconBtn } from './parts'
import { memberStand, type Stand } from './stands'

/** A little b in its own clothes, as on the phone. It shuts its eyes at rest. */
export function Buddy({ wears, asleep, className }: { wears: number; asleep: boolean; className?: string }) {
  return <svg aria-hidden viewBox="-5 -8 24 27" shapeRendering="crispEdges" className={className}>
    {BODY_PATHS.map((p) => <path key={p.fill} {...p} />)}
    <path fill="#0f172a" d={asleep ? 'M4 12h2v1h-2zM8 12h2v1h-2z' : 'M5 11h1v2h-1zM8 11h1v2h-1z'} />
    {WORN_PATHS[wears]?.map((p, i) => <path key={i} {...p} />)}
  </svg>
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
  return <li><TalkRow mark={<Buddy wears={wears} asleep={agent.state !== 'working' && agent.state !== 'waiting'} className="size-8" />} title={agent.name} stand={stand}
    // „Főoldal” twice tells nothing.
    note={page.toLowerCase() === agent.name.toLowerCase() ? undefined : page} hint={[agent.name, stand.word, page].filter(Boolean).join(' · ')}
    disabled={agent.state === 'stopped'} onClick={() => onShow(false)} zoom={zoomOf(agent, onShow)} /></li>
}
