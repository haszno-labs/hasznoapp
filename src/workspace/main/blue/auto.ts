// „Automata mód”: when BLUE may answer another agent's question without the owner's yes. Pure. A screen is a stranger's text, and a
// terminal breaks, cuts and joins its lines, so what stands there never decides alone: the agent's own record has to hold the very
// same call, and the command that is checked (danger.ts, auto-rules.ts) is the one of the record. Without a record the owner is asked.
//
// Always asked, by decision: an edit or a new file, a fetch, a connected tool, trust in a folder, a plan, a command that auto mode has
// blocked, a program Codex wrote itself, and every yes that is wider than this once.
import { ownersOwn } from './answers'
import type { Call } from './context'
import type { Prompt } from './machine'
import { fold } from './memory'
import { needsOwner } from './needs-owner'

/** free: the answer lets nothing happen that is the owner's. command: a yes lets exactly this run there, so it has to be checked first. */
export type Choice = { free: true } | { command: string; folder: string }

const YES = { claude: /^Yes$/, codex: /^Yes, proceed \(y\)$/ }
const NO = /^No(?:, and tell (?:Claude|Codex) what to do differently)?(?: \(esc\))?$/
/** The last line of Claude Code's own questions for a permission, and the first of Codex's. */
const CLAUDE_ASKS = /^Do you want to (?:proceed|(?:make this edit to|create|overwrite) \S.*|allow Claude to \S.*)\?$/
const CODEX_ASKS = 'Would you like to run the following command?'
/** Claude Code's own remark under a command; any other line there makes it another question. */
const REMARK = 'This command requires approval'
/** Words of a permission that is dressed as a question. */
const ALLOWS = /\b(?:allow|approv|authoriz|grant|proceed anyway|bypass|jovahagy|megenged|engedelyez|hozzajarul)/

/** Without what a terminal adds or takes: its line breaks, and the border it draws beside a command. */
const squeezed = (t: string): string => t.replace(/[\s│]+/g, '')

/** null: the owner decides. calls: what the agent has called and has not got back, from its own record; null: there is no telling. */
export function judgeChoice(p: Prompt, key: string, kind: string, calls: readonly Call[] | null): Choice | null {
  const option = p.options.find((o) => o.key === key), lines = p.text.split('\n')
  if (!option || p.blocked || !calls?.length || (kind !== 'claude' && kind !== 'codex')) return null
  const above = lines.slice(0, -p.options.length), label = option.label.trim()
  const question = calls.find((c) => c.questions)
  if (question) return calls.length === 1 ? ordinary(above, label, question) : null
  if (kind === 'codex' ? above[0] !== CODEX_ASKS : !CLAUDE_ASKS.test(above.at(-1) ?? '')) return null
  // Nothing happens by it, whatever was asked.
  if (NO.test(label)) return { free: true }
  if (!YES[kind].test(label)) return null
  const shown = squeezed((kind === 'codex' ? codexShows(above) : claudeShows(above)) ?? '')
  if (!shown) return null
  const same = calls.filter((c) => {
    if (!c.command) return false
    const command = squeezed(kind === 'codex' ? `$ ${c.command}` : c.command), note = squeezed(c.note ?? '')
    // The note stands above the command, in older versions under it. In which place does not matter: the record says which is which.
    return shown === command || (!!note && (shown === (kind === 'codex' ? `Reason:${note}${command}` : note + command) || (kind === 'claude' && shown === command + note)))
  })
  // Two calls that look the same on the screen: nobody can tell which one it asks for.
  const [one] = same
  if (!one?.folder || same.some((c) => c.command !== one.command || c.folder !== one.folder)) return null
  return { command: one.command!, folder: one.folder }
}
const claudeShows = (above: readonly string[]): string | null =>
  above[0] === 'Bash command' && above.at(-1) === 'Do you want to proceed?' ? above.slice(1, -1).filter((l) => l !== REMARK).join('\n') : null
const codexShows = (above: readonly string[]): string => above.slice(1).filter((l, i) => i > 1 || l !== 'Environment: local').join('\n')

/** One of the choices the agent itself has written: free when neither the question nor the answer touches what is the owner's. */
function ordinary(above: readonly string[], label: string, { questions }: Call): Choice | null {
  const screen = squeezed(above.join('\n')), asked = questions!.filter((q) => q.question && screen.includes(squeezed(q.question)))
  if (asked.length !== 1) return null
  const picked = asked[0]!.options.filter((o) => o.label && squeezed(label).startsWith(squeezed(o.label)))
  if (picked.length !== 1) return null
  const said = [...above, label, asked[0]!.question, picked[0]!.label, picked[0]!.description].join('\n')
  return ownersOwn(said) || needsOwner(said) !== null || ALLOWS.test(fold(said)) ? null : { free: true }
}
