// Plain terminals, for BLUE: it sees the shells in the owner's tmux, and runs a command the owner has read and allowed in a
// panel of its own, never in a shell the owner uses. Every command goes in as one argument, exactly as it was shown.
import { realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import * as path from 'node:path'
import { NO_SERVER } from './control'
import { cleanText, COMMAND_MAX, notView, oneLine, TMUX_SEP, tmuxFields, visible } from './logic'
import { as, because } from './sent'

export interface Shell {
  /** "shell:<tmux server>:%12", or "app:<id>" for a terminal of the Haszno app. */
  id: string
  where: string
  folder: string | null
  /** The program in front: a shell that waits, or what runs in it. */
  program: string
  /** A panel in which BLUE runs commands. */
  own?: true
  /** Of an own panel: null while its command still runs, or when how it ended is not known. */
  exit?: number | null
  ended?: boolean
}
/** What tmux says when nothing runs there. Any other error tells nothing about what runs. */
export const NO_SERVER = /no server running on |error connecting to .*\((?:No such file or directory|Connection refused)\)|no current target/
export interface Shells {
  /** missed: takes the servers that gave no answer; what runs there is not in the list. */
  shells(missed?: Set<string>): Promise<Shell[]>
  readShell(id: string): Promise<string>
  /** Starts the command in a panel of BLUE's own; does not wait for its end. */
  runCommand(o: { command: string; folder: string; /** Ended ones somebody still reads: not to be used again. */ keep?: ReadonlySet<string> }, alive?: () => boolean): Promise<string>
  /** Closes a panel in which BLUE runs a command, with the command. Any other one is refused. */
  closeShell(id: string, still?: () => boolean): Promise<void>
}
export interface ShellDeps {
  env: Record<string, string>
  tmux: ((server: string, args: string[]) => Promise<string>) | null
  /** The program itself, and the path of a server's socket: for the command's own panel. */
  program: string | null
  socket(server: string): string
  servers(): string[]
  ownersSession(): Promise<{ server: string; session: string }>
  inTurn<T>(work: () => Promise<T>): Promise<T>
  hide(text: string): string
}

/** Commands of BLUE that may run at the same time. */
export const MAX_COMMANDS = 4
const MARK = '@haszno_command'
/** The exit code, written before the panel ends: tmux 3.2 now and then loses the one it should know itself. */
const EXIT = '@haszno_exit'
const RUNNER = `t=$1; s=$2; shift 2; "$@"; code=$?; "$t" -S "$s" set-option -p -t "$TMUX_PANE" ${EXIT} "$code" </dev/null >/dev/null 2>&1; exit "$code"`
export const SHELL_FORMAT = ['#{pane_id}', '#{pane_dead}', '#{pane_dead_status}', `#{${EXIT}}`, `#{${MARK}}`, '#{session_name}:#{window_index}.#{pane_index}', '#{pane_current_command}', '#{pane_current_path}'].join(TMUX_SEP)
const SHELL = /^-?(?:ba|z|fi|da|k|c|tc|pw)?sh$|^-?nu$/

/** The command as it may be shown and run, or null: nothing is changed in it silently, so what hides or turns words around refuses it. */
export function wholeCommand(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const text = v.trim()
  return text && text.length <= COMMAND_MAX && text === cleanText(text, COMMAND_MAX) && text === visible(text) ? text : null
}

/** Where a command may start: a real folder, the owner's home or inside it, and none of the hidden ones there. */
export function commandFolder(folder: string, home = homedir()): string {
  try { return ownFolder(folder, home) } catch (err) { return as('folder')(err) }
}
function ownFolder(folder: string, home: string): string {
  const top = realpathSync(home)
  const asked = folder === '~' ? top : folder.startsWith('~/') ? path.join(top, folder.slice(2)) : folder
  if (!path.isAbsolute(asked)) throw new Error('Give the folder as an absolute path or starting with ~/.')
  let real: string
  try { real = realpathSync(asked) } catch { throw new Error('There is no such folder.') }
  const inside = path.relative(top, real)
  if (!statSync(real).isDirectory() || inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) throw new Error('A command may only start in a folder inside the owner\'s home.')
  if (inside.split(path.sep).some((part) => part.startsWith('.'))) throw new Error('A command may not start in a hidden folder, such as .ssh or .config.')
  if (real !== path.normalize(asked).replace(/(.)\/+$/, '$1')) throw new Error(`That folder is a link. Give the real one: ${real}`)
  return real
}

/** tmux takes a semicolon at the end of an argument for the end of its own command. */
const word = (a: string): string => a.replace(/;$/, '\\;')

export function createShells(deps: ShellDeps): Shells {
  const split = (id: string): { server: string; pane: string } | null => {
    const m = /^shell:([\w.-]+):(%\d+)$/.exec(id)
    return m ? { server: m[1], pane: m[2] } : null
  }
  async function all(missed?: Set<string>): Promise<Shell[]> {
    const { tmux } = deps
    if (!tmux) return []
    return (await Promise.all(deps.servers().map(async (server) => {
      const out = await tmux(server, ['list-panes', '-a', '-F', notView(SHELL_FORMAT)]).catch((err) => { if (!NO_SERVER.test(String(err))) missed?.add(server); return '' })
      return out.split('\n').flatMap((line): Shell[] => {
        const [pane, dead, known, written, mark, where, program = '', folder = ''] = tmuxFields(line)
        if (!/^%\d+$/.test(pane)) return []
        const own = mark === '1'
        const status = written || known
        const ended = dead === '1'
        // Another program's panel is not a terminal that waits for commands; the agents have their own list.
        if (!own && (ended || !SHELL.test(program))) return []
        return [{ id: `shell:${server}:${pane}`, where: oneLine(cleanText(where, 120)), folder: path.isAbsolute(folder) ? oneLine(visible(cleanText(folder, 500))) : null, program: oneLine(visible(cleanText(program, 60))),
          ...(own ? { own: true as const, ended, exit: ended && /^\d+$/.test(status) ? Number(status) : null } : {}) }]
      })
    }))).flat()
  }
  /** Only what is on the list right now, so an id can neither be made up nor carry an option or a path. */
  async function find(id: string): Promise<Shell & { server: string; pane: string }> {
    const at = split(id)
    const found = at && (await all()).find((s) => s.id === id)
    if (!at || !found) throw new Error('There is no such terminal now. Look at list_terminals again.')
    return { ...found, ...at }
  }
  return {
    shells: all,
    async readShell(id) {
      const { server, pane } = await find(id)
      const text = await deps.tmux!(server, ['capture-pane', '-p', '-J', '-S', '-200', '-t', pane])
      return deps.hide(text.split('\n').map((l) => l.trimEnd()).filter(Boolean).slice(-80).join('\n')).slice(-8000)
    },
    runCommand: ({ command, folder, keep }, alive = () => true) => deps.inTurn(async () => {
      const { tmux } = deps
      if (!tmux) throw because('tmux', new Error('tmux is not installed on this computer.'))
      const text = wholeCommand(command)
      if (!text) throw new Error('The command cannot be run as it is.')
      const cwd = commandFolder(folder, deps.env.HOME)
      const mine = (await all()).filter((s) => s.own)
      if (mine.filter((s) => !s.ended).length >= MAX_COMMANDS) throw because('many', new Error(`${MAX_COMMANDS} commands are running already. Wait for one or close it with close_terminal.`))
      if (!alive()) throw new Error('Stopped before the command ran.')
      // A panel whose command has ended is used again: nobody can work in it.
      const old = mine.find((s) => s.ended && !keep?.has(s.id))
      let server: string, pane: string
      if (old) ({ server, pane } = split(old.id)!)
      else {
        const at = await deps.ownersSession()
        server = at.server
        // First something that only waits, so that the panel is marked and stays before the command can end.
        pane = (await tmux(server, ['new-window', '-d', '-a', '-t', `${at.session}:`, '-P', '-F', '#{pane_id}', '-n', 'BLUE parancs', '/bin/sh', '-c', 'exec sleep 60'])).trim()
        if (!/^%\d+$/.test(pane)) throw new Error('tmux did not open a new window.')
        try {
          await tmux(server, ['set-option', '-p', '-t', pane, 'remain-on-exit', 'on'])
          await tmux(server, ['set-option', '-p', '-t', pane, MARK, '1'])
        } catch (err) {
          await tmux(server, ['kill-pane', '-t', pane]).catch(() => undefined)
          throw err
        }
      }
      const shell = deps.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash')
      await tmux(server, ['clear-history', '-t', pane])
      await tmux(server, ['set-option', '-p', '-u', '-t', pane, EXIT])
      // tmux expands # in the folder, so it is doubled. -k only for the program that waits.
      await tmux(server, ['respawn-pane', ...(old ? [] : ['-k']), '-t', pane, '-c', word(cwd.replaceAll('#', '##')), '/bin/sh', '-c', RUNNER, 'sh', deps.program!, deps.socket(server), shell, '-l', '-i', '-c', word(text)])
      return `shell:${server}:${pane}`
    }),
    closeShell: (id, still = () => true) => deps.inTurn(async () => {
      const { own, server, pane } = await find(id)
      if (!own) throw new Error('BLUE did not open that terminal, so it does not close it.')
      if (!still()) throw because('stopped', new Error('Stopped before it was closed.'))
      await deps.tmux!(server, ['kill-pane', '-t', pane])
    })
  }
}
