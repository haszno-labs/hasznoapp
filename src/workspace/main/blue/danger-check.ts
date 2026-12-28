// The program that looks at one command (danger.ts starts it, and guard.ts lets Claude Code start it). It reads one JSON from its input
// and answers on its output. It never runs the command and writes no file. For a card it may start
// git, which says whether a script stands as in main (own-check.ts); nothing else. Whoever starts it ends it when it takes too long.
import { readFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { UNCHECKED } from '../../approvals'
import { look, lookBoth, type Looked } from './danger-look'

/** Longer than any command somebody reads; what is longer is not looked at. */
const INPUT_MAX = 256 * 1024
const COMMAND_MAX = 64 * 1024
/** Claude Code puts the reason under the command. In a low panel a long one would push the command out of sight, and then nobody can
 *  answer the question from the phone: the gravest one or two sentences have to do. */
const REASON_MAX = 200

const input = (): Record<string, unknown> => {
  const text = readFileSync(0, 'utf8')
  const v: unknown = text.length <= INPUT_MAX ? JSON.parse(text) : null
  return typeof v === 'object' && v !== null ? v as Record<string, unknown> : {}
}

/** What Claude Code is told before a Bash call: to ask its owner, or nothing at all. It never allows anything. */
function hook(): void {
  const { tool_input: tool, cwd } = input()
  const command = typeof tool === 'object' && tool !== null ? (tool as Record<string, unknown>).command : undefined
  if (typeof command !== 'string' || command.length > COMMAND_MAX || typeof cwd !== 'string' || !isAbsolute(cwd)) return
  const free = process.argv[4] === 'free'
  let said = false
  const tell = ({ rows, stops, grave }: Looked, unread = true): void => {
    if (said || !(free ? grave : stops)) return
    said = true
    const reason = `BLUE védőhálója. ${rows.filter((r) => unread || r.label !== UNCHECKED).map((r) => `${r.label}: ${r.value}`).join(' ')}`
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: reason } })}\n`)
  }
  const { until } = limits()
  // The everyday cases are known at once; the slower look is only for a command in which they found nothing.
  try { tell(look(command, cwd, { until, losses: true, long: REASON_MAX, tell: (now, unread) => { tell(now, unread); if (said) throw new Error('known') } })) } catch (err) { if (!said) throw err }
}
/** The rows of a card, first those that are known at once; last, unless only the card is wanted, whether it can go without one. */
function card(): void {
  const { command, folder } = input()
  if (typeof command !== 'string' || typeof folder !== 'string') return
  const tell = (now: Looked): void => { process.stdout.write(`${JSON.stringify(now)}\n`) }
  tell(process.argv[2] === 'card' ? look(command, folder, { ...limits(), tell }) : lookBoth(command, folder, { ...limits(), tell }))
}
const limits = (): { until: number } => ({ until: Date.now() + (Number(process.argv[3]) || 1000) })

try { if (process.argv[2] === 'hook') hook(); else card() } catch { process.exitCode = 1 }
