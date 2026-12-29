import type { BlueCommand } from '../../types'
export { askedFor, commandsFor } from '../../../blue-code/shared/slash-menu'

/** Where the marked one stands in the list as it is now; one that is not there any more, or none yet, gives the first. */
export const markedAt = (items: readonly BlueCommand[], name: string | null): number => Math.max(0, items.findIndex((c) => c.name === name))

export const FROM: Record<BlueCommand['from'], string> = { recipe: 'Recept', skill: 'Skill', command: 'Parancs', program: 'Claude Code' }
