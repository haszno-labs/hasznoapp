// Brings the window of the owner's own terminal to the front. tmux can only change what a terminal shows: its window
// would stay where it is, behind the Haszno app.
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import * as path from 'node:path'

/** What to run for it, from the environment the terminal gave to the program in it: first kitty's own tab, then the window. Of each step the first that works is enough. */
export function frontCommands(env: Record<string, string | undefined>): { file: string; args: string[] }[][] {
  const { WINDOWID: win, DISPLAY: display, KITTY_LISTEN_ON: kitty, KITTY_WINDOW_ID: pane, KITTY_INSTALLATION_DIR: home } = env
  return [
    ...kitty?.startsWith('unix:') && /^\d+$/.test(pane ?? '')
      ? [[...home && path.posix.isAbsolute(home) ? [path.posix.join(home, '../../bin/kitten')] : [], 'kitten'].map((file) => ({ file, args: ['@', '--to', kitty, 'focus-window', '--match', `id:${pane}`] }))] : [],
    ...display && /^[1-9]\d*$/.test(win ?? '') ? [[{ file: 'xdotool', args: ['windowactivate', win!] }]] : []
  ]
}

/** pid: the tmux client in that terminal. False: nothing could do it (another system, a terminal without a way to ask). */
export async function bringToFront(pid: number, env: Record<string, string>): Promise<boolean> {
  if (process.platform !== 'linux') return false
  const its = Object.fromEntries((await readFile(`/proc/${pid}/environ`, 'utf8').catch(() => '')).split('\0').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
  const on = { ...env, ...Object.fromEntries(['DISPLAY', 'XAUTHORITY', 'WAYLAND_DISPLAY'].flatMap((k) => its[k] ? [[k, its[k]]] : [])) }
  let done = false
  for (const step of frontCommands(its)) {
    for (const { file, args } of step) {
      if (await new Promise<boolean>((ok) => { execFile(file, args, { env: on, timeout: 2000 }, (err) => ok(!err)) })) { done = true; break }
    }
  }
  return done
}
