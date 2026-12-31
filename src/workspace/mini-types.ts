import type { LivePictures } from './types'

/** All that the small window of BLUE is told: no screen text, no question, nothing that could be approved. */
export interface MiniView {
  state: 'idle' | 'working' | 'waiting' | 'done'
  /** For the owner. */
  label: string
  /** How many things wait for the owner. */
  waiting: number
  /** The name of the current task, or empty. BLUE's or the owner's words: shown as text, nothing else. */
  task: string
}
export interface MiniApi {
  /** BLUE's live pictures (features/blue-design.ts). */
  art(): Promise<LivePictures>
  state(): Promise<MiniView | null>
  onState(listener: (view: MiniView) => void): () => void
  /** Brings BLUE's page in front. */
  open(): void
}
