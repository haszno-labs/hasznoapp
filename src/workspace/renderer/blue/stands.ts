// How a conversation or a member of the team stands: the sign at the end of its row, and the word for it. No React here.
import type { BlueAgentState, BlueRun } from '../../types'
import { outcome, STATE_LABEL } from './model'

/** sign: for RowSign; the dot of a question also marks what went wrong, for that is the owner's turn as well. tone: the word stands in a pill, for the owner has something to do or something went wrong; otherwise it is only read out. */
export interface Stand { sign: 'question' | 'working' | 'done' | 'idle' | 'stopped'; word: string; tone?: 'wait' | 'bad' }

export const memberStand = (state: BlueAgentState): Stand => state === 'waiting' ? { sign: 'question', word: STATE_LABEL.waiting, tone: 'wait' }
  : state === 'blocked' ? { sign: 'question', word: STATE_LABEL.blocked, tone: 'bad' } : { sign: state, word: STATE_LABEL[state] }

/** An ended conversation. What it drafted while nobody was there is for the owner to look at (outcome says for how long). */
export function endedStand(run: BlueRun, now?: number): Stand {
  const word = outcome(run, now), finished = run.state === 'finished'
  if (word === 'Kész' || word === 'Leállítva') return { sign: finished ? 'done' : 'stopped', word }
  return finished ? { sign: 'question', word: 'Nézd át', tone: 'wait' } : { sign: 'question', word: 'Félbemaradt', tone: 'bad' }
}

/** The one that is open now. mood: how BLUE stands (BlueMark). */
export function currentStand(run: BlueRun, mood: 'rest' | 'thinking' | 'working' | 'waiting' | 'done'): Stand {
  if (mood === 'waiting') return memberStand('waiting')
  if (run.state !== 'running') return endedStand(run)
  const blue = run.agents.find((a) => a.id === 'blue')
  // The conversation is open, but nobody is there any more. While it starts there is no BLUE yet, and it thinks.
  if (blue ? blue.state === 'stopped' : mood === 'rest') return { sign: 'question', word: STATE_LABEL.stopped, tone: 'bad' }
  if (blue?.state === 'blocked') return memberStand('blocked')
  return memberStand(mood === 'thinking' || mood === 'working' ? 'working' : 'idle')
}
