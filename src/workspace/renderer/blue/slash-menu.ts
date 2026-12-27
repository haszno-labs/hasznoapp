// The list that opens when a message begins with a slash: when it is open, and what is in it; no React here.
import type { BlueCommand } from '../../types'
import { fold } from '../shell/model'

/** What has been typed after the slash while the name is not finished; null: no list. */
export const askedFor = (text: string): string | null => /^\/([^\s/]*)$/.exec(text)?.[1] ?? null

/** Those that fit, the closest first: the name begins so, then a part of it, then it is somewhere in the name, then in what it does. */
export function commandsFor(all: readonly BlueCommand[], asked: string): BlueCommand[] {
  const q = fold(asked)
  if (!q) return [...all]
  const place = (c: BlueCommand): number => {
    const name = fold(c.name)
    return name === q ? 0 : name.startsWith(q) ? 1 : name.split(/[:._-]/).some((part) => part.startsWith(q)) ? 2 : name.includes(q) ? 3 : fold(c.what ?? '').includes(q) ? 4 : 5
  }
  return all.map((c) => ({ c, at: place(c) })).filter((x) => x.at < 5).sort((a, b) => a.at - b.at).map((x) => x.c)
}

/** Where the marked one stands in the list as it is now; one that is not there any more, or none yet, gives the first. */
export const markedAt = (items: readonly BlueCommand[], name: string | null): number => Math.max(0, items.findIndex((c) => c.name === name))

export const FROM: Record<BlueCommand['from'], string> = { recipe: 'Recept', skill: 'Skill', command: 'Parancs', program: 'Claude Code' }
