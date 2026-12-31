import type { BlueState } from '../../types'
import { BlueArt } from './BlueArt'

export type Mood = 'rest' | 'thinking' | 'working' | 'waiting' | 'done'

/** How BLUE stands: what waits for the owner comes first, then who is busy (alone it thinks, with the team it works). */
export function moodOf(state: BlueState): Mood {
  if (state.asks.length) return 'waiting'
  if (state.starting) return 'thinking'
  const run = state.run
  if (!run) return 'rest'
  if (run.state === 'finished') return 'done'
  if (run.state !== 'running') return 'rest'
  const blue = run.agents.find((a) => a.id === 'blue')
  if (blue?.state === 'waiting') return 'waiting'
  if (run.workflow?.state === 'running' || run.agents.some((a) => a.id !== 'blue' && a.state === 'working')) return 'working'
  return blue?.state === 'working' || run.ideas?.state === 'running' ? 'thinking' : 'rest'
}

const MOTION: Record<Mood, string> = {
  rest: '', thinking: ' motion-safe:animate-mark-think', working: ' motion-safe:animate-mark-work',
  waiting: ' motion-safe:animate-mark-call', done: ' motion-safe:animate-mark-done'
}

/** BLUE's own mark: the logo. A mood moves the whole picture, it never changes it. size: as drawn without a class of its own. */
export function BlueMark({ className, mood = 'rest', size = 24 }: { className?: string; mood?: Mood; size?: number }) {
  // Keyed by the mood: a call for attention begins anew.
  return <BlueArt key={mood} picture={size > 32 ? 'logo-128' : 'logo-64'} size={size} mood={mood} className={`blue-logo${MOTION[mood]} ${className ?? ''}`} />
}
