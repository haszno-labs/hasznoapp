// Changing the level. Taking away is at once; giving more takes a second yes, for exactly the switches the first one was about.
// Only the two calls of the app's own window lead here: no tool of BLUE, no command of the phone or of `blue`, no imported file.
import { randomUUID } from 'node:crypto'
import { isLevel, raises, type BlueLevel, type Switches } from '../../levels'
import { UserError } from '../repos'

export const YES_MS = 2 * 60_000

export function createLevelChange(deps: { now(): Switches; apply(level: BlueLevel): Promise<void>; clock?: () => number }): {
  /** What it returns has to come back with the second yes; null: done. */ ask(level: unknown): Promise<{ id: string } | null>
  yes(id: unknown): Promise<void>
} {
  const clock = deps.clock ?? Date.now
  let open: { id: string; level: BlueLevel; from: string; at: number } | null = null
  return {
    async ask(level) {
      if (!isLevel(level)) throw new UserError('Nincs ilyen szint.')
      open = null
      const now = deps.now()
      if (!raises(now, level)) { await deps.apply(level); return null }
      open = { id: randomUUID(), level, from: JSON.stringify(now), at: clock() }
      return { id: open.id }
    },
    async yes(id) {
      const asked = open
      open = null
      if (!asked || asked.id !== id || clock() - asked.at > YES_MS || asked.from !== JSON.stringify(deps.now())) throw new UserError('Közben változott valami, ezért nem állítottuk át. Válaszd ki újra a szintet.')
      await deps.apply(asked.level)
    }
  }
}
