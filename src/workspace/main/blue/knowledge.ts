// What BLUE knows about a repository: the owner's approved notes (memory.ts), matched by the repository's origin and put
// behind the task of every agent that starts there. Nothing is read from the repository's own files.
import { existsSync } from 'node:fs'
import * as path from 'node:path'
import type { Machine } from './machine'
import type { MemoryResult, MemoryStore } from './memory'

/** host/path of an origin, without user, password and ".git"; null for none, and for a folder of this computer. */
export function originKey(url: string): string | null {
  const text = url.trim()
  const m = /^(?:https?|ssh|git):\/\/(?:[^/\s]*@)?([^/@\s]+)\/([^\s?#]+)$/i.exec(text) ?? /^(?:[\w.-]+@)?([A-Za-z0-9][\w.-]+):(?!\/\/)([^\s?#\\]+)$/.exec(text)
  if (!m) return null
  const host = m[1]!.toLowerCase().replace(/:(?:22|443)$/, '')
  const parts = m[2]!.replace(/\/+$/, '').replace(/\.git$/i, '').split('/').filter(Boolean)
  if (!parts.length || parts.some((p) => p === '.' || p === '..')) return null
  const where = parts.join('/')
  // GitHub does not tell capitals apart; another host may.
  return `${host}/${host === 'github.com' ? where.toLowerCase() : where}`
}

export interface KnowledgeDeps {
  memory: MemoryStore
  /** createSafeGit of collide.ts. */
  git: { run(cwd: string, args: string[], o?: { ok?: number[]; timeout?: number }): Promise<string> }
  /** The signed-in account that owns this session; '' for none. */
  account: () => string
  exists?: (file: string) => boolean
  log: (what: string, err: unknown) => void
}

const LOOK_MS = 5000

export function createKnowledge(deps: KnowledgeDeps) {
  const exists = deps.exists ?? existsSync
  const wrapped = new WeakMap<Machine, Machine>()

  /** The repository a folder is in, by its origin; null outside git and without one. */
  async function where(folder: string): Promise<{ repo: string; top: string } | null> {
    try {
      const top = (await deps.git.run(folder, ['rev-parse', '--show-toplevel'], { timeout: LOOK_MS })).trim()
      // --local: what the user's own settings say is no repository's origin.
      const repo = originKey(await deps.git.run(folder, ['config', '--local', '--get', 'remote.origin.url'], { ok: [1], timeout: LOOK_MS }))
      return top && repo ? { repo, top } : null
    } catch { return null }
  }

  /** The task with the notes of that folder's repository behind it. A start never fails because of them. */
  async function brief(folder: string, task: string): Promise<string> {
    const account = deps.account()
    // No note to give: git is not asked.
    if (!task.trim() || !account || !deps.memory.list(account).some((m) => m.repo && m.state === 'kept')) return task
    try {
      const at = await where(folder)
      if (!at || deps.account() !== account) return task
      const notes = deps.memory.brief(account, at.repo, task, (file) => exists(path.join(at.top, file)))
      return notes ? `${task}\n\n${notes}` : task
    } catch (err) {
      deps.log('blue: repository notes', err)
      return task
    }
  }

  return {
    where,
    brief,
    /** The same machine, whose new agents get the notes. */
    wrap(m: Machine): Machine {
      let made = wrapped.get(m)
      if (!made) {
        const open: Machine['open'] = async (o, ...rest) => m.open({ ...o, task: await brief(o.folder, o.task) }, ...rest)
        wrapped.set(m, made = new Proxy(m, { get: (target, key) => key === 'open' ? open : Reflect.get(target, key) as unknown }))
      }
      return made
    },
    /** BLUE proposes a note about the repository of `folder`. It always waits for the owner. */
    async propose(account: string, folder: string, input: { text: unknown; file?: unknown }): Promise<MemoryResult> {
      const at = await where(folder)
      if (!at) return { ok: false, error: 'That folder is not in a git repository with an origin, so no note can be kept for it.' }
      return deps.memory.propose(account, { kind: 'project', text: input.text, file: input.file, repo: at.repo }, false)
    }
  }
}

/** Adds to the `remember` tool what a note about a repository needs; any other tool stays as it is. */
export function withRepoNotes<T extends { name: string; description: string; inputSchema: Record<string, unknown> }>(tool: T): T {
  if (tool.name !== 'remember') return tool
  return {
    ...tool,
    description: `${tool.description} A short fact every later agent in one repository should know (how to test and build, a pitfall, a fix that worked): give its folder; the owner always decides.`,
    inputSchema: { ...tool.inputSchema, properties: { ...tool.inputSchema.properties as object,
      folder: { type: 'string', description: 'A folder of that repository on this computer; only for a note about a repository.' },
      file: { type: 'string', description: 'With folder: the file the note speaks of, from the repository\'s top. Once it is gone, the note is no longer given.' } } }
  }
}
