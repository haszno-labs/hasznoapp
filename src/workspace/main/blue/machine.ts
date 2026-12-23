// The owner's whole computer, for BLUE: every tmux panel in which Claude Code or Codex runs, and the fcc-worker swarms.
// It looks, and it passes messages on. It starts, stops and approves nothing.
import { execFile } from 'node:child_process'
import { readdirSync } from 'node:fs'
import * as path from 'node:path'
import type { BlueWaiting } from '../../types'
import { cleanText, noFiles } from './logic'
import { wants } from './waiting'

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
  /** What the agents in the panels want from the owner. */
  waiting(): Promise<BlueWaiting[]>
  /** Brings an agent's panel to the front in the owner's own tmux. */
  show(id: string): Promise<void>
  send(id: string, text: string): Promise<void>
}

const SEP = '\x1f'
const PANE_FORMAT = ['#{pane_id}', '#{pane_pid}', '#{pane_dead}', '#{session_name}:#{window_index}.#{pane_index}', '#{b:pane_current_path}', '#{pane_title}'].join(SEP)

/** Which agent has the terminal of a panel right now. One in the background or suspended leaves the shell in front, and a shell would run our text. */
export function agentsByProcess(ps: string): (pid: number) => 'claude' | 'codex' | null {
  const children = new Map<number, number[]>()
  const kinds = new Map<number, 'claude' | 'codex'>()
  for (const line of ps.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line)
    if (!m) continue
    const [pid, parent] = [Number(m[1]), Number(m[2])]
    children.set(parent, [...(children.get(parent) ?? []), pid])
    // The program itself or the script an interpreter runs; not a word somewhere in the arguments.
    const [first, second] = m[4].split(/\s+/).map((a) => a.split('/').at(-1))
    const program = /^(node|bun|sh|bash)$/.test(first ?? '') ? second : first
    const kind = program === 'claude' || program === 'codex' ? program : null
    if (kind && m[3].includes('+') && !m[3].startsWith('T')) kinds.set(pid, kind)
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
    const m = /^([\w.-]+)\s+(running|queued|done|failed|timeout|stopped|no-memory|denied|check-failed|no-shots)\b\s*(.*)$/.exec(line)
    return m ? [{ id: `fcc:${m[1]}`, kind: 'worker', title: cleanText(m[3], 160), where: 'fcc-worker', state: m[2] }] : []
  })
}

