// The team as compact live cards. A click brings the agent's panel forward; the arrows show it alone.
import { Maximize2 } from 'lucide-react'
import type { BlueAgent } from '../../types'
import { cx } from '../shell/ui'
import { pageName, STATE_DOT, STATE_LABEL } from './model'
import { IconBtn } from './parts'

export function AgentCard({ agent, onShow }: { agent: BlueAgent; onShow: (zoom: boolean) => void }) {
  const gone = agent.state === 'stopped'
  return <li className={cx('flex flex-auto items-center sm:min-w-[148px] rounded-lg bg-card ring-1', agent.state === 'waiting' ? 'ring-claude/70' : agent.state === 'blocked' ? 'ring-destructive/60' : 'ring-border')}>
    <button type="button" disabled={gone} onClick={() => onShow(false)} className="min-h-12 min-w-0 flex-1 rounded-lg px-2 py-1.5 sm:px-3 text-left hover:bg-accent/40">
      <span className="flex items-center gap-2"><span aria-hidden className={cx('size-2 shrink-0 rounded-full', STATE_DOT[agent.state])} /><span className="min-w-0 truncate font-medium">{agent.name}</span></span>
      <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere] sm:pl-4">{STATE_LABEL[agent.state]}{agent.page && ` · ${pageName(agent.page)}`}</span>
    </button>
    {!gone && <IconBtn label={`${agent.name} paneljének nagyítása`} onClick={() => onShow(true)}><Maximize2 /></IconBtn>}
  </li>
}
