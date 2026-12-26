// A turn of Claude Code that ends with an error (the plan is used up, the server refuses) has no Stop but a StopFailure.
// Without it BLUE looked at work for ever, and the owner on the phone waited for an answer that could not come.
import { execFile } from 'node:child_process'
import { realpath } from 'node:fs/promises'
import * as path from 'node:path'
import { cleanText, oneLine, visible } from './logic'

/** The first Claude Code that knows StopFailure. An older one throws away all hooks when it finds a name it does not know. */
const SINCE = [2, 1, 78]
export function knowsFailure(version: string): boolean {
  const have = /^(\d+)\.(\d+)\.(\d+)/.exec(version.trim())?.slice(1).map(Number)
  if (!have) return false
  const at = SINCE.findIndex((n, i) => have[i] !== n)
  return at < 0 || have[at]! > SINCE[at]!
}
const known = new Map<string, boolean>()
/** Asked of the program itself, once for each installed version (its real path changes with an update). No answer: as an old one, and asked again next time. */
export async function tellsFailure(claude: string): Promise<boolean> {
  const file = await realpath(claude).catch(() => claude), before = known.get(file)
  if (before !== undefined) return before
  // One that npm has installed needs the node beside it, which an app started from the Dock does not find.
  const said = await new Promise<string>((done) => { execFile(claude, ['--version'], { env: { ...process.env, PATH: `${path.dirname(claude)}:${process.env.PATH ?? ''}` }, timeout: 10_000, windowsHide: true }, (err, out) => done(err ? '' : out)) })
  const yes = knowsFailure(said)
  // Where an update keeps the path, an old one must not be remembered as old.
  if (yes) known.set(file, yes)
  return yes
}

const LIMIT = /\bhit your\b.*\blimit\b|\blimit reached\b|\bout of\b.*\busage\b/i
// It may go on by itself: with a message that came meanwhile, or when the plan is there again.
const AGAIN = ' Ha nem folytatja magától, írj neki újra.'
/** What the hook wrote down, told to the owner; null: that turn did not fail. */
export function turnError(json: string): string | null {
  let d: { hook_event_name?: unknown; error?: unknown; last_assistant_message?: unknown } | null
  try { d = JSON.parse(json) as typeof d } catch { return null }
  if (d?.hook_event_name !== 'StopFailure') return null
  const said = oneLine(visible(cleanText(d.last_assistant_message, 200))).trim()
  switch (d.error) {
    // Claude Code calls both a rate limit. Its own words tell when the plan is there again.
    case 'rate_limit': return LIMIT.test(said) && !/not your usage limit/i.test(said)
      ? `BLUE megállt, mert elfogyott a Claude-előfizetésed kerete. A Claude Code üzenete: „${said}”. Ha a keret megújult, és nem folytatja magától, írj neki újra.`
      : `BLUE megállt, mert a Claude most túl sok kérést kap.${AGAIN}`
    case 'overloaded': case 'server_error': return `BLUE megállt, mert a Claude most nem elérhető.${AGAIN}`
    case 'authentication_failed': case 'oauth_org_not_allowed': return 'BLUE megállt, mert a gépeden a Claude Code nincs bejelentkezve. Jelentkezz be a gépnél (claude, majd /login), aztán írj neki újra.'
    case 'billing_error': return 'BLUE megállt, mert a Claude-fiókoddal fizetési gond van. Nézd meg a Claude-fiókodban, aztán írj neki újra.'
    default: return `BLUE hiba miatt megállt.${AGAIN}`
  }
}
