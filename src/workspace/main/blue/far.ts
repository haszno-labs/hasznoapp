// The computer's other agents as the owner's phone shows them: which panels work, and what they ask. Only while the owner's
// switch lets the phone lead the computer; names and words only with the second one. No folder, panel id or path goes out.
import { createHash } from 'node:crypto'
import type { BlueWaiting } from '../../types'
import { cleanText, oneLine, visible } from './logic'
import { hideSecrets, type MachineAgent } from './machine'

export interface FarPanel { name: string; state: 'working' | 'waiting' | 'idle' }
/** text null: to be read at the computer only. */
export interface FarQuestion { id: string; name: string; kind: BlueWaiting['kind']; text: string | null }
export interface Far { panels: FarPanel[]; questions: FarQuestion[] }

/** As many as the phone has squares for. */
export const PANELS_MAX = 38
export const QUESTIONS_MAX = 10
/** A question stands this long before it calls the owner: they may be sitting in front of it. */
export const STANDS_MS = 60_000
const KIND: Record<MachineAgent['kind'], string> = { claude: 'Claude Code', codex: 'Codex', worker: 'Háttérmunkás' }

/** The same while the same words stand in the same panel; it tells the server nothing of either. */
export function questionId(w: Pick<BlueWaiting, 'id' | 'kind' | 'text'>): string {
  const h = createHash('sha256').update(JSON.stringify([w.id, w.kind, w.text.replace(/\s+/g, ' ')])).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}

const nameOf = (a: MachineAgent, words: boolean): string =>
  (words ? hideSecrets(oneLine(visible(cleanText(a.title.replace(/^[^\p{L}\p{N}[]+/u, ''), 80)))) : '').slice(0, 80).replace(/[\ud800-\udbff]$/, '') || KIND[a.kind]

/** questions: those that go to the owner now. waiting: everything that stands on a screen. */
export function farOf(agents: readonly MachineAgent[], waiting: readonly BlueWaiting[], questions: readonly BlueWaiting[], words: boolean): Far {
  const asking = new Set(waiting.map((w) => w.id))
  const stateOf = (a: MachineAgent): FarPanel['state'] => asking.has(a.id) || a.state === 'question' || a.state === 'permission' ? 'waiting' : a.state === 'working' || a.state === 'running' ? 'working' : 'idle'
  // A worker that is done is no panel any more.
  const panels = agents.filter((a) => a.kind !== 'worker' || a.state === 'running' || a.state === 'queued').map((a) => ({ name: nameOf(a, words), state: stateOf(a) }))
  // Too many for the phone: those at rest give way.
  const shown = panels.length > PANELS_MAX ? [...panels.filter((p) => p.state !== 'idle'), ...panels.filter((p) => p.state === 'idle')].slice(0, PANELS_MAX) : panels
  return {
    panels: shown,
    questions: questions.flatMap((w): FarQuestion[] => {
      const a = agents.find((x) => x.id === w.id)
      return a ? [{ id: questionId(w), name: nameOf(a, words), kind: w.kind, text: words ? w.text.slice(0, 900).replace(/[\ud800-\udbff]$/, '') : null }] : []
    }).slice(0, QUESTIONS_MAX)
  }
}

/** Which questions have stood long enough. */
export function createStanding(now: () => number): (waiting: readonly BlueWaiting[]) => BlueWaiting[] {
  let since = new Map<string, number>()
  return (waiting) => {
    const at = now()
    since = new Map(waiting.map((w) => [questionId(w), since.get(questionId(w)) ?? at]))
    return waiting.filter((w) => at - since.get(questionId(w))! >= STANDS_MS)
  }
}

/** Never the first character of the input line is the phone's own: / ! or # would be a command there. */
export const REPLY = 'A tulajdonos válasza telefonról: '
