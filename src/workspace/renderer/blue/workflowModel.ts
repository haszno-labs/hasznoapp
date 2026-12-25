// The words and the state of a workflow's picture; no React here.
import type { BlueWorkflow } from '../../types'

export type PhaseState = 'waiting' | 'working' | 'done' | 'failed'
type Phase = BlueWorkflow['phases'][number]

/** One that is done is enough for the next phase to go on. One that was only stopped has not failed,
 *  and the one the stop of the whole fell in is not done either. */
export function phaseState({ agents }: Phase, flow: BlueWorkflow['state']): PhaseState {
  if (agents.some((a) => a.state === 'working') || (agents.some((a) => a.state === 'waiting') && agents.some((a) => a.state !== 'waiting' && a.state !== 'skipped'))) return 'working'
  if (agents.every((a) => a.state === 'waiting' || a.state === 'skipped')) return 'waiting'
  if (flow === 'stopped' && agents.some((a) => a.state === 'stopped' || a.state === 'skipped')) return 'waiting'
  return agents.some((a) => a.state === 'done') ? 'done' : agents.some((a) => a.state === 'failed') ? 'failed' : 'waiting'
}

/** 14 mp, 2 p 14 mp, 1 ó 5 p. */
export function lasted(from: string, to: string): string {
  const s = Math.max(0, Math.floor((Date.parse(to) - Date.parse(from)) / 1000)) || 0
  return s < 60 ? `${s} mp` : s < 3600 ? `${Math.floor(s / 60)} p ${s % 60} mp` : `${Math.floor(s / 3600)} ó ${Math.floor(s % 3600 / 60)} p`
}

export function flowLine(w: BlueWorkflow): string {
  const agents = w.phases.flatMap((p) => p.agents), done = agents.filter((a) => a.state === 'done').length
  const ready = `${done}/${agents.length} ügynök kész`
  if (w.state === 'done') return ready
  if (w.state !== 'running') return `${w.state === 'failed' ? 'Nem sikerült' : 'Leállítva'} · ${ready}`
  const at = w.phases.findIndex((p) => p.agents.some((a) => a.state === 'working' || a.state === 'waiting'))
  return w.phases.length > 1 && at >= 0 ? `${at + 1}/${w.phases.length}. fázis · ${ready}` : ready
}
