// What a branch changed, and the way out of a worktree: commit, discard, pull request.
import { execFile } from 'node:child_process'
import { lstat, readFile } from 'node:fs/promises'
import * as path from 'node:path'
import type { ChangeSet, ChangedFile, FileDiff, WorkspaceMainContext, WorktreeLookup } from '../types'
import { parseDiff, parseNameStatus, parseNumstat } from './diff-parse'
import { programFile } from './program'
import { UserError, git } from './repos'

const NO_HELPERS = ['--no-ext-diff', '--no-textconv', '-M']
const COUNT_MAX = 1024 * 1024
const NO_GH = 'A PR nyitásához telepítsd a GitHub CLI-t (gh), majd jelentkezz be: gh auth login'

function gh(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const file = programFile('gh')
    if (!file) return reject(new UserError(NO_GH))
    execFile(file, args, { cwd, timeout: 60_000, windowsHide: true, env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } }, (err, stdout, stderr) => {
      if (!err) return resolve(stdout.trim())
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return reject(new UserError(NO_GH))
      reject(new Error(`A GitHub nem fogadta el: ${stderr.trim().split('\n').pop() || 'ismeretlen hiba'}`))
    })
  })
}
const prAddress = (text: string): string | null => /https:\/\/[^\s/]+\/[^\s/]+\/[^\s/]+\/pull\/\d+/.exec(text)?.[0] ?? null

