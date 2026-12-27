// The owner's own recipes: tasks saved from the field, to be used again. They are only words: nothing here starts a run, and BLUE
// has no tool that reads or writes them. The ready ones are part of the window (renderer/blue/ready-recipes.ts).
import { randomUUID } from 'node:crypto'
import * as path from 'node:path'
import type { BlueRecipe } from '../../types'
import { rewritten } from '../../loaded'
import { isObject } from './logic'
import { isAccount, readJson, writeJson } from './memory'
import { checkWords, TASK_MAX, TITLE_MAX } from './schedule'

export const RECIPES_MAX = 30
const FILE_MAX = 300_000

type Why = 'title' | 'task' | 'long' | 'secret' | 'full' | 'same' | 'gone' | 'account'
const SHOWN: Record<Why, string> = {
  title: 'Adj nevet a receptnek.', task: 'Írd le, mi legyen a feladat.', long: `A recept neve legfeljebb ${TITLE_MAX}, a szövege legfeljebb ${TASK_MAX} karakter lehet.`,
  secret: 'Kulcsot, jelszót vagy tokent ne írj receptbe.', full: `Legfeljebb ${RECIPES_MAX} saját recept lehet. Előbb törölj egyet.`, same: 'Ilyen nevű recepted már van.',
  gone: 'Ez a recept már nincs meg.', account: 'Nincs aktív Haszno-fiók.'
}
export type RecipeResult = { ok: true } | { ok: false; error: string }

export function createRecipes(deps: { dir: string; id?: () => string }) {
  const id = deps.id ?? randomUUID
  const file = (account: string): string => path.join(deps.dir, `recipes-${account}.json`)
  const no = (why: Why): RecipeResult => ({ ok: false, error: SHOWN[why] })

  function list(account: string): BlueRecipe[] {
    if (!isAccount(account)) return []
    const v = readJson(file(account), FILE_MAX)
    if (!isObject(v) || v.version !== 1 || !Array.isArray(v.items)) return []
    return (v.items as unknown[]).flatMap((r): BlueRecipe[] => {
      if (!isObject(r) || typeof r.id !== 'string') return []
      const words = checkWords(r)
      return 'why' in words ? [] : [{ id: r.id, ...words, ...(r.loaded === true ? { loaded: true as const } : {}) }]
    }).slice(0, RECIPES_MAX)
  }
  const save = (account: string, items: BlueRecipe[]): RecipeResult => { writeJson(file(account), { version: 1, items }, FILE_MAX); return { ok: true } }
  const taken = (items: readonly BlueRecipe[], title: string): boolean => items.some((r) => r.title.toLocaleLowerCase('hu') === title.toLocaleLowerCase('hu'))

  function create(account: string, input: { title?: unknown; task?: unknown }, fromFile: boolean): RecipeResult {
    if (!isAccount(account)) return no('account')
    const words = checkWords(input)
    if ('why' in words) return no(words.why)
    const items = list(account)
    if (items.length >= RECIPES_MAX) return no('full')
    if (taken(items, words.title)) return no('same')
    // Saved once more under another name, a loaded text is still the loaded one.
    const loaded = fromFile || items.some((r) => r.loaded && !rewritten(r.task, words.task))
    return save(account, [...items, { id: id(), ...words, ...(loaded ? { loaded: true as const } : {}) }])
  }
  function change(account: string, recipeId: string, input: (old: BlueRecipe) => { title: unknown; task: unknown }): RecipeResult {
    if (!isAccount(account)) return no('account')
    const items = list(account)
    const old = items.find((r) => r.id === recipeId)
    if (!old) return no('gone')
    const words = checkWords(input(old))
    if ('why' in words) return no(words.why)
    if (taken(items.filter((r) => r !== old), words.title)) return no('same')
    const loaded = old.loaded && !rewritten(old.task, words.task)
    return save(account, items.map((r) => r === old ? { id: r.id, ...words, ...(loaded ? { loaded: true as const } : {}) } : r))
  }

  return {
    list,
    add: (account: string, input: { title?: unknown; task?: unknown }): RecipeResult => create(account, input, false),
    /** From a settings file: kept with a mark. */
    bring: (account: string, input: { title?: unknown; task?: unknown }): RecipeResult => create(account, input, true),
    /** With other words in it the task is the owner's own; the mark goes. */
    edit: (account: string, recipeId: string, to: { title?: unknown; task?: unknown }): RecipeResult => change(account, recipeId, () => ({ title: to.title, task: to.task })),
    rename: (account: string, recipeId: string, title: unknown): RecipeResult => change(account, recipeId, (old) => ({ title, task: old.task })),
    remove(account: string, recipeId: string): void {
      if (!isAccount(account)) return
      const items = list(account)
      if (items.some((r) => r.id === recipeId)) save(account, items.filter((r) => r.id !== recipeId))
    }
  }
}
