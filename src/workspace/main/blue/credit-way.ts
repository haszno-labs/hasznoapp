// Whose Claude BLUE works with: the owner's own account, or Haszno's, paid with the shop's credits. With credits on, every Claude Code
// that BLUE starts is given Haszno's address and key; when that cannot be, it does not start, and never goes over to the owner's account.
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import * as path from 'node:path'
import type { Brain } from '../../brain'
import type { BlueCredits } from '../../types'
import { UserError } from '../repos'
import { createCreditKeys, NoCreditKey, sentence, type CreditFault, type CreditKey, type CreditKeyDeps } from './credit-key'
import { isObject } from './logic'

/** What Haszno's gateway serves. By their full names: what an alias means depends on the version of Claude Code. */
const SERVED: Record<Brain['model'], string> = { opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6', haiku: 'claude-haiku-5-5', own: 'claude-opus-5-6' }
export const servedModel = (b: Brain): string => SERVED[b.model]
/** The same flags with a name the gateway knows; without a choice of the owner the recommended one, as Claude Code's own may not be served. */
export const servedFlags = (flags: readonly string[], b: Brain): string[] => flags.includes('--model') ? flags.map((f, i) => flags[i - 1] === '--model' ? servedModel(b) : f) : ['--model', servedModel(b), ...flags]

const TOKEN = 'ANTHROPIC_AUTH_TOKEN'
/** What the owner may have set for their own Claude. It would go before ours, or reach Haszno with each request. */
export const OWN_SETTINGS = ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_CUSTOM_HEADERS', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY', 'ANTHROPIC_MODEL']
/** All but the key: these may stand on a command line. The names of the models are for an older Claude Code, which would ask for one that
 *  is not served. CLAUDE_CODE_SUBPROCESS_ENV_SCRUB is left out on purpose: on Linux it also gives the agent's commands a process namespace
 *  of their own, which could break the `blue` command there. */
const openly = (key: CreditKey): [string, string][] => [['ANTHROPIC_BASE_URL', key.baseUrl], ['CLAUDE_CODE_MAX_OUTPUT_TOKENS', String(key.maxOutputTokens)], ['CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', '1'],
  ['ANTHROPIC_DEFAULT_OPUS_MODEL', SERVED.opus], ['ANTHROPIC_DEFAULT_SONNET_MODEL', SERVED.sonnet], ['ANTHROPIC_DEFAULT_HAIKU_MODEL', SERVED.haiku], ['ANTHROPIC_SMALL_FAST_MODEL', SERVED.haiku]]
const quote = (s: string): string => `'${s.replaceAll("'", "'\\''")}'`

/** For the start script of BLUE and its team: the key is read from a file, which is gone before Claude Code runs. Without it nothing starts: Claude Code would send the owner's own sign-in there. */
export const startLines = (key: CreditKey, file: string): string => `${TOKEN}="$(cat ${quote(file)})"
rm -f ${quote(file)}
[ -n "$${TOKEN}" ] || { echo 'A Haszno-kredit kulcsa hiányzik.'; exit 1; }
unset ${OWN_SETTINGS.join(' ')}
export ${TOKEN} ${openly(key).map(([k, v]) => `${k}=${quote(v)}`).join(' ')}
`
/** The same as words before `claude` in the owner's own shell: they hold for that one command, not for the shell that stays after it. */
export function wordsBefore(key: CreditKey, file: string, shell: string): string[] {
  // Never empty, for the reason above.
  const read = `(command cat ${quote(file)} || echo none; command rm -f ${quote(file)})`
  return [...OWN_SETTINGS.map((k) => `${k}=`), ...openly(key).map(([k, v]) => `${k}=${quote(v)}`), `${TOKEN}=${path.basename(shell) === 'fish' ? read : `"$${read}"`}`]
}

/** Settings of Claude Code go before the environment: another address there would get Haszno's key. The file that has one, or null. */
export function otherAddress(folder: string, config: string | undefined, home = homedir()): string | null {
  const files = [path.join(config || path.join(home, '.claude'), 'settings.json')]
  for (let dir = path.resolve(folder); ; dir = path.dirname(dir)) {
    files.push(path.join(dir, '.claude', 'settings.json'), path.join(dir, '.claude', 'settings.local.json'))
    if (dir === home || dir === path.dirname(dir)) break
  }
  return files.find((f) => {
    try {
      const env = (JSON.parse(readFileSync(f, 'utf8')) as { env?: unknown } | null)?.env
      return isObject(env) && ['ANTHROPIC_BASE_URL', TOKEN].some((k) => !!env[k])
    } catch { return false }
  }) ?? null
}

// ── What went wrong, for the owner ──────────────────────────────────────────

