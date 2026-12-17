// Pure readers of git's machine output.
import type { ChangeStatus, DiffHunk, FileDiff } from '../types'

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

/** `git diff --numstat -z`; a rename has an empty path followed by the old and the new one. */
export function parseNumstat(out: string): Map<string, { added: number | null; removed: number | null }> {
  const parts = out.split('\0')
  const map = new Map<string, { added: number | null; removed: number | null }>()
  const count = (s: string): number | null => s === '-' ? null : Number(s)
  for (let i = 0; i < parts.length; i++) {
    const m = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(parts[i]!)
    if (!m) continue
    const rel = m[3] || parts[i += 2]
    if (rel) map.set(rel, { added: count(m[1]!), removed: count(m[2]!) })
  }
  return map
}

/** The unified diff of one file. The counts of the header decide where a hunk ends, so "--- x" inside one is a removed line. */
export function parseDiff(rel: string, out: string, maxLines = 4000): FileDiff {
  const hunks: DiffHunk[] = []
  let binary = false
  let total = 0
  let oldNo = 0, newNo = 0, oldLeft = 0, newLeft = 0
  for (const raw of out.split('\n')) {
    if (oldLeft <= 0 && newLeft <= 0) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(raw)
      if (m) {
        oldNo = Number(m[1]); newNo = Number(m[3])
        oldLeft = Number(m[2] ?? 1); newLeft = Number(m[4] ?? 1)
        hunks.push({ header: raw.replace(/\r$/, ''), lines: [] })
      } else if (!hunks.length && (raw.startsWith('Binary files ') || raw === 'GIT binary patch')) binary = true
      continue
    }
    const sign = raw[0]
    if (sign === '\\') continue
    if (total >= maxLines) return { rel, binary, truncated: true, hunks }
    total++
    const text = raw.slice(1).replace(/\r$/, '')
    const lines = hunks[hunks.length - 1]!.lines
    if (sign === '+') { lines.push({ kind: 'add', oldNo: null, newNo: newNo++, text }); newLeft-- }
    else if (sign === '-') { lines.push({ kind: 'del', oldNo: oldNo++, newNo: null, text }); oldLeft-- }
    else { lines.push({ kind: 'same', oldNo: oldNo++, newNo: newNo++, text }); oldLeft--; newLeft-- }
  }
  return { rel, binary, truncated: false, hunks }
}
