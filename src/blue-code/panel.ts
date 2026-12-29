// An agent's own panel in tmux: its last rows while they change, the folder it works in, and the owner's message into its input line.
// It is asked here, with the rights of whoever sits at this terminal, and not through the app: there the words would be another program's.
import { execFile } from 'node:child_process'
import type { Machine } from '../workspace/main/blue/machine'
import { badge, ICON } from './brand'
import { NO_SERVER, type CodeScreen, type PanelPlace as Place } from '../workspace/main/blue/control'
import { figures } from './swarm'
import { amber, blue, bold, cyan, diffBand, diffCounts, dim, fit, longIn, oneLine, plain, width } from './text'

export { placeOf, type PanelPlace as Place } from '../workspace/main/blue/control'

type Agent = CodeScreen['agents'][number]
const ask = (p: Place, args: string[]): Promise<string | null> => new Promise((done) => {
  execFile('tmux', ['-L', p.server, ...args], { timeout: 5000, maxBuffer: 1 << 20 }, (err, s, why) => {
    // Closing the last panel takes the server with it. A timeout says nothing, nor does a tmux that was not found.
    if (err && args[0] === 'list-panes' && NO_SERVER.test(why)) return done('')
    done(err ? null : s)
  })
})
/** null: it cannot be read now. */
export const panelRows = async (p: Place): Promise<string[] | null> => { const s = await ask(p, ['capture-pane', '-p', '-J', '-t', p.pane]); return s === null ? null : plain(s).trimEnd().split('\n') }
export const panelFolder = async (p: Place): Promise<string | null> => (await ask(p, ['display-message', '-p', '-t', p.pane, '#{pane_current_path}']))?.replace(/\n$/, '') || null
/** The app's list can lag behind a new window, or miss a look altogether. */
export async function panelGone(p: Place): Promise<boolean> {
  const list = await ask(p, ['list-panes', '-a', '-F', '#{pane_id} #{pane_dead}'])
  return list !== null && !list.split('\n').includes(`${p.pane} 0`)
}

let machine: Promise<Machine> | undefined
const here = (): Promise<Machine> => machine ??= import('../workspace/main/blue/machine').then(({ createMachine }) => createMachine({ tmux: 'tmux', fcc: null, env: Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined)), ownSocket: 'haszno-blue' }))
export const showPanel = async (id: string): Promise<void> => (await here()).show(id)
/** Typed as the app types: only into an input line that is empty and seen, never over a question, and sent once. fault: what went wrong. arrived null: it may be there, whole or in its input line, so it is not offered to be sent again. */
export async function tellPanel(id: string, text: string): Promise<{ fault: string | null; arrived: boolean | null }> {
  const [{ notSure, PanelBusy }, { reasonOf, whyOf }] = await Promise.all([import('../workspace/main/blue/machine'), import('../workspace/main/blue/sent')])
  try {
    await (await here()).send(id, text)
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
export function followRows(a: Agent, rows: readonly string[] | null, columns: number, most: number, full?: { screen: CodeScreen; now: number }): string[] {
  if (most < 2) return []
  const sign = full ? ICON : badge(oneLine(a.name)), state = STATE[a.state], room = columns - width(sign) - width(state) - 3
  const name = fit(oneLine(a.name), room), head = [`${sign} ${bold(name)}  ${state}`]
  if (full) {
    const row = full.screen.agents.findIndex((x) => x.id === a.id) + 1
    const worker = full.screen.swarm?.workers.find((w) => w.row === row)
    const project = oneLine(a.project ?? worker?.project ?? '')
    if (project && width(name) + width(project) + 2 <= room) head[0] += `  ${dim(project)}`
    else if (project) head.push(dim(fit(project, columns)))
    const counts = worker && figures(worker, columns, full.now, longIn(columns), 'panel')
    if (counts) head.push(counts)
  }
  if (a.state === 'waiting') head.push(amber(fit('Az ügynök saját ablakában válaszolj.', columns)))
  const take = Math.max(1, most - head.length)
  return [...head.slice(0, most - take), ...(rows ?? ['A képernyője most nem olvasható.']).slice(-take).map((r) => {
    const row = fit(r, columns - 2), sign = /^\s*\d+\s+([+−-])(?:\s|$)/.exec(r)?.[1]
    return `${cyan('▏')} ${sign ? diffBand(row, sign === '+', columns - 2) : diffCounts(dim(row))}`
  })]
}