// eslint-disable-next-line no-control-regex
const plain = (s: string): string => s.replace(/\x1b\[[0-9;:]*m/g, '')
const INPUT = { claude: /^\s*[│|]?\s*❯/, codex: /^\s*[│|]?\s*›/ }
const RULE = /^\s*[─━╭╰]{8}/

/** The text in the input box of Claude Code or Codex, or null when the box is not on the screen. Suggestions are not text. */
export function inputText(kind: 'claude' | 'codex', screen: string): string | null {
  const lines = screen.split('\n')
  const text = lines.map(plain)
  const at = text.map((l) => INPUT[kind].test(l)).lastIndexOf(true)
  if (at < 0) return null
  let end = at + 1
  if (kind === 'claude') {
    // Claude's box has a rule above and below. A shell prompt with the same sign has none.
    if (at === 0 || !RULE.test(text[at - 1])) return null
    while (end < text.length && !RULE.test(text[end])) end++
    if (end === text.length) return null
  } else while (end < text.length && text[end].trim() && !/^\s{0,2}\S.*·/.test(text[end])) end++
  return lines.slice(at, end).map((l) => plain(l
    // A suggestion is dim; its first letter is under the inverted cursor.
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[(?:0;)?7m[^\x1b]*\x1b\[(?:0|27)?m(?=\x1b\[(?:0;)?2m)/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[(?:0;)?2m[^\x1b]*/g, ''))).join('\n').replace(INPUT[kind], '').replace(/[│|]\s*$/gm, '').trim()
}

/**
 * Why nothing may be typed into this screen now, or null. A question on the screen would take the Enter as its answer,
 * and text the owner has begun to type would be sent off with ours. `screen` is the visible panel with colours.
 */
export function cannotType(kind: 'claude' | 'codex', screen: string): string | null {
  const text = plain(screen)
  if (/^\s*[│|]?\s*[❯›]\s*\d+[.)]\s/m.test(text) || /do you want to|\(y\/n\)|\[y\/n\]|enter to (confirm|select|submit)/i.test(text)) return 'It is asking its owner a question; only the owner may answer that.'
  const typed = inputText(kind, screen)
  if (typed === null) return 'Its input line is not visible right now.'
  return typed ? 'Its owner has begun to type there.' : null
}

/** Keys and passwords in a panel are nobody's business; BLUE also reads web pages that would like to have them. */
export const hideSecrets = (t: string): string => t
  .replace(/\b((?:[\w-]*(?:token|secret|password|passwd|jelszó|api[_-]?key))["']?\s*[:=]\s*)\S+/gi, '$1[elrejtve]')
  .replace(/-----BEGIN [^-]*PRIVATE KEY-----[^]*?(?:-----END [^-]*-----|$)/g, '[elrejtve]')
  .replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1[elrejtve]@')
  .replace(/\b((?:Bearer|Basic)\s+)\S+/gi, '$1[elrejtve]')
  .replace(/\b(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{32,}\b/g, '[elrejtve]')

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
    const kindOf = agentsByProcess(await run('ps', ['-A', '-o', 'pid=,ppid=,stat=,args=']))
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
      if (agent.kind === 'worker') return hideSecrets(cleanText((await run(deps.fcc!, [agent.state === 'running' || agent.state === 'queued' ? 'log' : 'result', id.slice(4)])).slice(-6000), 6000))
      const { server, pane } = split(id)
      return hideSecrets((await tmux(server, ['capture-pane', '-p', '-J', '-S', '-60', '-t', pane])).split('\n').map((l) => l.trimEnd()).filter(Boolean).slice(-60).join('\n'))
    },
    async waiting() {
      const found = await Promise.all((await panels()).map(async (a): Promise<BlueWaiting[]> => {
        const { server, pane } = split(a.id)
        const w = wants(await tmux(server, ['capture-pane', '-p', '-J', '-S', '-60', '-t', pane]).catch(() => ''))
        return w ? [{ id: a.id, title: a.title.replace(/^[^\p{L}\p{N}[]+/u, '') || 'Névtelen ablak', where: a.where, kind: w.kind, text: hideSecrets(cleanText(w.text, 900)) }] : []
      }))
      // A permission holds up work that is under way, so it comes first.
      return found.flat().sort((a, b) => Number(b.kind === 'permission') - Number(a.kind === 'permission'))
    },
    async show(id) {
      if ((await find(id)).kind === 'worker') return
      const { server, pane } = split(id)
      const client = (await tmux(server, ['list-clients', '-F', '#{client_activity} #{client_name}'])).split('\n').filter(Boolean).sort().at(-1)?.replace(/^\d+ /, '')
      if (!client) throw new Error('No terminal shows this tmux server.')
      await tmux(server, ['switch-client', '-c', client, '-t', pane])
      await tmux(server, ['select-window', '-t', pane])
      await tmux(server, ['select-pane', '-t', pane])
    },
    send(id, text) {
      const job = sending.then(async () => {
        const agent = await find(id)
        // One line: whatever else goes wrong, there is no second line to be run.
        const message = noFiles(text.replace(/\s*\n\s*/g, ' '))
        if (agent.kind === 'worker') {
          if (agent.state !== 'running') throw new Error('This worker is not running.')
          await run(deps.fcc!, ['msg', id.slice(4), message])
          return
        }
        const { kind } = agent
        const { server, pane } = split(id)
        const screen = (): Promise<string> => tmux(server, ['capture-pane', '-p', '-e', '-t', pane])
        if ((await tmux(server, ['display-message', '-p', '-t', pane, '#{pane_in_mode}'])).trim() !== '0') throw new Error('Its owner is scrolling in that panel right now. Try later.')
        const problem = cannotType(kind, await screen())
        if (problem) throw new Error(problem)
        await tmux(server, ['load-buffer', '-b', 'haszno-blue', '-'], message)
        await tmux(server, ['paste-buffer', '-d', '-p', '-r', '-b', 'haszno-blue', '-t', pane])
        await new Promise((done) => setTimeout(done, 400))
        // Enter only while the same agent still has the terminal and our text stands in its input line.
        const [still, typed] = await Promise.all([find(id).catch(() => null), screen().then((s) => inputText(kind, s))])
        const ours = typed !== null && (typed.replace(/\s/g, '').startsWith(message.replace(/\s/g, '').slice(0, 20)) || /^\[Pasted/i.test(typed))
        if (still?.kind !== kind || !ours) throw new Error('The panel changed while writing. The text may still stand in its input line, not sent; tell the owner.')
        await tmux(server, ['send-keys', '-t', pane, 'Enter'])
      })
      sending = job.catch(() => undefined)
      return job
    }
  }
}

