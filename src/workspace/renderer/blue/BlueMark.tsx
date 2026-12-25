import { useId } from 'react'
import type { BlueState } from '../../types'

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

const RIBBON = 'M114 351 224.5 240.5A70 70 0 0 1 344 290'

/** BLUE's own mark: a letter b cut like the Haszno h, with a blue ribbon. The same drawing as assets/blue.svg; the dark part takes the text colour. A mood adds light on the ribbon, never to the shape. */
export function BlueMark({ className, mood = 'rest' }: { className?: string; mood?: Mood }) {
  const id = useId()
  const flow = mood === 'thinking' || mood === 'working'
  return <svg aria-hidden viewBox="106 104 301 301" width="24" height="24" fill="none" className={className} data-mood={mood}>
    <defs>
      <linearGradient id={`${id}g`} x1="150" y1="370" x2="340" y2="200" gradientUnits="userSpaceOnUse"><stop stopColor="#1d4ed8" /><stop offset=".5" stopColor="#2f7df6" /><stop offset="1" stopColor="#38d6f5" /></linearGradient>
      <clipPath id={`${id}c`}><path d="M134 100h260v310H134z" /></clipPath>
      {flow && <mask id={`${id}m`} maskUnits="userSpaceOnUse" x="106" y="104" width="301" height="301">
        <path d={RIBBON} stroke="white" strokeWidth="70" clipPath={`url(#${id}c)`} />
      </mask>}
    </defs>
    <path d="M134 114h36a35 35 0 0 1 35 35v43l-71 71z" fill="currentColor" />
    <path d="M344 290a70 70 0 0 1-140 0" stroke="currentColor" strokeWidth="70" />
    <path d={RIBBON} stroke={`url(#${id}g)`} strokeWidth="70" clipPath={`url(#${id}c)`} />
    {/* A band of light running along the ribbon. */}
    {flow && <g mask={`url(#${id}m)`} className="motion-reduce:hidden">
      <path key={mood} d="M134 164 330 360" stroke="white" strokeWidth={mood === 'working' ? 70 : 90} strokeOpacity={mood === 'working' ? 0.7 : 0.45}
        className={mood === 'working' ? 'motion-safe:animate-mark-work' : 'motion-safe:animate-mark-think'} />
    </g>}
    {(mood === 'waiting' || mood === 'done') && <path key={mood} d={RIBBON} pathLength={1} stroke="white" strokeWidth={mood === 'done' ? 34 : 70} clipPath={`url(#${id}c)`}
      opacity="0" className={mood === 'done' ? 'motion-safe:animate-mark-done' : 'motion-safe:animate-mark-call'} />}
  </svg>
}
