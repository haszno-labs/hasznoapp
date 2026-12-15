// Terminals of the workspace. Behaviour adapted from Orca (MIT): main/terminal, main/pty.
import { randomUUID } from 'node:crypto'
import type { IPty } from 'node-pty'
import type { TerminalInfo, TerminalKind, WorkspaceMainContext, WorktreeLookup } from '../types'

const MAX_TERMINALS = 24
const HISTORY_MAX = 400_000
const BATCH_MS = 12
const TITLE: Record<TerminalKind, string> = { shell: 'Terminál', claude: 'Claude Code', codex: 'Codex' }

/** The user's environment without what only makes sense for this app or for a surrounding agent session. */
export function terminalEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined || /^(?:ELECTRON_|CHROME_|CLAUDE_CODE_|CLAUDECODE$|NODE_OPTIONS$|NODE_ENV$|INIT_CWD$|npm_|pnpm_)/i.test(key)) continue
    out[key] = value
  }
  return { ...out, TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'Haszno' }
}

/** An agent starts through the login shell, so PATH is the user's own; leaving it gives back a shell. */
export function command(kind: TerminalKind, env: NodeJS.ProcessEnv, platform: NodeJS.Platform): { file: string; args: string[] } {
  if (platform === 'win32') return { file: 'powershell.exe', args: kind === 'shell' ? ['-NoLogo'] : ['-NoLogo', '-NoExit', '-Command', kind] }
  const file = env.SHELL || (platform === 'darwin' ? '/bin/zsh' : '/bin/bash')
  return { file, args: kind === 'shell' ? ['-l'] : ['-l', '-i', '-c', `${kind}; exec "$SHELL" -l`] }
}

/** Keeps the newest output; cut at a line start, so a colour code is not torn in half. */
export function appendHistory(history: string, data: string, max = HISTORY_MAX): string {
  const all = history + data
  if (all.length <= max) return all
  const cut = all.slice(-max)
  const line = cut.indexOf('\n')
  return line >= 0 && line < max / 2 ? cut.slice(line + 1) : cut
}

const size = (v: unknown, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(2, Math.floor(v))) : fallback

interface Running { info: TerminalInfo; pty: IPty; history: string; pending: string; timer: NodeJS.Timeout | null }

export function installTerminals(main: WorkspaceMainContext, lookup: () => WorktreeLookup): {
  hasRunning(worktreeId: string): boolean
  dispose(): void
} {
  const all = new Map<string, Running>()
  const numbers = new Map<string, number>()

  const flush = (t: Running): void => {
    if (t.timer) clearTimeout(t.timer)
    t.timer = null
    if (t.pending) main.send('terminals.data', t.info.id, t.pending)
    t.pending = ''
  }
  const kill = (t: Running): void => {
    if (!t.info.running) return
    try { t.pty.kill() } catch (err) { main.log('terminál leállítása', err) }
  }
  const get = (id: unknown): Running => {
    const t = typeof id === 'string' ? all.get(id) : undefined
    if (!t) throw new Error('Ez a terminál már nem létezik.')
    return t
  }

  main.handle('terminals.list', () => [...all.values()].map((t) => t.info))
  main.handle('terminals.create', async (raw): Promise<TerminalInfo> => {
    const input = (raw ?? {}) as Record<string, unknown>
    const kind = input.kind as TerminalKind
    if (typeof input.worktreeId !== 'string' || !Object.hasOwn(TITLE, kind)) throw new Error('Hibás kérés.')
    if (all.size >= MAX_TERMINALS) throw new Error(`Egyszerre legfeljebb ${MAX_TERMINALS} terminál lehet nyitva.`)
    const worktreeId = input.worktreeId
    const cwd = lookup().worktreePath(worktreeId)
    const { file, args } = command(kind, process.env, process.platform)
    let pty: IPty
    try {
      const { spawn } = await import('node-pty')
      pty = spawn(file, args, { name: 'xterm-256color', cwd, env: terminalEnv({ ...process.env, SHELL: process.platform === 'win32' ? process.env.SHELL : file }), cols: size(input.cols, 500, 80), rows: size(input.rows, 300, 24) })
    } catch (err) {
      main.log('terminál indítása', err)
      throw new Error('A terminál nem indult el.')
    }
    const key = `${worktreeId}:${kind}`
    const n = (numbers.get(key) ?? 0) + 1
    numbers.set(key, n)
    const t: Running = {
      info: { id: randomUUID(), worktreeId, kind, title: n > 1 ? `${TITLE[kind]} ${n}` : TITLE[kind], running: true },
      pty, history: '', pending: '', timer: null
    }
    all.set(t.info.id, t)
    pty.onData((data) => {
      t.history = appendHistory(t.history, data)
      t.pending += data
      t.timer ??= setTimeout(() => flush(t), BATCH_MS)
    })
    pty.onExit(({ exitCode }) => {
      t.info = { ...t.info, running: false }
      flush(t)
      if (all.has(t.info.id)) main.send('terminals.exit', t.info.id, exitCode)
    })
    return t.info
  })
  main.handle('terminals.history', (id) => {
    const t = get(id)
    // What is still waiting to be sent is part of the history: sending it too would print it twice.
    if (t.timer) clearTimeout(t.timer)
    t.timer = null
    t.pending = ''
    return t.history
  })
  main.handle('terminals.close', (id) => {
    const t = typeof id === 'string' ? all.get(id) : undefined
    if (!t) return
    all.delete(t.info.id)
    if (t.timer) clearTimeout(t.timer)
    t.pending = ''
    kill(t)
  })
  main.on('terminals.write', (id, data) => {
    const t = typeof id === 'string' ? all.get(id) : undefined
    if (t?.info.running && typeof data === 'string' && data.length <= 1_000_000) t.pty.write(data)
  })
  main.on('terminals.resize', (id, cols, rows) => {
    const t = typeof id === 'string' ? all.get(id) : undefined
    if (!t?.info.running) return
    try { t.pty.resize(size(cols, 500, 80), size(rows, 300, 24)) } catch { /* it has just exited */ }
  })

  return {
    hasRunning: (worktreeId) => [...all.values()].some((t) => t.info.worktreeId === worktreeId && t.info.running),
    dispose: () => {
      for (const t of all.values()) kill(t)
      all.clear()
    }
  }
}
