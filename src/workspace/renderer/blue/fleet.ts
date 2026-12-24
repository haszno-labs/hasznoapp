// Words, groups and search of the "Gépem" screen and of a plan; no React here.
import type { BlueMachineRow, BlueRun } from '../../types'
import { fold } from '../shell/model'

type Group = 'waiting' | 'working' | 'rest'
export const GROUPS: readonly (readonly [Group, string])[] = [['waiting', 'Rád vár'], ['working', 'Dolgozik'], ['rest', 'Végzett vagy tétlen']]

export const groupOf = (state: string): Group => state === 'question' || state === 'permission' ? 'waiting'
  : state === 'working' || state === 'running' || state === 'queued' ? 'working' : 'rest'

const WORD: Record<string, string> = {
  question: 'Kérdez', permission: 'Engedélyt kér', working: 'Dolgozik', running: 'Dolgozik', queued: 'Sorban áll', idle: 'Tétlen', done: 'Végzett',
  failed: 'Nem sikerült', timeout: 'Lejárt az ideje', stopped: 'Leállt', 'no-memory': 'Nem volt elég memória', denied: 'Elutasítva',
  'check-failed': 'Az ellenőrzés elbukott', 'no-shots': 'Nem készült kép'
}
export const stateWord = (state: string): string => WORD[state] ?? 'Nem látszik'
/** The colour of the dot; the word beside it says the same. */
export const stateDot = (state: string): string => groupOf(state) === 'waiting' ? 'bg-claude'
  : state === 'queued' ? 'bg-identity' : groupOf(state) === 'working' ? 'bg-busy motion-safe:animate-pulse'
    : state === 'done' ? 'bg-ok' : state === 'idle' || state === 'stopped' || state === 'unknown' ? 'bg-muted-foreground' : 'bg-destructive'

export const PROGRAM: Record<BlueMachineRow['kind'], string> = { claude: 'Claude', codex: 'Codex', worker: 'raj' }

/** Panel titles begin with a sign or a spinner. */
export const titleOf = (row: BlueMachineRow): string => row.title.replace(/^[^\p{L}\p{N}[]+/u, '') || 'Névtelen ablak'

export const metaOf = (row: BlueMachineRow): string => [
  PROGRAM[row.kind],
  row.repo ? `${row.repo}${row.branch ? ` / ${row.branch}` : ''}` : row.where,
  row.changed > 0 && `${row.changed} módosított fájl`,
  row.own && 'BLUE nyitotta'
].filter(Boolean).join(' · ')

export function search(rows: readonly BlueMachineRow[], query: string): BlueMachineRow[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return [...rows]
  return rows.filter((r) => {
    const text = fold(`${r.title} ${metaOf(r)} ${r.where}`)
    return words.every((w) => text.includes(w))
  })
}

type StepState = NonNullable<BlueRun['plan']>['steps'][number]['state']
export const STEP: Record<StepState, { word: string; dot: string }> = {
  waiting: { word: 'vár', dot: 'bg-muted-foreground' },
  working: { word: 'dolgozik', dot: 'bg-busy motion-safe:animate-pulse' },
  done: { word: 'kész', dot: 'bg-ok' },
  failed: { word: 'nem sikerült', dot: 'bg-destructive' }
}
