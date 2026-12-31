// Which sections the settings have now, and which one they open on; no React here.
import type { BlueState } from '../../types'

/** wait: something in the settings needs the owner's answer; it is there only until then. */
export const SECTION_WORD = {
  wait: 'Rád vár', may: 'Mit tehet BLUE', model: 'Modell', machine: 'Egész gép', phone: 'Telefon', daily: 'Napi munka', spent: 'Fogyasztás', look: 'Megjelenés'
} as const
export type SectionId = keyof typeof SECTION_WORD
const ALL = Object.keys(SECTION_WORD) as SectionId[]

export function sectionsOf(s: Pick<BlueState, 'supported' | 'goalsLoaded' | 'keyTrouble' | 'sites' | 'proofs'>): SectionId[] {
  return ALL.filter((id) => id === 'wait' ? !!s.goalsLoaded || !!s.keyTrouble
    : id === 'may' ? s.supported || !!s.sites?.length || !!s.proofs?.length
      : id === 'model' || id === 'machine' || id === 'phone' ? s.supported : true)
}
/** The one that is shown: the chosen one while it is there, else the first. */
export const sectionShown = (list: readonly SectionId[], chosen: SectionId | null): SectionId => chosen && list.includes(chosen) ? chosen : list[0]!

/** Where a key leads in the list, which stands at the left or on the top: both pairs of arrows move in it. Null: not a key of the list. */
export function sectionByKey(list: readonly SectionId[], now: SectionId, key: string): SectionId | null {
  const at = list.indexOf(now), step = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : key === 'ArrowUp' || key === 'ArrowLeft' ? -1 : 0
  return step ? list[(at + step + list.length) % list.length]! : key === 'Home' ? list[0]! : key === 'End' ? list[list.length - 1]! : null
}