const SAID: Record<Exclude<CreditFault, 'offline'> | 'busy', string> = {
  empty: 'Elfogyott a Haszno-kredited.', signin: 'Lejárt vagy megszűnt a kulcs, amellyel BLUE a Haszno-kreditedből dolgozott.', refused: 'A bolt kreditjéből BLUE most nem költhet.',
  busy: 'A Haszno most túl sok kérést kap.', off: 'BLUE Haszno-kredittel most nem elérhető.'
}
const THEN: Record<keyof typeof SAID, string> = {
  empty: ' Ha feltöltötted, írj neki újra. BLUE beállításaiban a saját Claude-fiókodra is visszaválthatsz: az a következő beszélgetéstől él.', signin: ' Állítsd le, és indíts új beszélgetést.',
  refused: '', busy: ' Várj egy percet, és írj neki újra.', off: ' Próbáld újra később, vagy válts vissza a saját Claude-fiókodra BLUE beállításaiban.'
}
const BY_STATUS: Record<string, keyof typeof SAID> = { 401: 'signin', 402: 'empty', 403: 'refused', 429: 'busy', 503: 'off' }
const BY_ERROR: Record<string, keyof typeof SAID> = { authentication_failed: 'signin', billing_error: 'empty', rate_limit: 'busy', overloaded: 'off', server_error: 'off' }

/** What the gateway answered, out of the words of Claude Code: "API Error: 402 {…"message":"…"}" or "API Error: 402 …". */
function gatewayFault(words: string, error: unknown): { kind: keyof typeof SAID; text: string } | null {
  const status = /\bAPI Error:?\D{0,20}(\d{3})\b/i.exec(words)
  const kind = (status && BY_STATUS[status[1]!]) ?? (/credit balance is too low/i.test(words) ? 'empty' : BY_ERROR[String(error)])
  if (!kind) return null
  const inJson = /"message"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(words)?.[1]
  let said = ''
  if (inJson) try { said = sentence(JSON.parse(inJson)) } catch { /* cut in half */ }
  else if (status) said = sentence(words.slice(status.index + status[0].length).replace(/^[\s:·-]+/, ''))
  return { kind, text: said && !said.startsWith('{') ? said : SAID[kind] }
}
/** The end of a turn that failed on credits, as its hook wrote it down; null: that turn did not fail. */
export function creditTurnError(json: string): { text: string; kind: keyof typeof SAID | 'other'; said: string } | null {
  let d: { hook_event_name?: unknown; error?: unknown; last_assistant_message?: unknown } | null
  try { d = JSON.parse(json) as typeof d } catch { return null }
  if (d?.hook_event_name !== 'StopFailure') return null
  const fault = gatewayFault(typeof d.last_assistant_message === 'string' ? d.last_assistant_message.slice(0, 4000) : '', d.error)
  return fault ? { text: `BLUE megállt. ${fault.text}${THEN[fault.kind]}`, kind: fault.kind, said: fault.text } : { text: 'BLUE hiba miatt megállt. Ha nem folytatja magától, írj neki újra.', kind: 'other', said: '' }
}

// ── The way itself ──────────────────────────────────────────────────────────

/** For BLUE, beside the accounts it could choose from. */
export const CREDITS_TOLD = 'BLUE and the Claude agents you start run on the owner\'s Haszno credits. Leave out account and profile: with one of them that agent uses the owner\'s own Claude plan instead, and the owner is asked each time. An agent that is open already goes on as it was started, on whichever of the two that was.'
export const NOT_ON_CREDITS = 'The owner lets you work on Haszno credits, and the claude agents of a workflow would use the owner\'s own Claude plan. Leave out claude, so that they run on the free models, or use start_machine or propose_plan.'
export const PAYS = 'Ki fizeti'
export const payer = (other: boolean): string => other ? 'A saját Claude-előfizetésed, nem Haszno-kredit' : 'Haszno-kredit'

export interface AgentCredit { /** What goes before and after `claude` in the owner's shell. */ words(shell: string): { before: string[]; after: string[] }; /** The panel is open, or will not be. */ over(): void }
export interface CreditWay {
  on(): boolean
  view(): BlueCredits
  /** Before a conversation begins: throws Haszno's sentence. Does nothing while credits are off. */
  ready(): Promise<void>
  /** null while credits are off; throws when they are on and there is no key. */
  key(): Promise<CreditKey | null>
  /** The lines for the start script in this folder, whose key file goes with it. */
  script(dir: string, key: CreditKey): string
  /** The key file of a script that was never run. */
  unused(dir: string): void
  /** The environment of a Claude Code that is started without a panel. */
  env(base: Record<string, string>, key: CreditKey): Record<string, string>
  agent(what: { kind: string; folder: string; account?: string; profile?: string }): Promise<AgentCredit | undefined>
  /** A turn of BLUE has ended; what the owner reads if it failed. */
  turn(json: string): string | null
  /** What a thinker wrote when it failed. */
  thought(out: string): void
  /** Only the window calls this. */
  set(on: boolean): Promise<void>
  dispose(): void
}
export interface CreditWayDeps {
  /** Missing: this app cannot ask for a key, so credits cannot be switched on. */
  keys?: CreditKeyDeps
  /** For the short-lived key files of the panels. */ dir: string
  home: string
  config: string | undefined
  brain(): Brain
  /** The account credits were switched on for, as saved; and the active one. */
  saved(): string | null
  save(account: string | null): void
  account(): string | null
  changed(): void
  /** To the owner, where BLUE talks to them. */
  tell(text: string): void
}

