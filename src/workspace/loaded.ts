// Words that came from a settings file (features/transfer.ts). Anybody may have written them, so they are not the owner's own
// until the owner has rewritten and saved them. Pure; shared by the window and the main process.
import type { BlueRecipe } from './types'

const EMPTY = /^[\s\u2800\p{Default_Ignorable_Code_Point}]*$/u
const WIDE = /(?:[^\S\n]|[\u2800\p{Default_Ignorable_Code_Point}]){9,}/gu
/** Nothing may push the rest out of sight: of empty lines one stays, and of a long gap one space. */
export function collapse(text: string): string {
  const lines = text.replace(/[\u2028\u2029]/g, '\n').replace(WIDE, ' ').split('\n')
  return lines.filter((l, i) => !EMPTY.test(l) || i > 0 && !EMPTY.test(lines[i - 1])).map((l) => EMPTY.test(l) ? '' : l).join('\n').trim()
}

const flat = (t: string): string => t.replace(/\s+/g, ' ').trim().toLocaleLowerCase('hu')
/** Shorter pieces stand in anybody's words. */
const PIECE_MIN = 30
const pieces = (t: string): string[] => [...t.split(/\n|(?<=[.!?:])\s/).map(flat).filter((p) => p.length >= PIECE_MIN), ...(t.match(/https?:\/\/\S+/gi) ?? []).map(flat)]

type Known = Pick<BlueRecipe, 'id' | 'task' | 'loaded'>
/**
 * Do these words come from a loaded recipe? recipes: the owner's list and the app's ready ones. picked: the recipe that was put
 * into the field they stand in. wasLoaded: it was a loaded one then; it may have been deleted or rewritten since. A whole recipe that is not a loaded one is as it was, also when a loaded one looks like it.
 */
export function fromFile(text: string, recipes: readonly Known[], picked?: unknown, wasLoaded = false): boolean {
  const words = flat(text), known = recipes.filter((r) => !r.loaded).map((r) => flat(r.task))
  if (!words || known.includes(words)) return false
  return wasLoaded || recipes.some((r) => r.loaded === true && (r.id === picked || flat(r.task) === words
    || pieces(r.task).some((p) => words.includes(p) && !known.some((k) => k.includes(p)))))
}
/** Rewritten, and not just spaced otherwise. */
export const rewritten = (before: string, after: string): boolean => flat(before) !== flat(after)
