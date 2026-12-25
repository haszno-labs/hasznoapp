// What git ignores in a work tree, looked through before it may go: what is there, how it stands now, and whether a git
// repository or another work tree is among it. No link is followed, and nothing is read but names and times.
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import * as path from 'node:path'

/** So many files and folders are looked at; more is not known. */
export const WALKED_MAX = 50_000
const AT_ONCE = 200

/** A work tree or clone has a .git, a bare repository has these. */
const isRepo = (names: readonly string[]): boolean => names.includes('.git') || ['HEAD', 'objects', 'refs'].every((n) => names.includes(n))

export interface Walked { /** Another one for anything that came, went or changed, at any depth. */ print: string; /** The files under each, in the order asked. */ files: number[]; /** Where a git repository lies. */ repo?: string }

/** names: relative to root. null: more than can be looked at. Rejects when something cannot be read. */
export async function walk(root: string, names: readonly string[], max = WALKED_MAX): Promise<Walked | null> {
  const print = createHash('sha256'), files: number[] = []
  let seen = 0
  for (const name of names) {
    let count = 0
    for (let level = [name.replace(/\/$/, '')]; level.length;) {
      if ((seen += level.length) > max) return null
      const next: string[] = []
      for (let i = 0; i < level.length; i += AT_ONCE) {
        const looked = await Promise.all(level.slice(i, i + AT_ONCE).map(async (at) => {
          const info = await lstat(path.join(root, at))
          return { at, info, inside: info.isDirectory() ? (await readdir(path.join(root, at))).sort() : null }
        }))
        for (const { at, info, inside } of looked) {
          // ctime too: a copy can bring its old time along.
          print.update(JSON.stringify([at, info.mode, info.size, info.mtimeMs, info.ctimeMs]))
          if (!inside) { count++; continue }
          if (isRepo(inside)) return { print: '', files: [], repo: at }
          for (const n of inside) next.push(`${at}/${n}`)
        }
      }
      level = next
    }
    files.push(count)
  }
  return { print: print.digest('hex'), files }
}

/** A repository begun inside a folder with files of this one: git says nothing about it. files: those git knows. */
export function repoAmong(root: string, files: readonly string[]): string | undefined {
  const folders = new Set<string>()
  for (const file of files) {
    for (let at = path.posix.dirname(file); at !== '.' && !folders.has(at); at = path.posix.dirname(at)) folders.add(at)
  }
  return [...folders].find((f) => existsSync(path.join(root, f, '.git')))
}
