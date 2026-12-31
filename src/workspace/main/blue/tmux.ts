// The team's panels: one tmux session on our own server (`tmux -L haszno-blue`), so the owner can also attach from any terminal.
import { userInfo } from 'node:os'
import { spawn } from 'node:child_process'
import { layoutFor, parsePanes, TMUX_SOCKET } from './logic'
import { cannotType, inputText, standing } from './machine'

const SESSION = 'blue'
const TIMEOUT = 5000
/** Runs a program without the files and ports Chromium leaves open in its children: the tmux server outlives the app and
 *  would hold them. Bash, because other shells cannot close a file number above 9. */
const CLEAN = 'for f in /dev/fd/*; do n=${f##*/}; [ "$n" -gt 2 ] && eval "exec $n>&-"; done; exec "$@"'

export interface Panels {
  /** Starts the session with its first panel; returns the pane id. */
  open(o: { conf: string; cwd: string; script: string; name: string }): Promise<string>
  /** Adds a panel beside the others. */
  add(o: { cwd: string; script: string; name: string }): Promise<string>
  /** Ends what runs in the panel and starts the script in its place; the panel keeps its id. */
  again(pane: string, o: { cwd: string; script: string }): Promise<void>
  /** pane → the program in it has ended. Empty when the session is gone. */
  list(): Promise<Map<string, boolean>>
  /** Pastes the text as one message and presses Enter. sending runs right before that key: what fails until then was surely not sent. */
  type(pane: string, text: string, sending?: () => void): Promise<void>
  /** Types a command of the program itself, such as /compact, and sends it off: only into an empty input line, while nothing is asked there,
   *  nobody reads back and `may` holds. False: this was not the moment. Throws when the panel did not take it. It never stays in the line. */
  command(pane: string, text: string, may: () => boolean): Promise<boolean>
  /** One key, for a choice on the screen. */
  press(pane: string, key: 'Up' | 'Down' | 'Enter'): Promise<void>
  read(pane: string, lines: number): Promise<string>
  show(pane: string, zoom: boolean): Promise<void>
  close(pane: string): Promise<void>
  end(): Promise<void>
}

/** tmux gave no answer: the key may have got there. */
export class Unanswered extends Error {}

