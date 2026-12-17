// Files the agents made under artifacts/ or .haszno/artifacts/ of a worktree. Idea adapted from Orca (MIT): main/artifacts.
import { createHash } from 'node:crypto'
import { open, readdir, readFile, stat } from 'node:fs/promises'
import * as path from 'node:path'
import type { Artifact, ArtifactContent, ArtifactKind, WorkspaceMainContext, Worktree, WorktreeLookup } from '../types'

const FOLDERS = ['artifacts', '.haszno/artifacts']
const PER_WORKTREE = 200
const LIST_MAX = 300
const READ_MAX = 10 * 1024 * 1024
const KIND: Record<string, ArtifactKind> = {
  html: 'html', htm: 'html', md: 'markdown', png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image', svg: 'image', pdf: 'pdf'
}
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' }
const ext = (rel: string): string => path.extname(rel).slice(1).toLowerCase()

/** The document's own title: <title> of a page, the first heading of a Markdown file. */
export function titleOf(kind: ArtifactKind, head: string): string | null {
  const raw = kind === 'html' ? /<title[^>]*>([^<]*)/i.exec(head)?.[1] : kind === 'markdown' ? /^#{1,3} +(.+)$/m.exec(head)?.[1] : undefined
  const text = raw?.replace(/&(amp|lt|gt|quot|#39);/g, (_, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e] ?? '').replace(/\s+/g, ' ').trim()
  return text ? text.slice(0, 120) : null
}

export function installArtifacts(main: WorkspaceMainContext, lookup: WorktreeLookup): void {
  const known = new Map<string, { worktreeId: string; rel: string; kind: ArtifactKind }>()

  async function scan(w: Worktree): Promise<Artifact[]> {
    const found: Artifact[] = []
    const walk = async (rel: string, depth: number): Promise<void> => {
      const entries = await readdir(path.join(w.path, rel), { withFileTypes: true }).catch(() => [])
      for (const e of entries) {
        if (found.length >= PER_WORKTREE) return
        const child = `${rel}/${e.name}`
        // Links are skipped: they may point out of the worktree.
        if (e.isDirectory() && depth < 3 && e.name !== 'node_modules') await walk(child, depth + 1)
        const kind = e.isFile() ? KIND[ext(e.name)] : undefined
        if (!kind) continue
        const info = await stat(path.join(w.path, child)).catch(() => null)
        if (!info) continue
        found.push({
          id: createHash('sha256').update(`${w.id}\0${child}`).digest('hex').slice(0, 24), worktreeId: w.id, branch: w.branch,
          title: e.name, rel: child, kind, size: info.size, modifiedAt: info.mtime.toISOString()
        })
      }
    }
    for (const folder of FOLDERS) await walk(folder, 0)
    return found
  }

  async function withTitle(a: Artifact): Promise<Artifact> {
    if (a.kind !== 'html' && a.kind !== 'markdown') return a
    try {
      const file = await open(await lookup.resolveInside(a.worktreeId, a.rel), 'r')
      try {
        const { buffer, bytesRead } = await file.read(Buffer.alloc(8192), 0, 8192, 0)
        return { ...a, title: titleOf(a.kind, buffer.toString('utf8', 0, bytesRead)) ?? a.title }
      } finally {
        await file.close()
      }
    } catch {
      return a
    }
  }

  main.handle('artifacts.list', async (projectId) => {
    const worktrees = await lookup.listWorktrees(String(projectId))
    const all: Artifact[] = []
    for (let i = 0; i < worktrees.length; i += 16) all.push(...(await Promise.all(worktrees.slice(i, i + 16).map(scan))).flat())
    // A committed artifact exists in every worktree: the same path and size is listed once, from the main worktree if it is there.
    const rank = new Map(worktrees.map((w, i) => [w.id, i]))
    const once = new Map<string, Artifact>()
    for (const a of all.sort((x, y) => rank.get(x.worktreeId)! - rank.get(y.worktreeId)!)) {
      const key = `${a.rel}\0${a.size}`
      if (!once.has(key)) once.set(key, a)
    }
    const list = await Promise.all([...once.values()].sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt)).slice(0, LIST_MAX).map(withTitle))
    known.clear()
    for (const a of list) known.set(a.id, a)
    return list
  })

  const resolve = async (id: unknown): Promise<{ file: string; kind: ArtifactKind }> => {
    const a = typeof id === 'string' ? known.get(id) : undefined
    if (!a) throw new Error('Ez a fájl már nincs a listában. Frissítsd a listát.')
    return { file: await lookup.resolveInside(a.worktreeId, a.rel), kind: a.kind }
  }
  main.handle('artifacts.read', async (id): Promise<ArtifactContent> => {
    const { file, kind } = await resolve(id)
    if (kind === 'pdf') return { text: null, dataUrl: null }
    if ((await stat(file)).size > READ_MAX) throw new Error('Ez a fájl túl nagy az előnézethez.')
    if (kind === 'image') return { text: null, dataUrl: `data:${MIME[ext(file)] ?? 'image/png'};base64,${(await readFile(file)).toString('base64')}` }
    return { text: await readFile(file, 'utf8'), dataUrl: null }
  })
  main.handle('artifacts.openExternally', async (id) => main.openPath((await resolve(id)).file))
}
