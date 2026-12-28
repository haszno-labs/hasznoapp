// Naming a file with an @: which ones there are in this folder, and which of them the typed letters mean.
import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import * as path from 'node:path'
import { createSafeGit } from '../workspace/main/blue/collide'
import { fold } from '../workspace/renderer/shell/model'
import { bold, cyan, dim, fitEnd, oneLine } from './text'

const MOST = 50_000, WALK = 5000

/** Those git knows or would add; outside git the first few thousand, but not of the home folder: there a Mac asks the owner about each of its parts. A name that hides something, or would break a line, is left out. */
export async function filesIn(folder: string, env: NodeJS.ProcessEnv = process.env): Promise<string[]> {
  const known = await createSafeGit({ git: 'git', env }).run(folder, ['ls-files', '--cached', '--others', '--exclude-standard', '--deduplicate', '-z'], { timeout: 5000 }).then((o) => o.split('\0'), () => null)
  return (known ?? (folder === homedir() ? [] : await walk(folder))).filter((f) => f && oneLine(f) === f && !f.includes('"')).slice(0, MOST).sort((a, b) => a.length - b.length || (a < b ? -1 : 1))
}
async function walk(folder: string): Promise<string[]> {
  const found: string[] = [], left = ['']
  for (let n = 0; left.length && n < WALK;) {
    const at = left.shift()!
    for (const e of await readdir(path.join(folder, at), { withFileTypes: true }).catch(() => [])) {
      if (++n > WALK) break
      const name = at ? `${at}/${e.name}` : e.name
      if (e.isDirectory()) { if (!e.name.startsWith('.') && e.name !== 'node_modules') left.push(name) } else if (e.isFile()) found.push(name)
    }
  }
  return found
}

/** What stands behind the @ right before the cursor, or null. The @ of an e-mail address is none. */
export const askedFile = (before: string): string | null => /(?:^|\s)@([^\s@"]*)$/.exec(before)?.[1] ?? null
/** The closest first: the name begins so, then it is in the name, then in the path, then its letters are there in this order. */
export function filesFor(all: readonly string[], asked: string, most = 8): string[] {
  const q = fold(asked)
  if (!q) return all.slice(0, most)
  const found: string[][] = [[], [], [], []]
  for (const f of all) {
    const whole = fold(f), name = whole.slice(whole.lastIndexOf('/') + 1)
    // Typed to its end: there is nothing left to choose, and Enter sends.
    if (f === asked) return []
    const at = name.startsWith(q) || whole.startsWith(q) ? 0 : name.includes(q) ? 1 : whole.includes(q) ? 2 : inOrder(whole, q) ? 3 : -1
    if (at >= 0 && found[at]!.length < most) found[at]!.push(f)
    if (found[0]!.length >= most) break
  }
  return found.flat().slice(0, most)
}
function inOrder(whole: string, q: string): boolean {
  let at = -1
  for (const c of q) if ((at = whole.indexOf(c, at + 1)) < 0) return false
  return true
}
export const named = (file: string): string => /\s/.test(file) ? `@"${file}"` : `@${file}`
/** For BLUE: the names without the sign, which the app would take apart, and from where they count when the folder is not told. */
export const withoutSigns = (text: string, chosen: Iterable<string>, from = ''): string =>
  [...chosen].sort((a, b) => b.length - a.length).reduce((t, f) => t.split(named(f)).join(/\s/.test(f) ? `"${from}${f}"` : `${from}${f}`), text)

export function fileRows(list: readonly string[], at: number, columns: number, most: number): string[] {
  const from = Math.max(0, Math.min(at - (most >> 1), list.length - most))
  return list.map((f, i) => { const name = fitEnd(f, columns - 2); return i === at ? `${cyan('▸')} ${bold(cyan(name))}` : `  ${dim(name)}` }).slice(from, from + Math.max(0, most))
}