export function createCreditWay(deps: CreditWayDeps): CreditWay {
  const keys = deps.keys ? createCreditKeys(deps.keys) : null
  const files = path.join(deps.dir, 'credit-keys')
  // What a crash has left behind.
  const sweep = (): void => rmSync(files, { recursive: true, force: true })
  sweep()
  let trouble: BlueCredits['trouble'] = null
  // Another account has not said yes to paying. Without any (a key that was withdrawn) it is not known whose turn it is: then credits stay on, and nothing starts.
  const on = (): boolean => { const chosen = deps.saved(), now = deps.account(); return chosen !== null && (now === null || now === chosen) }
  function mark(next: BlueCredits['trouble']): boolean {
    if (trouble?.text === next?.text) return false
    trouble = next
    deps.changed()
    return true
  }
  const failed = (err: unknown): boolean => mark({ text: err instanceof Error ? err.message : SAID.off, empty: err instanceof NoCreditKey && err.kind === 'empty' })
  async function get(fresh = false): Promise<CreditKey> {
    if (!keys) throw new NoCreditKey(SAID.off, 'off')
    return keys.get(fresh)
  }
  const keyFile = (dir: string): string => path.join(dir, 'credit.key')
  const put = (file: string, key: CreditKey): void => { rmSync(file, { force: true }); writeFileSync(file, key.token, { mode: 0o600, flag: 'wx' }) }
  return {
    on,
    view: () => ({ on: on(), trouble: on() ? trouble : null }),
    async ready() {
      if (!on()) return
      // After a trouble the key of before says nothing: Haszno is asked whether it may go on.
      try { await get(trouble !== null); mark(null) } catch (err) { failed(err); throw err }
    },
    async key() {
      if (!on()) return null
      try { return await get() } catch (err) { failed(err); throw err }
    },
    script(dir, key) {
      put(keyFile(dir), key)
      return startLines(key, keyFile(dir))
    },
    unused: (dir) => rmSync(keyFile(dir), { force: true }),
    env(base, key) {
      const env: Record<string, string> = { ...base, ...Object.fromEntries(openly(key)), [TOKEN]: key.token }
      for (const k of OWN_SETTINGS) delete env[k]
      return env
    },
    async agent({ kind, folder, account, profile }) {
      if (kind !== 'claude' || account || profile || !on()) return undefined
      let key: CreditKey
      try {
        const other = otherAddress(folder, deps.config, deps.home)
        if (other) throw new UserError(`A Claude Code egyik beállításfájljában (${other.replace(deps.home, '~')}) saját Claude-cím vagy kulcs van, és az a Haszno-kredit elé kerülne. Vedd ki onnan, vagy válts vissza a saját Claude-fiókodra BLUE beállításaiban.`)
        key = await get()
      } catch (err) {
        if (failed(err) && err instanceof Error) deps.tell(`Az ügynök nem indult el. ${err.message}`)
        throw err
      }
      const file = path.join(files, randomUUID())
      return {
        words(shell) {
          mkdirSync(files, { recursive: true, mode: 0o700 })
          put(file, key)
          return { before: wordsBefore(key, file, shell), after: [`--model=${servedModel(deps.brain())}`] }
        },
        over: () => rmSync(file, { force: true })
      }
    },
    turn(json) {
      const end = creditTurnError(json)
      if (!end) { mark(null); return null }
      if (end.kind === 'signin') keys?.forget()
      if (end.said && end.kind !== 'busy') mark({ text: end.said, empty: end.kind === 'empty' })
      return end.text
    },
    thought(out) {
      const fault = gatewayFault(out.slice(0, 20_000), null)
      if (fault?.kind === 'signin') keys?.forget()
      if (fault && fault.kind !== 'busy') mark({ text: fault.text, empty: fault.kind === 'empty' })
    },
    async set(wanted) {
      if (!wanted) {
        keys?.forget()
        trouble = null
        deps.save(null)
        return
      }
      const account = deps.account()
      if (!account) throw new UserError('Előbb kösd össze BLUE-t a Haszno-fiókoddal.')
      // Not before Haszno has said yes: a switch that is on and does nothing would only stop BLUE.
      await get(true)
      if (deps.account() !== account) throw new UserError('Közben másik Haszno-fiók lett aktív. Próbáld újra.')
      trouble = null
      deps.save(account)
    },
    dispose() { keys?.dispose(); sweep() }
  }
}
