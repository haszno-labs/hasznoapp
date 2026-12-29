import type { CodeScreen } from '../workspace/main/blue/control'
import { fold } from '../workspace/renderer/shell/model'
import { badge } from './brand'
import { amber, cyan, dim, fit, oneLine, width } from './text'

type Agent = CodeScreen['agents'][number]
type Choice = { agent: Agent; number: number }

/** Number before filtering: Alt plus a digit always means the same panel. */
export function agentChoices(agents: readonly Agent[], query: string): Choice[] {
  const q = fold(query.trim())
  return agents.map((agent, i) => ({ agent, number: i + 1 }))
    .filter(({ agent }) => !q || fold(agent.name).includes(q) || fold(agent.project ?? '').includes(q))
    .sort((a, b) => Number(b.agent.state === 'waiting') - Number(a.agent.state === 'waiting'))
}

export function pickRows(list: Choice[], at: number, columns: number, most: number): string[] {
  if (most < 1) return []
  if (!list.length) return [dim(fit('Nincs találat. Esc: vissza', columns))]
  const from = Math.max(0, Math.min(at - (most >> 1), list.length - most))
  return list.slice(from, from + most).map(({ agent, number }, i) => {
    const name = oneLine(agent.name), project = agent.project ? '  ' + oneLine(agent.project) : ''
    const prefix = `${from + i === at ? cyan('▸') : ' '} ${number}. ${badge(name)} `
    const state = agent.state === 'waiting' ? amber('! rád vár') : dim(agent.state === 'working' ? 'dolgozik' : 'pihen')
    return prefix + fit(name + project, columns - width(prefix) - width(state) - 2) + '  ' + state
  })
}
