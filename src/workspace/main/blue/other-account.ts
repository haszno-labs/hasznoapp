// When the Claude account BLUE works with is signed out or its plan is used up, BLUE goes on with another one of the owner's accounts
// on this computer: the same conversation, from where it stopped. Which account is signed in is asked of Claude Code itself; no login
// is read here. Only while the owner's switch „Másik Claude-fiókodat is használhatja” is on: what was said goes to the other login too.
// Claude Code itself goes on under another login only with a copy of the conversation (--fork-session).
import { execFile } from 'node:child_process'
import { copyFile, mkdir } from 'node:fs/promises'
import * as path from 'node:path'
import type { ProviderUsage } from '../../types'
import { windowsLeft } from './limits'
import { isObject, quote } from './logic'
import type { Account } from './programs'
import { usedUp } from './turn-errors'

/** The name of the account the app itself was started with. */
export const DEFAULT = ''
/** An account that has just failed is left alone for so long; so the search ends when all of them fail. */
export const RESTS_MS = 30 * 60_000

export type Trouble = 'signin' | 'limit' | 'billing'
/** Why another account would help; null: it would not. */
export function troubleOf(json: string): Trouble | null {
  try {
    const d: unknown = JSON.parse(json)
    if (!isObject(d) || d.hook_event_name !== 'StopFailure') return null
    if (d.error === 'authentication_failed' || d.error === 'oauth_org_not_allowed') return 'signin'
    if (d.error === 'billing_error') return 'billing'
    return d.error === 'rate_limit' && usedUp(d.last_assistant_message) ? 'limit' : null
  } catch { return null }
}

/** The conversation that failed: its id, and the file Claude Code keeps it in. */
export function talkOf(json: string): { id: string; file: string } | null {
  try {
    const d: unknown = JSON.parse(json)
    if (!isObject(d) || typeof d.session_id !== 'string' || !/^[0-9a-f-]{36}$/.test(d.session_id) || typeof d.transcript_path !== 'string') return null
    const file = path.normalize(d.transcript_path)
    return path.isAbsolute(file) && path.basename(file) === `${d.session_id}.jsonl` ? { id: d.session_id, file } : null
  } catch { return null }
}

/** Claude Code finds a conversation only in the settings folder it runs with. */
export async function carry(file: string, home: string, allowed: () => boolean): Promise<void> {
  const to = path.join(home, 'projects', path.basename(path.dirname(file)), path.basename(file))
  if (to === file) return
  await mkdir(path.dirname(to), { recursive: true, mode: 0o700 })
  if (allowed()) await copyFile(file, to)
}

/** All names of the same login: its plan is one, so they run out together. */
export function sameLogin(all: readonly Account[], name: string): string[] {
  const login = (n: string): string => all.find((a) => a.name === n)?.sameLoginAs ?? n
  return [...new Set([name, ...all.map((a) => a.name).filter((n) => login(n) === login(name))])]
}

/** Those worth asking, the one with the most left first. What is not known of an account holds nothing back, but goes last. */
export function inOrder(all: readonly (Account & { usage?: ProviderUsage })[], o: { now: string; trouble: Trouble; resting: ReadonlyMap<string, number>; at: number }): string[] {
  const same = sameLogin(all, o.now)
  const left = (u: ProviderUsage | undefined): number | null => { const w = windowsLeft(u, o.at); return w.length ? Math.min(...w.map((x) => x.left)) : null }
  return all.filter((a) => a.name !== o.now && (o.resting.get(a.name) ?? 0) <= o.at && left(a.usage) !== 0 && !(o.trouble !== 'signin' && same.includes(a.name)))
    .map((a) => ({ name: a.name, left: left(a.usage) ?? -1 })).sort((a, b) => b.left - a.left).map((a) => a.name)
}

export const signedIn = (claude: string, env: Record<string, string>, signal?: AbortSignal): Promise<boolean> => new Promise((done) => {
  execFile(claude, ['auth', 'status', '--json'], { env: { ...env, PATH: `${path.dirname(claude)}:${env.PATH ?? ''}` }, signal, timeout: 15_000, windowsHide: true }, (err, out) => {
    if (err) return done(false)
    try { const d: unknown = JSON.parse(out); done(isObject(d) && d.loggedIn === true) } catch { done(false) }
  })
})

/** Lines before Claude Code in its start script. */
export const accountLines = (home: string | null): string => home ? `CLAUDE_CONFIG_DIR=${quote(home)}\nexport CLAUDE_CONFIG_DIR\n` : ''
