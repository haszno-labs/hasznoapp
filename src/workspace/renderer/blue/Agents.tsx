// One agent of the team in the sidebar. A click brings its panel forward; the arrows show it alone.
import { Maximize2 } from 'lucide-react'
import type { BlueAgent } from '../../types'
import { cx } from '../shell/ui'
import { pageName, STATE_DOT, STATE_LABEL } from './model'
import { IconBtn } from './parts'

export function AgentRow({ agent, onShow }: { agent: BlueAgent; onShow: (zoom: boolean) => void }) {
  const gone = agent.state === 'stopped'
  return <li className="flex items-center">
    <button type="button" disabled={gone} onClick={() => onShow(false)} className={cx('flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-1 text-left hover:bg-secondary', agent.state === 'waiting' && 'bg-claude/10')}>
      <span aria-hidden className={cx('mx-1 size-2 shrink-0 rounded-full', STATE_DOT[agent.state])} />
      <span className="min-w-0"><span className="block truncate">{agent.name}</span>
        <span className={cx('block text-xs [overflow-wrap:anywhere]', agent.state === 'waiting' ? 'text-claude' : agent.state === 'blocked' ? 'text-destructive' : 'text-muted-foreground')}>{STATE_LABEL[agent.state]}{agent.page && ` · ${pageName(agent.page)}`}</span></span>
    </button>
    {!gone && <IconBtn label={`${agent.name} paneljének nagyítása`} onClick={() => onShow(true)}><Maximize2 /></IconBtn>}
  </li>
}
