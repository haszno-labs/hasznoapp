// An agent's own panel in tmux: its last rows while they change, the folder it works in, and the owner's message into its input line.
// It is asked here, with the rights of whoever sits at this terminal, and not through the app: there the words would be another program's.
import { execFile } from 'node:child_process'
import type { Machine } from '../workspace/main/blue/machine'
import { badge } from './brand'
import type { CodeScreen } from '../workspace/main/blue/control'
import { amber, blue, bold, cyan, dim, fit, oneLine, plain } from './text'

type Agent = CodeScreen['agents'][number]
export interface Place { server: string; pane: string }
/** null: one of BLUE's own team, whose panel only the app shows. */
export const placeOf = (id: string | null): Place | null => { const m = /^tmux:([\w.-]{1,80}):(%\d{1,9})$/.exec(id ?? ''); return m && { server: m[1]!, pane: m[2]! } }
const ask = (p: Place, args: string[]): Promise<string | null> => new Promise((done) => { execFile('tmux', ['-L', p.server, ...args], { timeout: 5000, maxBuffer: 1 << 20 }, (err, s) => done(err ? null : s)) })
/** null: it cannot be read now. */
export const panelRows = async (p: Place): Promise<string[] | null> => { const s = await ask(p, ['capture-pane', '-p', '-J', '-t', p.pane]); return s === null ? null : plain(s).trimEnd().split('\n') }
export const panelFolder = async (p: Place): Promise<string | null> => (await ask(p, ['display-message', '-p', '-t', p.pane, '#{pane_current_path}']))?.replace(/\n$/, '') || null

let machine: Promise<Machine> | undefined
/** Typed as the app types: only into an input line that is empty and seen, never over a question, and sent once. fault: what went wrong. arrived null: it may be there, whole or in its input line, so it is not offered to be sent again. */
export async function tellPanel(id: string, text: string): Promise<{ fault: string | null; arrived: boolean | null }> {
  const [{ createMachine, notSure, PanelBusy }, { reasonOf, whyOf }] = await Promise.all([import('../workspace/main/blue/machine'), import('../workspace/main/blue/sent')])
  machine ??= Promise.resolve(createMachine({ tmux: 'tmux', fcc: null, env: Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined)), ownSocket: 'haszno-blue' }))
  try {
    await (await machine).send(id, text)
    return { fault: null, arrived: true }
  } catch (err) {
    const unsure = notSure(err) || whyOf(err) === 'left'
    const fault = err instanceof PanelBusy ? 'Az ablakában épp gépelnek vagy görgetnek, vagy nem látszik a beviteli sora, ezért az üzenet nem ment el.'
      : reasonOf(err, 'message') ?? (unsure ? 'Nem biztos, hogy az üzenet odaért. Nézd meg, mielőtt újra elküldöd.' : 'Az üzenet nem ment el.')
    return { fault, arrived: unsure ? null : false }
  }
}

const STATE: Record<Agent['state'], string> = { working: blue('dolgozik'), waiting: amber('rád vár'), idle: dim('pihen') }
/** rows: the end of its screen; null while it cannot be read. most: how many rows there are for all of it. */
export function followRows(a: Agent, rows: readonly string[] | null, columns: number, most: number): string[] {
  if (most < 2) return []
  const name = fit(oneLine(a.name), Math.max(1, columns - 14))
  return [`${badge(name)} ${bold(name)}  ${STATE[a.state]}`, ...(rows ?? ['A képernyője most nem olvasható.']).slice(-(most - 1)).map((r) => `${cyan('▏')} ${dim(fit(r, columns - 2))}`)]
}
