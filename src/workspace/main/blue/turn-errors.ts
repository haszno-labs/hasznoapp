// A turn of Claude Code that ends with an error (the plan is used up, the server refuses) has no Stop but a StopFailure.
// Without it BLUE looked at work for ever, and the owner on the phone waited for an answer that could not come.
import { execFile } from 'node:child_process'
import { realpath } from 'node:fs/promises'
import * as path from 'node:path'
import { from } from '../../brain'
import { cleanText, oneLine, visible } from './logic'

/** The first Claude Code that knows StopFailure. An older one throws away all hooks when it finds a name it does not know. */
const SINCE = [2, 1, 78]
/** …and the first whose hooks can call a tool, wait for its server, and may be told to go on when that fails. */
const CALLS_SINCE = [2, 1, 328]
export const knowsFailure = (version: string): boolean => from(version, SINCE)
export const knowsCalls = (version: string): boolean => from(version, CALLS_SINCE)
const known = new Map<string, string>()
/** Asked of the program itself, once for each installed version (its real path changes with an update). No answer: as an old one, and asked again next time. */
export async function versionOf(claude: string): Promise<string> {
  const file = await realpath(claude).catch(() => claude), before = known.get(file)
  if (before !== undefined) return before
  // One that npm has installed needs the node beside it, which an app started from the Dock does not find.
  const said = await new Promise<string>((done) => { execFile(claude, ['--version'], { env: { ...process.env, PATH: `${path.dirname(claude)}:${process.env.PATH ?? ''}` }, timeout: 10_000, windowsHide: true }, (err, out) => done(err ? '' : out)) })
  // Where an update keeps the path, an old one must not be remembered as old.
  if (knowsCalls(said)) known.set(file, said)
  return said
}

const LIMIT = /\bhit your\b.*\blimit\b|\blimit reached\b|\bout of\b.*\busage\b/i
/** Of the words with a rate limit: the plan is used up, and it is not only too many requests at once. */
export const usedUp = (words: unknown): boolean => { const said = oneLine(visible(cleanText(words, 200))).trim(); return LIMIT.test(said) && !/not your usage limit/i.test(said) }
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
    case 'rate_limit': return usedUp(said)
      ? `BLUE megállt, mert elfogyott a Claude-előfizetésed kerete. A Claude Code üzenete: „${said}”. Ha a keret megújult, és nem folytatja magától, írj neki újra.`
      : `BLUE megállt, mert a Claude most túl sok kérést kap.${AGAIN}`
    case 'overloaded': case 'server_error': return `BLUE megállt, mert a Claude most nem elérhető.${AGAIN}`
    case 'authentication_failed': case 'oauth_org_not_allowed': return 'BLUE megállt, mert a gépeden a Claude Code nincs bejelentkezve. Írd be a BLUE Code-ban a /login parancsot, vagy kattints az appban a „Belépés” gombra. Ha van másik belépett Claude-fiókod, a „Másik Claude-fiókodat is használhatja” kapcsolóval BLUE magától átvált rá.'
    case 'billing_error': return 'BLUE megállt, mert a Claude-fiókoddal fizetési gond van. Nézd meg a Claude-fiókodban, aztán írj neki újra.'
    default: return `BLUE hiba miatt megállt.${AGAIN}`
  }
}

// While Claude does not answer, Claude Code tries again for minutes, and no hook tells of it: only the line above its input does, all
// the while. Seen with 2.1.358: "✻ 500 <the server's words> · retrying in 35s · attempt 7/10" (also "retrying…", while it asks),
// "✻ Connection refused — … (ECONNREFUSED) · retrying in 2s · attempt 3/10", and for an answer that stopped halfway
// "✻ Waiting for API response · will retry in 4m 15s · check your network". At work it is "✻ Baking… (2m 3s · ↓ 40 tokens)".
// A request that gets no answer at all looks like work for five minutes; only then the first of these comes.
/** That line, and the end of a turn, begin in the first column; what BLUE or the owner writes never does so with these signs. */
const STATUS = /^[✢✳✶✻✽·*∗∷※]\s+(?=\S)/
const RETRIES = / · (?:retrying(?:…|\.{3}| in \d| once\b|, waiting\b)|will retry in \d|next try in \d)/
const NETWORK = /connection|network|\bE(?:CONN|NOTFOUND|AI_AGAIN|TIMEDOUT|HOSTUNREACH|NETUNREACH|PIPE)|timed? ?out|unable to connect|fetch failed|socket|certificate|\b(?:SSL|TLS|DNS)\b|no response|waiting for api/i
export const RETRY_TOLD = 'A Claude több mint egy perce nem válaszol BLUE-nak'
/** What the owner reads while Claude Code only tries again, and at which attempt it is (0: it does not say); null: it is not doing that. */
export function retrying(screen: string, /** BLUE works on Haszno credits. */ credits = false): { attempt: number; text: string } | null {
  const rows = screen.split('\n'), at = rows.map((l) => STATUS.test(l)).lastIndexOf(true)
  if (at < 0) return null
  // In a narrow panel it goes on in the next rows, indented by two.
  let line = rows[at]!.replace(STATUS, '')
  for (let i = at + 1; i < at + 5 && /^ {2}[^\s⎿]/.test(rows[i] ?? ''); i++) line += ` ${rows[i]!.trim()}`
  const sign = RETRIES.exec(line)
  if (!sign) return null
  // What a server says goes no further: only its kind is told.
  const said = line.slice(0, sign.index), status = Number(/^(\d{3})\b/.exec(said)?.[1] ?? 0), again = 'A Claude Code magától újra és újra próbálkozik'
  const why = status === 401 || (!status && /\/login|authenticat|oauth/i.test(said))
    ? credits ? `nem fogadja el BLUE Haszno-kulcsát. Állítsd le, és indíts új beszélgetést.` : `nem fogadja el a gépeden a Claude Code bejelentkezését. ${again}. Ha pár perc múlva sem megy tovább, írd be a BLUE Code-ban a /login parancsot, vagy kattints az appban a „Belépés” gombra.`
    : status === 429 ? `most túl sok kérést kap. ${again}, neked most nincs dolgod vele.`
    : !status && NETWORK.test(said) ? `a géped most nem éri el, vagy akadozik a kapcsolat. ${again}. Nézd meg, van-e internet a gépen; ha van, várj pár percet.`
    : `most hibát ad, vagy túlterhelt. ${again}, neked most nincs dolgod vele.${credits ? '' : ' Hogy náluk van-e hiba, a status.claude.com oldalon látod.'}`
  return { attempt: Number(/ · attempt (\d+)\/\d/.exec(line)?.[1] ?? 0), text: `${RETRY_TOLD}: ${why}` }
}