export function installChanges(main: WorkspaceMainContext, lookup: WorktreeLookup): void {
  const prs = new Map<string, { at: number; url: string | null }>()
  const run = (id: string, ...args: string[]): Promise<string> => git(lookup.worktreePath(id), ['--literal-pathspecs', ...args])

  async function forkPoint(id: string): Promise<{ base: string; commit: string }> {
    const base = await lookup.baseRef(lookup.worktree(id).projectId)
    // Without a common ancestor only the uncommitted work is shown.
    const commit = (await git(lookup.worktreePath(id), ['merge-base', base, 'HEAD'], { ok: [1, 128] })).trim()
    return { base, commit: commit || 'HEAD' }
  }
  const untracked = async (id: string): Promise<string[]> => (await run(id, 'ls-files', '--others', '--exclude-standard', '-z')).split('\0').filter(Boolean)
  const dirty = async (id: string): Promise<Set<string>> =>
    new Set((await run(id, 'status', '--porcelain=v1', '--no-renames', '--untracked-files=all', '-z')).split('\0').filter(Boolean).map((l) => l.slice(3)))

  async function files(id: string, commit: string): Promise<ChangedFile[]> {
    const [names, numbers, fresh, open] = await Promise.all([
      run(id, 'diff', ...NO_HELPERS, '--name-status', '-z', commit), run(id, 'diff', ...NO_HELPERS, '--numstat', '-z', commit), untracked(id), dirty(id)
    ])
    const counts = parseNumstat(numbers)
    const tracked = parseNameStatus(names).map((f): ChangedFile => ({ ...f, added: counts.get(f.rel)?.added ?? null, removed: counts.get(f.rel)?.removed ?? null, uncommitted: open.has(f.rel) || (f.from !== null && open.has(f.from)) }))
    const added = await Promise.all(fresh.map(async (rel): Promise<ChangedFile> => {
      const file = path.join(lookup.worktreePath(id), rel)
      const info = await lstat(file).catch(() => null)
      const data = info?.isFile() && info.size <= COUNT_MAX ? await readFile(file).catch(() => null) : null
      const text = data && !data.includes(0) ? data.toString('utf8') : null
      return { rel, from: null, status: 'added', added: text === null ? null : text.split('\n').length - (text.endsWith('\n') || text === '' ? 1 : 0), removed: text === null ? null : 0, uncommitted: true }
    }))
    return [...tracked, ...added].sort((a, b) => a.rel.localeCompare(b.rel, 'hu'))
  }

  async function pullRequest(id: string, ask: boolean): Promise<string | null> {
    const known = prs.get(id)
    if (known && (known.url || !ask || Date.now() - known.at < 60_000)) return known.url
    if (!ask) return null
    const url = prAddress(await gh(lookup.worktreePath(id), ['pr', 'view', '--json', 'url', '--jq', '.url']).catch(() => ''))
    prs.set(id, { at: Date.now(), url })
    return url
  }

  main.handle('changes.get', async (raw): Promise<ChangeSet> => {
    const id = String(raw)
    const { base, commit } = await forkPoint(id)
    const [list, commits, remote] = await Promise.all([
      files(id, commit), commit === 'HEAD' ? '0' : run(id, 'rev-list', '--count', `${commit}..HEAD`),
      git(lookup.worktreePath(id), ['rev-list', '--count', '@{upstream}..HEAD'], { ok: [128] })
    ])
    const pushed = remote.trim() === '0'
    return { base, files: list, commits: Number(commits), uncommitted: list.filter((f) => f.uncommitted).length, pushed, prUrl: await pullRequest(id, remote.trim() !== '' && Number(commits) > 0) }
  })

  main.handle('changes.diff', async (raw, relArg): Promise<FileDiff> => {
    const id = String(raw)
    const { commit } = await forkPoint(id)
    // Only a path git itself has just reported is ever passed on.
    const f = (await files(id, commit)).find((x) => x.rel === relArg)
    if (!f) throw new UserError('Ez a fájl már nem változott. Frissítsd a listát.')
    if ((await untracked(id)).includes(f.rel)) {
      return parseDiff(f.rel, await git(lookup.worktreePath(id), ['diff', ...NO_HELPERS, '--no-index', '--', process.platform === 'win32' ? 'NUL' : '/dev/null', f.rel], { ok: [1] }))
    }
    return parseDiff(f.rel, await run(id, 'diff', ...NO_HELPERS, commit, '--', ...(f.from ? [f.from] : []), f.rel))
  })

  main.handle('changes.commit', async (raw, message) => {
    const id = String(raw)
    const text = typeof message === 'string' ? message.trim().slice(0, 5000) : ''
    if (!text) throw new UserError('Írd le röviden, mi változott.')
    if ((await dirty(id)).size === 0) throw new UserError('Nincs mit menteni.')
    await run(id, 'add', '--all')
    await git(lookup.worktreePath(id), ['commit', '--quiet', '-m', text], { timeout: 300_000 })
  })

  main.handle('changes.discard', async (raw, relArg) => {
    const id = String(raw)
    const rel = [...await dirty(id)].find((x) => x === relArg)
    if (!rel) throw new UserError('Ennek a fájlnak nincs elvethető módosítása.')
    const known = (await git(lookup.worktreePath(id), ['--literal-pathspecs', 'ls-tree', '--name-only', '-z', 'HEAD', '--', rel])).length > 0
    if (known) return void await run(id, 'restore', '--source=HEAD', '--staged', '--worktree', '--', rel)
    // A new file exists nowhere else, so it goes to the trash instead of being deleted.
    await main.trash(path.join(await lookup.resolveInside(id, path.dirname(rel)), path.basename(rel)))
    await git(lookup.worktreePath(id), ['--literal-pathspecs', 'rm', '--cached', '--quiet', '--ignore-unmatch', '--', rel])
  })

  main.handle('changes.openPr', async (raw, title) => {
    const id = String(raw)
    const w = lookup.worktree(id)
    const text = typeof title === 'string' ? title.trim().slice(0, 200) : ''
    if (!text) throw new UserError('Adj címet a pull requestnek.')
    const base = (await lookup.baseRef(w.projectId)).replace(/^origin\//, '')
    const branch = (await run(id, 'branch', '--show-current')).trim()
    if (!branch || w.isMain || branch === base) throw new UserError('Az alapágról nem nyitható pull request. Dolgozz külön worktree-ben.')
    if ((await dirty(id)).size > 0) throw new UserError('Előbb mentsd commitba a módosításokat.')
    await git(w.path, ['push', '--set-upstream', 'origin', `refs/heads/${branch}:refs/heads/${branch}`], { timeout: 120_000 })
    const url = prAddress(await gh(w.path, ['pr', 'create', `--title=${text}`, '--body=', `--head=${branch}`, ...(base === 'HEAD' ? [] : [`--base=${base}`])]))
    if (!url) throw new Error('A pull request címe nem érkezett meg. Nézd meg a GitHubon.')
    prs.set(id, { at: Date.now(), url })
    return url
  })
}
