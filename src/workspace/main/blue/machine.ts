// The owner's whole computer, for BLUE: every tmux panel in which Claude Code or Codex runs, and the fcc-worker swarms.
// It looks, and it passes messages on. It starts, stops and approves nothing.
import { execFile } from 'node:child_process'
import { readdirSync } from 'node:fs'
import * as path from 'node:path'
import { cleanText, noFiles } from './logic'

export interface MachineAgent {
  /** "tmux:<server>:%12" or "fcc:<worker id>" */
  id: string
  kind: 'claude' | 'codex' | 'worker'
  title: string
  where: string
  state: string
}
export interface MachineDeps {
  tmux: string | null
  fcc: string | null
  env: Record<string, string>
  /** BLUE's own tmux server: its team has its own tools. */
  ownSocket: string
  socketDir?: string
}
export interface Machine {
  list(): Promise<MachineAgent[]>
  read(id: string): Promise<string>
  send(id: string, text: string): Promise<void>
}

const SEP = '\x1f'
const PANE_FORMAT = ['#{pane_id}', '#{pane_pid}', '#{pane_dead}', '#{session_name}:#{window_index}.#{pane_index}', '#{b:pane_current_path}', '#{pane_title}'].join(SEP)

/** Every process id → which agent runs in it or below it. */
export function agentsByProcess(ps: string): (pid: number) => 'claude' | 'codex' | null {
  const children = new Map<number, number[]>()
  const kinds = new Map<number, 'claude' | 'codex'>()
  for (const line of ps.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)
    if (!m) continue
    const [pid, parent] = [Number(m[1]), Number(m[2])]
    children.set(parent, [...(children.get(parent) ?? []), pid])
    // The program itself or the script an interpreter runs; not a word somewhere in the arguments.
    const [first, second] = m[3].split(/\s+/).map((a) => a.split('/').at(-1))
    const program = /^(node|bun|sh|bash)$/.test(first ?? '') ? second : first
    const kind = program === 'claude' || program === 'codex' ? program : null
    if (kind) kinds.set(pid, kind)
  }
  return (root) => {
    const seen = new Set<number>()
    const next = [root]
    for (let pid = next.shift(); pid !== undefined; pid = next.shift()) {
      if (seen.has(pid)) continue
      seen.add(pid)
      const kind = kinds.get(pid)
      if (kind) return kind
      next.push(...children.get(pid) ?? [])
    }
    return null
  }
}

/** Claude Code puts a sign in front of its title: ✳ when it waits for its owner, a moving dot while it works. */
export const titleState = (title: string): string => /^✳/.test(title) ? 'idle' : /^[\u2800-\u28ff·✢✶✻✽]/.test(title) ? 'working' : 'unknown'

export function parseWorkers(status: string): MachineAgent[] {
  return status.split('\n').flatMap((line): MachineAgent[] => {
    const m = /^([\w.-]+)\s+(running|queued|done|failed|timeout|stopped|no-memory)\b\s*(.*)$/.exec(line)
    return m ? [{ id: `fcc:${m[1]}`, kind: 'worker', title: cleanText(m[3], 160), where: 'fcc-worker', state: m[2] }] : []
  })
}

/**
 * May a message be typed into this screen? Only into an empty input line of Claude Code or Codex. A question on the screen
 * would take the Enter as its answer, and text the owner has begun to type would be sent off with ours.
 * `screen` is the visible panel with colours (capture-pane -e).
 */
