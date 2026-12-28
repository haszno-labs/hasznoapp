// Terminals of the workspace. Behaviour adapted from Orca (MIT): main/terminal, main/pty.
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readlinkSync, renameSync, rmSync, watch, writeFileSync, type FSWatcher } from 'node:fs'
import { homedir } from 'node:os'
import * as path from 'node:path'
import type { IPty } from 'node-pty'
import type { Activity, ProviderUsage, TerminalInfo, TerminalKind, WorkspaceMainContext, WorktreeLookup } from '../types'
import { claudeSettings, outputActivity, parseActivity, parseClaudeUsage } from './agent-hooks'
import { guardSettings, writeGuard } from './guard'
import { launchArgs, parseSavedTerminals, stringifySavedTerminals, type SavedTerminal } from './session-state'

const MAX_TERMINALS = 24
/** Worktree id of a terminal that belongs to no worktree. */
const ATTACHED = 'blue'
const HISTORY_MAX = 400_000
const BATCH_MS = 12
const TITLE: Record<TerminalKind, string> = { shell: 'Terminál', claude: 'Claude Code', codex: 'Codex' }

/** The user's environment without what only makes sense for this app or for a surrounding agent session. */
export function terminalEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined || /^(?:ELECTRON_|CHROME_|CLAUDE_CODE_|CLAUDECODE$|NODE_OPTIONS$|NODE_ENV$|INIT_CWD$|TMUX$|TMUX_PANE$|npm_|pnpm_)/i.test(key)) continue
    out[key] = value
  }
  return { ...out, TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'Haszno' }
}

/** An agent starts through the login shell, so PATH is the user's own; leaving it gives back a shell. */
export function command(kind: TerminalKind, words: string[], env: NodeJS.ProcessEnv, platform: NodeJS.Platform): { file: string; args: string[] } {
  if (platform === 'win32') return { file: 'powershell.exe', args: kind === 'shell' ? ['-NoLogo'] : ['-NoLogo', '-NoExit', '-Command', words.join(' ').replace('"$HASZNO_PROMPT"', '"$env:HASZNO_PROMPT"')] }
  const file = env.SHELL || (platform === 'darwin' ? '/bin/zsh' : '/bin/bash')
  return { file, args: kind === 'shell' ? ['-l'] : ['-l', '-i', '-c', `${words.join(' ')}; printf '\\033]7770;exit\\007'; exec "$SHELL" -l`] }
}

/** Printed by the line above when the agent has left and only a shell remains. */
const AGENT_LEFT = '\x1b]7770;exit\x07'

/** The owner's own status line keeps working: ours only passes the numbers on before it. */
function userStatusLine(): string | null {
  try {
    const settings = JSON.parse(readFileSync(path.join(process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), '.claude'), 'settings.json'), 'utf8')) as { statusLine?: { type?: unknown; command?: unknown } }
    return settings.statusLine?.type === 'command' && typeof settings.statusLine.command === 'string' ? settings.statusLine.command : null
  } catch { return null }
}

/** Keeps the newest output; cut at a line start, so a colour code is not torn in half. */
export function appendHistory(history: string, data: string, max = HISTORY_MAX): string {
  const all = history + data
  if (all.length <= max) return all
  const cut = all.slice(-max)
  const line = cut.indexOf('\n')
  return line >= 0 && line < max / 2 ? cut.slice(line + 1) : cut
}

