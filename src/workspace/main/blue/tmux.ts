// The team's panels: one tmux session on our own server (`tmux -L haszno-blue`), so the owner can also attach from any terminal.
import { spawn } from 'node:child_process'
import { layoutFor, parsePanes, TMUX_SOCKET } from './logic'
import { inputText, standing } from './machine'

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
  /** pane → the program in it has ended. Empty when the session is gone. */
  list(): Promise<Map<string, boolean>>
  /** Pastes the text as one message and presses Enter. sending runs right before that key: what fails until then was surely not sent. */
  type(pane: string, text: string, sending?: () => void): Promise<void>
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
    await run(['select-layout', '-t', `=${SESSION}:`, layoutFor((await list()).size)])
  }
  async function list(): Promise<Map<string, boolean>> {
    try { return parsePanes(await run(['list-panes', '-s', '-t', `=${SESSION}`, '-F', '#{pane_id} #{pane_dead}'])) } catch (err) {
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
  function inTurn(pane: string, work: () => Promise<void>): Promise<void> {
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
      return pane
    },
    async add({ cwd, script, name }) {
      const pane = paneOf(await run(['split-window', '-d', '-P', '-F', '#{pane_id}', '-t', `=${SESSION}:`, '-c', cwd, 'sh', script]))
      await label(pane, name)
      await arrange()
      return pane
    },
    list,
    type: (pane, text, sending) => inTurn(pane, async () => {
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
    press: (pane, key) => inTurn(pane, async () => {
      await leaveScrollback(pane)
      await run(['send-keys', '-t', pane, key])
    }),
    read: async (pane, lines) => (await run(['capture-pane', '-p', '-J', '-S', `-${lines}`, '-t', pane])).split('\n').map((l) => l.trimEnd()).filter(Boolean).slice(-lines).join('\n'),
    async show(pane, zoom) {
      const zoomed = (await run(['display-message', '-p', '-t', pane, '#{window_zoomed_flag}'])).trim() === '1'
      if (zoomed) await run(['resize-pane', '-Z', '-t', pane])
      await run(['select-pane', '-t', pane])
      if (zoom) await run(['resize-pane', '-Z', '-t', pane])
    },
    async close(pane) {
      await run(['kill-pane', '-t', pane]).catch(() => undefined)
      await arrange().catch(() => undefined)
    },
    end: async () => { await run(['kill-session', '-t', `=${SESSION}`]).catch(() => undefined) }
  }
}

/** -u: an app started from the macOS Finder has no locale, and tmux would then replace the accented letters. */
export const attachArgs = (socket = TMUX_SOCKET): string[] => ['-u', '-L', socket, 'attach-session', '-t', `=${SESSION}`]