export function canType(screen: string): string | null {
  // eslint-disable-next-line no-control-regex
  const plain = (s: string): string => s.replace(/\x1b\[[0-9;:]*m/g, '')
  // A question or the input line is always at the bottom; further up is only the conversation.
  const lines = screen.split('\n').filter((l) => plain(l).trim()).slice(-16)
  const text = lines.map(plain)
  if (text.some((l) => /^\s*[│|]?\s*[❯›]\s*\d+[.)]\s/.test(l)) || /do you want to|\(y\/n\)|\[y\/n\]|esc to cancel|enter to (confirm|select|submit)/i.test(text.join('\n'))) return 'It is asking its owner a question; only the owner may answer that.'
  const at = text.map((l) => /^\s*[│|]?\s*[❯›]/.test(l)).lastIndexOf(true)
  if (at < 0) return 'Its input line is not visible right now.'
  // Suggestions in an empty line are dim or, for the first letter, under the inverted cursor.
  // eslint-disable-next-line no-control-regex
  const typed = plain(lines[at].replace(/\x1b\[(?:0;)?[27]m[^\x1b]*/g, '')).replace(/^\s*[│|]?\s*[❯›]/, '').replace(/[│|]\s*$/, '')
  return typed.trim() ? 'Its owner has begun to type there.' : null
}

export function createMachine(deps: MachineDeps): Machine {
  const run = (file: string, args: string[], input?: string): Promise<string> => new Promise((resolve, reject) => {
    const child = execFile(file, args, { env: deps.env, timeout: 8000, maxBuffer: 4_000_000, windowsHide: true }, (err, out) => err ? reject(err) : resolve(out))
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(input ?? '')
  })
  const dir = deps.socketDir ?? path.join(deps.env.TMUX_TMPDIR || '/tmp', `tmux-${process.getuid?.() ?? 0}`)
  const servers = (): string[] => {
    try { return readdirSync(dir).filter((n) => n !== deps.ownSocket && /^[\w.-]+$/.test(n)) } catch { return [] }
  }
  const tmux = (server: string, args: string[], input?: string): Promise<string> => run(deps.tmux!, ['-u', '-S', path.join(dir, server), ...args], input)

  async function panels(): Promise<MachineAgent[]> {
    if (!deps.tmux) return []
    const kindOf = agentsByProcess(await run('ps', ['-A', '-o', 'pid=,ppid=,args=']))
    const lists = await Promise.all(servers().map(async (server) => {
      // A socket without a server is left behind after a restart.
      const out = await tmux(server, ['list-panes', '-a', '-F', PANE_FORMAT]).catch(() => '')
      return out.split('\n').flatMap((line): MachineAgent[] => {
        const [pane, pid, dead, where, folder, title = ''] = line.split(SEP)
        const kind = /^%\d+$/.test(pane) && dead === '0' ? kindOf(Number(pid)) : null
        return kind ? [{ id: `tmux:${server}:${pane}`, kind, title: cleanText(title, 120), where: cleanText(`${where} ${folder}`, 120), state: titleState(title) }] : []
      })
    }))
    return lists.flat()
  }
  async function workers(): Promise<MachineAgent[]> {
    if (!deps.fcc) return []
    const all = parseWorkers(await run(deps.fcc, ['status']))
    return [...all.filter((w) => w.state === 'running' || w.state === 'queued'), ...all.filter((w) => w.state !== 'running' && w.state !== 'queued').slice(-8)]
  }
  /** Only what is on the list right now, so an id can neither be made up nor carry an option or a path. */
  async function find(id: string): Promise<MachineAgent> {
    const found = (await (id.startsWith('fcc:') ? workers() : panels())).find((a) => a.id === id)
    if (!found) throw new Error('There is no such agent on this computer now. Look at list_machine again.')
    return found
  }
  const split = (id: string): { server: string; pane: string } => { const [, server, pane] = id.split(':'); return { server, pane } }

  let sending: Promise<unknown> = Promise.resolve()
  return {
    list: async () => (await Promise.all([panels().catch(() => []), workers().catch(() => [])])).flat(),
    async read(id) {
      const agent = await find(id)
      if (agent.kind === 'worker') return cleanText((await run(deps.fcc!, [agent.state === 'running' || agent.state === 'queued' ? 'log' : 'result', id.slice(4)])).slice(-6000), 6000)
      const { server, pane } = split(id)
      return (await tmux(server, ['capture-pane', '-p', '-J', '-S', '-60', '-t', pane])).split('\n').map((l) => l.trimEnd()).filter(Boolean).slice(-60).join('\n')
    },
    send(id, text) {
      const job = sending.then(async () => {
        const agent = await find(id)
        const message = noFiles(text)
        if (agent.kind === 'worker') {
          if (agent.state !== 'running') throw new Error('This worker is not running.')
          await run(deps.fcc!, ['msg', id.slice(4), message])
          return
        }
        const { server, pane } = split(id)
        const free = async (): Promise<void> => {
          if ((await tmux(server, ['display-message', '-p', '-t', pane, '#{pane_in_mode}'])).trim() !== '0') throw new Error('Its owner is scrolling in that panel right now. Try later.')
          const problem = canType(await tmux(server, ['capture-pane', '-p', '-e', '-t', pane]))
          if (problem) throw new Error(problem)
        }
        await free()
        await tmux(server, ['load-buffer', '-b', 'haszno-blue', '-'], message)
        await tmux(server, ['paste-buffer', '-d', '-p', '-r', '-b', 'haszno-blue', '-t', pane])
        await new Promise((done) => setTimeout(done, 250))
        // A question that came up in between must not get our Enter; the text then stays in the input line.
        const now = canType(await tmux(server, ['capture-pane', '-p', '-e', '-t', pane]))
        if (now?.startsWith('It is asking')) throw new Error(now)
        await tmux(server, ['send-keys', '-t', pane, 'Enter'])
      })
      sending = job.catch(() => undefined)
      return job
    }
  }
}