/** What a terminal has printed, as plain lines: without colours and titles, and a line written over keeps its last words. */
export const screenText = (history: string, max = 40_000): string => history.slice(-max)
  // eslint-disable-next-line no-control-regex
  .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[P^_][^\x1b]*\x1b\\|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[ -/]*[0-~]/g, '')
  .split('\n').map((l) => l.replace(/\r+$/, '').split('\r').at(-1)!
    // eslint-disable-next-line no-control-regex
    .replace(/[^\x08]\x08/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trimEnd()).filter(Boolean).slice(-80).join('\n')

/** Whether a line that is not sent yet stands in the terminal after this input. null: nobody typed, the terminal itself
 *  answered (focus, cursor place, arrow keys). */
export function typedDraft(data: string): boolean | null {
  // eslint-disable-next-line no-control-regex
  const keys = data.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[P^_][^\x1b]*\x1b\\|\x1b\[[0-?]*[ -/]*[@-~]|\x1bO./g, '')
  if (!keys || keys === '\x1b') return null
  return !/[\r\x03\x04]$/.test(keys)
}

const size = (v: unknown, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(2, Math.floor(v))) : fallback

interface Running {
  info: TerminalInfo; pty: IPty; history: string; pending: string; timer: NodeJS.Timeout | null
  cwd: string
  /** Set once the conversation has a message, so that it can be resumed. */
  sessionId: string | null
  newSessionId: string | null
  dir: string
  watcher: FSWatcher | null
  outputAt: number
  inputAt: number
  /** Something was typed into it since it started, and since the last Enter. */
  used: boolean
  draft: boolean
}
interface StartOptions { worktreeId: string; kind: TerminalKind; cwd: string; cols?: unknown; rows?: unknown; prompt?: string; resume?: SavedTerminal; attach?: { title: string; file: string; args: string[] } }

export function installTerminals(main: WorkspaceMainContext, lookup: () => WorktreeLookup): {
  hasRunning(worktreeId: string): boolean
  /** A shell runs a program, or an agent is in the middle of something. A resting agent's conversation is resumed. */
  working(): boolean
  /** A restart would lose something: a shell the owner used (its screen, folder and history), or words not sent yet to an agent. */
  holds(): boolean
  dispose(): void
  start(o: { worktreeId: string; kind: 'claude' | 'codex'; prompt: string }): Promise<TerminalInfo>
  /** A view of a tmux session. It belongs to no worktree and is not restored. */
  attach(o: { title: string; file: string; args: string[]; cwd: string }): Promise<TerminalInfo>
  isRunning(id: string): boolean
  /** The plain terminals of the workspace, for BLUE to look at. */
  shells(): { id: string; title: string; folder: string; program: string; text: string }[]
  /** Where every open terminal stands, an agent's too: the folder it was opened in and, as far as Linux tells, the one it is in now. */
  folders(): string[]
  claudeUsage(): ProviderUsage | null
} {
  const file = path.join(main.userDataDir, 'workspace-terminals.json')
  const statusRoot = path.join(main.userDataDir, 'workspace-agents')
  rmSync(statusRoot, { recursive: true, force: true })
  let disposed = false
  let usage: ProviderUsage | null = null
  const all = new Map<string, Running>()
  const numbers = new Map<string, number>()
  let restored: Promise<void> | null = null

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

  function save(): void {
    // Before the saved ones are back, the file is the only place that knows them: BLUE's own terminal may start earlier.
    if (disposed || !restored) return
    const list = [...all.values()].filter((t) => t.info.running && t.info.worktreeId !== ATTACHED).map((t): SavedTerminal => ({ worktreeId: t.info.worktreeId, path: t.cwd, kind: t.info.agent || process.platform === 'win32' ? t.info.kind : 'shell', title: t.info.title, sessionId: t.info.agent ? t.sessionId : null }))
    try {
      writeFileSync(`${file}.tmp`, stringifySavedTerminals(list))
      renameSync(`${file}.tmp`, file)
    } catch (err) { main.log('terminálok mentése', err) }
  }
  function setActivity(t: Running, activity: Activity): void {
    if (t.info.activity === activity) return
    t.info = { ...t.info, activity }
    main.send('terminals.activity', t.info.id, activity, t.info.agent)
    if (activity !== 'waiting' && activity !== 'done') return
    const where = path.basename(t.cwd)
    main.notify(activity === 'waiting' ? `${TITLE[t.info.kind]} rád vár` : `${TITLE[t.info.kind]} elkészült`, where)
  }
  /** Claude Code writes its state into the terminal's own folder through its hooks. */
  function readStatus(t: Running): void {
    const read = (name: string): string => { try { return readFileSync(path.join(t.dir, name), 'utf8') } catch { return '' } }
    const activity = parseActivity(read('activity'))
    if (activity && activity !== 'idle' && !t.sessionId && t.newSessionId) { t.sessionId = t.newSessionId; save() }
    if (activity && t.info.agent) setActivity(t, activity)
    usage = parseClaudeUsage(read('status.json'), new Date().toISOString()) ?? usage
  }

  async function start(o: StartOptions): Promise<TerminalInfo> {
    if (all.size >= MAX_TERMINALS) throw new Error(`Egyszerre legfeljebb ${MAX_TERMINALS} terminál lehet nyitva.`)
    const { kind, worktreeId, cwd } = o
    const id = randomUUID()
    const dir = path.join(statusRoot, id)
    const windows = process.platform === 'win32'
    let settingsFile: string | null = null
    if (kind === 'claude' && !windows) {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      settingsFile = path.join(dir, 'settings.json')
      const guard = writeGuard(main.userDataDir, main.log)
      writeFileSync(settingsFile, claudeSettings(dir, userStatusLine(), guard ? guardSettings(guard.script, cwd) : {}), { mode: 0o600 })
    }
    const resume = !!o.resume && (kind === 'codex' || !!o.resume.sessionId)
    const newSessionId = kind === 'claude' ? o.resume?.sessionId ?? randomUUID() : null
    // A goal that starts with a dash must not be read as an option.
    const prompt = o.prompt?.replace(/^(?=-)/, ' ')
    const words = launchArgs(kind, { resume, sessionId: newSessionId, settingsFile, hasPrompt: !!prompt })
    const { file: shell, args } = o.attach ?? command(kind, words, process.env, process.platform)
    let pty: IPty
    try {
      const { spawn } = await import('node-pty')
      pty = spawn(shell, args, {
        name: 'xterm-256color', cwd, cols: size(o.cols, 500, 100), rows: size(o.rows, 300, 30),
        env: { ...terminalEnv({ ...process.env, SHELL: windows || o.attach ? process.env.SHELL : shell }), ...(prompt ? { HASZNO_PROMPT: prompt } : {}) }
      })
    } catch (err) {
      main.log('terminál indítása', err)
      throw new Error('A terminál nem indult el.')
    }
    const key = `${worktreeId}:${kind}`
    const n = (numbers.get(key) ?? 0) + 1
    numbers.set(key, n)
    const t: Running = {
      info: { id, worktreeId, kind, title: o.attach ? o.attach.title : n > 1 ? `${TITLE[kind]} ${n}` : TITLE[kind], running: true, activity: 'idle', agent: kind !== 'shell' && !windows },
      pty, history: '', pending: '', timer: null, cwd, sessionId: resume ? newSessionId : null, newSessionId, dir, watcher: null, outputAt: 0, inputAt: 0, used: false, draft: false
    }
    all.set(id, t)
    if (settingsFile) {
      let soon: NodeJS.Timeout | null = null
      try {
        t.watcher = watch(dir, () => { soon ??= setTimeout(() => { soon = null; if (all.has(id)) readStatus(t) }, 50) })
        t.watcher.on('error', () => t.watcher?.close())
      } catch (err) { main.log('állapot figyelése', err) }
    }
    pty.onData((data) => {
      t.outputAt = Date.now()
      const tail = t.history.slice(-AGENT_LEFT.length)
      t.history = appendHistory(t.history, data)
      if (t.info.agent && (tail + data).includes(AGENT_LEFT)) {
        t.info = { ...t.info, agent: false, activity: 'idle' }
        main.send('terminals.activity', id, 'idle', false)
        save()
      }
      t.pending += data
      t.timer ??= setTimeout(() => flush(t), BATCH_MS)
    })
    pty.onExit(({ exitCode }) => {
      t.info = { ...t.info, running: false, agent: false }
      t.watcher?.close()
      flush(t)
      if (!all.has(id) || disposed) return
      setActivity(t, 'idle')
      main.send('terminals.exit', id, exitCode)
      // Nobody can close this one in the list, so it must not count towards the limit.
      if (o.attach) { all.delete(id); rmSync(dir, { recursive: true, force: true }) }
      save()
    })
    save()
    if (prompt && kind === 'codex') t.inputAt = Date.now()
    // The goal has not reached Claude Code: it is asking something first, for example whether the folder is trusted.
    if (prompt && settingsFile) setTimeout(() => { if (all.has(id) && t.info.agent && !t.sessionId) setActivity(t, 'waiting') }, 10_000).unref()
    return t.info
  }

  // Codex has no hooks here: it redraws while it works, and falls quiet when it is done or asks something.
  const ticker = setInterval(() => {
    for (const t of all.values()) {
      if (t.info.kind !== 'codex' || !t.info.agent || !t.inputAt) continue
      if (outputActivity(Date.now(), t.outputAt, t.inputAt) === 'working') setActivity(t, 'working')
      else if (t.info.activity === 'working') setActivity(t, 'done')
    }
  }, 1000)
  ticker.unref()

  async function restore(): Promise<void> {
    let saved: SavedTerminal[] = []
    try { saved = parseSavedTerminals(readFileSync(file, 'utf8')) } catch { /* first start */ }
    for (const t of saved) {
      if (!existsSync(t.path)) continue
      await start({ worktreeId: t.worktreeId, kind: t.kind, cwd: t.path, resume: t }).catch((err) => main.log('terminál visszaállítása', err))
    }
  }

  main.handle('terminals.list', async () => {
    await (restored ??= restore())
    return [...all.values()].map((t) => t.info)
  })
  main.handle('terminals.create', (raw): Promise<TerminalInfo> => {
    const input = (raw ?? {}) as Record<string, unknown>
    const kind = input.kind as TerminalKind
    if (typeof input.worktreeId !== 'string' || typeof kind !== 'string' || !Object.hasOwn(TITLE, kind)) throw new Error('Hibás kérés.')
    const prompt = typeof input.prompt === 'string' && kind !== 'shell' ? input.prompt.trim().slice(0, 8000) : ''
    return start({ worktreeId: input.worktreeId, kind, cwd: lookup().worktreePath(input.worktreeId), cols: input.cols, rows: input.rows, prompt })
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
    t.watcher?.close()
    kill(t)
    rmSync(t.dir, { recursive: true, force: true })
    save()
  })
  main.on('terminals.seen', (id) => {
    const t = typeof id === 'string' ? all.get(id) : undefined
    if (t?.info.activity === 'done') setActivity(t, 'idle')
  })
  main.on('terminals.write', (id, data) => {
    const t = typeof id === 'string' ? all.get(id) : undefined
    if (t?.info.running && typeof data === 'string' && data.length <= 1_000_000) {
      t.inputAt = Date.now()
      const typed = typedDraft(data)
      if (typed !== null) { t.used = true; t.draft = typed }
      t.pty.write(data)
    }
  })
  main.on('terminals.resize', (id, cols, rows) => {
    const t = typeof id === 'string' ? all.get(id) : undefined
    if (!t?.info.running) return
    try { t.pty.resize(size(cols, 500, 80), size(rows, 300, 24)) } catch { /* it has just exited */ }
  })

  return {
    hasRunning: (worktreeId) => [...all.values()].some((t) => t.info.worktreeId === worktreeId && t.info.running),
    start: (o) => start({ ...o, cwd: lookup().worktreePath(o.worktreeId) }),
    working: () => [...all.values()].some((t) => {
      if (!t.info.running || t.info.worktreeId === ATTACHED) return false
      if (t.info.agent) return t.info.activity === 'working' || t.info.activity === 'waiting' || Date.now() - t.outputAt < 60_000
      // The program in front; Windows only knows the shell, so a shell there always counts.
      if (process.platform === 'win32' || !/^-?((ba|z|fi|da|k|c|tc|pw)?sh|nu)$/.test(path.basename(t.pty.process))) return true
      // What it left running in the background (Linux tells).
      try { return readFileSync(`/proc/${t.pty.pid}/task/${t.pty.pid}/children`, 'utf8').trim() !== '' } catch { return false }
    }),
    holds: () => [...all.values()].some((t) => t.info.running && t.info.worktreeId !== ATTACHED && (t.info.agent ? t.draft : t.used)),
    attach: ({ cwd, ...attach }) => start({ worktreeId: ATTACHED, kind: 'shell', cwd, attach }),
    shells: () => [...all.values()].filter((t) => t.info.running && !t.info.agent && t.info.worktreeId !== ATTACHED)
      .map((t) => ({ id: t.info.id, title: t.info.title, folder: t.cwd, program: path.basename(t.pty.process), text: screenText(t.history) })),
    folders: () => [...all.values()].filter((t) => t.info.running).flatMap((t) => {
      try { return [t.cwd, readlinkSync(`/proc/${t.pty.pid}/cwd`)] } catch { return [t.cwd] }
    }),
    isRunning: (id) => all.get(id)?.info.running ?? false,
    claudeUsage: () => usage,
    dispose: () => {
      disposed = true
      clearInterval(ticker)
      for (const t of all.values()) {
        t.watcher?.close()
        kill(t)
      }
      all.clear()
    }
  }
}