export function createPanels(tmux: string, env: Record<string, string>, socket = TMUX_SOCKET): Panels {
  const agents = new Set<string>()
  function agent(pane: string): string {
    if (!agents.has(pane)) throw new Error('Private terminal')
    return pane
  }
  function run(args: string[], input?: string, startsServer = false): Promise<string> {
    return new Promise((resolve, reject) => {
      const own = ['-u', '-L', socket, ...args]
      const child = spawn(startsServer ? 'bash' : tmux, startsServer ? ['-c', CLEAN, 'bash', tmux, ...own] : own, { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, timeout: TIMEOUT })
      let out = '', err = ''
      child.stdout.setEncoding('utf8').on('data', (d: string) => { if (out.length < 1_000_000) out += d })
      child.stderr.setEncoding('utf8').on('data', (d: string) => { if (err.length < 4000) err += d })
      child.stdin.on('error', () => undefined)
      child.stdin.end(input ?? '')
      child.once('error', reject)
      child.once('close', (code) => code === 0 ? resolve(out) : reject(new (code === null ? Unanswered : Error)(`tmux ${args[0]}: ${err.trim() || code}`)))
    })
  }
  const label = (pane: string, name: string): Promise<string> => run(['set-option', '-p', '-t', pane, '@haszno_name', name])
  async function arrange(): Promise<void> {
    const out = await run(['list-panes', '-t', `=${SESSION}:0`, '-F', '#{window_width} #{window_height} #{pane_id} #{@haszno_owner}'])
    const lines = out.trim().split('\n')
    const [width, height] = lines[0]!.split(' ').map(Number)
    if (!width || !height || lines.length < 2) return
    const terminal = lines.at(-1)!.endsWith(' 1')
    await run(['select-layout', '-t', `=${SESSION}:0`, layoutFor(width, height, lines.length - Number(terminal), terminal)])
  }
  async function list(): Promise<Map<string, boolean>> {
    try {
      const out = await run(['list-panes', '-t', `=${SESSION}:0`, '-F', '#{?@haszno_owner,,#{pane_id} #{pane_dead}}'])
      const found = parsePanes(out)
      for (const pane of found.keys()) agents.add(pane)
      return found
    } catch (err) {
      // A slow machine is no reason to give the team up; only a missing session is.
      if (err instanceof Error && /no server running|can't find session|error connecting/i.test(err.message)) return new Map()
      throw err
    }
  }
  const paneOf = (out: string): string => {
    const pane = out.trim()
    if (!/^%\d+$/.test(pane)) throw new Error('tmux: no pane id')
    return pane
  }
  /** Scrolling back puts a panel in copy mode, where Enter would not reach the program. */
  async function leaveScrollback(pane: string): Promise<void> {
    for (let i = 0; i < 3 && (await run(['display-message', '-p', '-t', pane, '#{pane_in_mode}'])).trim() !== '0'; i++) await run(['send-keys', '-X', '-t', pane, 'cancel'])
  }
  // One paste at a time in a panel: two messages must not run into each other in the same input line. The others need not wait.
  const typing = new Map<string, Promise<unknown>>()
  function inTurn<T>(pane: string, work: () => Promise<T>): Promise<T> {
    const job = (typing.get(pane) ?? Promise.resolve()).then(work)
    const over = job.catch(() => undefined).then(() => { if (typing.get(pane) === over) typing.delete(pane) })
    typing.set(pane, over)
    return job
  }
  const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))
  /** The text in the panel's input line; null when no line can be recognised there. */
  const inputOf = async (pane: string): Promise<string | null> => {
    const screen = await run(['capture-pane', '-p', '-e', '-t', pane]).catch(() => '')
    return inputText('claude', screen) ?? inputText('codex', screen)
  }
  let buffers = 0

  return {
    async open({ conf, cwd, script, name }) {
      const pane = paneOf(await run(['-f', conf, 'new-session', '-d', '-P', '-F', '#{pane_id}', '-s', SESSION, '-n', 'csapat', '-x', '200', '-y', '50', '-c', cwd, 'sh', script], undefined, true))
      await label(pane, name)
      const shell = userInfo().shell || env.SHELL || '/bin/sh'
      const keep = ['HOME', 'USER', 'LOGNAME', 'PATH', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TMPDIR', 'DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS']
      const login = keep.flatMap((k) => env[k] ? [`${k}=${env[k]}`] : [])
      const terminal = paneOf(await run(['split-window', '-d', '-h', '-l', '35%', '-P', '-F', '#{pane_id}', '-t', pane, '-c', cwd,
        '/usr/bin/env', '-i', ...login, 'TERM=tmux-256color', `SHELL=${shell}`, shell, '-l']))
      await run(['set-option', '-p', '-t', terminal, '@haszno_owner', '1', ';',
        'set-option', '-p', '-t', terminal, 'remain-on-exit', 'off', ';',
        'set-option', '-p', '-t', terminal, '@haszno_name', 'Terminál'])
      agents.clear()
      agents.add(pane)
      return pane
    },
    async add({ cwd, script, name }) {
      const last = [...(await list()).keys()].at(-1)
      if (!last) throw new Error('No team pane')
      const pane = paneOf(await run(['split-window', '-d', '-v', '-P', '-F', '#{pane_id}', '-t', last, '-c', cwd, 'sh', script]))
      try {
        await label(pane, name)
        await arrange()
        agents.add(pane)
      } catch (err) {
        await run(['kill-pane', '-t', pane]).catch(() => undefined)
        throw err
      }
      return pane
    },
    again: async (pane, { cwd, script }) => { await run(['respawn-pane', '-k', '-t', agent(pane), '-c', cwd, 'sh', script]) },
    list,
    type: (pane, text, sending) => inTurn(pane, async () => {
      agent(pane)
      const buffer = `haszno-${++buffers}`
      await run(['load-buffer', '-b', buffer, '-'], text)
      await leaveScrollback(pane)
      await run(['paste-buffer', '-d', '-p', '-r', '-b', buffer, '-t', pane])
      // The program needs a moment to take the paste in; an Enter inside it would only be a line break. Two looks in a row that
      // see the text are enough; where no input line can be recognised it gets a fixed time, and a busy computer gets longer.
      const began = Date.now()
      for (let seen = 0; seen < 2 && Date.now() - began < 1000;) {
        await pause(40)
        const typed = await inputOf(pane)
        if (typed === null && Date.now() - began >= 250) break
        seen = standing(typed ?? '', text) !== 'none' ? seen + 1 : 0
      }
      await leaveScrollback(pane)
      sending?.()
      await run(['send-keys', '-t', pane, 'Enter'])
    }),
    command: (pane, text, may) => inTurn(pane, async () => {
      if (!agents.has(pane)) return false
      const screen = (): Promise<string> => run(['capture-pane', '-p', '-e', '-t', pane])
      const stands = async (): Promise<string> => standing(inputText('claude', await screen().catch(() => '')) ?? '', text)
      // Left there it would swallow the next message as its own argument. A letter typed behind it just now goes with it.
      const takeBack = (): Promise<string> => run(['send-keys', '-t', pane, 'C-u'])
      const buffer = `haszno-${++buffers}`
      // A tmux that fails here has typed nothing yet: only not the moment.
      try {
        if ((await run(['display-message', '-p', '-t', pane, '#{pane_in_mode}'])).trim() !== '0' || cannotType('claude', await screen()) || !may()) return false
        await run(['load-buffer', '-b', buffer, '-'], text)
      } catch { return false }
      await run(['paste-buffer', '-d', '-p', '-r', '-b', buffer, '-t', pane])
      let seen = 0
      for (const until = Date.now() + 1000; seen < 2 && Date.now() < until;) {
        await pause(40)
        seen = await stands() === 'only' ? seen + 1 : 0
      }
      const now = may()
      if (seen === 2 && now) {
        await run(['send-keys', '-t', pane, 'Enter'])
        for (const until = Date.now() + 1000; Date.now() < until;) {
          await pause(40)
          if (await stands() === 'none') return true
        }
      }
      await takeBack()
      if (!now) return false
      throw new Error(`tmux: the panel did not take ${text}`)
    }),
    press: (pane, key) => inTurn(pane, async () => {
      agent(pane)
      await leaveScrollback(pane)
      await run(['send-keys', '-t', pane, key])
    }),
    read: async (pane, lines) => (await run(['capture-pane', '-p', '-J', '-S', `-${lines}`, '-t', agent(pane)])).split('\n').map((l) => l.trimEnd()).filter(Boolean).slice(-lines).join('\n'),
    async show(pane, zoom) {
      agent(pane)
      const zoomed = (await run(['display-message', '-p', '-t', pane, '#{window_zoomed_flag}'])).trim() === '1'
      if (zoomed) await run(['resize-pane', '-Z', '-t', pane])
      await run(['select-pane', '-t', pane])
      if (zoom) await run(['resize-pane', '-Z', '-t', pane])
    },
    async close(pane) {
      if (!agents.delete(pane)) return
      await run(['kill-pane', '-t', pane]).catch(() => undefined)
      await arrange().catch(() => undefined)
    },
    end: async () => { agents.clear(); await run(['kill-session', '-t', `=${SESSION}`]).catch(() => undefined) }
  }
}

/** -u: an app started from the macOS Finder has no locale, and tmux would then replace the accented letters. */
export const attachArgs = (socket = TMUX_SOCKET): string[] => ['-u', '-L', socket, 'attach-session', '-t', `=${SESSION}`]
