// /valtozasok: what is different in a folder from where its branch began, and the pull request it is in.
import { readFile, stat } from 'node:fs/promises'
import * as path from 'node:path'
import { createSafeGit } from '../workspace/main/blue/collide'
import { createRepo } from '../workspace/main/blue/repo'
import { hideSecrets } from '../workspace/main/blue/hide'
import { inspect, visibleProjectFile } from '../workspace/main/blue/inspect'
import { parseDiff, parseNumstat } from '../workspace/main/diff-parse'
import type { BluePull, DiffLine } from '../workspace/types'
import { syntaxBand } from './syntax'
import { bold, blue, cyan, diffCounts, dim, digits, fit, fitEnd, oneLine, plain, red, split as graphemes, teal, width } from './text'

/** added, removed: null for a picture and the like. fresh: git does not know it yet. */
export interface Change { file: string; added: number | null; removed: number | null; fresh: boolean; preview?: (DiffLine & { group?: number })[] }
export interface Changes { branch: string | null; /** The branch they are counted from; null: from the last commit. */ from: string | null; files: Change[] }

const SHOWN = 30, READ = 300, LARGE = 1_000_000
/** The tree with nothing in it, for a repository without a commit. */
const EMPTY = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'

/** null: the folder is not in git. Git only reads, and nothing runs that the folder's own config names. */
export async function changesIn(folder: string, env: NodeJS.ProcessEnv = process.env, split = false): Promise<Changes | null> {
  const git = createSafeGit({ git: 'git', env })
  const top = await git.run(folder, ['rev-parse', '--show-toplevel']).then((o) => o.replace(/\n$/, ''), (err: { stderr?: string }) => { if (/not a git repository/.test(err.stderr ?? '')) return null; throw err })
  if (!top) return null
  const off = await git.off(top), one = async (args: string[]): Promise<string> => (await git.run(top, args, { ok: [1, 128] })).trim()
  const [branch, head, main] = await Promise.all([one(['symbolic-ref', '--quiet', '--short', 'HEAD']), one(['rev-parse', '--verify', '--quiet', 'HEAD']), one(['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'])])
  let base = '', from: string | null = null
  for (const ref of head ? [main, 'origin/main', 'origin/master'] : []) {
    base = ref && await one(['merge-base', 'HEAD', `refs/remotes/${ref}`])
    if (base) { from = ref; break }
  }
  const diff = [...off, '--literal-pathspecs', 'diff', '--no-color', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all']
  const since = base || head || EMPTY
  const [numbers, others] = await Promise.all([
    git.run(top, [...diff, '--numstat', '-z', since, '--']),
    git.run(top, ['ls-files', '--others', '--exclude-standard', '-z'])
  ])
  const files: Change[] = [...parseNumstat(numbers)].map(([file, n]) => ({ file, ...n, fresh: false }))
  for (const [i, file] of others.split('\0').filter(Boolean).entries()) files.push({ file, added: i < READ ? await linesOf(path.join(top, file)) : null, removed: 0, fresh: true })
  files.sort((a, b) => a.file < b.file ? -1 : 1)
  // A short look, not the whole repository. An unreadable patch never hides the totals.
  const previews = files.slice(0, SHOWN).filter((f) => (f.added || f.removed) && visibleProjectFile(f.file)).slice(0, 6)
  await Promise.all(previews.map(async (f) => {
    try {
      if (f.fresh) {
        const page = await inspect(top, f.file)
        if (page.text) f.preview = page.text.split('\n').slice(0, Math.min(8, f.added ?? 0)).map((text, i) => ({ kind: 'add', oldNo: null, newNo: i + 1, text }))
      } else {
        // Check both complete versions before selecting lines: a key's delimiters may be unchanged.
        const patch = await git.run(top, [...diff, '--unified=1000000', since, '--', f.file], { timeout: 3000 })
        if (patch.length > LARGE) return
        const parsed = parseDiff(f.file, patch, 20000)
        if (parsed.truncated || parsed.hunks.length !== 1) return
        const lines = parsed.hunks[0]!.lines
        for (const omit of ['add', 'del']) {
          const text = lines.filter((l) => l.kind !== omit).map((l) => l.text).join('\n')
          if (hideSecrets(text) !== text) return
        }
        f.preview = []
        let group = 0, left = 0, right = 0, used = 0
        for (const line of lines) {
          if (line.kind === 'same') {
            used += Math.max(left, right)
            left = right = 0
            group++
            if (used >= 8) break
          } else {
            const row = line.kind === 'del' ? left++ : right++
            if (!split || used + row < 8) f.preview.push({ ...line, group })
            if (!split && f.preview.length === 8) break
          }
        }
      }
    } catch { /* The file may already be gone. */ }
  }))
  return { branch: branch || null, from, files }
}
async function linesOf(file: string): Promise<number | null> {
  try {
    const s = await stat(file)
    if (!s.isFile() || s.size > LARGE) return null
    const text = await readFile(file)
    if (text.includes(0)) return null
    const n = text.reduce((k, b) => k + (b === 10 ? 1 : 0), 0)
    return n + (text.length && text.at(-1) !== 10 ? 1 : 0)
  } catch { return null }
}

/** The newest pull request of the branch the folder is on. null: there is none; throws when GitHub was not reached. */
export async function pullIn(folder: string, env: NodeJS.ProcessEnv = process.env): Promise<BluePull | null> {
  const repo = createRepo({ git: 'git', gh: 'gh', env }), at = await repo.place(folder)
  return at?.repo && at.branch ? (await repo.onBranch(at.repo, at.branch, 0)).at(-1) ?? null : null
}

const sum = (list: readonly (number | null)[]): number => list.reduce<number>((n, x) => n + (x ?? 0), 0)
const PREVIEW_ROWS = 16

function previewRows(file: string, lines: NonNullable<Change['preview']>, columns: number, pair: boolean): string[] {
  const rows: string[] = []
  let omitted = false
  const render = (line: DiffLine | undefined, room: number): string[] => {
    if (!line) return []
    const add = line.kind === 'add', number = String(line.newNo ?? line.oldNo).padStart(4)
    const gutter = `${number} ${add ? '+' : '−'} `
    const parts = graphemes(plain(line.text.slice(0, 2048).replace(/[\uD800-\uDBFF]$/, '')).replace(/\n/g, ' '))
    // The last cluster may continue beyond the preview limit.
    if (line.text.length > 2048) { parts.pop(); omitted = true }
    const result: string[] = []
    let row = gutter, used = gutter.length
    for (const part of parts) {
      const size = width(part)
      if (used + size > room) {
        result.push(syntaxBand(row, add, room, file))
        if (rows.length + result.length >= PREVIEW_ROWS) { omitted = true; return result }
        row = ' '.repeat(number.length) + ' ↳ '
        used = gutter.length
      }
      row += part
      used += size
    }
    return [...result, syntaxBand(row, add, room, file)]
  }
  if (!pair) {
    for (const line of lines) {
      if (rows.length >= PREVIEW_ROWS) { omitted = true; break }
      rows.push(...render(line, columns))
    }
  } else {
    const a = Math.floor((columns - 3) / 2), b = columns - 3 - a
    const pad = (room: number, value = '') => value + ' '.repeat(room - width(value))
    for (const group of new Set(lines.map(l => l.group))) {
      const block = lines.filter(l => l.group === group)
      const left = block.filter(l => l.kind === 'del'), right = block.filter(l => l.kind === 'add')
      for (let i = 0; i < Math.max(left.length, right.length); i++) {
        if (rows.length >= PREVIEW_ROWS) { omitted = true; break }
        const old = render(left[i], a), next = render(right[i], b)
        for (let j = 0; j < Math.max(old.length, next.length); j++) rows.push(pad(a, old[j]) + ' │ ' + pad(b, next[j]))
      }
    }
  }
  if (omitted) rows.push(dim(fit('  … részlet kimaradt', columns)))
  return rows
}

export function changeRows(c: Changes, columns: number, title = 'Változások', split = false): string[] {
  const about = `${c.branch ? oneLine(c.branch) : 'ág nélkül'} · ${c.from ? `${oneLine(c.from)} óta` : 'az utolsó commit óta'}`
  const head = [bold(blue(fit(title, columns))), dim(fit(about, columns))]
  if (!c.files.length) return [...head, dim(fit('Nincs változás.', columns))]
  const shown = c.files.slice(0, SHOWN), rest = c.files.length - shown.length
  const plus = shown.map((f) => f.added === null ? '' : `+${digits(f.added)}`), minus = shown.map((f) => f.removed === null || (f.fresh && !f.removed) ? '' : `−${digits(f.removed)}`)
  const a = Math.max(...plus.map(width)), b = Math.max(...minus.map(width))
  return [
    ...head,
    ...shown.flatMap((f, i) => {
      if (f.preview?.length && columns >= 20) {
        const counts = `(+${f.added} −${f.removed})`
        const label = f.fresh ? '• Új ' : '• '
        const title = `${label}${fitEnd(oneLine(f.file), columns - counts.length - label.length - 1)} ${counts}`
        const rows = previewRows(f.file, f.preview, columns, split && columns >= 72)
        const more = (f.added ?? 0) + (f.removed ?? 0) - f.preview.length
        return [bold(diffCounts(fit(title, columns))), ...rows, ...(more > 0 ? [dim(fit(`  … még ${more} sor`, columns))] : [])]
      }
      const left = columns - a - b - 5, mark = f.fresh ? ' új' : f.added === null ? ' nem szöveg' : ''
      if (left < 1) return fitEnd(oneLine(f.file), columns)
      return `  ${teal(plus[i]!.padStart(a))} ${red(minus[i]!.padEnd(b))}  ${left > mark.length + 4 ? `${fitEnd(oneLine(f.file), left - mark.length)}${dim(mark)}` : fitEnd(oneLine(f.file), Math.max(1, left))}`
    }),
    ...(rest > 0 ? [dim(fit(`  +${rest} további fájl`, columns))] : []),
    fit(`${c.files.length} fájl, +${digits(sum(c.files.map((f) => f.added)))} −${digits(sum(c.files.map((f) => f.removed)))} sor`, columns)
  ]
}
const STATE: Record<BluePull['state'], string> = { open: 'nyitva', draft: 'vázlat', merged: 'összevonva', closed: 'lezárva' }
/** The address in a row of its own, so that a terminal makes a link of it. */
export const pullRows = (p: BluePull, columns: number, where: string): string[] => [fit(`${where} · pull request #${p.number} (${STATE[p.state]}): ${oneLine(p.title)}`, columns), cyan(`https://github.com/${p.repo}/pull/${p.number}`)]
