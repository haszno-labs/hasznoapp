// Pure readers of git's machine output.
import type { ChangeStatus } from '../types'

export interface NamedChange { rel: string; from: string | null; status: ChangeStatus }

/** `git diff --name-status -z` */
export function parseNameStatus(out: string): NamedChange[] {
  const parts = out.split('\0')
  const list: NamedChange[] = []
  for (let i = 0; i + 1 < parts.length;) {
    const code = parts[i++]!
    const first = parts[i++]!
    if (code[0] === 'R' || code[0] === 'C') {
      const rel = parts[i++]
      if (rel) list.push(code[0] === 'R' ? { rel, from: first, status: 'renamed' } : { rel, from: null, status: 'added' })
    } else if (first) list.push({ rel: first, from: null, status: code === 'A' ? 'added' : code === 'D' ? 'deleted' : 'modified' })
  }
  return list
}

export { parseNumstat, parseDiff } from '../../blue-code/shared/diff-parse'
